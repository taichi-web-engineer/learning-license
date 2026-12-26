import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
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
import { CARD_MEDIA_DIR, CARDS_DIR } from './paths.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'apply_media.mjs');

function run(args, { cwd, coachRoot, pathPrefix } = {}) {
  const { COACH_ROOT: _inherited, ...env } = process.env;
  if (coachRoot) env.COACH_ROOT = coachRoot;
  if (pathPrefix) {
    env.PATH = `${pathPrefix}${path.delimiter}${env.PATH ?? ''}`;
  }
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env,
  });
}

// dir 配下（分割配置のデッキのディレクトリを含む）のファイルを [dir からのパス, 中身] の組にする
function snapshotFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const full = path.join(entry.parentPath, entry.name);
      return [path.relative(dir, full), readFileSync(full, 'utf8')];
    })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// 書き込み先のカード JSON の中身と画像のファイル名
function snapshotOutputs() {
  return {
    cards: snapshotFiles(CARDS_DIR),
    media: readdirSync(CARD_MEDIA_DIR),
  };
}

function assertRejected(res, pattern) {
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, new RegExp(`^Error: .*${pattern}`));
  assert.match(res.stderr, /Usage: /);
  assert.equal(res.stdout, '');
}

// cwebp で生成し dwebp でデコードできる最小の 800px 実物 WebP フィクスチャ
const VALID_VP8_800X16 = Buffer.from(
  'UklGRkwAAABXRUJQVlA4IEAAAACwBQCdASogAxAAPtFosFMoJiSioKgBABoJaW7hc+AAY2upvcReWAa6m9xF5YBrqb3EXlgGuAAA/v6lYAAAAAAA',
  'base64',
);
const VALID_VP8L_800X24 = Buffer.from(
  'UklGRiAAAABXRUJQVlA4TBQAAAAvH8MFAAcQEf0PACjS//8S0f/UKw==',
  'base64',
);
const VALID_VP8X_800X32 = Buffer.from(
  'UklGRowAAABXRUJQVlA4WAoAAAAQAAAAHwMAHwAAQUxQSBAAAAABB1DAiAgAKNL//xTR/9QPVlA4IFYAAABwCACdASogAyAAPtFotFMoJiUioGgBABoJaW7hdfAAO6HVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbIIAAP4iAA04AAAAAA==',
  'base64',
);

function makeChunk(fourCC, payload) {
  const pad = payload.length & 1 ? Buffer.from([0]) : Buffer.alloc(0);
  const header = Buffer.alloc(8);
  header.write(fourCC, 0, 'ascii');
  header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([header, payload, pad]);
}

