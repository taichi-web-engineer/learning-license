#!/usr/bin/env node
// web/src/index.css のカスタムアニメーションクラス（.animate-*）の未使用定義と
// @media (prefers-reduced-motion: reduce) での停止漏れ、web/src/**/*.{ts,tsx} の
// index.css にない animate-*（Tailwind 標準・任意値）への motion-reduce:animate-none の併用漏れ、
// および web/src/**/*.tsx のインライン style によるモーション指定を検査する。
//
// 引数で web/ の代わりに検査するディレクトリを渡せる（テスト用）。
// 違反があれば終了コード 1、検査自体の失敗は 2 で終わる。
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { matchTargetFiles, runLintCli } from './lint_cli.mjs';
import { ROOT, WEB_DIR } from './paths.mjs';

// scripts/ は package.json を持たないため、依存は web/ の devDependencies から読む
const { parseSync, Visitor } = createRequire(
  path.join(WEB_DIR, 'package.json'),
)('oxc-parser');

const INDEX_CSS = 'src/index.css';
const SOURCE_PATTERN = 'src/**/*.{ts,tsx}';
const isTestFile = (file) => /\.test\.tsx?$/.test(file);

const ANIMATE_SELECTOR_RE = /\.(animate-[a-zA-Z0-9_-]+)/g;
const ANIMATE_CLASS_RE =
  /(?<![a-zA-Z0-9_-])animate-[a-zA-Z0-9_-]+(?![a-zA-Z0-9_-])/g;
const ANIMATE_UTILITY_RE = /^animate-(?:[a-zA-Z0-9_-]+|\[[^\]]+\]|\([^)]+\))$/;
const REDUCED_MOTION_STOP_CLASS = 'motion-reduce:animate-none';
// テンプレートリテラルの ${...} の位置に置く。これを含むトークンはクラス名が決まらないので検査しない
const TEMPLATE_HOLE = '\0';
const KEYFRAMES_AT_RULE_RE = /^@(?:-webkit-)?keyframes\b/i;
const REDUCED_MOTION_FEATURE_RE =
  /\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/gi;
const ZERO_TIME_RE = /^(?:0+(?:\.0+)?|\.0+)m?s$/;
const TIME_TOKEN_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)m?s$/;
const NUMBER_TOKEN_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const TIMING_FUNC_RE = /^(?:cubic-bezier|steps|linear)\(\)$/;
const UNRESOLVED_FUNC_RE = /\b(?:var|env)\s*\(/i;
const ANIMATION_SHORTHAND_KEYWORDS = new Set([
  'none',
  'normal',
  'reverse',
  'alternate',
  'alternate-reverse',
  'forwards',
  'backwards',
  'both',
  'running',
  'paused',
  'infinite',
  'linear',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'step-start',
  'step-end',
]);

// query[index] の (prefers-reduced-motion: reduce) が先頭の not または囲む括弧直前の not で否定されているか判定する
function isNegatedAt(query, index) {
  if (/^\s*not\b/i.test(query)) return true;
  if (/\bnot\s*$/i.test(query.slice(0, index))) return true;
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    if (query[i] === ')') depth += 1;
    else if (query[i] === '(') {
      if (depth > 0) depth -= 1;
      else if (/\bnot\s*$/i.test(query.slice(0, i))) return true;
    }
  }
  return false;
}

function isReducedMotionMedia(trimmedAtRule) {
  if (!/^@media\b/i.test(trimmedAtRule)) return false;
  const queryList = trimmedAtRule.replace(/^@media\b/i, '');
  return queryList
    .split(',')
    .some((query) =>
      [...query.matchAll(REDUCED_MOTION_FEATURE_RE)].some(
        (match) => !isNegatedAt(query, match.index),
      ),
    );
}

function splitCssList(value) {
  const items = value
    .replace(/\([^)]*\)/g, '()')
    .split(',')
    .map((item) => item.trim());
  return items.length > 0 && items.every(Boolean) ? items : null;
}

