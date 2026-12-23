import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { loadMediaPrompts, validateMediaPrompts } from './media_prompts.mjs';

// テストごとに作り直す一時ディレクトリ（data/media_prompts/ の代わり）
let tmp;
beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), 'media-prompts-'));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const writeFile = (name, content) =>
  writeFileSync(path.join(tmp, name), content, 'utf8');

describe('loadMediaPrompts', () => {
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

  it('_styles.json のスタイルを展開し、style 以外のフィールドを保持しつつ _styles.json 自体はカード一覧に含めない', () => {
    writeFile(
      '_styles.json',
      JSON.stringify({
        'hardware-photo': 'STYLE PREFIX.',
      }),
    );
    writeFile(
      'symbols.json',
      JSON.stringify({
        'sym-001': {
          style: 'hardware-photo',
          prompt: 'Card body.',
          alt: 'alt text',
          caption: 'caption text',
        },
        'sym-002': {
          prompt: 'Plain prompt.',
        },
      }),
    );

    assert.deepEqual(loadMediaPrompts({ dir: tmp }), {
      'sym-001': {
        prompt: 'STYLE PREFIX. Card body.',
        alt: 'alt text',
        caption: 'caption text',
      },
      'sym-002': {
        prompt: 'Plain prompt.',
      },
    });
  });

  it('style が指定されているのに未定義・_styles.json 不在・不正値（空文字/空白/非文字列）のときは例外を投げる', () => {
    writeFile('_styles.json', JSON.stringify({ ok: 'STYLE.' }));
    writeFile(
      'symbols.json',
      JSON.stringify({ 'sym-001': { style: 'missing', prompt: 'body' } }),
    );
    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Unknown style "missing" for "sym-001" in symbols\.json/,
    );

    writeFile(
      'symbols.json',
      JSON.stringify({ 'sym-001': { style: 'toString', prompt: 'body' } }),
    );
    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Unknown style "toString"/,
    );

    for (const badStyle of ['', '   ', 123, null]) {
      writeFile(
        'symbols.json',
        JSON.stringify({ 'sym-001': { style: badStyle, prompt: 'body' } }),
      );
      assert.throws(
        () => loadMediaPrompts({ dir: tmp }),
        /Invalid style for "sym-001" in symbols\.json/,
      );
    }

    rmSync(path.join(tmp, '_styles.json'));
    writeFile(
      'symbols.json',
      JSON.stringify({ 'sym-001': { style: 'ok', prompt: 'body' } }),
    );
    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Unknown style "ok" for "sym-001" in symbols\.json/,
    );
  });

  it('style が有効でも prompt が欠落・空文字・空白・非文字列のときは展開せず例外を投げる', () => {
    writeFile('_styles.json', JSON.stringify({ ok: 'STYLE.' }));
    for (const entry of [
      { style: 'ok' },
      { style: 'ok', prompt: '' },
      { style: 'ok', prompt: '   ' },
      { style: 'ok', prompt: null },
      { style: 'ok', prompt: 42 },
    ]) {
      writeFile('symbols.json', JSON.stringify({ 'sym-001': entry }));
      assert.throws(
        () => loadMediaPrompts({ dir: tmp }),
        /Invalid prompt for "sym-001" in symbols\.json: must be a non-empty string/,
      );
    }
  });

  it('_styles.json の形式が不正（配列・JSON 破損・スタイル値が非空文字列でない）な場合は例外を投げる', () => {
    writeFile('symbols.json', JSON.stringify({ 'sym-001': { prompt: 'p' } }));

    writeFile('_styles.json', JSON.stringify(['not-an-object']));
    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Invalid media prompts JSON/,
    );

    writeFile('_styles.json', '{ broken');
    assert.throws(() => loadMediaPrompts({ dir: tmp }), SyntaxError);

    for (const badValue of ['', '   ', 42, null]) {
      writeFile('_styles.json', JSON.stringify({ bad: badValue }));
      assert.throws(
        () => loadMediaPrompts({ dir: tmp }),
        /Invalid media prompt style "bad".*must be a non-empty string/,
      );
    }
  });
});

