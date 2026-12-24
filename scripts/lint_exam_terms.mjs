#!/usr/bin/env node
// 試験センター公式表記へ統一済みの非公式用語の教材・UI への再混入と、
// カード本文中の根拠のない出題頻度断定表記を検査する。
// 引数でリポジトリルートの代わりに検査するディレクトリを渡せる（テスト用）。
// 違反があれば終了コード 1、検査自体の失敗は 2 で終わる。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { matchTargetFiles, runLintCli } from './lint_cli.mjs';
import { ROOT } from './paths.mjs';

const CARD_FILES_PATTERN = 'data/cards/**/*.json';

// 既定の検査対象ファイル（検査するディレクトリからのパターン）。テストファイルは検証用の見本を含むため除く
const DEFAULT_TARGET_PATTERNS = [
  'curriculum/**/*.yaml',
  'knowledge/**/*.md',
  CARD_FILES_PATTERN,
  'web/src/**/*.{ts,tsx}',
];

const isTestFile = (file) => /\.test\.(?:ts|tsx|mjs)$/.test(file);

// 禁止表記 → 公式表記の定義テーブル。ルールごとに対象パターンと除外パターンを指定できる
const TERM_RULES = [
  {
    prohibited: '重大欠陥',
    official: '欠陥',
    patterns: DEFAULT_TARGET_PATTERNS,
  },
  {
    prohibited: '差込型コネクタ',
    official: '差込形コネクタ',
    patterns: DEFAULT_TARGET_PATTERNS,
  },
  {
    // 電気工事士法施行規則第2条第1項第1号ホの法令原文は「露出型コンセント」のため、
    // 法令原文（law-012）を扱う data/cards/numbers_laws.json を除外する
    prohibited: '露出型コンセント',
    official: '露出形コンセント',
    patterns: DEFAULT_TARGET_PATTERNS,
    exclude: ['data/cards/numbers_laws.json'],
  },
];

// 公式の出題頻度集計による裏付けのない強い出題頻度断定表記（カード本文の学習者向けフィールドで禁止）
const CARD_FREQUENCY_PROHIBITED = ['超頻出', '最頻出', '最もよく出る'];

const CARD_TEXT_SCALAR_FIELDS = [
  'question',
  'answer',
  'explanation',
  'analogy',
];

const ANSWER_MEDIA_SCALAR_FIELDS = ['caption', 'alt'];

function findLineViolations(location, lineNumber, line, rules) {
  const violations = [];
  for (const { prohibited, official } of rules) {
    let from = line.indexOf(prohibited);
    while (from !== -1) {
      violations.push(
        `${location}:${lineNumber} 非公式表記 "${prohibited}" は公式表記 "${official}" に統一してください`,
      );
      from = line.indexOf(prohibited, from + prohibited.length);
    }
  }
  return violations;
}

function* iterScalarFields(record, fields, prefix = '') {
  for (const field of fields) {
    if (typeof record[field] === 'string') {
      yield [`${prefix}${field}`, record[field]];
    }
  }
}

function* iterStringList(prefix, items) {
  if (!Array.isArray(items)) return;
  for (const [index, item] of items.entries()) {
    if (typeof item === 'string') {
      yield [`${prefix}[${index}]`, item];
    }
  }
}

function* iterCardTextFields(card) {
  yield* iterScalarFields(card, CARD_TEXT_SCALAR_FIELDS);
  yield* iterStringList('choices', card.choices);
  const media = card.answerMedia;
  if (media && typeof media === 'object' && !Array.isArray(media)) {
    yield* iterScalarFields(media, ANSWER_MEDIA_SCALAR_FIELDS, 'answerMedia.');
    yield* iterStringList('answerMedia.callouts', media.callouts);
  }
}

function findTextFrequencyViolations(location, cardId, field, text) {
  const violations = [];
  for (const prohibited of CARD_FREQUENCY_PROHIBITED) {
    let from = text.indexOf(prohibited);
    while (from !== -1) {
      violations.push(
        `${location} ${cardId}: ${field} 根拠のない出題頻度断定表記 "${prohibited}" は使わず、重要度・注意点表現に書き換えてください`,
      );
      from = text.indexOf(prohibited, from + prohibited.length);
    }
  }
  return violations;
}

function findCardFrequencyViolations(location, source) {
  const parsed = JSON.parse(source);
  if (!Array.isArray(parsed?.cards)) {
    return [];
  }
  const violations = [];
  for (const [index, card] of parsed.cards.entries()) {
    if (!card || typeof card !== 'object' || Array.isArray(card)) {
      continue;
    }
    const cardId =
      typeof card.id === 'string' && card.id ? card.id : `cards[${index}]`;
    for (const [field, text] of iterCardTextFields(card)) {
      violations.push(
        ...findTextFrequencyViolations(location, cardId, field, text),
      );
    }
  }
  return violations;
}

async function lintFile(directory, file, rules, isCardFile) {
  const absolute = path.join(directory, file);
  const source = await readFile(absolute, 'utf8');
  const location = path.relative(ROOT, absolute);
  const violations = rules.length
    ? source
        .split('\n')
        .flatMap((line, index) =>
          findLineViolations(location, index + 1, line, rules),
        )
    : [];
  if (isCardFile) {
    violations.push(...findCardFrequencyViolations(location, source));
  }
  return violations;
}

async function collectFilesByPattern(directory) {
  const patterns = new Set([
    ...TERM_RULES.flatMap((rule) => rule.patterns),
    CARD_FILES_PATTERN,
  ]);
  const filesByPattern = new Map();
  for (const pattern of patterns) {
    filesByPattern.set(
      pattern,
      await matchTargetFiles(directory, pattern, isTestFile),
    );
  }
  return filesByPattern;
}

function mapRulesByFile(filesByPattern) {
  const rulesByFile = new Map();
  for (const rule of TERM_RULES) {
    const excludes = rule.exclude ?? [];
    const files = new Set(
      rule.patterns.flatMap((pattern) => filesByPattern.get(pattern)),
    );
    for (const file of files) {
      if (excludes.some((pattern) => path.matchesGlob(file, pattern))) {
        continue;
      }
      const list = rulesByFile.get(file);
      if (list) list.push(rule);
      else rulesByFile.set(file, [rule]);
    }
  }
  return rulesByFile;
}

async function lint(directory) {
  const filesByPattern = await collectFilesByPattern(directory);
  const rulesByFile = mapRulesByFile(filesByPattern);
  const cardFiles = new Set(filesByPattern.get(CARD_FILES_PATTERN));
  const files = [...new Set([...rulesByFile.keys(), ...cardFiles])].sort();
  const violations = await Promise.all(
    files.map((file) =>
      lintFile(
        directory,
        file,
        rulesByFile.get(file) ?? [],
        cardFiles.has(file),
      ),
    ),
  );
  return violations.flat();
}

await runLintCli(ROOT, lint);
