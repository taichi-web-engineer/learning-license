import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { readDecks } from './decks.mjs';

describe('readDecks', () => {
  let dir;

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
      { file: 'a.json', data: { cards: [{ id: 'a-001' }] } },
      { file: 'b.json', data: { cards: [{ id: 'b-001' }] } },
    ]);
  });
});
