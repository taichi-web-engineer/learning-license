import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { cardFileOf, readDecks, saveCards, scanDecks } from './decks.mjs';
import { MAX_FILE_CHARS } from './file_char_limit.mjs';

describe('decks.mjs', () => {
  let dir;

  /** dir からのパス → 中身（文字列はそのまま、ほかは JSON にする）を書く */
  function writeFiles(files) {
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(
        full,
        typeof content === 'string' ? content : JSON.stringify(content),
      );
    }
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), 'decks-test-'));
  });

  afterEach(() => {
    mock.restoreAll();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('ディレクトリの列挙が名前順でなくても、デッキをファイル名順に返す', () => {
    fs.writeFileSync(path.join(dir, 'b.json'), '{"cards":[{"id":"b-001"}]}');
    fs.writeFileSync(path.join(dir, 'a.json'), '{"cards":[{"id":"a-001"}]}');
    // ファイルシステムが名前順に返さない場合を再現する
    mock.method(fs, 'readdirSync', () => ['b.json', 'a.json']);

    assert.deepEqual(readDecks(dir), [
      {
        name: 'a',
        file: 'a.json',
        split: false,
        data: { cards: [{ id: 'a-001' }] },
      },
      {
        name: 'b',
        file: 'b.json',
        split: false,
        data: { cards: [{ id: 'b-001' }] },
      },
    ]);
  });

  it('分割配置のデッキは _deck.json のメタ情報とファイル名順のカードを 1 デッキにまとめ、1 ファイルのデッキと合わせてデッキ名順に返す', () => {
    writeFiles({
      'b/x-002.json': { id: 'x-002' },
      'b/_deck.json': { deckId: 'b', deckTitle: 'B' },
      'b/x-001.json': { id: 'x-001' },
      'b/.DS_Store': 'finder',
      'c.json': { deckId: 'c', cards: [{ id: 'c-001' }] },
      'a.json': { deckId: 'a', cards: [] },
    });

    const decks = readDecks(dir);

    assert.deepEqual(
      decks.map((deck) => [deck.name, deck.file, deck.split]),
      [
        ['a', 'a.json', false],
        ['b', 'b/_deck.json', true],
        ['c', 'c.json', false],
      ],
    );
    assert.deepEqual(decks[1].data, {
      deckId: 'b',
      deckTitle: 'B',
      cards: [{ id: 'x-001' }, { id: 'x-002' }],
    });
    assert.equal(cardFileOf(decks[1], 'x-002'), 'b/x-002.json');
    assert.equal(cardFileOf(decks[2], 'c-001'), 'c.json');
  });

  it('scanDecks は配置の不備（併用・_deck.json なし・カードなし・_deck.json の cards・不正なエントリ・id の不一致）をすべて挙げ、readDecks は例外で止める', () => {
    writeFiles({
      'both.json': { deckId: 'both', cards: [] },
      'both/_deck.json': { deckId: 'both' },
      'both/x-001.json': { id: 'x-001' },
      'empty/_deck.json': { deckId: 'empty' },
      'leftover/_deck.json': { deckId: 'leftover', cards: [{ id: 'l-002' }] },
      'leftover/l-001.json': { id: 'l-001' },
      'nometa/y-001.json': { id: 'y-001' },
      'odd/_deck.json': { deckId: 'odd' },
      'odd/z-001.json': { id: 'z-999' },
      'odd/note.txt': 'memo',
      'odd/sub/z-002.json': { id: 'z-002' },
    });

    const { decks, errors } = scanDecks(dir);

    assert.deepEqual(errors, [
      'both/: conflicts with both.json (use either file or directory, not both)',
      'empty/: no card files',
      'leftover/_deck.json: must not have cards (put each card in <cardId>.json)',
      'nometa/: missing _deck.json',
      'odd/note.txt: unexpected entry (expected _deck.json or <cardId>.json file)',
      'odd/sub: unexpected entry (expected _deck.json or <cardId>.json file)',
      'odd/z-001.json: card id "z-999" does not match the file name',
    ]);
    assert.deepEqual(
      decks.map((deck) => deck.file),
      [
        'both.json',
        'empty/_deck.json',
        'leftover/_deck.json',
        'odd/_deck.json',
      ],
    );
    assert.throws(() => readDecks(dir), /nometa\/: missing _deck\.json/);
  });

  it('scanDecks は checkChars を渡したときだけ、上限を超えたファイル（デッキ・_deck.json・カード）を挙げる', () => {
    // JSON の外側の空白で、ちょうど上限と上限 + 1 文字にする
    const sized = (value, chars) => JSON.stringify(value).padEnd(chars, ' ');
    const over = MAX_FILE_CHARS + 1;
    writeFiles({
      'big.json': sized({ deckId: 'big', cards: [] }, over),
      'fit.json': sized({ deckId: 'fit', cards: [] }, MAX_FILE_CHARS),
      'split/_deck.json': sized({ deckId: 'split' }, over),
      'split/s-001.json': sized({ id: 's-001' }, over),
      'split/s-002.json': sized({ id: 's-002' }, MAX_FILE_CHARS),
    });

    assert.deepEqual(scanDecks(dir, { checkChars: true }).errors, [
      `big.json: exceeds ${MAX_FILE_CHARS} characters (${over} chars)`,
      `split/_deck.json: exceeds ${MAX_FILE_CHARS} characters (${over} chars)`,
      `split/s-001.json: exceeds ${MAX_FILE_CHARS} characters (${over} chars)`,
    ]);
    assert.deepEqual(scanDecks(dir).errors, []);
    assert.equal(readDecks(dir).length, 3);
  });

  it('saveCards は、分割配置では指定したカードのファイルだけを、1 ファイルの配置ではデッキ全体を書き戻す', () => {
    writeFiles({
      'split/_deck.json': { deckId: 'split' },
      'split/s-001.json': { id: 's-001' },
      'split/s-002.json': { id: 's-002' },
      'single.json': { deckId: 'single', cards: [{ id: 'c-001' }] },
    });
    const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
    const [single, split] = readDecks(dir);
    for (const deck of [single, split]) {
      for (const card of deck.data.cards) card.note = 'new';
    }

    saveCards(dir, split, new Set(['s-002']));
    saveCards(dir, single, new Set(['c-001']));
    saveCards(dir, single, new Set());

    assert.equal(read('split/_deck.json'), '{"deckId":"split"}');
    assert.equal(read('split/s-001.json'), '{"id":"s-001"}');
    assert.equal(
      read('split/s-002.json'),
      '{\n  "id": "s-002",\n  "note": "new"\n}\n',
    );
    assert.deepEqual(JSON.parse(read('single.json')), {
      deckId: 'single',
      cards: [{ id: 'c-001', note: 'new' }],
    });
    assert.deepEqual(fs.readdirSync(path.join(dir, 'split')).sort(), [
      '_deck.json',
      's-001.json',
      's-002.json',
    ]);
  });
});
