// data/media_prompts/*.json をまとめて読み込む
import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_PROMPTS_DIR } from './paths.mjs';

function readPromptFile(full) {
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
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

/**
 * dir 配下の *.json をファイル名順に読み込み、1 つの { [cardId]: entry } に統合して返す。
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

  const merged = {};
  const seenIn = new Map();

  for (const file of files) {
    const data = readPromptFile(path.join(dir, file));
    for (const [cardId, entry] of Object.entries(data)) {
      const prevFile = seenIn.get(cardId);
      if (prevFile !== undefined) {
        throw new Error(
          `Duplicate cardId "${cardId}" in media prompts: ${prevFile} and ${file}`,
        );
      }
      seenIn.set(cardId, file);
      merged[cardId] = entry;
    }
  }

  return merged;
}

/** プロンプトファイル 1 つを調べて不備を errors に積み、そのファイルのプロンプトの数を返す */
function validatePromptFile(file, { dir, cardIdsByFile, seenIn, errors }) {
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
    if (typeof entry?.prompt !== 'string' || entry.prompt.trim() === '') {
      errors.push(`${label}: "${cardId}" prompt must be a non-empty string`);
    }
  }
  return Object.keys(data).length;
}

/**
 * dir 配下の *.json を data/cards/ と突き合わせ、不備の説明の配列とプロンプトの総数を返す（不備を見つけても最後まで調べる）。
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
  const seenIn = new Map();
  let promptCount = 0;
  for (const file of files) {
    promptCount += validatePromptFile(file, {
      dir,
      cardIdsByFile,
      seenIn,
      errors,
    });
  }

  return { errors, promptCount };
}