function parseAnimationShorthandItem(item) {
  const tokens = item.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return { nameStops: false, durationStops: false, playStateStops: false };
  }
  const firstTime = tokens.find((token) => TIME_TOKEN_RE.test(token));
  return {
    nameStops: tokens.every(
      (token) =>
        ANIMATION_SHORTHAND_KEYWORDS.has(token) ||
        TIME_TOKEN_RE.test(token) ||
        NUMBER_TOKEN_RE.test(token) ||
        TIMING_FUNC_RE.test(token),
    ),
    durationStops: firstTime !== undefined && ZERO_TIME_RE.test(firstTime),
    playStateStops: tokens.includes('paused'),
  };
}

function setSlot(slots, key, stops, important) {
  const prev = slots.get(key);
  if (!prev?.important || important) {
    slots.set(key, { stops, important });
  }
}

function applyAnimationShorthand(slots, value, important) {
  if (value === 'initial' || value === 'unset') {
    setSlot(slots, 'animation-name', true, important);
    setSlot(slots, 'animation-duration', true, important);
    setSlot(slots, 'animation-play-state', false, important);
    return;
  }
  const items = UNRESOLVED_FUNC_RE.test(value) ? null : splitCssList(value);
  if (!items) {
    setSlot(slots, 'animation-name', false, important);
    setSlot(slots, 'animation-duration', false, important);
    setSlot(slots, 'animation-play-state', false, important);
    return;
  }
  const parsed = items.map(parseAnimationShorthandItem);
  setSlot(
    slots,
    'animation-name',
    parsed.every((p) => p.nameStops),
    important,
  );
  setSlot(
    slots,
    'animation-duration',
    parsed.every((p) => p.durationStops),
    important,
  );
  setSlot(
    slots,
    'animation-play-state',
    parsed.every((p) => p.playStateStops),
    important,
  );
}

function applyMotionDeclaration(slots, prop, value, important) {
  if (prop === 'animation') {
    applyAnimationShorthand(slots, value, important);
    return;
  }
  const unresolved = UNRESOLVED_FUNC_RE.test(value);
  const items = unresolved ? null : splitCssList(value);
  if (prop === 'display') {
    setSlot(slots, 'display', !unresolved && value === 'none', important);
  } else if (prop === 'animation-name') {
    const stops =
      !unresolved &&
      (value === 'initial' ||
        value === 'unset' ||
        (items?.every((item) => item === 'none') ?? false));
    setSlot(slots, 'animation-name', stops, important);
  } else if (prop === 'animation-duration') {
    const stops =
      !unresolved &&
      (value === 'initial' ||
        value === 'unset' ||
        (items?.every((item) => ZERO_TIME_RE.test(item)) ?? false));
    setSlot(slots, 'animation-duration', stops, important);
  } else if (prop === 'animation-play-state') {
    const stops =
      !unresolved && (items?.every((item) => item === 'paused') ?? false);
    setSlot(slots, 'animation-play-state', stops, important);
  }
}

function bodyStopsMotion(body) {
  const slots = new Map();
  for (const part of body.split(';')) {
    const colon = part.indexOf(':');
    if (colon === -1) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    const rawVal = part.slice(colon + 1).trim();
    if (!prop || !rawVal) continue;
    const important = /!important\s*$/i.test(rawVal);
    const value = rawVal
      .replace(/\s*!important\s*$/i, '')
      .trim()
      .toLowerCase();
    applyMotionDeclaration(slots, prop, value, important);
  }
  return [...slots.values()].some((slot) => slot.stops);
}

// インライン style は @media (prefers-reduced-motion: reduce) で無効化できないため禁止するプロパティ
const FORBIDDEN_STYLE_PROPS = new Set([
  'transition',
  'transitionDuration',
  'transitionProperty',
  'transitionTimingFunction',
  'transitionDelay',
  'animation',
  'animationDuration',
  'animationName',
  'animationTimingFunction',
  'animationDelay',
  'animationIterationCount',
]);

