import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  buildRequestBody,
  generateAll,
  loadApiKey,
  parseArgs,
} from './generate_media.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'generate_media.mjs');

// 生成に進んでしまっても API を呼ばないよう、プロンプトのないカード ID だけを指定する
const NO_SUCH_CARD = 'no-such-card-000';
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    // .env.local / .env の有無で結果が変わらないよう、キーは常にダミーを渡す
    env: { ...process.env, GEMINI_API_KEY: 'dummy' },
    encoding: 'utf8',
  });
}

function createFixture(prefix) {
  const tmp = mkdtempSync(path.join(tmpdir(), prefix));
  const out = path.join(tmp, 'out');
  const refImage = path.join(tmp, 'ref.png');
  writeFileSync(refImage, Buffer.from(TINY_PNG_BASE64, 'base64'));
  return { tmp, out, refImage };
}

describe('generate_media.mjs の引数', () => {
  let tmp;
  let out;
  let refImage;
  beforeEach(() => {
    ({ tmp, out, refImage } = createFixture('generate-media-'));
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  for (const flag of ['--help', '-h']) {
    it(`${flag} は --edit を含む使い方を出して 0 で終わり、出力先を作らない`, () => {
      const res = run([flag, '--ids', NO_SUCH_CARD, '--out', out]);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /^Usage: /);
      assert.match(res.stdout, /^ {2}--edit <text> +\S/m);
      assert.equal(existsSync(out), false);
    });
  }

  it('--edit と --help を併用したときは --ref なしでも使い方を出して 0 で終わる', () => {
    const res = run(['--edit', '旧ラベルを置換', '--help', '--out', out]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^Usage: /);
    assert.equal(existsSync(out), false);
  });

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

  it('--edit を --ref なしで指定するとエラーと使い方を出して 1 で終わり、出力先を作らない', () => {
    const res = run([
      '--edit',
      '左のラベルを「15A・20A兼用（エルバー形）」に変更',
      '--ids',
      NO_SUCH_CARD,
      '--out',
      out,
    ]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*--edit.*--ref/);
    assert.match(res.stderr, /Usage: /);
    assert.equal(existsSync(out), false);
  });

  it('--edit の値が空白だけのときはエラーで 1 で終わり、出力先を作らない', () => {
    const res = run([
      '--ref',
      refImage,
      '--edit',
      '   ',
      '--ids',
      NO_SUCH_CARD,
      '--out',
      out,
    ]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*--edit/);
    assert.equal(existsSync(out), false);
  });

  it('--ref と --edit を併用すると ref の絶対パスとトリム済み edit を返す', () => {
    const opts = parseArgs([
      '--ref',
      refImage,
      '--edit',
      '  ラベルを「新表記」に修正  ',
      '--out',
      out,
    ]);
    assert.equal(opts.ref, path.resolve(refImage));
    assert.equal(opts.edit, 'ラベルを「新表記」に修正');
  });
});

describe('generate_media.mjs のリクエスト本文と送信ペイロード', () => {
  const basePrompt =
    'Crisp 4:3 product photo with Japanese paper label "15A・20A兼用（エルバー形）".';
  const dummyRefPart = {
    inlineData: { mimeType: 'image/png', data: TINY_PNG_BASE64 },
  };

  it('--ref なしのときは元プロンプトだけを送り、参照画像向けの前置指示を付けない', () => {
    const body = buildRequestBody({ prompt: basePrompt, refPart: null });
    assert.deepEqual(body.contents[0].parts, [{ text: basePrompt }]);
  });

  it('--ref ありのときは参照画像に続けて、旧ラベル・旧形状の上書きを指示する前置文と元プロンプトを送る', () => {
    const body = buildRequestBody({
      prompt: basePrompt,
      refPart: dummyRefPart,
    });
    const parts = body.contents[0].parts;
    assert.equal(parts.length, 2);
    assert.deepEqual(parts[0], dummyRefPart);
    const { text } = parts[1];
    assert.match(text, /composition\/lighting reference/i);
    assert.match(text, /replacing any outdated text or geometry/i);
    assert.ok(
      text.indexOf('replacing any outdated text or geometry') <
        text.indexOf(basePrompt),
      '前置指示が元プロンプトより前にあること',
    );
    assert.ok(text.endsWith(basePrompt));
  });

  it('refPart なしで edit だけ渡すとエラーになる', () => {
    assert.throws(
      () =>
        buildRequestBody({
          prompt: basePrompt,
          refPart: null,
          edit: '旧ラベルを削除',
        }),
      /--edit.*--ref/,
    );
  });

  it('--ref と --edit 併用時、generateAll が前置指示と変更指示を含むペイロードを API に送る', async (t) => {
    const { tmp, out, refImage } = createFixture('generate-media-payload-');
    t.after(() => rmSync(tmp, { recursive: true, force: true }));
    const sentBodies = [];
    t.mock.method(console, 'log', () => {});
    t.mock.method(globalThis, 'fetch', async (_url, init) => {
      sentBodies.push(JSON.parse(init.body));
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'image/png',
                        data: TINY_PNG_BASE64,
                      },
                    },
                  ],
                },
              },
            ],
          };
        },
      };
    });

    const editInstruction = '左のラベルを「15A・20A兼用（エルバー形）」に変更';
    mkdirSync(out, { recursive: true });
    const opts = parseArgs([
      '--ref',
      refImage,
      '--edit',
      editInstruction,
      '--out',
      out,
    ]);
    const results = await generateAll({
      apiKey: 'dummy-key',
      opts,
      prompts: { 'sym-013': { prompt: basePrompt } },
      targetIds: ['sym-013'],
    });

    assert.equal(results.length, 1);
    assert.equal(results[0].ok, true);
    assert.equal(sentBodies.length, 1);

    const parts = sentBodies[0].contents[0].parts;
    assert.equal(parts.length, 2);
    assert.deepEqual(parts[0], {
      inlineData: { mimeType: 'image/png', data: TINY_PNG_BASE64 },
    });
    const { text } = parts[1];
    assert.match(text, /composition\/lighting reference/i);
    assert.match(text, /replacing any outdated text or geometry/i);
    assert.ok(text.includes(editInstruction));
    assert.ok(text.includes(basePrompt));
    assert.ok(
      text.indexOf('replacing any outdated text or geometry') <
        text.indexOf(editInstruction) &&
        text.indexOf(editInstruction) < text.indexOf(basePrompt),
      '前置指示 → 変更指示 → 元プロンプトの順で並ぶこと',
    );
  });
});