function makeRiffWebpFromChunks(chunks) {
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

function makeRiffWebp(fourCC, payload) {
  return makeRiffWebpFromChunks([makeChunk(fourCC, payload)]);
}

function makeVp8Webp(
  width,
  height,
  { keyFrame = true, startCode = [0x9d, 0x01, 0x2a] } = {},
) {
  const payload = Buffer.alloc(10);
  payload[0] = keyFrame ? 0x10 : 0x11;
  payload[3] = startCode[0];
  payload[4] = startCode[1];
  payload[5] = startCode[2];
  payload.writeUInt16LE(width & 0x3fff, 6);
  payload.writeUInt16LE(height & 0x3fff, 8);
  return makeRiffWebp('VP8 ', payload);
}

function makeVp8lWebp(width, height, { signature = 0x2f, version = 0 } = {}) {
  const payload = Buffer.alloc(5);
  payload[0] = signature;
  const bits =
    ((width - 1) & 0x3fff) |
    (((height - 1) & 0x3fff) << 14) |
    ((version & 0x7) << 29);
  payload.writeUInt32LE(bits >>> 0, 1);
  return makeRiffWebp('VP8L', payload);
}

function makeVp8xWebp(
  width,
  height,
  { payloadLength = 10, extraChunks = [] } = {},
) {
  const payload = Buffer.alloc(payloadLength);
  if (payloadLength >= 10) {
    payload.writeUIntLE(width - 1, 4, 3);
    payload.writeUIntLE(height - 1, 7, 3);
  }
  return makeRiffWebpFromChunks([makeChunk('VP8X', payload), ...extraChunks]);
}

function createCoachFixture(cardIds) {
  const root = mkdtempSync(path.join(tmpdir(), 'apply-media-root-'));
  const cardsDir = path.join(root, 'data', 'cards');
  const promptsDir = path.join(root, 'data', 'media_prompts');
  mkdirSync(cardsDir, { recursive: true });
  mkdirSync(promptsDir, { recursive: true });
  const deckPath = path.join(cardsDir, 'test.json');
  const deck = {
    deckId: 'test',
    deckTitle: 'テスト',
    cards: cardIds.map((id) => ({
      id,
      type: 'choice',
      question: `${id} の問題`,
      choices: ['正解', '誤り'],
      answerIndex: 0,
      answer: '正解',
      explanation: `${id} の解説`,
    })),
  };
  writeFileSync(deckPath, `${JSON.stringify(deck, null, 2)}\n`, 'utf8');
  return {
    root,
    deckPath,
    mediaDir: path.join(root, 'web', 'public', 'media', 'cards'),
  };
}

function createFakeCwebp(dir, body) {
  const binDir = path.join(dir, 'bin');
  mkdirSync(binDir, { recursive: true });
  const scriptPath = path.join(binDir, 'cwebp.mjs');
  writeFileSync(scriptPath, body, 'utf8');
  const wrapperPath = path.join(binDir, 'cwebp');
  writeFileSync(
    wrapperPath,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(scriptPath)} "$@"\n`,
    'utf8',
  );
  chmodSync(wrapperPath, 0o755);
  return binDir;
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
      assert.match(res.stdout, /<image-file>/);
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

describe('apply_media.mjs の WebP 検証と JSON 出力', () => {
  let fixture;
  let src;

  beforeEach(() => {
    fixture = createCoachFixture(['sym-001', 'sym-002', 'sym-003']);
    src = mkdtempSync(path.join(tmpdir(), 'apply-media-src-'));
  });

  afterEach(() => {
    rmSync(fixture.root, { recursive: true, force: true });
    rmSync(src, { recursive: true, force: true });
  });

  it('VP8・VP8L・VP8X の有効な 800px WebP を検証して反映し、images に寸法とバイト数を出力する', () => {
    writeFileSync(path.join(src, 'sym-001.webp'), VALID_VP8_800X16);
    writeFileSync(path.join(src, 'sym-002.webp'), VALID_VP8L_800X24);
    writeFileSync(path.join(src, 'sym-003.webp'), VALID_VP8X_800X32);

    const res = run([src], { coachRoot: fixture.root });
    assert.equal(res.status, 0, res.stderr);
    const json = JSON.parse(res.stdout);
    assert.deepEqual(json, {
      ok: true,
      dryRun: false,
      convertedImages: 3,
      updatedCards: 3,
      cardIds: ['sym-001', 'sym-002', 'sym-003'],
      images: [
        {
          cardId: 'sym-001',
          path: 'web/public/media/cards/sym-001.webp',
          width: 800,
          height: 16,
          bytes: VALID_VP8_800X16.length,
        },
        {
          cardId: 'sym-002',
          path: 'web/public/media/cards/sym-002.webp',
          width: 800,
          height: 24,
          bytes: VALID_VP8L_800X24.length,
        },
        {
          cardId: 'sym-003',
          path: 'web/public/media/cards/sym-003.webp',
          width: 800,
          height: 32,
          bytes: VALID_VP8X_800X32.length,
        },
      ],
    });
    for (const id of ['sym-001', 'sym-002', 'sym-003']) {
      assert.ok(existsSync(path.join(fixture.mediaDir, `${id}.webp`)));
    }
  });

  it('PNG 入力を cwebp で変換した出力を検証し、images に含める', () => {
    const webpHex = VALID_VP8_800X16.toString('hex');
    const binDir = createFakeCwebp(
      src,
      `
import fs from 'node:fs';
const outIndex = process.argv.indexOf('-o');
fs.writeFileSync(process.argv[outIndex + 1], Buffer.from(${JSON.stringify(webpHex)}, 'hex'));
`,
    );
    writeFileSync(path.join(src, 'sym-001.png'), 'dummy-png');

    const res = run([src], { coachRoot: fixture.root, pathPrefix: binDir });
    assert.equal(res.status, 0, res.stderr);
    const json = JSON.parse(res.stdout);
    assert.equal(json.convertedImages, 1);
    assert.deepEqual(json.images, [
      {
        cardId: 'sym-001',
        path: 'web/public/media/cards/sym-001.webp',
        width: 800,
        height: 16,
        bytes: VALID_VP8_800X16.length,
      },
    ]);
  });

  it('generate_media.mjs が再生成で残す版付きの画像（_v02, _v03）は、ディレクトリを渡すと最新版だけを反映し、1 枚を渡すとその版を反映する', () => {
    writeFileSync(path.join(src, 'sym-001.webp'), VALID_VP8_800X16);
    writeFileSync(path.join(src, 'sym-001_v02.webp'), VALID_VP8L_800X24);
    writeFileSync(path.join(src, 'sym-001_v03.webp'), VALID_VP8X_800X32);
    // 辞書順では _v100 が _v99 より前に並ぶ
    writeFileSync(path.join(src, 'sym-002_v99.webp'), VALID_VP8_800X16);
    writeFileSync(path.join(src, 'sym-002_v100.webp'), VALID_VP8L_800X24);

    const fromDir = run([src], { coachRoot: fixture.root });
    assert.equal(fromDir.status, 0, fromDir.stderr);
    assert.deepEqual(
      JSON.parse(fromDir.stdout).images.map((i) => [i.cardId, i.height]),
      [
        ['sym-001', 32],
        ['sym-002', 24],
      ],
    );

    const fromFile = run([path.join(src, 'sym-001_v02.webp')], {
      coachRoot: fixture.root,
    });
    assert.equal(fromFile.status, 0, fromFile.stderr);
    assert.deepEqual(
      JSON.parse(fromFile.stdout).images.map((i) => [i.cardId, i.height]),
      [['sym-001', 24]],
    );
  });

  it('--dry-run は画像を書き込まず WebP 検証もスキップし、images を含めない', () => {
    const deckBefore = readFileSync(fixture.deckPath, 'utf8');
    // 壊れた 0 バイトの WebP でも --dry-run なら検証をスキップして通る
    writeFileSync(path.join(src, 'sym-001.webp'), '');

    const res = run([src, '--dry-run'], { coachRoot: fixture.root });
    assert.equal(res.status, 0, res.stderr);
    const json = JSON.parse(res.stdout);
    assert.deepEqual(json, {
      ok: true,
      dryRun: true,
      convertedImages: 1,
      updatedCards: 1,
      cardIds: ['sym-001'],
    });
    assert.equal(existsSync(fixture.mediaDir), false);
    assert.equal(readFileSync(fixture.deckPath, 'utf8'), deckBefore);
  });

  it('画像ファイルを 1 枚渡すと、同じディレクトリのほかのカードの画像は反映せず、その 1 枚だけを反映する', () => {
    // 生成ツールが付けるタイムスタンプ付きの名前のまま渡せる
    const file = path.join(src, 'sym_002_1798068218991.webp');
    writeFileSync(file, VALID_VP8L_800X24);
    writeFileSync(path.join(src, 'sym-001.webp'), VALID_VP8_800X16);

    const res = run([file], { coachRoot: fixture.root });
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(JSON.parse(res.stdout), {
      ok: true,
      dryRun: false,
      convertedImages: 1,
      updatedCards: 1,
      cardIds: ['sym-002'],
      images: [
        {
          cardId: 'sym-002',
          path: 'web/public/media/cards/sym-002.webp',
          width: 800,
          height: 24,
          bytes: VALID_VP8L_800X24.length,
        },
      ],
    });
    assert.deepEqual(readdirSync(fixture.mediaDir), ['sym-002.webp']);
    const { cards } = JSON.parse(readFileSync(fixture.deckPath, 'utf8'));
    assert.deepEqual(
      cards.map((c) => c.answerMedia?.image),
      [undefined, 'media/cards/sym-002.webp', undefined],
    );
  });

  it('分割配置のデッキでは、反映したカードのファイルだけを書き戻し、同じデッキのほかのカードと _deck.json は書き換えない', () => {
    const cardsDir = path.dirname(fixture.deckPath);
    const { cards, ...meta } = JSON.parse(
      readFileSync(fixture.deckPath, 'utf8'),
    );
    rmSync(fixture.deckPath);
    mkdirSync(path.join(cardsDir, 'test'));
    // 書き戻すと整形が変わる 1 行の JSON で置き、書き戻されたファイルを中身で見分ける
    writeFileSync(
      path.join(cardsDir, 'test', '_deck.json'),
      JSON.stringify(meta),
    );
    for (const card of cards) {
      writeFileSync(
        path.join(cardsDir, 'test', `${card.id}.json`),
        JSON.stringify(card),
      );
    }
    const before = Object.fromEntries(snapshotFiles(cardsDir));
    writeFileSync(path.join(src, 'sym-002.webp'), VALID_VP8L_800X24);

    const res = run([src], { coachRoot: fixture.root });

    assert.equal(res.status, 0, res.stderr);
    assert.equal(JSON.parse(res.stdout).updatedCards, 1);
    const { 'test/sym-002.json': updated, ...rest } = Object.fromEntries(
      snapshotFiles(cardsDir),
    );
    const { 'test/sym-002.json': _replaced, ...restBefore } = before;
    assert.deepEqual(rest, restBefore);
    assert.equal(
      updated,
      `${JSON.stringify(
        {
          ...cards[1],
          answerMedia: {
            image: 'media/cards/sym-002.webp',
            alt: '正解の実物イメージ',
          },
        },
        null,
        2,
      )}\n`,
    );
  });

  it('画像ファイル 1 枚と --dry-run では、反映されるカードを出力し、画像もカード JSON も書き込まない', () => {
    const deckBefore = readFileSync(fixture.deckPath, 'utf8');
    const file = path.join(src, 'sym-002.webp');
    writeFileSync(file, VALID_VP8L_800X24);

    const res = run([file, '--dry-run'], { coachRoot: fixture.root });
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(JSON.parse(res.stdout), {
      ok: true,
      dryRun: true,
      convertedImages: 1,
      updatedCards: 1,
      cardIds: ['sym-002'],
    });
    assert.equal(existsSync(fixture.mediaDir), false);
    assert.equal(readFileSync(fixture.deckPath, 'utf8'), deckBefore);
  });

  it('反映できない入力（対象外の拡張子・カード ID に当たらない名前・存在しないパス・ファイルでもディレクトリでもないパス）は理由を出して 1 で終わり、何も書き込まない', () => {
    const deckBefore = readFileSync(fixture.deckPath, 'utf8');
    // 中身は有効な WebP にして、拒む理由を名前と種類だけにする
    const badExt = path.join(src, 'sym-001.gif');
    const unknownId = path.join(src, 'zzz-999.webp');
    for (const file of [badExt, unknownId]) {
      writeFileSync(file, VALID_VP8_800X16);
    }
    const cases = [
      ['対象外の拡張子', badExt, /Unsupported image extension.*sym-001\.gif/],
      ['カード ID に当たらない名前', unknownId, /any card ID.*zzz-999\.webp/],
      ['存在しないパス', path.join(src, 'sym-001.webp'), /not found/],
      ['ファイルでもディレクトリでもないパス', '/dev/null', /neither/],
    ];
    for (const [label, source, pattern] of cases) {
      for (const flags of [[], ['--dry-run']]) {
        const res = run([source, ...flags], { coachRoot: fixture.root });
        const at = `${label} ${flags.join(' ')}`;
        assert.equal(res.status, 1, `${at}: stdout=${res.stdout}`);
        assert.match(res.stderr, pattern, `${at}: stderr=${res.stderr}`);
        assert.equal(res.stdout, '', `${at}: stdout must be empty`);
        assert.equal(existsSync(fixture.mediaDir), false, at);
        assert.equal(readFileSync(fixture.deckPath, 'utf8'), deckBefore, at);
      }
    }
  });

  it('ディレクトリを渡したときは、カード ID に当たらない画像と対象外の拡張子のファイルを読み飛ばして 0 で終わる', () => {
    writeFileSync(path.join(src, 'zzz-999.webp'), VALID_VP8_800X16);
    writeFileSync(path.join(src, 'sym-001.gif'), VALID_VP8_800X16);

    const res = run([src], { coachRoot: fixture.root });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^No matching card images found/);
    assert.equal(existsSync(fixture.mediaDir), false);
  });

  it('cwebp が出力ファイルを作成しなかった場合はエラー終了し、カード JSON を更新しない', () => {
    const deckBefore = readFileSync(fixture.deckPath, 'utf8');
    const binDir = createFakeCwebp(src, 'process.exit(0);\n');
    writeFileSync(path.join(src, 'sym-001.png'), 'dummy-png');

    const res = run([src], { coachRoot: fixture.root, pathPrefix: binDir });
    assert.equal(res.status, 1, res.stdout);
    assert.match(res.stderr, /sym-001.*存在しません/);
    assert.equal(res.stdout, '');
    assert.equal(readFileSync(fixture.deckPath, 'utf8'), deckBefore);
  });

  it('異常な WebP（0 バイト・不正ヘッダ・不正チャンク・幅 800px 以外）はエラー終了し出力を残さない', () => {
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0,
    ]);
    const riffAvi = makeVp8Webp(800, 600);
    riffAvi.write('AVI ', 8, 'ascii');
    const truncatedRiff = makeVp8Webp(800, 600);
    truncatedRiff.writeUInt32LE(200, 4);
    const cases = [
      ['0 バイト', Buffer.alloc(0), /0 bytes/],
      ['RIFF/WEBP でないファイル', pngHeader, /RIFF\/WEBP ヘッダが不正/],
      ['RIFF だが WEBP でないファイル', riffAvi, /RIFF\/WEBP ヘッダが不正/],
      ['RIFF サイズが実長超過', truncatedRiff, /ファイルサイズを超えて/],
      [
        'VP8 スタートコード不正',
        makeVp8Webp(800, 600, { startCode: [0x00, 0x00, 0x00] }),
        /VP8 スタートコードが不正/,
      ],
      [
        'VP8 キーフレームでない',
        makeVp8Webp(800, 600, { keyFrame: false }),
        /VP8 キーフレーム/,
      ],
      ['VP8 高さ 0', makeVp8Webp(800, 0), /寸法が不正/],
      [
        'VP8L シグネチャ不正',
        makeVp8lWebp(800, 450, { signature: 0x00 }),
        /VP8L シグネチャが不正/,
      ],
      [
        'VP8L バージョン不正',
        makeVp8lWebp(800, 450, { version: 1 }),
        /VP8L バージョンが不正/,
      ],
      [
        'VP8X チャンクサイズ不正',
        makeVp8xWebp(800, 500, { payloadLength: 8 }),
        /VP8X チャンクサイズが不正/,
      ],
      [
        'VP8X に画像データチャンクがない',
        makeVp8xWebp(800, 500),
        /画像データチャンクがありません/,
      ],
      [
        'VP8X の ANMF に画像データチャンクがない',
        makeVp8xWebp(800, 500, {
          extraChunks: [makeChunk('ANMF', Buffer.alloc(16))],
        }),
        /ANMF に画像データチャンクがありません/,
      ],
      [
        'VP8X キャンバス寸法と画像チャンク寸法が不一致',
        makeVp8xWebp(800, 500, {
          extraChunks: [makeVp8Webp(400, 500).subarray(12)],
        }),
        /キャンバス寸法.*一致しません/,
      ],
      ['未対応チャンク', makeRiffWebp('JUNK', Buffer.alloc(10)), /未対応/],
      [
        '幅 800px 未満（400px）',
        makeVp8Webp(400, 300),
        /幅が 800px ではありません/,
      ],
      [
        '幅 800px 超過（1024px）',
        makeVp8Webp(1024, 768),
        /幅が 800px ではありません/,
      ],
    ];

    const deckBefore = readFileSync(fixture.deckPath, 'utf8');
    for (const [label, buf, pattern] of cases) {
      const caseSrc = mkdtempSync(path.join(tmpdir(), 'apply-media-bad-'));
      try {
        writeFileSync(path.join(caseSrc, 'sym-001.webp'), buf);
        const res = run([caseSrc], { coachRoot: fixture.root });
        assert.equal(res.status, 1, `${label}: stdout=${res.stdout}`);
        assert.match(res.stderr, pattern, `${label}: stderr=${res.stderr}`);
        assert.equal(res.stdout, '', `${label}: stdout must be empty`);
        assert.equal(
          existsSync(path.join(fixture.mediaDir, 'sym-001.webp')),
          false,
          `${label}: invalid file must not be written`,
        );
        assert.equal(
          readFileSync(fixture.deckPath, 'utf8'),
          deckBefore,
          `${label}: card JSON must not be modified`,
        );
      } finally {
        rmSync(caseSrc, { recursive: true, force: true });
      }
    }
  });

  it('バッチ内の 2 枚目が不正な場合、1 枚目の画像も残さずカード JSON も書き換えない', () => {
    const deckBefore = readFileSync(fixture.deckPath, 'utf8');
    writeFileSync(path.join(src, 'sym-001.webp'), makeVp8Webp(800, 600));
    writeFileSync(path.join(src, 'sym-002.webp'), makeVp8Webp(400, 300));

    const res = run([src], { coachRoot: fixture.root });
    assert.equal(res.status, 1, res.stdout);
    assert.match(res.stderr, /sym-002.*800px/);
    assert.equal(
      existsSync(path.join(fixture.mediaDir, 'sym-001.webp')),
      false,
    );
    assert.equal(
      existsSync(path.join(fixture.mediaDir, 'sym-002.webp')),
      false,
    );
    assert.equal(readFileSync(fixture.deckPath, 'utf8'), deckBefore);
  });
});
