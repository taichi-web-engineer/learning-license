// data/cards のデッキ JSON の読み書き。デッキの置き方（拡張子・並び順・分割配置）はここだけが知る。
// scripts/ の CLI と E2E（web/e2e）が同じデッキを同じ順で読むよう、ここから読む。
// PWA はビルド時に同じ配置を web/src/lib/decks.ts で取り込む
//
// デッキの置き方は 2 通り（同じデッキで併用しない）:
// - <deck>.json: デッキのメタ情報と cards 配列を 1 ファイルに持つ
// - <deck>/: _deck.json にメタ情報、<cardId>.json にカード 1 枚ずつを持つ（カードの並びはファイル名順）
import fs from 'node:fs';
import path from 'node:path';
import { checkFileChars } from './file_char_limit.mjs';

const DECK_META_FILE = '_deck.json';
const JSON_EXT = '.json';

/**
 * @typedef {{ id: string, question: string, svg?: string, answerMedia?: { animation?: string } }} DeckCard
 * @typedef {{ cards?: DeckCard[] } & Record<string, unknown>} DeckData
 * @typedef {object} Deck
 * @property {string} name デッキ名（<deck>.json・<deck>/ の <deck>）
 * @property {string} file メタ情報を持つファイルの、cardsDir からのパス（<deck>.json または <deck>/_deck.json）
 * @property {boolean} split カード単位に分割した配置（<deck>/）かどうか
 * @property {DeckData} data メタ情報と cards 配列（分割配置でも 1 ファイルの形にまとめる）
 */

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** cardsDir からのパス rel の JSON オブジェクトを読む。読めなければ不備を errors に積んで null を返す */
function readJsonObject(rel, { cardsDir, checkChars, errors }) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(cardsDir, rel), 'utf8');
  } catch (err) {
    errors.push(`${rel}: ${err.message}`);
    return null;
  }
  if (checkChars) checkFileChars(raw, rel, errors);
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    errors.push(`${rel}: ${err.message}`);
    return null;
  }
  if (!isRecord(data)) {
    errors.push(`${rel}: expected JSON object`);
    return null;
  }
  return data;
}

function isRegularFile(full) {
  return fs.statSync(full, { throwIfNoEntry: false })?.isFile() ?? false;
}

/** _deck.json（メタ情報）を読む。読めなければ null を返す */
function readDeckMeta(rel, ctx) {
  const meta = readJsonObject(rel, ctx);
  // カードを移し忘れた cards 配列が、カードのファイルの一覧に黙って置き換わらないようにする
  if (meta && Object.hasOwn(meta, 'cards')) {
    ctx.errors.push(
      `${rel}: must not have cards (put each card in <cardId>.json)`,
    );
  }
  return meta;
}

/** 分割配置のデッキのエントリが <cardId>.json の通常ファイルかどうか */
function isCardFile(entry, full) {
  const cardId = entry.slice(0, -JSON_EXT.length);
  return (
    entry.endsWith(JSON_EXT) &&
    cardId !== '' &&
    cardId.trim() === cardId &&
    isRegularFile(full)
  );
}

/** <cardId>.json を読む。読めなければ null を返す */
function readCardFile(rel, entry, ctx) {
  const card = readJsonObject(rel, ctx);
  if (card && card.id !== entry.slice(0, -JSON_EXT.length)) {
    ctx.errors.push(
      `${rel}: card id ${JSON.stringify(card.id)} does not match the file name`,
    );
  }
  return card;
}

/** 分割配置のデッキ 1 つを読む。メタ情報が読めなければ null を返す */
function scanSplitDeck(name, ctx) {
  const { cardsDir, errors } = ctx;
  // OS が作る隠しファイル（.DS_Store など）は、cardsDir 直下と同じく読み飛ばす
  const entries = fs
    .readdirSync(path.join(cardsDir, name))
    .filter((entry) => !entry.startsWith('.'))
    .sort();
  const cards = [];
  let meta = null;
  let cardFileCount = 0;
  if (!entries.includes(DECK_META_FILE)) {
    errors.push(`${name}/: missing ${DECK_META_FILE}`);
  }
  for (const entry of entries) {
    const rel = `${name}/${entry}`;
    if (entry === DECK_META_FILE) {
      meta = readDeckMeta(rel, ctx);
    } else if (isCardFile(entry, path.join(cardsDir, rel))) {
      cardFileCount++;
      const card = readCardFile(rel, entry, ctx);
      if (card) cards.push(card);
    } else {
      errors.push(
        `${rel}: unexpected entry (expected ${DECK_META_FILE} or <cardId>.json file)`,
      );
    }
  }
  if (cardFileCount === 0) errors.push(`${name}/: no card files`);
  if (!meta) return null;
  return {
    name,
    file: `${name}/${DECK_META_FILE}`,
    split: true,
    data: { ...meta, cards },
  };
}

