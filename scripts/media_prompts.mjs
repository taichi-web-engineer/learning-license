// data/media_prompts/*.json をまとめて読み込む
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_PROMPTS_DIR } from './paths.mjs';

const STYLES_FILE = '_styles.json';

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function readPromptFile(full) {
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  if (!isRecord(data)) {
    throw new Error(`Invalid media prompts JSON (expected object): ${full}`);
  }
  return data;
}

/** dir 直下の *.json のファイル名を名前順に返す */
function listPromptFiles(dir) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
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

/**
 * dir 配下の *.json をファイル名順に読み込み、1 つの { [cardId]: entry } に統合して返す。
 * _styles.json があれば共通スタイル定義として読み込み、各カードの style を展開する（カード一覧には含めない）。
 * 別ファイル間で同じ cardId が重複していれば例外を投げる。
 * allowMissing が true のときは dir が存在しない場合に空オブジェクトを返す。
 */
export function loadMediaPrompts({
  dir = MEDIA_PROMPTS_DIR,
  allowMissing = false,
} = {}) {
  let files;
  try {
    files = listPromptFiles(dir);
  } catch (err) {
    if (allowMissing && err?.code === 'ENOENT') return {};
    throw err;
  }

  const styles = files.includes(STYLES_FILE)
    ? loadStylesFile(path.join(dir, STYLES_FILE))
    : null;
  const deckFiles = files.filter((f) => f !== STYLES_FILE);

  const merged = {};
  const seenIn = new Map();

  for (const file of deckFiles) {
    const data = readPromptFile(path.join(dir, file));
    for (const [cardId, entry] of Object.entries(data)) {
      const prevFile = seenIn.get(cardId);
      if (prevFile !== undefined) {
        throw new Error(
          `Duplicate cardId "${cardId}" in media prompts: ${prevFile} and ${file}`,
        );
      }
      seenIn.set(cardId, file);
      merged[cardId] = resolvePromptEntry(entry, { cardId, file, styles });
    }
  }

  return merged;
}

/** _styles.json を調べて不備を errors に積み、定義済みスタイル名の Set（ファイル自体が読めないときは null）を返す */
function validateStylesFile(dir, errors) {
  const label = `media_prompts/${STYLES_FILE}`;
  let data;
  try {
    data = readPromptFile(path.join(dir, STYLES_FILE));
  } catch (err) {
    errors.push(`${label}: ${err.message}`);
    return null;
  }
  const definedStyles = new Set();
  for (const [name, value] of Object.entries(data)) {
    if (!isNonEmptyString(value)) {
      errors.push(`${label}: style "${name}" must be a non-empty string`);
    }
    definedStyles.add(name);
  }
  return definedStyles;
}

/** カードエントリ 1 件の prompt と任意 style を調べて不備を errors に積む */
function validatePromptEntry(cardId, entry, { label, definedStyles, errors }) {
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
  }
}

/** プロンプトファイル 1 つを調べて不備を errors に積み、そのファイルのプロンプトの数を返す */
function validatePromptFile(
  file,
  { dir, cardIdsByFile, seenIn, definedStyles, errors },
) {
  const label = `media_prompts/${file}`;
  let data;
  try {
    data = readPromptFile(path.join(dir, file));
  } catch (err) {
    errors.push(`${label}: ${err.message}`);
    return 0;
  }
  const deckCardIds = cardIdsByFile.get(file);
  if (!deckCardIds) {
    errors.push(`${label}: no matching deck file data/cards/${file}`);
  }
  for (const [cardId, entry] of Object.entries(data)) {
    const prevFile = seenIn.get(cardId);
    if (prevFile !== undefined) {
      errors.push(
        `${label}: duplicate cardId "${cardId}" (also in media_prompts/${prevFile})`,
      );
    }
    seenIn.set(cardId, file);
    if (deckCardIds && !deckCardIds.has(cardId)) {
      errors.push(
        `${label}: cardId "${cardId}" is not a card of data/cards/${file}`,
      );
    }
    validatePromptEntry(cardId, entry, { label, definedStyles, errors });
  }
  return Object.keys(data).length;
}

/**
 * dir 配下の *.json を data/cards/ と突き合わせ、不備の説明の配列とプロンプトの総数を返す（不備を見つけても最後まで調べる）。
 * _styles.json は共通スタイル定義として専用検査し、promptCount には含めない。
 * cardIdsByFile は data/cards/ のファイル名からそのデッキのカード ID の Set への Map。
 * プロンプトは、同じファイル名のデッキにあるカードのものだけを正しいとする。プロンプトのないカードやデッキは不備にしない。
 */
export function validateMediaPrompts({
  dir = MEDIA_PROMPTS_DIR,
  cardIdsByFile,
}) {
  let files;
  try {
    files = listPromptFiles(dir);
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    return {
      errors: [`media prompts directory not found: ${dir}`],
      promptCount: 0,
    };
  }

  const errors = [];
  const definedStyles = files.includes(STYLES_FILE)
    ? validateStylesFile(dir, errors)
    : null;
  const deckFiles = files.filter((f) => f !== STYLES_FILE);

  const seenIn = new Map();
  let promptCount = 0;
  for (const file of deckFiles) {
    promptCount += validatePromptFile(file, {
      dir,
      cardIdsByFile,
      seenIn,
      definedStyles,
      errors,
    });
  }

  return { errors, promptCount };
}