describe('generate_media.mjs の API キー読み込み', () => {
  let tmp;
  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), 'generate-media-key-'));
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it('環境変数・.env.local・.env のいずれにもないときは参照先をすべて含むエラーを投げる', () => {
    assert.throws(
      () => loadApiKey({ env: {}, rootDir: tmp }),
      /GEMINI_API_KEY not found in environment, \.env\.local, or \.env/,
    );
  });

  it('.env.local がなく .env にだけあるときは .env からフォールバック読み込みする', () => {
    writeFileSync(path.join(tmp, '.env'), 'GEMINI_API_KEY="from-dotenv"\n');

    assert.equal(loadApiKey({ env: {}, rootDir: tmp }), 'from-dotenv');
  });

  it('環境変数・.env.local・.env の順で優先して読み込む', () => {
    writeFileSync(
      path.join(tmp, '.env.local'),
      "GEMINI_API_KEY='from-env-local'\n",
    );
    writeFileSync(path.join(tmp, '.env'), 'GEMINI_API_KEY=from-dotenv\n');

    assert.equal(loadApiKey({ env: {}, rootDir: tmp }), 'from-env-local');
    assert.equal(
      loadApiKey({ env: { GEMINI_API_KEY: '  from-env  ' }, rootDir: tmp }),
      'from-env',
    );
  });
});
