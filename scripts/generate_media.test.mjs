import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, 'generate_media.mjs');

// 生成に進んでしまっても API を呼ばないよう、プロンプトのないカード ID だけを指定する
const NO_SUCH_CARD = 'no-such-card-000';

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    // .env.local の有無で結果が変わらないよう、キーは常にダミーを渡す
    env: { ...process.env, GEMINI_API_KEY: 'dummy' },
    encoding: 'utf8',
  });
}

describe('generate_media.mjs の引数', () => {
  let tmp;
  let out;
  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'generate-media-'));
    out = path.join(tmp, 'out');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  for (const flag of ['--help', '-h']) {
    it(`${flag} は使い方を出して 0 で終わり、出力先を作らない`, () => {
      const res = run([flag, '--ids', NO_SUCH_CARD, '--out', out]);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /^Usage: /);
      assert.equal(existsSync(out), false);
    });
  }

  it('不明な引数はエラーと使い方を出して 1 で終わり、出力先を作らない', () => {
    const res = run(['--foo', '--ids', NO_SUCH_CARD, '--out', out]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*--foo/);
    assert.match(res.stderr, /Usage: /);
    assert.equal(existsSync(out), false);
  });

  it('値が空の引数はエラーで 1 で終わり、出力先を作らない', () => {
    const res = run(['--ref', '', '--ids', NO_SUCH_CARD, '--out', out]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*--ref/);
    assert.equal(existsSync(out), false);
  });
});
