import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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
  selectTargetIds,
} from './generate_media.mjs';
import { DATA_ROOT } from './paths.mjs';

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

function imageResponse() {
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
                  inlineData: { mimeType: 'image/png', data: TINY_PNG_BASE64 },
                },
              ],
            },
          },
        ],
      };
    },
  };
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

  it('--out を省略すると .gitignore 対象の tmp/raw_images を出力先にする', () => {
    assert.equal(parseArgs([]).out, path.join(DATA_ROOT, 'tmp', 'raw_images'));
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
      return imageResponse();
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

describe('generate_media.mjs の保存先と版', () => {
  const CARD_ID = 'sym-013';
  const GENERATED = Buffer.from(TINY_PNG_BASE64, 'base64');
  const PREVIOUS = Buffer.from('previous attempt');

  /** out に existing（ファイル名 → 中身）を置いた状態にする */
  function setUp(t, existing = {}) {
    const { tmp, out } = createFixture('generate-media-version-');
    t.after(() => rmSync(tmp, { recursive: true, force: true }));
    mkdirSync(out, { recursive: true });
    for (const [name, content] of Object.entries(existing)) {
      writeFileSync(path.join(out, name), content);
    }
    t.mock.method(console, 'log', () => {});
    t.mock.method(globalThis, 'fetch', async () => imageResponse());
    return out;
  }

  /** CARD_ID の PNG を 1 枚生成し、保存したファイル名を返す */
  async function generate(out, extraArgs = []) {
    const [result] = await generateAll({
      apiKey: 'dummy-key',
      opts: parseArgs(['--out', out, ...extraArgs]),
      prompts: { [CARD_ID]: { prompt: 'prompt' } },
      targetIds: [CARD_ID],
    });
    assert.equal(result.ok, true, result.error);
    return path.basename(result.outPath);
  }

  it('同じカードの画像がないときは <cardId>.<ext> に保存する', async (t) => {
    // 別のカードの画像は版に数えない
    const out = setUp(t, { 'sym-0130.png': PREVIOUS, 'sym-01.png': PREVIOUS });

    assert.equal(await generate(out), `${CARD_ID}.png`);
    assert.deepEqual(readFileSync(path.join(out, `${CARD_ID}.png`)), GENERATED);
  });

  it('同じカードの画像があるときは、拡張子が違っても消さず上書きもせず _v02・_v03 と連番で保存する', async (t) => {
    const out = setUp(t, { [`${CARD_ID}.JPG`]: PREVIOUS });

    assert.equal(await generate(out), `${CARD_ID}_v02.png`);
    assert.equal(await generate(out), `${CARD_ID}_v03.png`);
    assert.deepEqual(readdirSync(out).sort(), [
      `${CARD_ID}.JPG`,
      `${CARD_ID}_v02.png`,
      `${CARD_ID}_v03.png`,
    ]);
    assert.deepEqual(readFileSync(path.join(out, `${CARD_ID}.JPG`)), PREVIOUS);
  });

  it('--ref に前の試行の版付き画像を渡しても参照元を上書きせず、最大の版の次に保存する', async (t) => {
    // 版 1 を手で消してあっても、残っている数ではなく最大の版番号から数える
    const ref = `${CARD_ID}_v02.png`;
    const out = setUp(t, { [ref]: PREVIOUS });

    assert.equal(
      await generate(out, ['--ref', path.join(out, ref)]),
      `${CARD_ID}_v03.png`,
    );
    assert.deepEqual(readFileSync(path.join(out, ref)), PREVIOUS);
  });

  it('版が 99 を超えたら桁を増やして保存する', async (t) => {
    const out = setUp(t, { [`${CARD_ID}_v99.png`]: PREVIOUS });

    assert.equal(await generate(out), `${CARD_ID}_v100.png`);
  });

  it('--force なしでは、出力先に版付きの画像しかないカードも生成済みとして対象から外す', (t) => {
    // web/public/media/cards に画像のない、テスト専用のカード ID
    const versionedOnly = 'zz-901';
    const notGenerated = 'zz-902';
    const out = setUp(t, { [`${versionedOnly}_v02.jpg`]: PREVIOUS });
    const prompts = {
      [versionedOnly]: { prompt: 'prompt' },
      [notGenerated]: { prompt: 'prompt' },
    };

    assert.deepEqual(selectTargetIds(parseArgs(['--out', out]), prompts), [
      notGenerated,
    ]);
    assert.deepEqual(
      selectTargetIds(parseArgs(['--out', out, '--force']), prompts),
      [versionedOnly, notGenerated],
    );
  });
});

describe('generate_media.mjs の再試行', () => {
  /** responders を呼び出しごとに順に使う fetch で 1 枚を生成し、結果・fetch の回数・待機時間を返す */
  async function generateWith(t, responders) {
    const { tmp, out } = createFixture('generate-media-retry-');
    t.after(() => rmSync(tmp, { recursive: true, force: true }));
    mkdirSync(out, { recursive: true });
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    let fetchCalls = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      const responder = responders[Math.min(fetchCalls, responders.length - 1)];
      fetchCalls++;
      return responder();
    });
    const waits = [];
    const [result] = await generateAll({
      apiKey: 'dummy-key',
      opts: parseArgs(['--out', out]),
      prompts: { 'sym-013': { prompt: 'prompt' } },
      targetIds: ['sym-013'],
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    return { result, fetchCalls, waits };
  }

  const throwing = (err) => () => {
    throw err;
  };
  const errorResponse = (status, text) => () => ({
    ok: false,
    status,
    async text() {
      return text;
    },
  });

  const transientCases = {
    'fetch が TypeError: terminated を投げる': throwing(
      new TypeError('terminated'),
    ),
    '本文の読み取りが TypeError: terminated で切れる': () => ({
      ...imageResponse(),
      async json() {
        throw new TypeError('terminated');
      },
    }),
    'cause の code が UND_ERR_SOCKET': throwing(
      new Error('request failed', {
        cause: Object.assign(new Error('closed'), { code: 'UND_ERR_SOCKET' }),
      }),
    ),
    'cause のメッセージが other side closed': throwing(
      new Error('request failed', { cause: new Error('other side closed') }),
    ),
    ...Object.fromEntries(
      ['ECONNREFUSED', 'EPIPE', 'EAI_AGAIN'].map((code) => [
        `code が ${code}`,
        throwing(Object.assign(new Error('request failed'), { code })),
      ]),
    ),
  };
  for (const [name, failOnce] of Object.entries(transientCases)) {
    it(`${name}と、待ってから送り直して成功する`, async (t) => {
      const { result, fetchCalls, waits } = await generateWith(t, [
        failOnce,
        imageResponse,
      ]);
      assert.equal(result.ok, true, result.error);
      assert.equal(fetchCalls, 2);
      assert.deepEqual(waits, [2000]);
    });
  }

  it('切断が続くときは 4 回で打ち切って失敗を返す', async (t) => {
    const { result, fetchCalls, waits } = await generateWith(t, [
      throwing(new TypeError('terminated')),
    ]);
    assert.deepEqual(result, {
      cardId: 'sym-013',
      ok: false,
      error: 'terminated',
    });
    assert.equal(fetchCalls, 4);
    assert.deepEqual(waits, [2000, 4000, 6000]);
  });

  const permanentCases = {
    // 本文に再試行対象の語があっても、HTTP 4xx は送り直さない
    'HTTP 400': [
      errorResponse(400, 'connection terminated by policy'),
      /^HTTP 400: /,
    ],
    '本文の読み取りが切れた HTTP 400': [
      () => ({
        ...errorResponse(400)(),
        async text() {
          throw new TypeError('terminated');
        },
      }),
      /^HTTP 400: /,
    ],
    '壊れた JSON の応答（Unterminated string）': [
      () => ({
        ...imageResponse(),
        async json() {
          return JSON.parse('{"a": "b');
        },
      }),
      /Unterminated string/,
    ],
    '画像のない応答（NO_IMAGE_PART）': [
      () => ({
        ...imageResponse(),
        async json() {
          return { candidates: [] };
        },
      }),
      /NO_IMAGE_PART/,
    ],
    ネットワークと無関係な例外: [
      throwing(new Error('Unexpected token < in JSON')),
      /Unexpected token/,
    ],
  };
  for (const [name, [fail, errorPattern]] of Object.entries(permanentCases)) {
    it(`${name}は送り直さず 1 回で失敗を返す`, async (t) => {
      const { result, fetchCalls, waits } = await generateWith(t, [
        fail,
        imageResponse,
      ]);
      assert.equal(result.ok, false);
      assert.match(result.error, errorPattern);
      assert.equal(fetchCalls, 1);
      assert.deepEqual(waits, []);
    });
  }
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
