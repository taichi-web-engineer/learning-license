#!/usr/bin/env node
// 試験センター公式表記へ統一済みの非公式用語の教材・UI への再混入と、
// カード本文・tags と knowledge の文書にある根拠のない出題頻度断定表記を検査する。
// 引数でリポジトリルートの代わりに検査するディレクトリを渡せる（テスト用）。
// 違反があれば終了コード 1、検査自体の失敗は 2 で終わる。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { iterCardTextFields } from './card_text_fields.mjs';
import { matchTargetFiles, runLintCli } from './lint_cli.mjs';
import { ROOT } from './paths.mjs';

const CARD_FILES_PATTERN = 'data/cards/**/*.json';
// 分割配置のデッキ（data/cards/<deck>/）でメタ情報を持つファイル（_deck.json）の拡張子抜きの名前
const DECK_META_NAME = '_deck';
const KNOWLEDGE_FILES_PATTERN = 'knowledge/**/*.md';

// 既定の検査対象ファイル（検査するディレクトリからのパターン）。テストファイルは検証用の見本を含むため除く
const DEFAULT_TARGET_PATTERNS = [
  'curriculum/**/*.yaml',
  KNOWLEDGE_FILES_PATTERN,
  'data/**/*.json',
  'web/src/**/*.{ts,tsx}',
];

const isTestFile = (file) => /\.test\.(?:ts|tsx|mjs)$/.test(file);

// リングスリーブの正式な圧着マークは「○」。「極小」は暗記用の通称で、刻印名の一部のように
// 直結・無説明で括弧書きすると正式名称と混同させる（通称と明示した併記は止めない）。
// 括弧書きは「○」の直後に限らず単体で止める: 刻印と注記が別フィールドの data/cheatsheet.json の
// markNote や、`「○」（極小）` のように閉じ括弧を挟む形は「○」と隣り合わない
const RING_SLEEVE_NICKNAME_RULE = {
  official: '○',
  advice: '通称「極小」を併記するなら「○」（通称「極小」）のように通称と明示',
  patterns: DEFAULT_TARGET_PATTERNS,
};

// 禁止表記 → 公式表記の定義テーブル。ルールごとに対象パターン・除外パターン・違反時の補足を指定できる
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
    // 法令原文を扱うカード law-012 を除外する
    prohibited: '露出型コンセント',
    official: '露出形コンセント',
    patterns: DEFAULT_TARGET_PATTERNS,
    exclude: ['data/cards/numbers_laws/law-012.json'],
  },
  { prohibited: '極小○', ...RING_SLEEVE_NICKNAME_RULE },
  { prohibited: '（極小）', ...RING_SLEEVE_NICKNAME_RULE },
  { prohibited: '(極小)', ...RING_SLEEVE_NICKNAME_RULE },
];

// 公式の出題頻度集計による裏付けのない強い出題頻度断定表記
// （カードの学習者向けフィールドと tags、knowledge の文書の各行で禁止）
const CARD_FREQUENCY_PROHIBITED = [
  '超頻出',
  '最頻出',
  '最もよく出る',
  '超定番',
];

function findLineViolations(location, lineNumber, line, rules) {
  // 早見表（scripts/lint_cheatsheet.mjs）は刻印を太字にするので、`極小**○**` のように
  // Markdown の太字記号が禁止表記の途中に挟まる形も同じ表記として照合する
  const text = line.replaceAll('**', '');
  const violations = [];
  for (const { prohibited, official, advice } of rules) {
    const suffix = advice ? `（${advice}）` : '';
    let from = text.indexOf(prohibited);
    while (from !== -1) {
      violations.push(
        `${location}:${lineNumber} 非公式表記 "${prohibited}" は公式表記 "${official}" に統一してください${suffix}`,
      );
      from = text.indexOf(prohibited, from + prohibited.length);
    }
  }
  return violations;
}

const TEXT_FIELD_ADVICE = '重要度・注意点表現に書き換えてください';
// 学習優先度の SSoT は priority。tags に同じ概念を重ねない
const TAG_ADVICE = '学習優先度は priority で表してください';

