// data/media_prompts/（<deck>.json・<deck>/<cardId>.json）をまとめて読み込む
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_PROMPTS_DIR, ROOT } from './paths.mjs';

const STYLES_FILE = '_styles.json';
const RETROSPECTIVE_CONFIG_PATH = path.join(
  ROOT,
  '.agents',
  'retrospective.json',
);

function loadMaxPromptFileChars() {
  const config = JSON.parse(fs.readFileSync(RETROSPECTIVE_CONFIG_PATH, 'utf8'));
  const limit = config?.detectors?.['large-output']?.chars;
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error(
      `Invalid detectors.large-output.chars in ${RETROSPECTIVE_CONFIG_PATH}: expected positive integer`,
    );
  }
  return limit;
}

export const MAX_PROMPT_FILE_CHARS = loadMaxPromptFileChars();

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function compareByName(a, b) {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

function listDirEntries(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort(compareByName);
}

/** エントリを 'dir' / 'file' / 'other' に分類する（シンボリックリンクはリンク先を辿る） */
function classifyEntry(dir, entry) {
  if (entry.isDirectory()) return 'dir';
  if (entry.isFile()) return 'file';
  if (entry.isSymbolicLink()) {
    try {
      const stat = fs.statSync(path.join(dir, entry.name));
      if (stat.isDirectory()) return 'dir';
      if (stat.isFile()) return 'file';
    } catch {
      // リンク切れは .json ならファイル読み込み、それ以外はディレクトリ走査で ENOENT として検出する
      return entry.name.endsWith('.json') ? 'file' : 'dir';
    }
  }
  return 'other';
}

/** dir 直下を _styles.json・デッキファイル（*.json）・デッキディレクトリに仕分けて名前順で返す */
function scanPromptDir(dir) {
  let hasStyles = false;
  const deckFiles = [];
  const deckDirs = [];
  for (const entry of listDirEntries(dir)) {
    const kind = classifyEntry(dir, entry);
    if (kind === 'dir') {
      deckDirs.push(entry.name);
    } else if (kind === 'file' && entry.name.endsWith('.json')) {
      if (entry.name === STYLES_FILE) hasStyles = true;
      else deckFiles.push(entry.name);
    }
  }
  return { hasStyles, deckFiles, deckDirs };
}

/** <deck>/ 配下のエントリから cardId を取り出す。<cardId>.json の通常ファイルでなければ null */
function extractCardId(dir, entry) {
  if (classifyEntry(dir, entry) !== 'file' || !entry.name.endsWith('.json')) {
    return null;
  }
  const cardId = entry.name.slice(0, -'.json'.length);
  return isNonEmptyString(cardId) && cardId === cardId.trim() ? cardId : null;
}

function parsePromptJson(raw, full) {
  const data = JSON.parse(raw);
  if (!isRecord(data)) {
    throw new Error(`Invalid media prompts JSON (expected object): ${full}`);
  }
  return data;
}

function readPromptFile(full) {
  return parsePromptJson(fs.readFileSync(full, 'utf8'), full);
}

/** ファイルを読み、文字数上限と JSON オブジェクト形式を検証してパース結果（失敗時は null）を返す */
function readValidatedPromptFile(full, label, errors) {
  let raw;
  try {
    raw = fs.readFileSync(full, 'utf8');
  } catch (err) {
    errors.push(`${label}: ${err.message}`);
    return null;
  }
  const charCount = [...raw].length;
  if (charCount > MAX_PROMPT_FILE_CHARS) {
    errors.push(
      `${label}: exceeds ${MAX_PROMPT_FILE_CHARS} characters (${charCount} chars)`,
    );
  }
  try {
    return parsePromptJson(raw, full);
  } catch (err) {
    errors.push(`${label}: ${err.message}`);
    return null;
  }
}

/** _styles.json を読み込んで { styleName => prefix } の Map を返す */
function loadStylesFile(full) {
  const data = readPromptFile(full);
  const styles = new Map();
  for (const [name, value] of Object.entries(data)) {
    if (!isNonEmptyString(value)) {
      throw new Error(
        `Invalid media prompt style "${name}" in ${full}: must be a non-empty string`,
      );
    }
    styles.set(name, value);
  }
  return styles;
}

/** style 指定があるエントリの prompt をスタイル前置き付きに展開して返す（style 以外のフィールドは保持する） */
function resolvePromptEntry(entry, { cardId, file, styles }) {
  if (!isRecord(entry) || !Object.hasOwn(entry, 'style')) {
    return entry;
  }
  const { style, ...rest } = entry;
  if (!isNonEmptyString(style)) {
    throw new Error(
      `Invalid style for "${cardId}" in ${file}: must be a non-empty string`,
    );
  }
  const stylePrefix = styles?.get(style);
  if (stylePrefix === undefined) {
    throw new Error(`Unknown style "${style}" for "${cardId}" in ${file}`);
  }
  if (!isNonEmptyString(entry.prompt)) {
    throw new Error(
      `Invalid prompt for "${cardId}" in ${file}: must be a non-empty string`,
    );
  }
  return {
    ...rest,
    prompt: `${stylePrefix} ${entry.prompt}`,
  };
}

function addMergedPrompt(merged, seenIn, { cardId, entry, file, styles }) {
  const prevFile = seenIn.get(cardId);
  if (prevFile !== undefined) {
    throw new Error(
      `Duplicate cardId "${cardId}" in media prompts: ${prevFile} and ${file}`,
    );
  }
  seenIn.set(cardId, file);
  merged[cardId] = resolvePromptEntry(entry, { cardId, file, styles });
}

function loadDeckDir(deckDir, { dir, styles, merged, seenIn }) {
  const deckPath = path.join(dir, deckDir);
  for (const entry of listDirEntries(deckPath)) {
    const cardId = extractCardId(deckPath, entry);
    const relPath = `${deckDir}/${entry.name}`;
    if (cardId === null) {
      throw new Error(
        `Invalid entry "${relPath}" in media prompts: expected <cardId>.json file`,
      );
    }
    const data = readPromptFile(path.join(deckPath, entry.name));
    addMergedPrompt(merged, seenIn, {
      cardId,
      entry: data,
      file: relPath,
      styles,
    });
  }
}

function buildOrderedDeckSources({ deckFiles, deckDirs }) {
  return [
    ...deckFiles.map((name) => ({ kind: 'file', name })),
    ...deckDirs.map((name) => ({ kind: 'dir', name })),
  ].sort(compareByName);
}

/**
 * dir 配下の <deck>.json と <deck>/<cardId>.json を名前順に読み込み、1 つの { [cardId]: entry } に統合して返す。
 * _styles.json があれば共通スタイル定義として読み込み、各カードの style を展開する（カード一覧には含めない）。
 * 同一デッキのファイル・ディレクトリ併用、ディレクトリ内の不正なエントリ、cardId 重複は例外を投げる。
 * allowMissing が true のときは dir が存在しない場合に空オブジェクトを返す。
 */
export function loadMediaPrompts({
  dir = MEDIA_PROMPTS_DIR,
  allowMissing = false,
} = {}) {
  let scanned;
  try {
    scanned = scanPromptDir(dir);
  } catch (err) {
    if (allowMissing && err?.code === 'ENOENT') return {};
    throw err;
  }

  const deckFileSet = new Set(scanned.deckFiles);
  for (const deckDir of scanned.deckDirs) {
    const deckFile = `${deckDir}.json`;
    if (deckFileSet.has(deckFile)) {
      throw new Error(
        `Duplicate deck "${deckDir}" in media prompts: both ${deckFile} and ${deckDir}/ exist`,
      );
    }
  }

  const styles = scanned.hasStyles
    ? loadStylesFile(path.join(dir, STYLES_FILE))
    : null;
  const merged = {};
  const seenIn = new Map();

  for (const source of buildOrderedDeckSources(scanned)) {
    if (source.kind === 'file') {
      const data = readPromptFile(path.join(dir, source.name));
      for (const [cardId, entry] of Object.entries(data)) {
        addMergedPrompt(merged, seenIn, {
          cardId,
          entry,
          file: source.name,
          styles,
        });
      }
    } else {
      loadDeckDir(source.name, { dir, styles, merged, seenIn });
    }
  }

  return merged;
}

/** _styles.json を調べて不備を errors に積み、定義済みスタイル名 → 定義が正しいかどうかの Map（ファイル自体が読めないときは null）を返す */
function validateStylesFile(dir, errors) {
  const label = `media_prompts/${STYLES_FILE}`;
  const data = readValidatedPromptFile(
    path.join(dir, STYLES_FILE),
    label,
    errors,
  );
  if (!data) return null;
  const definedStyles = new Map();
  for (const [name, value] of Object.entries(data)) {
    const valid = isNonEmptyString(value);
    if (!valid) {
      errors.push(`${label}: style "${name}" must be a non-empty string`);
    }
    definedStyles.set(name, valid);
  }
  return definedStyles;
}

/** 定義が正しいのにどのカードエントリからも参照されていないスタイルを errors に積む（定義が不正なスタイルは定義の不備だけを報告する） */
function reportUnusedStyles(definedStyles, usedStyles, errors) {
  for (const [name, valid] of definedStyles ?? []) {
    if (valid && !usedStyles.has(name)) {
      errors.push(`media_prompts/${STYLES_FILE}: unused style "${name}"`);
    }
  }
}

/** カードエントリ 1 件の prompt と任意 style を調べて不備を errors に積み、参照した定義済みスタイル名を usedStyles に記録する */
function validatePromptEntry(
  cardId,
  entry,
  { label, definedStyles, usedStyles, errors },
) {
  if (!isNonEmptyString(entry?.prompt)) {
    errors.push(`${label}: "${cardId}" prompt must be a non-empty string`);
  }
  if (!isRecord(entry) || !Object.hasOwn(entry, 'style')) return;
  if (!isNonEmptyString(entry.style)) {
    errors.push(`${label}: "${cardId}" style must be a non-empty string`);
  } else if (!definedStyles?.has(entry.style)) {
    errors.push(
      `${label}: "${cardId}" references unknown style "${entry.style}"`,
    );
  } else {
    usedStyles.add(entry.style);
  }
}

/** カード 1 件分の重複・デッキ所属・エントリ形式を調べて不備を errors に積む */
function validateCardPrompt(
  cardId,
  entry,
  { relPath, deckFile, deckCardIds, seenIn, definedStyles, usedStyles, errors },
) {
  const label = `media_prompts/${relPath}`;
  const prevFile = seenIn.get(cardId);
  if (prevFile !== undefined) {
    errors.push(
      `${label}: duplicate cardId "${cardId}" (also in media_prompts/${prevFile})`,
    );
  }
  seenIn.set(cardId, relPath);
  if (deckCardIds && !deckCardIds.has(cardId)) {
    errors.push(
      `${label}: cardId "${cardId}" is not a card of data/cards/${deckFile}`,
    );
  }
  validatePromptEntry(cardId, entry, {
    label,
    definedStyles,
    usedStyles,
    errors,
  });
}

/** プロンプトファイル 1 つを調べて不備を errors に積み、そのファイルのプロンプトの数を返す */
function validatePromptFile(
  file,
  { dir, cardIdsByFile, seenIn, definedStyles, usedStyles, errors },
) {
  const label = `media_prompts/${file}`;
  const data = readValidatedPromptFile(path.join(dir, file), label, errors);
  if (!data) return 0;

  const deckCardIds = cardIdsByFile.get(file);
  if (!deckCardIds) {
    errors.push(`${label}: no matching deck file data/cards/${file}`);
  }
  for (const [cardId, entry] of Object.entries(data)) {
    validateCardPrompt(cardId, entry, {
      relPath: file,
      deckFile: file,
      deckCardIds,
      seenIn,
      definedStyles,
      usedStyles,
      errors,
    });
  }
  return Object.keys(data).length;
}

/** カード単位分割ディレクトリ <deck>/ を調べて不備を errors に積み、プロンプトの数を返す */
function validatePromptDeckDir(
  deckDir,
  {
    dir,
    deckFileSet,
    cardIdsByFile,
    seenIn,
    definedStyles,
    usedStyles,
    errors,
  },
) {
  const deckFile = `${deckDir}.json`;
  const dirLabel = `media_prompts/${deckDir}/`;
  if (deckFileSet.has(deckFile)) {
    errors.push(
      `${dirLabel}: conflicts with media_prompts/${deckFile} (use either file or directory, not both)`,
    );
  }
  const deckCardIds = cardIdsByFile.get(deckFile);
  if (!deckCardIds) {
    errors.push(`${dirLabel}: no matching deck file data/cards/${deckFile}`);
  }

  const deckPath = path.join(dir, deckDir);
  let entries;
  try {
    entries = listDirEntries(deckPath);
  } catch (err) {
    errors.push(`${dirLabel}: ${err.message}`);
    return 0;
  }
  if (entries.length === 0) {
    errors.push(`${dirLabel}: directory is empty`);
    return 0;
  }

  let count = 0;
  for (const entry of entries) {
    const relPath = `${deckDir}/${entry.name}`;
    const label = `media_prompts/${relPath}`;
    const cardId = extractCardId(deckPath, entry);
    if (cardId === null) {
      errors.push(`${label}: unexpected entry (expected <cardId>.json file)`);
      continue;
    }
    const data = readValidatedPromptFile(
      path.join(deckPath, entry.name),
      label,
      errors,
    );
    if (!data) continue;
    validateCardPrompt(cardId, data, {
      relPath,
      deckFile,
      deckCardIds,
      seenIn,
      definedStyles,
      usedStyles,
      errors,
    });
    count++;
  }
  return count;
}

/**
 * dir 配下の <deck>.json と <deck>/<cardId>.json を data/cards/ と突き合わせ、
 * 文字数上限（MAX_PROMPT_FILE_CHARS）を含めた不備の説明の配列とプロンプトの総数を返す（不備を見つけても最後まで調べる）。
 * _styles.json は共通スタイル定義として専用検査し、promptCount には含めない。どのプロンプトからも style で参照されないスタイルは不備とする。
 * cardIdsByFile は data/cards/ のファイル名からそのデッキのカード ID の Set への Map。
 * プロンプトは、同じデッキ名のカードのものだけを正しいとする。プロンプトのないカードやデッキは不備にしない。
 */
export function validateMediaPrompts({
  dir = MEDIA_PROMPTS_DIR,
  cardIdsByFile,
}) {
  let scanned;
  try {
    scanned = scanPromptDir(dir);
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    return {
      errors: [`media prompts directory not found: ${dir}`],
      promptCount: 0,
    };
  }

  const errors = [];
  const definedStyles = scanned.hasStyles
    ? validateStylesFile(dir, errors)
    : null;
  const deckFileSet = new Set(scanned.deckFiles);

  const seenIn = new Map();
  const usedStyles = new Set();
  let promptCount = 0;
  for (const source of buildOrderedDeckSources(scanned)) {
    if (source.kind === 'file') {
      promptCount += validatePromptFile(source.name, {
        dir,
        cardIdsByFile,
        seenIn,
        definedStyles,
        usedStyles,
        errors,
      });
    } else {
      promptCount += validatePromptDeckDir(source.name, {
        dir,
        deckFileSet,
        cardIdsByFile,
        seenIn,
        definedStyles,
        usedStyles,
        errors,
      });
    }
  }
  reportUnusedStyles(definedStyles, usedStyles, errors);

  return { errors, promptCount };
}