const lineAt = (source, offset) => source.slice(0, offset).split('\n').length;

const CSS_COMMENT_OR_STRING_RE =
  /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)/g;

// CSS のコメントと文字列の中身を空白に置き換える（改行は保ち、文字列は引用符を残して存在を判別可能にする）
const maskCssCommentsAndStrings = (source) =>
  source.replace(CSS_COMMENT_OR_STRING_RE, (match) => {
    const quote = match[0];
    if ((quote === '"' || quote === "'") && match.length >= 2) {
      const inner = match.slice(1, -1).replace(/[^\n]/g, ' ');
      return `${quote}${inner}${match.at(-1) === quote ? quote : ' '}`;
    }
    return match.replace(/[^\n]/g, ' ');
  });

// start にある '{' に対応する '}' の位置を返す（閉じなければ end を返す）
function findClosingBrace(text, openIndex, end) {
  let depth = 1;
  for (let i = openIndex + 1; i < end; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return end;
}

function recordRuleSelectors(
  masked,
  preludeStart,
  bodyStart,
  bodyEnd,
  inReducedMotion,
  state,
) {
  const prelude = masked.slice(preludeStart, bodyStart - 1);
  const targetMap = inReducedMotion
    ? state.definedInReduced
    : state.definedOutside;
  const stopsMotion =
    inReducedMotion && bodyStopsMotion(masked.slice(bodyStart, bodyEnd));
  for (const match of prelude.matchAll(ANIMATE_SELECTOR_RE)) {
    const name = match[1];
    if (!targetMap.has(name)) {
      targetMap.set(name, lineAt(masked, preludeStart + match.index));
    }
    if (stopsMotion) state.reducedMotionStopped.add(name);
  }
}

function scanCssBlocks(masked, start, end, inReducedMotion, state) {
  let preludeStart = start;
  let i = start;
  while (i < end) {
    if (masked[i] === ';') {
      preludeStart = i + 1;
      i += 1;
      continue;
    }
    if (masked[i] !== '{') {
      i += 1;
      continue;
    }
    const closeIndex = findClosingBrace(masked, i, end);
    const trimmed = masked.slice(preludeStart, i).trim();
    if (trimmed.startsWith('@')) {
      if (!KEYFRAMES_AT_RULE_RE.test(trimmed)) {
        const reduced = inReducedMotion || isReducedMotionMedia(trimmed);
        scanCssBlocks(masked, i + 1, closeIndex, reduced, state);
      }
    } else {
      recordRuleSelectors(
        masked,
        preludeStart,
        i + 1,
        closeIndex,
        inReducedMotion,
        state,
      );
    }
    preludeStart = closeIndex + 1;
    i = closeIndex + 1;
  }
}

function parseIndexCss(source) {
  const masked = maskCssCommentsAndStrings(source);
  const state = {
    definedOutside: new Map(),
    definedInReduced: new Map(),
    reducedMotionStopped: new Set(),
  };
  scanCssBlocks(masked, 0, masked.length, false, state);
  return state;
}

function propertyKeyName(prop) {
  if (prop.type !== 'Property') return null;
  if (!prop.computed && prop.key.type === 'Identifier') return prop.key.name;
  if (prop.key.type === 'Literal' && typeof prop.key.value === 'string') {
    return prop.key.value;
  }
  if (
    prop.key.type === 'TemplateLiteral' &&
    prop.key.expressions.length === 0
  ) {
    return prop.key.quasis[0].value.cooked;
  }
  return null;
}

const UNWRAP_EXPR_TYPES = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
]);

