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

/**
 * dir 配下の *.json をファイル名順に読み込み、1 つの { [cardId]: entry } に統合して返す。
 * 別ファイル間で同じ cardId が重複していれば例外を投げる。
 * allowMissing が true のときは dir が存在しない場合に空オブジェクトを返す。
 */
export function loadMediaPrompts({
  dir = MEDIA_PROMPTS_DIR,
  allowMissing = false,
} = {}) {
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch (err) {
    if (allowMissing && err?.code === 'ENOENT') return {};
    throw err;
  }

  const files = entries.filter((f) => f.endsWith('.json')).sort();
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
