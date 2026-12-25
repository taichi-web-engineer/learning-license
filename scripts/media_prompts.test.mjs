import assert from 'node:assert/strict';
import fs, {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  loadMediaPrompts,
  MAX_PROMPT_FILE_CHARS,
  validateMediaPrompts,
} from './media_prompts.mjs';

// テストごとに作り直す一時ディレクトリ（data/media_prompts/ の代わり）
let tmp;
beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), 'media-prompts-'));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const writeFile = (name, content) => {
  const full = path.join(tmp, name);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content, 'utf8');
};

/** コードポイント数がちょうど targetChars になる JSON 文字列を作る */
function makeExactCharsJson(buildObj, targetChars, prefix = '') {
  const base = JSON.stringify(buildObj(prefix));
  const padLen = targetChars - [...base].length;
  assert.ok(padLen >= 0, `base JSON already exceeds ${targetChars} chars`);
  return JSON.stringify(buildObj(`${prefix}${'a'.repeat(padLen)}`));
}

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

  it('<deck>/<cardId>.json を <deck>.json と並存して読み込み、_styles.json の style 展開と他フィールド保持を行う', () => {
    writeFile(
      '_styles.json',
      JSON.stringify({ 'ring-sleeve-macro': 'STYLE PREFIX.' }),
    );
    writeFile(
      'calculations.json',
      JSON.stringify({ 'calc-001': { prompt: 'Calc prompt.' } }),
    );
    writeFile(
      'ring_sleeve/rs-001.json',
      JSON.stringify({
        style: 'ring-sleeve-macro',
        prompt: 'Split card body.',
        alt: 'alt text',
        caption: 'caption text',
      }),
    );
    writeFile(
      'ring_sleeve/rs-002.json',
      JSON.stringify({ prompt: 'Plain split prompt.' }),
    );

    assert.deepEqual(loadMediaPrompts({ dir: tmp }), {
      'calc-001': { prompt: 'Calc prompt.' },
      'rs-001': {
        prompt: 'STYLE PREFIX. Split card body.',
        alt: 'alt text',
        caption: 'caption text',
      },
      'rs-002': { prompt: 'Plain split prompt.' },
    });
  });

  it('同一デッキに <deck>.json と <deck>/ の両方があるときは例外を投げる', () => {
    writeFile(
      'symbols.json',
      JSON.stringify({ 'sym-001': { prompt: 'from file' } }),
    );
    writeFile('symbols/sym-002.json', JSON.stringify({ prompt: 'from dir' }));

    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Duplicate deck "symbols".*symbols\.json.*symbols\//,
    );
  });

  it('<deck>/ 配下に非 .json ファイル・サブディレクトリ・不正なファイル名があるときは例外を投げる', () => {
    writeFile('symbols/sym-001.json', JSON.stringify({ prompt: 'ok' }));

    writeFile('symbols/README.md', '# not json');
    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Invalid entry "symbols\/README\.md"/,
    );
    rmSync(path.join(tmp, 'symbols/README.md'));

    mkdirSync(path.join(tmp, 'symbols/nested.json'), { recursive: true });
    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Invalid entry "symbols\/nested\.json"/,
    );
    rmSync(path.join(tmp, 'symbols/nested.json'), { recursive: true });

    for (const badName of ['.json', ' sym-002.json']) {
      writeFile(`symbols/${badName}`, JSON.stringify({ prompt: 'bad' }));
      assert.throws(
        () => loadMediaPrompts({ dir: tmp }),
        new RegExp(`Invalid entry "symbols/${badName.replace('.', '\\.')}"`),
      );
      rmSync(path.join(tmp, 'symbols', badName));
    }
  });

  it('<deck>.json と別デッキの <deck>/<cardId>.json の間で cardId が重複していれば例外を投げる', () => {
    writeFile('a.json', JSON.stringify({ 'sym-001': { prompt: 'first' } }));
    writeFile('b/sym-001.json', JSON.stringify({ prompt: 'second' }));

    assert.throws(
      () => loadMediaPrompts({ dir: tmp }),
      /Duplicate cardId "sym-001".*a\.json.*b\/sym-001\.json/,
    );
  });

  it('シンボリックリンクの .json（デッキ・カード単位）もリンク先を読み込み、リンク切れはファイル・ディレクトリとも ENOENT で失敗する', () => {
    const targetDir = mkdtempSync(path.join(tmpdir(), 'media-prompts-link-'));
    try {
      const deckTarget = path.join(targetDir, 'calc.json');
      const cardTarget = path.join(targetDir, 'rs-001.json');
      writeFileSync(
        deckTarget,
        JSON.stringify({ 'calc-001': { prompt: 'linked deck' } }),
        'utf8',
      );
      writeFileSync(
        cardTarget,
        JSON.stringify({ prompt: 'linked card' }),
        'utf8',
      );
      symlinkSync(deckTarget, path.join(tmp, 'calculations.json'));
      mkdirSync(path.join(tmp, 'ring_sleeve'), { recursive: true });
      symlinkSync(cardTarget, path.join(tmp, 'ring_sleeve', 'rs-001.json'));

      assert.deepEqual(loadMediaPrompts({ dir: tmp }), {
        'calc-001': { prompt: 'linked deck' },
        'rs-001': { prompt: 'linked card' },
      });

      symlinkSync(
        path.join(targetDir, 'missing.json'),
        path.join(tmp, 'broken.json'),
      );
      assert.throws(() => loadMediaPrompts({ dir: tmp }), { code: 'ENOENT' });
      rmSync(path.join(tmp, 'broken.json'));

      symlinkSync(
        path.join(targetDir, 'missing_dir'),
        path.join(tmp, 'broken_deck'),
      );
      assert.throws(() => loadMediaPrompts({ dir: tmp }), { code: 'ENOENT' });
    } finally {
      rmSync(targetDir, { recursive: true, force: true });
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
    writePrompts('symbols.json', { 'sym-001': { style: 'ok', prompt: 'p' } });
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

  it('どのカードエントリからも style で参照されないスタイルは不備とし、<deck>.json・<deck>/<cardId>.json のどちらかから参照されていれば通す', () => {
    writePrompts('_styles.json', {
      'used-by-file': 'A.',
      'used-by-dir': 'B.',
      orphan: 'C.',
    });
    writePrompts('calculations.json', {
      'calc-001': { style: 'used-by-file', prompt: 'p1' },
    });
    writePrompts('ring_sleeve/rs-001.json', {
      style: 'used-by-dir',
      prompt: 'p2',
    });
    const byFile = {
      'calculations.json': ['calc-001'],
      'ring_sleeve.json': ['rs-001'],
    };

    assert.deepEqual(validate(byFile), {
      errors: ['media_prompts/_styles.json: unused style "orphan"'],
      promptCount: 2,
    });

    writePrompts('ring_sleeve/rs-001.json', { style: 'orphan', prompt: 'p2' });
    assert.deepEqual(validate(byFile).errors, [
      'media_prompts/_styles.json: unused style "used-by-dir"',
    ]);
  });

  it('異なるデッキ間で <deck>.json と <deck>/<cardId>.json が並存でき、style 参照と総数を正しく検証する', () => {
    writePrompts('_styles.json', { macro: 'STYLE.' });
    writePrompts('calculations.json', { 'calc-001': { prompt: 'p1' } });
    writePrompts('ring_sleeve/rs-001.json', { style: 'macro', prompt: 'p2' });
    writePrompts('ring_sleeve/rs-002.json', { prompt: 'p3' });

    assert.deepEqual(
      validate({
        'calculations.json': ['calc-001'],
        'ring_sleeve.json': ['rs-001', 'rs-002', 'rs-003'],
      }),
      { errors: [], promptCount: 3 },
    );
  });

  it('_styles.json・<deck>.json・<deck>/<cardId>.json は文字数上限ちょうどを通し、サロゲートペアもコードポイント数で数える', () => {
    writeFile(
      '_styles.json',
      makeExactCharsJson((v) => ({ ok: v }), MAX_PROMPT_FILE_CHARS),
    );
    writeFile(
      'calculations.json',
      makeExactCharsJson(
        (v) => ({ 'calc-001': { style: 'ok', prompt: v } }),
        MAX_PROMPT_FILE_CHARS,
      ),
    );
    // サロゲートペア（😀: コードポイント 1、UTF-16 長 2）を含め、コードポイント数は上限ちょうど・UTF-16 長は上限 + 1 にする
    writeFile(
      'ring_sleeve/rs-001.json',
      makeExactCharsJson((v) => ({ prompt: v }), MAX_PROMPT_FILE_CHARS, '😀'),
    );

    assert.deepEqual(
      validate({
        'calculations.json': ['calc-001'],
        'ring_sleeve.json': ['rs-001'],
      }),
      { errors: [], promptCount: 2 },
    );
  });

  it('_styles.json・<deck>.json・<deck>/<cardId>.json が文字数上限を 1 文字超えるときはすべて不備として報告する', () => {
    const over = MAX_PROMPT_FILE_CHARS + 1;
    writeFile(
      '_styles.json',
      makeExactCharsJson((v) => ({ ok: v }), over),
    );
    writeFile(
      'calculations.json',
      makeExactCharsJson(
        (v) => ({ 'calc-001': { style: 'ok', prompt: v } }),
        over,
      ),
    );
    writeFile(
      'ring_sleeve/rs-001.json',
      makeExactCharsJson((v) => ({ prompt: v }), over),
    );

    assert.deepEqual(
      validate({
        'calculations.json': ['calc-001'],
        'ring_sleeve.json': ['rs-001'],
      }),
      {
        errors: [
          `media_prompts/_styles.json: exceeds ${MAX_PROMPT_FILE_CHARS} characters (${over} chars)`,
          `media_prompts/calculations.json: exceeds ${MAX_PROMPT_FILE_CHARS} characters (${over} chars)`,
          `media_prompts/ring_sleeve/rs-001.json: exceeds ${MAX_PROMPT_FILE_CHARS} characters (${over} chars)`,
        ],
        promptCount: 2,
      },
    );
  });

  it('同一デッキに <deck>.json と <deck>/ が同時にあるときは競合エラーとする', () => {
    writePrompts('symbols.json', { 'sym-001': { prompt: 'p1' } });
    writePrompts('symbols/sym-002.json', { prompt: 'p2' });

    assert.deepEqual(validate({ 'symbols.json': ['sym-001', 'sym-002'] }), {
      errors: [
        'media_prompts/symbols/: conflicts with media_prompts/symbols.json (use either file or directory, not both)',
      ],
      promptCount: 2,
    });
  });

  it('data/cards/<deck>.json に対応しない <deck>/ ディレクトリと空の <deck>/ ディレクトリを不備とする', () => {
    writePrompts('ghost/g-001.json', { prompt: 'p' });
    mkdirSync(path.join(tmp, 'symbols'), { recursive: true });

    assert.deepEqual(validate({ 'symbols.json': ['sym-001'] }), {
      errors: [
        'media_prompts/ghost/: no matching deck file data/cards/ghost.json',
        'media_prompts/symbols/: directory is empty',
      ],
      promptCount: 1,
    });
  });

  it('<deck>/ 配下の非 .json ファイル・ネストしたディレクトリ・不正ファイル名を不備としつつ有効なカードは数える', () => {
    writePrompts('symbols/sym-001.json', { prompt: 'ok' });
    writeFile('symbols/README.md', '# not json');
    mkdirSync(path.join(tmp, 'symbols/nested'), { recursive: true });
    mkdirSync(path.join(tmp, 'symbols/nested.json'), { recursive: true });
    writePrompts('symbols/.json', { prompt: 'empty id' });

    assert.deepEqual(validate({ 'symbols.json': ['sym-001'] }), {
      errors: [
        'media_prompts/symbols/.json: unexpected entry (expected <cardId>.json file)',
        'media_prompts/symbols/README.md: unexpected entry (expected <cardId>.json file)',
        'media_prompts/symbols/nested: unexpected entry (expected <cardId>.json file)',
        'media_prompts/symbols/nested.json: unexpected entry (expected <cardId>.json file)',
      ],
      promptCount: 1,
    });
  });

  it('<deck>/<cardId>.json のデッキ不整合・別ファイル間 cardId 重複・破損 JSON・非オブジェクト・不正 prompt/style を不備とする', () => {
    writePrompts('_styles.json', { ok: 'STYLE.' });
    writePrompts('alpha.json', {
      'sym-001': { style: 'ok', prompt: 'from alpha' },
    });
    writePrompts('symbols/sym-001.json', { prompt: 'dup' });
    writePrompts('symbols/calc-001.json', { prompt: 'wrong deck' });
    writeFile('symbols/sym-002.json', '{ broken');
    writePrompts('symbols/sym-003.json', ['not-object']);
    writePrompts('symbols/sym-004.json', { style: 'missing', prompt: '' });

    const result = validate({
      'alpha.json': ['sym-001'],
      'symbols.json': ['sym-001', 'sym-002', 'sym-003', 'sym-004'],
      'calculations.json': ['calc-001'],
    });

    assert.equal(result.promptCount, 4);
    assert.equal(result.errors.length, 6);
    assert.equal(
      result.errors[0],
      'media_prompts/symbols/calc-001.json: cardId "calc-001" is not a card of data/cards/symbols.json',
    );
    assert.equal(
      result.errors[1],
      'media_prompts/symbols/sym-001.json: duplicate cardId "sym-001" (also in media_prompts/alpha.json)',
    );
    assert.match(result.errors[2], /^media_prompts\/symbols\/sym-002\.json: /);
    assert.match(
      result.errors[3],
      /^media_prompts\/symbols\/sym-003\.json: Invalid media prompts JSON/,
    );
    assert.equal(
      result.errors[4],
      'media_prompts/symbols/sym-004.json: "sym-004" prompt must be a non-empty string',
    );
    assert.equal(
      result.errors[5],
      'media_prompts/symbols/sym-004.json: "sym-004" references unknown style "missing"',
    );
  });

  it('シンボリックリンクの .json を検証対象に含め、リンク切れのファイル・デッキディレクトリも不備として報告する', () => {
    const targetDir = mkdtempSync(path.join(tmpdir(), 'media-prompts-link-'));
    try {
      const deckTarget = path.join(targetDir, 'calc.json');
      writeFileSync(
        deckTarget,
        JSON.stringify({ 'calc-001': { prompt: 'linked' } }),
        'utf8',
      );
      symlinkSync(deckTarget, path.join(tmp, 'calculations.json'));
      symlinkSync(
        path.join(targetDir, 'missing.json'),
        path.join(tmp, 'broken.json'),
      );
      symlinkSync(
        path.join(targetDir, 'missing_dir'),
        path.join(tmp, 'broken_deck'),
      );

      const result = validate({
        'calculations.json': ['calc-001'],
        'broken.json': [],
        'broken_deck.json': [],
      });

      assert.equal(result.promptCount, 1);
      assert.equal(result.errors.length, 2);
      assert.match(result.errors[0], /^media_prompts\/broken\.json: ENOENT/);
      assert.match(result.errors[1], /^media_prompts\/broken_deck\/: ENOENT/);
    } finally {
      rmSync(targetDir, { recursive: true, force: true });
    }
  });

  it('デッキディレクトリの読み取りに失敗しても例外で中断せず不備に記録して残りのデッキを検証する', (t) => {
    const unreadable = path.join(tmp, 'alpha');
    mkdirSync(unreadable, { recursive: true });
    writePrompts('symbols.json', { 'sym-001': { prompt: '' } });

    const origReaddirSync = fs.readdirSync;
    t.mock.method(fs, 'readdirSync', (target, options) => {
      if (target === unreadable) {
        throw Object.assign(new Error('EACCES: permission denied'), {
          code: 'EACCES',
        });
      }
      return origReaddirSync(target, options);
    });

    const result = validate({
      'alpha.json': [],
      'symbols.json': ['sym-001'],
    });

    assert.equal(result.promptCount, 1);
    assert.equal(result.errors.length, 2);
    assert.equal(
      result.errors[0],
      'media_prompts/alpha/: EACCES: permission denied',
    );
    assert.equal(
      result.errors[1],
      'media_prompts/symbols.json: "sym-001" prompt must be a non-empty string',
    );
  });
});