// place は違反メッセージの先頭に置く、違反箇所の位置（ファイルとその中の場所）
function findTextFrequencyViolations(place, text, advice) {
  const violations = [];
  for (const prohibited of CARD_FREQUENCY_PROHIBITED) {
    let from = text.indexOf(prohibited);
    while (from !== -1) {
      violations.push(
        `${place} 根拠のない出題頻度断定表記 "${prohibited}" は使わず、${advice}`,
      );
      from = text.indexOf(prohibited, from + prohibited.length);
    }
  }
  return violations;
}

// カード 1 枚の検査対象を [フィールド名, 文字列, 違反時の助言] の組で順に返す
function* iterFrequencyTargets(card) {
  for (const [field, text] of iterCardTextFields(card)) {
    yield [field, text, TEXT_FIELD_ADVICE];
  }
  const tags = Array.isArray(card.tags) ? card.tags : [];
  for (const [index, tag] of tags.entries()) {
    if (typeof tag === 'string') {
      yield [`tags[${index}]`, tag, TAG_ADVICE];
    }
  }
}

// カードのファイルの中身を [カード, id がないときの呼び名] の組にする。
// 1 デッキ 1 ファイル（cards 配列）と、分割配置の 1 カード 1 ファイル（ルートがカード。_deck.json はメタ情報だけ）の両方を扱う
function listCards(location, parsed) {
  if (Array.isArray(parsed?.cards)) {
    return parsed.cards.map((card, index) => [card, `cards[${index}]`]);
  }
  const base = path.basename(location, '.json');
  return base === DECK_META_NAME ? [] : [[parsed, base]];
}

function findCardFrequencyViolations(location, source) {
  const violations = [];
  for (const [card, fallbackId] of listCards(location, JSON.parse(source))) {
    if (!card || typeof card !== 'object' || Array.isArray(card)) {
      continue;
    }
    const cardId =
      typeof card.id === 'string' && card.id ? card.id : fallbackId;
    for (const [field, text, advice] of iterFrequencyTargets(card)) {
      violations.push(
        ...findTextFrequencyViolations(
          `${location} ${cardId}: ${field}`,
          text,
          advice,
        ),
      );
    }
  }
  return violations;
}

function findKnowledgeFrequencyViolations(location, source) {
  return source
    .split('\n')
    .flatMap((line, index) =>
      findTextFrequencyViolations(
        `${location}:${index + 1}`,
        line,
        TEXT_FIELD_ADVICE,
      ),
    );
}

// 出題頻度断定表記の検査: ファイルのパターン → そのファイルの違反を返す関数
const FREQUENCY_CHECKS = new Map([
  [CARD_FILES_PATTERN, findCardFrequencyViolations],
  [KNOWLEDGE_FILES_PATTERN, findKnowledgeFrequencyViolations],
]);

async function lintFile(directory, file, rules, findFrequencyViolations) {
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
  if (findFrequencyViolations) {
    violations.push(...findFrequencyViolations(location, source));
  }
  return violations;
}

async function collectFilesByPattern(directory) {
  const patterns = new Set([
    ...TERM_RULES.flatMap((rule) => rule.patterns),
    ...FREQUENCY_CHECKS.keys(),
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
  // パターンどうしは重ならないので、1 つのファイルに当たる検査は高々 1 つ
  const frequencyCheckByFile = new Map(
    [...FREQUENCY_CHECKS].flatMap(([pattern, check]) =>
      filesByPattern.get(pattern).map((file) => [file, check]),
    ),
  );
  const files = [
    ...new Set([...rulesByFile.keys(), ...frequencyCheckByFile.keys()]),
  ].sort();
  const violations = await Promise.all(
    files.map((file) =>
      lintFile(
        directory,
        file,
        rulesByFile.get(file) ?? [],
        frequencyCheckByFile.get(file),
      ),
    ),
  );
  return violations.flat();
}

await runLintCli(ROOT, lint);
