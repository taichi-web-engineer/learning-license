#!/usr/bin/env node
// 図解（アニメーション）と早見表の TSX の UI 文面に、未確認の英語語源・略語展開（記号＝英単語）がないことを検査する。
// 判定と許可リストは card_etymology.mjs にあり、カード（coach_cli.mjs の validate）と同じものを使う。
//
// 調べるのは文字列リテラル・テンプレートリテラルの静的部・JSX テキストの、表示される中身だけ。コードの代入・比較・props 渡しの等号は
// 文字列の外にあるので、当たらない。
// 引数で web/ の代わりに検査するディレクトリを渡せる（テスト用）。違反があれば終了コード 1、検査自体の失敗は 2 で終わる。
import { glob, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  findUnverifiedEtymologyClaims,
  formatEtymologyError,
} from './card_etymology.mjs';
import { ROOT, WEB_DIR } from './paths.mjs';

// scripts/ は package.json を持たないため、依存は web/ の devDependencies から読む
const { parseSync, Visitor } = createRequire(
  path.join(WEB_DIR, 'package.json'),
)('oxc-parser');

// 試験知識の UI 文面を持つファイル（検査するディレクトリからのパターン）。テストファイルは文面の見本を含むため除く
const TARGET_PATTERNS = [
  'src/components/animations/**/*.tsx',
  'src/components/CheatSheetView.tsx',
];
const isTestFile = (file) => file.endsWith('.test.tsx');

// JSX テキスト raw を、表示と同じく改行とその前後の空白を空白 1 つにまとめた text と、
// text の各文字の raw 内の位置 offsets にする（折り返しで許可リストの展開が途切れないようにする）
function collapseJsxLineBreaks(raw) {
  let text = '';
  const offsets = [];
  let position = 0;
  // 奇数番目は改行を含む空白の並び
  for (const [i, piece] of raw.split(/([ \t]*\n\s*)/).entries()) {
    const shown = i % 2 === 1 ? ' ' : piece;
    text += shown;
    for (let k = 0; k < shown.length; k++) offsets.push(position + k);
    position += piece.length;
  }
  return { text, offsets };
}

// エスケープ 1 つ（1: \u{...} の符号位置、2: 行の継続）か、それ以外の 1 文字
const ESCAPE_OR_CHAR_RE =
  /\\(?:u\{([0-9a-fA-F]+)\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|(\n)|[\s\S])|[\s\S]/gu;

// 文字列リテラル・テンプレートリテラルの静的部のソース表記 raw について、エスケープを解いた値 cooked の各文字の raw 内の位置を返す。
// この読み方が cooked と合わない表記（JSX の属性値の文字参照など）では空の配列を返し、位置は先頭とさせる
function cookedOffsets(raw, cooked) {
  const offsets = [];
  for (const match of raw.matchAll(ESCAPE_OR_CHAR_RE)) {
    const [token, codePoint, continuation] = match;
    let length = 1;
    if (!token.startsWith('\\')) length = token.length;
    else if (continuation) length = 0;
    else if (codePoint)
      length = String.fromCodePoint(Number.parseInt(codePoint, 16)).length;
    for (let k = 0; k < length; k++) offsets.push(match.index);
  }
  return offsets.length === cooked.length ? offsets : [];
}

// source の UI 文面を、表示される中身 text と、text の各文字の source 内の位置（base からの offsets）の組で返す。
// import・export のモジュール指定子は UI に出ないので除く
function collectUiTexts(file, source) {
  const { program, errors } = parseSync(file, source);
  if (errors.length > 0) {
    throw new Error(`${file} を解析できない: ${errors[0].message}`);
  }
  const texts = [];
  const moduleSpecifiers = new Set();
  // 動的 import の指定子はテンプレートリテラルでも書けるので、その静的部も除く
  const skipSource = ({ source: specifier }) => {
    for (const node of [specifier, ...(specifier?.quasis ?? [])]) {
      moduleSpecifiers.add(node);
    }
  };
  // node の範囲は前後の区切り（引用符・` や }）を 1 文字ずつ含む
  const pushText = (node, text, offsets) => {
    if (moduleSpecifiers.has(node)) return;
    texts.push({ text, base: node.start + 1, offsets });
  };
  new Visitor({
    ImportDeclaration: skipSource,
    ImportExpression: skipSource,
    ExportNamedDeclaration: skipSource,
    ExportAllDeclaration: skipSource,
    Literal(node) {
      if (typeof node.value === 'string') {
        const raw = source.slice(node.start + 1, node.end - 1);
        pushText(node, node.value, cookedOffsets(raw, node.value));
      }
    },
    TemplateElement(node) {
      const { raw, cooked } = node.value;
      // タグ付きテンプレートの無効なエスケープ（cooked が null）は解かず、ソース表記のまま判定する
      if (cooked === null) pushText(node, raw, [...raw].keys().toArray());
      else pushText(node, cooked, cookedOffsets(raw, cooked));
    },
    JSXText(node) {
      texts.push({
        ...collapseJsxLineBreaks(source.slice(node.start, node.end)),
        base: node.start,
      });
    },
  }).visit(program);
  return texts;
}

const lineAt = (source, offset) => source.slice(0, offset).split('\n').length;

async function lintFile(directory, file) {
  const absolute = path.join(directory, file);
  const source = await readFile(absolute, 'utf8');
  const location = path.relative(ROOT, absolute);
  return collectUiTexts(file, source).flatMap(({ text, base, offsets }) =>
    findUnverifiedEtymologyClaims(text).map(({ raw, index }) =>
      formatEtymologyError(
        `${location}:${lineAt(source, base + (offsets[index] ?? 0))}`,
        raw,
      ),
    ),
  );
}

async function lint(directory) {
  const files = [];
  for (const pattern of TARGET_PATTERNS) {
    const matched = (
      await Array.fromAsync(glob(pattern, { cwd: directory }))
    ).filter((file) => !isTestFile(file));
    // 対象の移動や改名で、何も検査しないまま通ることを防ぐ
    if (matched.length === 0) {
      throw new Error(`${pattern} に当たるファイルがない`);
    }
    files.push(...matched);
  }
  const violations = await Promise.all(
    files.sort().map((file) => lintFile(directory, file)),
  );
  return violations.flat();
}

try {
  const directory = path.resolve(ROOT, process.argv[2] ?? WEB_DIR);
  const violations = await lint(directory);
  for (const violation of violations) {
    console.error(violation);
  }
  if (violations.length > 0) {
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error);
  process.exitCode = 2;
}
