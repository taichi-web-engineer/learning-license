// data/cards のデッキ JSON の読み込み。デッキの置き方（拡張子・並び順）はここだけが知る。
// scripts/ の CLI と E2E（web/e2e）が同じデッキを同じ順で読むよう、ここから読む
import fs from 'node:fs';
import path from 'node:path';

/**
 * @typedef {{ id: string, question: string, svg?: string, answerMedia?: { animation?: string } }} DeckCard
 * @typedef {{ cards?: DeckCard[] } & Record<string, unknown>} DeckData
 */

/**
 * デッキをファイル名順に読む。cardsDir がなければ fs の例外（ENOENT）をそのまま投げる
 * @param {string} cardsDir
 * @returns {{ file: string, data: DeckData }[]}
 */
export function readDecks(cardsDir) {
  return fs
    .readdirSync(cardsDir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => ({
      file,
      data: JSON.parse(fs.readFileSync(path.join(cardsDir, file), 'utf8')),
    }));
}