function collectObjectStyleViolations(obj, source, location, violations) {
  for (const prop of obj.properties) {
    if (prop.type === 'SpreadElement') {
      collectStyleViolations(prop.argument, source, location, violations);
      continue;
    }
    const key = propertyKeyName(prop);
    if (key && FORBIDDEN_STYLE_PROPS.has(key)) {
      violations.push(
        `${location}:${lineAt(source, prop.start)} インライン style にモーション指定 "${key}" は使えません（@media (prefers-reduced-motion: reduce) で無効化できないため、Tailwind クラスまたは web/src/index.css を使ってください）`,
      );
    }
  }
}

function collectStyleViolations(expr, source, location, violations) {
  if (!expr) return;
  if (expr.type === 'ObjectExpression') {
    collectObjectStyleViolations(expr, source, location, violations);
    return;
  }
  if (expr.type === 'ConditionalExpression') {
    collectStyleViolations(expr.consequent, source, location, violations);
    collectStyleViolations(expr.alternate, source, location, violations);
    return;
  }
  if (expr.type === 'LogicalExpression') {
    if (expr.operator !== '&&') {
      collectStyleViolations(expr.left, source, location, violations);
    }
    collectStyleViolations(expr.right, source, location, violations);
    return;
  }
  if (expr.type === 'SequenceExpression') {
    collectStyleViolations(
      expr.expressions.at(-1),
      source,
      location,
      violations,
    );
    return;
  }
  if (UNWRAP_EXPR_TYPES.has(expr.type)) {
    collectStyleViolations(expr.expression, source, location, violations);
  }
}

function collectAnimateTokens(text, usedClasses) {
  for (const match of text.matchAll(ANIMATE_CLASS_RE)) {
    usedClasses.add(match[0]);
  }
}

// Tailwind のクラスを、括弧の外の ':' で区切ったバリアントと、重要度の '!' を除いたユーティリティに分ける
function parseClassToken(token) {
  const variants = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const char = token[i];
    if (char === '[' || char === '(') depth += 1;
    else if (char === ']' || char === ')') depth -= 1;
    else if (char === ':' && depth === 0) {
      variants.push(token.slice(start, i));
      start = i + 1;
    }
  }
  const rest = token.slice(start);
  const utility = rest.replace(/^!|!$/g, '');
  return { token, variants, utility, important: utility !== rest };
}

// 視差効果を減らす設定でも動き続ける animate-* を、1 つのクラス文字列から拾う。
// motion-reduce:animate-none が止めるのは、バリアントのない animate-* だけ（hover: は詳細度で、md: などは出力順で停止指定に勝ち、
// before: や *: は停止指定と別の要素に付く）。! 付きは ! 付きの停止指定でだけ止まる
function findUnstoppedAnimateClasses(text, definedClasses) {
  const tokens = text.split(/\s+/).filter(Boolean).map(parseClassToken);
  const stops = tokens.filter(
    ({ variants, utility }) =>
      `${variants.join(':')}:${utility}` === REDUCED_MOTION_STOP_CLASS,
  );
  const stopped = stops.length > 0;
  const stoppedImportant = stops.some(({ important }) => important);
  return tokens.filter(
    ({ token, variants, utility, important }) =>
      !token.includes(TEMPLATE_HOLE) &&
      ANIMATE_UTILITY_RE.test(utility) &&
      utility !== 'animate-none' &&
      !definedClasses.has(utility) &&
      !variants.includes('motion-safe') &&
      !(variants.length === 0 && (important ? stoppedImportant : stopped)),
  );
}

function collectClassStringViolations(
  node,
  text,
  { source, location, definedClasses, violations },
) {
  const raw = source.slice(node.start, node.end);
  for (const found of findUnstoppedAnimateClasses(text, definedClasses)) {
    const { token, variants, important } = found;
    const line = lineAt(source, node.start + Math.max(0, raw.indexOf(token)));
    const fix =
      variants.length > 0
        ? `バリアント付きの animate-* は ${REDUCED_MOTION_STOP_CLASS} で止まりません。motion-safe: を付けてください`
        : `同じ文字列に ${REDUCED_MOTION_STOP_CLASS}${important ? '!' : ''} を併用するか、motion-safe: を付けてください`;
    violations.push(
      `${location}:${line} クラス "${token}" は視差効果を減らす設定でも動き続けます（${fix}）`,
    );
  }
}

