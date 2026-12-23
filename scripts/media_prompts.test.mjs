import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { loadMediaPrompts } from './media_prompts.mjs';

describe('loadMediaPrompts', () => {
  let tmp;
  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'media-prompts-'));
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  const writeFile = (name, content) =>
    writeFileSync(path.join(tmp, name), content, 'utf8');

  it('配下の複数 JSON を統合し、空 JSON と非 JSON ファイルも安全に扱う', () => {
    writeFile('a.json', JSON.stringify({ 'calc-001': { prompt: 'p1' } }));
    writeFile('b.json', JSON.stringify({ 'sym-001': { prompt: 'p2' } }));
    writeFile('custom.json', '{}');
    writeFile('README.md', '# not json');

    assert.deepEqual(loadMediaPrompts({ dir: tmp }), {
      'calc-001': { prompt: 'p1' },
      'sym-001': { prompt: 'p2' },
    });
  });

  it('別ファイル間で同じ cardId が重複していればエラーを投げる', () => {
    writeFile('a.json', JSON.stringify({ 'sym-001': { prompt: 'first' } }));
    writeFile('b.json', JSON.stringify({ 'sym-001': { prompt: 'second' } }));

    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Duplicate cardId "sym-001".*a\.json.*b\.json/,
    );
  });

  it('トップレベルが配列の JSON ファイルはエラーを投げる', () => {
    writeFile('bad.json', JSON.stringify([{ prompt: 'p' }]));

    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Invalid media prompts JSON/,
    );
  });

  it('ディレクトリが存在しないとき、既定では ENOENT で失敗する', () => {
    const missing = path.join(tmp, 'does-not-exist');

    assert.throws(() => loadMediaPrompts({ dir: missing }), { code: 'ENOENT' });
  });

  it('ディレクトリが存在しないとき、allowMissing: true なら空オブジェクトを返す', () => {
    const missing = path.join(tmp, 'does-not-exist');

    assert.deepEqual(
      loadMediaPrompts({ dir: missing, allowMissing: true }),
      {},
    );
  });

  it('allowMissing でも ENOENT 以外のエラー（通常ファイルを指定）は握りつぶさず投げる', () => {
    const filePath = path.join(tmp, 'not-a-dir');
    writeFile('not-a-dir', '{}');

    assert.throws(
      () => loadMediaPrompts({ dir: filePath, allowMissing: true }),
      { code: 'ENOTDIR' },
    );
  });

  it('引数なしではリポジトリの data/media_prompts/ からプロンプトを読み込む', () => {
    const prompts = loadMediaPrompts();
    assert.ok(Object.keys(prompts).length >= 90);
    assert.equal(typeof prompts['sym-001']?.prompt, 'string');
  });
});