function scanFileDeck(name, ctx) {
  const file = `${name}${JSON_EXT}`;
  const data = readJsonObject(file, ctx);
  return data ? { name, file, split: false, data } : null;
}

/** cardsDir 直下のデッキの置き場（<deck>.json と <deck>/）をデッキ名順に並べる。同名ならファイルを先にする */
function listDeckSources(cardsDir) {
  const sources = [];
  for (const entry of fs.readdirSync(cardsDir)) {
    if (entry.startsWith('.')) continue;
    const stat = fs.statSync(path.join(cardsDir, entry), {
      throwIfNoEntry: false,
    });
    if (stat?.isDirectory()) {
      sources.push({ name: entry, split: true });
    } else if (entry.endsWith(JSON_EXT)) {
      sources.push({ name: entry.slice(0, -JSON_EXT.length), split: false });
    }
  }
  return sources.sort(
    (a, b) =>
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      Number(a.split) - Number(b.split),
  );
}

/**
 * デッキをデッキ名順に読み、配置と JSON の不備の説明を集める（不備を見つけても最後まで調べる）。
 * 読めなかったデッキは decks に含めない。checkChars が true なら、各ファイルの文字数上限も調べる。
 * cardsDir がなければ fs の例外（ENOENT）をそのまま投げる
 * @param {string} cardsDir
 * @param {{ checkChars?: boolean }} [options]
 * @returns {{ decks: Deck[], errors: string[] }}
 */
export function scanDecks(cardsDir, { checkChars = false } = {}) {
  const errors = [];
  const ctx = { cardsDir, checkChars, errors };
  const decks = [];
  const fileDecks = new Set();
  for (const { name, split } of listDeckSources(cardsDir)) {
    if (!split) {
      fileDecks.add(name);
    } else if (fileDecks.has(name)) {
      errors.push(
        `${name}/: conflicts with ${name}${JSON_EXT} (use either file or directory, not both)`,
      );
      continue;
    }
    const deck = split ? scanSplitDeck(name, ctx) : scanFileDeck(name, ctx);
    if (deck) decks.push(deck);
  }
  return { decks, errors };
}

/**
 * デッキをデッキ名順に読む。配置や JSON に不備があれば、その説明を載せた例外を投げる
 * （文字数上限は調べない。上限は coach_cli.mjs validate が検査する）。
 * cardsDir がなければ fs の例外（ENOENT）をそのまま投げる
 * @param {string} cardsDir
 * @returns {Deck[]}
 */
export function readDecks(cardsDir) {
  const { decks, errors } = scanDecks(cardsDir);
  if (errors.length > 0) {
    throw new Error(`Invalid decks in ${cardsDir}:\n${errors.join('\n')}`);
  }
  return decks;
}

/**
 * カードを保存しているファイルの、cardsDir からのパス
 * @param {Deck} deck
 * @param {string} cardId
 */
export function cardFileOf(deck, cardId) {
  return deck.split ? `${deck.name}/${cardId}${JSON_EXT}` : deck.file;
}

/**
 * deck.data のうち、cardIds のカードを保存しているファイルだけを書き戻す
 * （分割配置ではそのカードのファイル、1 ファイルの配置ではデッキ全体）
 * @param {string} cardsDir
 * @param {Deck} deck
 * @param {Set<string>} cardIds
 */
export function saveCards(cardsDir, deck, cardIds) {
  const cards = (deck.data.cards ?? []).filter((card) => cardIds.has(card.id));
  if (cards.length === 0) return;
  const targets = deck.split
    ? cards.map((card) => [cardFileOf(deck, card.id), card])
    : [[deck.file, deck.data]];
  for (const [rel, value] of targets) {
    fs.writeFileSync(
      path.join(cardsDir, rel),
      `${JSON.stringify(value, null, 2)}\n`,
      'utf8',
    );
  }
}