describe('validateMediaPrompts', () => {
  const writePrompts = (name, data) => writeFile(name, JSON.stringify(data));
  // data/cards/ の代わり。ファイル名 → そのデッキのカード ID
  const decks = (byFile) =>
    new Map(Object.entries(byFile).map(([file, ids]) => [file, new Set(ids)]));
  const validate = (byFile) =>
    validateMediaPrompts({ dir: tmp, cardIdsByFile: decks(byFile) });

  it('プロンプトのないカード・プロンプトファイルのないデッキ・空の {}・.json 以外のファイルは不備にせず、プロンプトの総数を返す', () => {
    writePrompts('symbols.json', {
      'sym-001': { prompt: 'p1' },
      'sym-002': { prompt: 'p2' },
    });
    writePrompts('calculations.json', {});
    writeFile('README.md', '# not json');

    assert.deepEqual(
      validate({
        'symbols.json': ['sym-001', 'sym-002', 'sym-003'],
        'calculations.json': ['calc-001'],
        'custom.json': [],
      }),
      { errors: [], promptCount: 2 },
    );
  });

  it('ディレクトリが存在しなければ不備として返す', () => {
    const missing = path.join(tmp, 'does-not-exist');

    const { errors } = validateMediaPrompts({
      dir: missing,
      cardIdsByFile: decks({}),
    });

    assert.equal(errors.length, 1);
    assert.match(errors[0], /directory not found.*does-not-exist/);
  });

  it('JSON として読めないファイルとトップレベルが配列のファイルを不備とし、残りのファイルも調べる', () => {
    writeFile('a.json', '{ broken');
    writePrompts('b.json', [{ prompt: 'p' }]);
    writePrompts('c.json', { 'c-001': { prompt: '' } });

    const { errors } = validate({
      'a.json': [],
      'b.json': [],
      'c.json': ['c-001'],
    });

    assert.equal(errors.length, 3);
    assert.match(errors[0], /^media_prompts\/a\.json: /);
    assert.match(errors[1], /^media_prompts\/b\.json: Invalid media prompts/);
    assert.match(errors[2], /^media_prompts\/c\.json: "c-001" prompt/);
  });

  it('同じ名前のデッキファイルが data/cards/ にないプロンプトファイルは不備とする', () => {
    writePrompts('ghost.json', {});

    assert.deepEqual(validate({ 'symbols.json': ['sym-001'] }).errors, [
      'media_prompts/ghost.json: no matching deck file data/cards/ghost.json',
    ]);
  });

  it('どのデッキにもない cardId（削除済みカードの孤立プロンプト）は不備とする', () => {
    writePrompts('symbols.json', {
      'sym-001': { prompt: 'p1' },
      'sym-999': { prompt: 'p2' },
    });

    assert.deepEqual(validate({ 'symbols.json': ['sym-001'] }).errors, [
      'media_prompts/symbols.json: cardId "sym-999" is not a card of data/cards/symbols.json',
    ]);
  });

  it('別デッキのファイルに置かれたプロンプトは、カードが実在しても不備とする', () => {
    writePrompts('symbols.json', { 'calc-001': { prompt: 'p' } });

    assert.deepEqual(
      validate({
        'symbols.json': ['sym-001'],
        'calculations.json': ['calc-001'],
      }).errors,
      [
        'media_prompts/symbols.json: cardId "calc-001" is not a card of data/cards/symbols.json',
      ],
    );
  });

  it('別ファイル間で同じ cardId が重複していれば不備とする', () => {
    writePrompts('a.json', { 'sym-001': { prompt: 'first' } });
    writePrompts('b.json', { 'sym-001': { prompt: 'second' } });

    const { errors } = validate({
      'a.json': ['sym-001'],
      'b.json': ['sym-001'],
    });

    assert.deepEqual(errors, [
      'media_prompts/b.json: duplicate cardId "sym-001" (also in media_prompts/a.json)',
    ]);
  });

  it('prompt が空文字・空白だけ・文字列以外・欠落のエントリは不備とする', () => {
    writePrompts('symbols.json', {
      'sym-001': { prompt: '' },
      'sym-002': { prompt: '  ' },
      'sym-003': { prompt: 42 },
      'sym-004': {},
      'sym-005': null,
      'sym-006': { prompt: 'ok' },
    });

    const { errors } = validate({
      'symbols.json': [
        'sym-001',
        'sym-002',
        'sym-003',
        'sym-004',
        'sym-005',
        'sym-006',
      ],
    });

    assert.deepEqual(
      errors,
      ['sym-001', 'sym-002', 'sym-003', 'sym-004', 'sym-005'].map(
        (id) =>
          `media_prompts/symbols.json: "${id}" prompt must be a non-empty string`,
      ),
    );
  });

  it('_styles.json をスタイル定義として許容し promptCount に含めず、style 指定あり・なし双方を通す', () => {
    writePrompts('_styles.json', {
      'hardware-photo': 'STYLE PREFIX.',
      unused: 'UNUSED STYLE.',
    });
    writePrompts('symbols.json', {
      'sym-001': { style: 'hardware-photo', prompt: 'p1' },
      'sym-002': { prompt: 'p2' },
    });

    assert.deepEqual(validate({ 'symbols.json': ['sym-001', 'sym-002'] }), {
      errors: [],
      promptCount: 2,
    });
  });

  it('_styles.json 以外のアンダースコア始まりファイルも孤立ファイルとして不備にする', () => {
    writePrompts('_styles.json', { ok: 'STYLE.' });
    writePrompts('_other.json', {});

    assert.deepEqual(validate({ 'symbols.json': ['sym-001'] }).errors, [
      'media_prompts/_other.json: no matching deck file data/cards/_other.json',
    ]);
  });

  it('_styles.json が不正（非オブジェクト・破損・スタイル値が非空文字列でない）でも不備として報告し、他デッキも検査する', () => {
    writeFile('_styles.json', '{ broken');
    writePrompts('symbols.json', { 'sym-001': { prompt: '' } });
    const broken = validate({ 'symbols.json': ['sym-001'] });
    assert.equal(broken.errors.length, 2);
    assert.match(broken.errors[0], /^media_prompts\/_styles\.json: /);
    assert.match(broken.errors[1], /^media_prompts\/symbols\.json: "sym-001"/);

    writePrompts('_styles.json', ['not-an-object']);
    const arrayRes = validate({ 'symbols.json': ['sym-001'] });
    assert.match(
      arrayRes.errors[0],
      /^media_prompts\/_styles\.json: Invalid media prompts JSON/,
    );

    writePrompts('_styles.json', {
      ok: 'VALID.',
      empty: '',
      blank: '   ',
      num: 42,
      nil: null,
    });
    writePrompts('symbols.json', {
      'sym-001': { style: 'ok', prompt: 'p1' },
    });
    assert.deepEqual(validate({ 'symbols.json': ['sym-001'] }), {
      errors: [
        'media_prompts/_styles.json: style "empty" must be a non-empty string',
        'media_prompts/_styles.json: style "blank" must be a non-empty string',
        'media_prompts/_styles.json: style "num" must be a non-empty string',
        'media_prompts/_styles.json: style "nil" must be a non-empty string',
      ],
      promptCount: 1,
    });
  });

  it('カードエントリの style が空文字・空白・非文字列・未定義キー・_styles.json 不在のときは不備とする', () => {
    writePrompts('_styles.json', { ok: 'STYLE.' });
    writePrompts('symbols.json', {
      'sym-001': { style: '', prompt: 'p' },
      'sym-002': { style: '   ', prompt: 'p' },
      'sym-003': { style: 42, prompt: 'p' },
      'sym-004': { style: null, prompt: 'p' },
      'sym-005': { style: 'unknown', prompt: 'p' },
      'sym-006': { style: 'toString', prompt: 'p' },
      'sym-007': { style: 'ok', prompt: 'p' },
    });

    assert.deepEqual(
      validate({
        'symbols.json': [
          'sym-001',
          'sym-002',
          'sym-003',
          'sym-004',
          'sym-005',
          'sym-006',
          'sym-007',
        ],
      }).errors,
      [
        'media_prompts/symbols.json: "sym-001" style must be a non-empty string',
        'media_prompts/symbols.json: "sym-002" style must be a non-empty string',
        'media_prompts/symbols.json: "sym-003" style must be a non-empty string',
        'media_prompts/symbols.json: "sym-004" style must be a non-empty string',
        'media_prompts/symbols.json: "sym-005" references unknown style "unknown"',
        'media_prompts/symbols.json: "sym-006" references unknown style "toString"',
      ],
    );

    rmSync(path.join(tmp, '_styles.json'));
    writePrompts('symbols.json', {
      'sym-001': { style: 'ok', prompt: 'p' },
    });
    assert.deepEqual(validate({ 'symbols.json': ['sym-001'] }).errors, [
      'media_prompts/symbols.json: "sym-001" references unknown style "ok"',
    ]);
  });
});
