import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { CARD_MEDIA_DIR, CARDS_DIR } from './paths.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'apply_media.mjs');

function run(args, { cwd } = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

// 書き込み先のカード JSON の中身と画像のファイル名
function snapshotOutputs() {
  return {
    cards: readdirSync(CARDS_DIR).map((f) => [
      f,
      readFileSync(path.join(CARDS_DIR, f), 'utf8'),
    ]),
    media: readdirSync(CARD_MEDIA_DIR),
  };
}

function assertRejected(res, pattern) {
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, new RegExp(`^Error: .*${pattern}`));
  assert.match(res.stderr, /Usage: /);
  assert.equal(res.stdout, '');
}

describe('apply_media.mjs の引数', () => {
  let src;
  let before;
  beforeEach(() => {
    // 引数の検査をすり抜けても書き込まないよう、どのカード ID にも当たらない画像だけを置く
    src = mkdtempSync(path.join(tmpdir(), 'apply-media-'));
    writeFileSync(path.join(src, 'no-such-card-000.png'), '');
    before = snapshotOutputs();
  });
  afterEach(() => {
    rmSync(src, { recursive: true, force: true });
    assert.deepEqual(snapshotOutputs(), before);
  });

  for (const flag of ['--help', '-h']) {
    it(`${flag} は受け付けるすべての引数を載せた使い方を出して 0 で終わる`, () => {
      const res = run([src, flag]);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /^Usage: /);
      assert.match(res.stdout, /<source-dir>/);
      // Usage 行ではなく、説明の付いた Options の行に載っていること
      for (const option of ['--status', '--dry-run', '-h, --help']) {
        assert.match(res.stdout, new RegExp(`^ {2}${option} +\\S`, 'm'));
      }
    });
  }

  it('不明な引数（--dry-run の打ち間違い）はエラーと使い方を出して 1 で終わる', () => {
    assertRejected(run([src, '--dryrun']), '--dryrun');
  });

  it('空のソースディレクトリ（空の変数を渡した "$SRC"）はエラーと使い方を出して 1 で終わる', () => {
    // 検査をすり抜けてカレントディレクトリとして扱われても書き込まないよう、src で実行する
    assertRejected(run(['', '--dry-run'], { cwd: src }), 'empty');
  });

  it('2 つ目の位置引数はエラーと使い方を出して 1 で終わる', () => {
    assertRejected(run([src, 'extra']), 'extra');
  });
});