// ${...} を TEMPLATE_HOLE に置き換えた、テンプレートリテラル全体の文字列
const templateText = (node) =>
  node.quasis
    .map((quasi) => quasi.value.cooked ?? quasi.value.raw)
    .join(TEMPLATE_HOLE);

async function inspectSourceFile(directory, file, usedClasses, definedClasses) {
  const absolute = path.join(directory, file);
  const source = await readFile(absolute, 'utf8');
  const location = path.relative(ROOT, absolute);
  const { program, errors } = parseSync(file, source);
  if (errors.length > 0) {
    throw new Error(`${file} を解析できない: ${errors[0].message}`);
  }
  const violations = [];
  const checkClassString = (node, text) =>
    collectClassStringViolations(node, text, {
      source,
      location,
      definedClasses,
      violations,
    });
  const moduleSpecifiers = new Set();
  const markModuleSpecifier = ({ source: specifier }) => {
    for (const node of [specifier, ...(specifier?.quasis ?? [])]) {
      moduleSpecifiers.add(node);
    }
  };
  const checkInlineStyle = file.endsWith('.tsx');
  new Visitor({
    ImportDeclaration: markModuleSpecifier,
    ImportExpression: markModuleSpecifier,
    ExportNamedDeclaration: markModuleSpecifier,
    ExportAllDeclaration: markModuleSpecifier,
    Literal(node) {
      if (typeof node.value === 'string' && !moduleSpecifiers.has(node)) {
        collectAnimateTokens(node.value, usedClasses);
        checkClassString(node, node.value);
      }
    },
    TemplateLiteral(node) {
      if (!moduleSpecifiers.has(node)) {
        checkClassString(node, templateText(node));
      }
    },
    TemplateElement(node) {
      if (!moduleSpecifiers.has(node)) {
        collectAnimateTokens(node.value.cooked ?? node.value.raw, usedClasses);
      }
    },
    JSXAttribute(node) {
      if (
        checkInlineStyle &&
        node.name.type === 'JSXIdentifier' &&
        node.name.name === 'style' &&
        node.value?.type === 'JSXExpressionContainer'
      ) {
        collectStyleViolations(
          node.value.expression,
          source,
          location,
          violations,
        );
      }
    },
  }).visit(program);
  return violations;
}

async function lint(directory) {
  const cssAbsolute = path.join(directory, INDEX_CSS);
  const cssSource = await readFile(cssAbsolute, 'utf8');
  const cssLocation = path.relative(ROOT, cssAbsolute);
  const { definedOutside, definedInReduced, reducedMotionStopped } =
    parseIndexCss(cssSource);
  const allDefined = new Map([...definedInReduced, ...definedOutside]);

  const files = (
    await matchTargetFiles(directory, SOURCE_PATTERN, isTestFile)
  ).sort();
  const usedClasses = new Set();
  const perFileViolations = await Promise.all(
    files.map((file) =>
      inspectSourceFile(directory, file, usedClasses, allDefined),
    ),
  );

  const violations = [];
  for (const [name, line] of [...allDefined].sort(([, a], [, b]) => a - b)) {
    if (!usedClasses.has(name)) {
      violations.push(
        `${cssLocation}:${line} 未使用のアニメーションクラス ".${name}" が定義されています（web/src/ の .ts / .tsx から参照されていません）`,
      );
    }
  }
  for (const [name, line] of definedOutside) {
    if (!reducedMotionStopped.has(name)) {
      violations.push(
        `${cssLocation}:${line} アニメーションクラス ".${name}" が @media (prefers-reduced-motion: reduce) 内で停止されていません`,
      );
    }
  }
  violations.push(...perFileViolations.flat());
  return violations;
}

await runLintCli(WEB_DIR, lint);
