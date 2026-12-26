import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  aspectRatio,
  buildCropHtml,
  buildCropSourceHtml,
  buildGridHtml,
  cropGeometry,
  GUTTER,
  gridLines,
  labelStep,
  parseArgs,
  renderGridPreview,
  scaleToWidth,
} from './grid_preview.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'grid_preview.mjs');

function runCli(args, cwd) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    cwd,
  });
}

/**
 * 偽の Chromium。page.evaluate に渡された関数を、寸法 natural の画像を載せたページに見立てた
 * document・fetch・createImageBitmap のもとで実行する（natural.decodable が false なら画素データの読み取りが失敗する）。
 * #grid-root のスクリーンショットで onScreenshot を呼ぶ。#crop-source のスクリーンショットは 'cropped-png' の Buffer を返す
 */
function createFakeChromium(natural, onScreenshot = () => {}) {
  const calls = {
    contextOpts: null,
    htmls: [],
    screenshotOpts: null,
    closed: false,
  };
  const chromium = {
    async launch() {
      return {
        async newContext(opts) {
          calls.contextOpts = opts;
          return {
            async newPage() {
              return {
                async setContent(html) {
                  calls.htmls.push(html);
                },
                async evaluate(fn) {
                  const saved = {
                    document: globalThis.document,
                    fetch: globalThis.fetch,
                    createImageBitmap: globalThis.createImageBitmap,
                  };
                  Object.assign(globalThis, {
                    document: {
                      getElementById: (id) =>
                        id === 'probe'
                          ? {
                              src: 'data:,',
                              getBoundingClientRect: () => ({
                                width: natural.width,
                                height: natural.height,
                              }),
                            }
                          : null,
                    },
                    fetch: async () => ({ blob: async () => 'blob' }),
                    createImageBitmap: async () => {
                      if (natural.decodable === false) {
                        throw new Error('could not be decoded');
                      }
                    },
                  });
                  try {
                    return await fn();
                  } finally {
                    Object.assign(globalThis, saved);
                  }
                },
                locator(selector) {
                  if (selector === '#crop-source') {
                    return {
                      async screenshot(opts) {
                        calls.cropSourceOpts = opts;
                        return Buffer.from('cropped-png');
                      },
                    };
                  }
                  assert.equal(selector, '#grid-root');
                  return {
                    async screenshot(opts) {
                      calls.screenshotOpts = opts;
                      await onScreenshot(opts);
                    },
                  };
                },
              };
            },
          };
        },
        async close() {
          calls.closed = true;
        },
      };
    },
  };
  return { chromium, calls };
}

describe('grid_preview.mjs の CLI 引数と異常系', () => {
  let tmp;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(tmpdir(), 'grid-preview-cli-'));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  for (const flag of ['--help', '-h']) {
    it(`${flag} は画像の指定なしでも使い方を出して 0 で終わり、出力を作らない`, () => {
      const res = runCli([flag], tmp);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /^Usage: .*<image>/);
      assert.match(res.stdout, /^ {2}--out <file> +\S/m);
      assert.match(res.stdout, /^ {2}--width <px> +\S.*既定: 800/m);
      assert.match(res.stdout, /^ {2}--step <px> +\S.*既定: 20/m);
      assert.match(res.stdout, /^ {2}--major <px> +\S.*既定: 100/m);
      assert.match(res.stdout, /^ {2}--crop <x1,y1,x2,y2> +\S/m);
      assert.match(res.stdout, /^ {2}-h, --help +\S/m);
      assert.deepEqual(fs.readdirSync(tmp), []);
    });
  }

  it('画像の指定がないときはエラーと使い方を出して 1 で終わる', () => {
    const res = runCli([], tmp);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*<image>/);
    assert.match(res.stderr, /Usage: /);
  });

  it('存在しない画像を渡すとエラーを出して 1 で終わり、出力先のディレクトリも作らない', () => {
    const res = runCli(['missing.webp'], tmp);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: Image file not found: .*missing\.webp/);
    assert.deepEqual(fs.readdirSync(tmp), []);
  });

  it('未対応の拡張子はファイルが存在してもエラーと使い方を出して 1 で終わる', () => {
    fs.writeFileSync(path.join(tmp, 'figure.gif'), 'GIF89a');
    const res = runCli(['figure.gif'], tmp);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: Unsupported image extension "\.gif"/);
    assert.match(res.stderr, /Usage: /);
  });

  it('不明なオプションはエラーを出して 1 で終わる', () => {
    const res = runCli(['a.png', '--scale', '2'], tmp);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*--scale/);
  });

  it('画像を 2 つ渡すと拒む', () => {
    assert.throws(() => parseArgs(['a.png', 'b.png']), /Exactly one <image>/);
  });

  for (const [name, value] of [
    ['width', '0'],
    ['width', '8001'],
    ['width', '12.5'],
    ['step', '0'],
    ['step', 'abc'],
    ['major', '-100'],
    ['major', '0'],
  ]) {
    it(`--${name} ${value} は整数の範囲外として拒む`, () => {
      assert.throws(
        () => parseArgs(['a.png', `--${name}=${value}`]),
        new RegExp(`--${name}.*must be an integer`),
      );
    });
  }

  it('既定の出力先が入力の画像そのものになるときは、上書きせずに 1 で終わる', () => {
    const dir = path.join(tmp, 'tmp', 'grid-preview');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'candidate.png'), 'original');
    const res = runCli(['tmp/grid-preview/candidate.png'], tmp);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: Output would overwrite the input image/);
    assert.equal(
      fs.readFileSync(path.join(dir, 'candidate.png'), 'utf8'),
      'original',
    );
  });

  it('--out が入力の画像を指すシンボリックリンクのときも、上書きせずに 1 で終わる', () => {
    fs.writeFileSync(path.join(tmp, 'candidate.png'), 'original');
    fs.symlinkSync(
      path.join(tmp, 'candidate.png'),
      path.join(tmp, 'alias.png'),
    );
    const res = runCli(['candidate.png', '--out', 'alias.png'], tmp);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: Output would overwrite the input image/);
    assert.equal(
      fs.readFileSync(path.join(tmp, 'candidate.png'), 'utf8'),
      'original',
    );
  });

  it('--out が空白だけのときは拒む', () => {
    assert.throws(() => parseArgs(['a.png', '--out', '   ']), /--out.*empty/);
  });

  it('画像だけを渡すと、既定の幅 800・間隔 20/100 と tmp/grid-preview/<拡張子を除いた名前>.png を返す', () => {
    assert.deepEqual(parseArgs(['web/public/media/cards/rs-008.webp']), {
      help: false,
      image: path.resolve('web/public/media/cards/rs-008.webp'),
      out: path.resolve('tmp/grid-preview/rs-008.png'),
      width: 800,
      step: 20,
      major: 100,
      crop: null,
    });
  });

  it('大文字の拡張子を受け付け、指定した出力先と数値を返す', () => {
    assert.deepEqual(
      parseArgs([
        'shot.JPG',
        '--out',
        'o/x.png',
        '--width',
        '400',
        '--step',
        '10',
        '--major',
        '50',
      ]),
      {
        help: false,
        image: path.resolve('shot.JPG'),
        out: path.resolve('o/x.png'),
        width: 400,
        step: 10,
        major: 50,
        crop: null,
      },
    );
  });

  it('--crop は小数を含む 0〜100 の割合を数にし、既定の出力先を入力と衝突しない <名前>.crop.png にする', () => {
    const opts = parseArgs([
      'tmp/grid-preview/wt-008.png',
      '--crop',
      '0,12.5,100,80',
    ]);
    assert.deepEqual(opts.crop, { x1: 0, y1: 12.5, x2: 100, y2: 80 });
    assert.equal(opts.out, path.resolve('tmp/grid-preview/wt-008.crop.png'));
  });

  it('--crop と --out を併せて渡すと、指定した出力先を使う', () => {
    const opts = parseArgs([
      'a.png',
      '--crop',
      '15,45,65,80',
      '--out',
      'o/x.png',
    ]);
    assert.equal(opts.out, path.resolve('o/x.png'));
  });

  for (const [why, value] of [
    ['要素が 3 つ', '0,0,100'],
    ['要素が 5 つ', '0,0,50,50,60'],
    ['x1 と x2 が同じ', '50,0,50,10'],
    ['x1 と x2 が逆転', '60,0,50,10'],
    ['y1 と y2 が同じ', '0,50,10,50'],
    ['y1 と y2 が逆転', '0,60,10,50'],
    ['x2 が 100 を超える', '0,0,100.1,50'],
    ['y2 が 100 を超える', '0,0,50,100.1'],
    ['負の値', '-1,0,50,50'],
    ['数でない値', '0,0,abc,50'],
    ['指数表記', '0,0,1e1,50'],
    ['空の要素', '0,,50,50'],
  ]) {
    it(`--crop ${value}（${why}）は拒む`, () => {
      assert.throws(
        () => parseArgs(['a.png', `--crop=${value}`]),
        /--crop.*must be x1,y1,x2,y2/,
      );
    });
  }
});

describe('scaleToWidth と aspectRatio', () => {
  it('縦横比を保って幅 800 へ拡大し、高さを整数に丸める', () => {
    assert.deepEqual(scaleToWidth({ width: 400, height: 300 }, 800), {
      width: 800,
      height: 600,
    });
    assert.deepEqual(scaleToWidth({ width: 1536, height: 1024 }, 800), {
      width: 800,
      height: 533,
    });
  });

  it('height / width と width / height を小数第 4 位までで返す', () => {
    assert.deepEqual(aspectRatio({ width: 800, height: 600 }), {
      heightPerWidth: 0.75,
      widthPerHeight: 1.3333,
    });
  });
});

describe('gridLines', () => {
  it('0 と終端を含め、step ごとに細線、major の倍数を太線にする', () => {
    assert.deepEqual(gridLines(100, 50, 100), [
      { pos: 0, major: true },
      { pos: 50, major: false },
      { pos: 100, major: true },
    ]);
  });

  it('major が step の倍数でなくても major の位置に太線を引く', () => {
    assert.deepEqual(gridLines(100, 30, 100), [
      { pos: 0, major: true },
      { pos: 30, major: false },
      { pos: 60, major: false },
      { pos: 90, major: false },
      { pos: 100, major: true },
    ]);
  });
});

describe('buildGridHtml', () => {
  const html = buildGridHtml({
    src: 'data:image/png;base64,AAAA',
    size: { width: 200, height: 100 },
    step: 50,
    major: 100,
  });

  it('画像を余白の分だけずらし、指定した寸法で表示する', () => {
    assert.ok(html.includes('<img alt="" src="data:image/png;base64,AAAA" />'));
    assert.match(
      html,
      new RegExp(
        `#grid-root > img \\{[^}]*top: ${GUTTER.top}px;[^}]*left: ${GUTTER.left}px;[^}]*width: 200px;[^}]*height: 100px;`,
      ),
    );
  });

  it('縦線を画像の左端からの座標に引き、太線の位置にだけ上辺の数値を添える', () => {
    const x100 = GUTTER.left + 100;
    const x50 = GUTTER.left + 50;
    const bottom = GUTTER.top + 100;
    assert.ok(
      html.includes(
        `<line class="major" x1="${x100}" y1="${GUTTER.top}" x2="${x100}" y2="${bottom}" />`,
      ),
    );
    assert.ok(
      html.includes(
        `<line class="minor" x1="${x50}" y1="${GUTTER.top}" x2="${x50}" y2="${bottom}" />`,
      ),
    );
    assert.deepEqual(
      [...html.matchAll(/class="label-x" x="(\d+)"[^>]*>(\d+)</g)].map((m) => [
        Number(m[1]),
        m[2],
      ]),
      [
        [GUTTER.left, '0'],
        [x100, '100'],
        [GUTTER.left + 200, '200'],
      ],
    );
  });

  it('横線を画像の上端からの座標に引き、太線の位置にだけ左辺の数値を添える', () => {
    const y50 = GUTTER.top + 50;
    assert.ok(
      html.includes(
        `<line class="minor" x1="${GUTTER.left}" y1="${y50}" x2="${GUTTER.left + 200}" y2="${y50}" />`,
      ),
    );
    assert.deepEqual(
      [...html.matchAll(/class="label-y"[^>]* y="(\d+)"[^>]*>(\d+)</g)].map(
        (m) => [Number(m[1]), m[2]],
      ),
      [
        [GUTTER.top, '0'],
        [GUTTER.top + 100, '100'],
      ],
    );
  });
});

describe('cropGeometry', () => {
  it('割合を元の画像の px に直し、切り出した領域を幅 400 へ縦横比を保って拡大・縮小する', () => {
    assert.deepEqual(
      cropGeometry(
        { width: 1600, height: 1000 },
        { x1: 25, y1: 10, x2: 75, y2: 40 },
        400,
      ),
      {
        source: { x: 400, y: 100, width: 800, height: 300 },
        size: { width: 400, height: 150 },
      },
    );
  });

  it('px の境界に乗らない領域は、領域を含む最小の整数 px の矩形に広げる', () => {
    assert.deepEqual(
      cropGeometry(
        { width: 800, height: 598 },
        { x1: 15.1, y1: 45, x2: 65.1, y2: 80 },
        800,
      ).source,
      { x: 120, y: 269, width: 401, height: 210 },
    );
  });

  it('px の境界に乗る領域は、割合の積の浮動小数の誤差で 1px 広げない', () => {
    // 1000 * 32.3 / 100 は 322.99999999999994、1000 * 16.1 / 100 は 161.00000000000003 になる
    assert.deepEqual(
      cropGeometry(
        { width: 1000, height: 1000 },
        { x1: 32.3, y1: 0, x2: 50, y2: 16.1 },
        177,
      ).source,
      { x: 323, y: 0, width: 177, height: 161 },
    );
  });

  for (const [where, crop, source] of [
    [
      'px の境界の直後',
      { x1: 50, y1: 50, x2: 50.00000001, y2: 50.00000001 },
      { x: 500, y: 500, width: 1, height: 1 },
    ],
    [
      'px の境界の直前',
      { x1: 49.99999999, y1: 49.99999999, x2: 50, y2: 50 },
      { x: 499, y: 499, width: 1, height: 1 },
    ],
    [
      '浮動小数の誤差と区別できない幅',
      { x1: 50, y1: 50, x2: 50.00000000000001, y2: 50.00000000000001 },
      { x: 500, y: 500, width: 1, height: 1 },
    ],
    [
      '右端・下端に接し、誤差と区別できない幅',
      { x1: 99.9999999999999, y1: 99.9999999999999, x2: 100, y2: 100 },
      { x: 999, y: 999, width: 1, height: 1 },
    ],
  ]) {
    it(`1px に満たない領域（${where}）は、その領域のある画像の中の 1px にする`, () => {
      assert.deepEqual(cropGeometry({ width: 1000, height: 1000 }, crop, 800), {
        source,
        size: { width: 800, height: 800 },
      });
    });
  }
});

describe('buildCropSourceHtml と buildCropHtml', () => {
  it('切り出す領域の寸法の枠からはみ出す分を隠し、画像を元の解像度のまま、領域の左上が枠の左上に来るようにずらす', () => {
    const html = buildCropSourceHtml({
      src: 'data:image/png;base64,AAAA',
      source: { x: 400, y: 100, width: 800, height: 300 },
    });
    assert.ok(html.includes('<img alt="" src="data:image/png;base64,AAAA" />'));
    assert.match(
      html,
      /#crop-source \{[^}]*overflow: hidden;[^}]*width: 800px;[^}]*height: 300px;/,
    );
    const imgRule = html.match(/#crop-source > img \{([^}]*)\}/)[1];
    assert.match(
      imgRule,
      /top: -100px;[^}]*left: -400px;[^}]*image-orientation: none;/,
    );
    assert.doesNotMatch(imgRule, /width|height/);
  });

  it('切り出した画像を、格子線と目盛りを重ねずに指定した寸法で表示する', () => {
    const html = buildCropHtml({
      src: 'data:image/png;base64,BBBB',
      size: { width: 400, height: 150 },
    });
    assert.ok(
      html.includes(
        '<img id="grid-root" alt="" src="data:image/png;base64,BBBB" />',
      ),
    );
    assert.match(html, /#grid-root \{[^}]*width: 400px;[^}]*height: 150px;/);
    assert.doesNotMatch(html, /<svg|<line|<text/);
  });
});

describe('座標の数値の間引き', () => {
  it('間隔が十分なら major ごと、狭いなら重ならない最小の major の倍数ごとにする', () => {
    assert.equal(labelStep(100, 40), 100);
    assert.equal(labelStep(40, 40), 40);
    assert.equal(labelStep(10, 40), 40);
    assert.equal(labelStep(30, 40), 60);
  });

  it('--major 10 では太線を 10px ごとに引いたまま、上辺の数値を 40px、左辺の数値を 20px ごとに間引く', () => {
    const html = buildGridHtml({
      src: 'data:image/png;base64,AAAA',
      size: { width: 80, height: 40 },
      step: 5,
      major: 10,
    });
    assert.equal(html.match(/<line class="major"/g).length, 9 + 5);
    assert.deepEqual(
      [...html.matchAll(/class="label-x"[^>]*>(\d+)</g)].map((m) => m[1]),
      ['0', '40', '80'],
    );
    assert.deepEqual(
      [...html.matchAll(/class="label-y"[^>]*>(\d+)</g)].map((m) => m[1]),
      ['0', '20', '40'],
    );
  });
});

describe('renderGridPreview', () => {
  let tmp;
  let image;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(tmpdir(), 'grid-preview-png-'));
    image = path.join(tmp, 'candidate.webp');
    fs.writeFileSync(image, 'fake-webp');
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const optsFor = (out) => ({ image, out, width: 800, step: 20, major: 100 });

  it('等倍（deviceScaleFactor: 1）で描き、親ディレクトリを作って PNG を保存し、寸法と縦横比を返す', async () => {
    const out = path.join(tmp, 'deep', 'dir', 'candidate.png');
    const { chromium, calls } = createFakeChromium(
      { width: 1600, height: 1200 },
      (opts) => fs.writeFileSync(opts.path, 'fake-png'),
    );

    const result = await renderGridPreview(optsFor(out), { chromium });

    assert.deepEqual(result, {
      image,
      original: { width: 1600, height: 1200 },
      scaled: { width: 800, height: 600 },
      aspectRatio: { heightPerWidth: 0.75, widthPerHeight: 1.3333 },
      out,
    });
    assert.equal(calls.contextOpts.deviceScaleFactor, 1);
    const dataUrl = `data:image/webp;base64,${Buffer.from('fake-webp').toString('base64')}`;
    assert.ok(calls.htmls.at(-1).includes(`src="${dataUrl}"`));
    assert.match(calls.htmls.at(-1), /#grid-root > img \{[^}]*height: 600px;/);
    assert.deepEqual(calls.screenshotOpts, { path: out, type: 'png' });
    assert.equal(fs.readFileSync(out, 'utf8'), 'fake-png');
    assert.equal(calls.closed, true);
  });

  it('crop があれば、格子線なしでその領域だけを描き、縦横比の代わりに切り出した領域を返す', async () => {
    const out = path.join(tmp, 'candidate.crop.png');
    const { chromium, calls } = createFakeChromium({
      width: 1600,
      height: 1000,
    });
    const crop = { x1: 25, y1: 10, x2: 75, y2: 40 };

    const result = await renderGridPreview(
      { ...optsFor(out), width: 400, crop },
      { chromium },
    );

    assert.deepEqual(result, {
      image,
      original: { width: 1600, height: 1000 },
      scaled: { width: 400, height: 150 },
      crop: { ...crop, source: { x: 400, y: 100, width: 800, height: 300 } },
      out,
    });
    assert.equal(calls.htmls.length, 3);
    assert.match(calls.htmls[1], /#crop-source > img \{[^}]*left: -400px;/);
    assert.deepEqual(calls.cropSourceOpts, { type: 'png' });
    const croppedUrl = `data:image/png;base64,${Buffer.from('cropped-png').toString('base64')}`;
    assert.ok(
      calls.htmls[2].includes(
        `<img id="grid-root" alt="" src="${croppedUrl}" />`,
      ),
    );
    assert.match(calls.htmls[2], /#grid-root \{[^}]*height: 150px;/);
    assert.doesNotMatch(calls.htmls[2], /<line/);
    assert.deepEqual(calls.screenshotOpts, { path: out, type: 'png' });
  });

  it('crop で切り出した領域の拡大後の高さが上限を超えるときは、描画せずに失敗する', async () => {
    const { chromium, calls } = createFakeChromium({
      width: 100,
      height: 2000,
    });
    await assert.rejects(
      () =>
        renderGridPreview(
          {
            ...optsFor(path.join(tmp, 'never', 'x.png')),
            crop: { x1: 0, y1: 0, x2: 10, y2: 100 },
          },
          { chromium },
        ),
      /too tall: 800x160000 /,
    );
    assert.equal(calls.htmls.length, 1);
  });

  for (const [side, natural, width] of [
    ['幅', { width: 9000, height: 100 }, 800],
    ['高さ', { width: 100, height: 9000 }, 8],
  ]) {
    it(`crop で切り出す領域の元の解像度での${side}が上限を超えるときは、出力が上限に収まっても、撮影せずに --crop を狭めるよう伝えて失敗する`, async () => {
      const { chromium, calls } = createFakeChromium(natural);
      await assert.rejects(
        () =>
          renderGridPreview(
            {
              ...optsFor(path.join(tmp, 'never', 'x.png')),
              width,
              crop: { x1: 0, y1: 0, x2: 100, y2: 100 },
            },
            { chromium },
          ),
        new RegExp(
          `Crop region is too large: ${natural.width}x${natural.height} px .*narrower --crop`,
        ),
      );
      assert.equal(calls.cropSourceOpts, undefined);
      assert.equal(fs.existsSync(path.join(tmp, 'never')), false);
    });
  }

  it('全体では高さが上限を超える画像も、crop で切り出した領域が収まれば描く', async () => {
    const { chromium, calls } = createFakeChromium({ width: 1, height: 11 });
    const result = await renderGridPreview(
      {
        ...optsFor(path.join(tmp, 'x.png')),
        crop: { x1: 0, y1: 0, x2: 100, y2: 50 },
      },
      { chromium },
    );
    assert.deepEqual(result.scaled, { width: 800, height: 4800 });
    assert.notEqual(calls.screenshotOpts, null);
  });

  it('画像として読めないファイルでは、出力先を作らずに失敗し、ブラウザを閉じる', async () => {
    const out = path.join(tmp, 'never', 'candidate.png');
    const { chromium, calls } = createFakeChromium({ width: 0, height: 0 });

    await assert.rejects(
      () => renderGridPreview(optsFor(out), { chromium }),
      /Cannot decode image: .*candidate\.webp/,
    );
    assert.equal(calls.screenshotOpts, null);
    assert.equal(fs.existsSync(path.dirname(out)), false);
    assert.equal(calls.closed, true);
  });

  it('寸法は読めても画素データを読めない画像では、出力先を作らずに失敗する', async () => {
    const out = path.join(tmp, 'never', 'candidate.png');
    const { chromium, calls } = createFakeChromium({
      width: 800,
      height: 600,
      decodable: false,
    });

    await assert.rejects(
      () => renderGridPreview(optsFor(out), { chromium }),
      /Cannot decode image: .*candidate\.webp/,
    );
    assert.equal(calls.screenshotOpts, null);
    assert.equal(fs.existsSync(path.dirname(out)), false);
  });

  it('拡大・縮小後の高さが上限を超える画像では、描画せずに --width を下げるよう伝えて失敗する', async () => {
    const out = path.join(tmp, 'never', 'candidate.png');
    const { chromium, calls } = createFakeChromium({ width: 1, height: 11 });

    await assert.rejects(
      () => renderGridPreview(optsFor(out), { chromium }),
      /too tall: 800x8800 .*smaller --width/,
    );
    assert.equal(calls.htmls.length, 1);
    assert.equal(fs.existsSync(path.dirname(out)), false);
  });

  it('高さが上限ちょうどの画像は描く', async () => {
    const { chromium, calls } = createFakeChromium({ width: 1, height: 10 });
    const result = await renderGridPreview(optsFor(path.join(tmp, 'x.png')), {
      chromium,
    });
    assert.deepEqual(result.scaled, { width: 800, height: 8000 });
    assert.notEqual(calls.screenshotOpts, null);
  });

  it('寸法の測定と描画のどちらも、EXIF の回転を反映しない（適用後の WebP と同じ向きにする）', async () => {
    const { chromium, calls } = createFakeChromium({ width: 800, height: 600 });
    await renderGridPreview(optsFor(path.join(tmp, 'x.png')), { chromium });
    assert.equal(calls.htmls.length, 2);
    assert.match(
      calls.htmls[0],
      /<img id="probe"[^>]*image-orientation: none;/,
    );
    assert.match(
      calls.htmls[1],
      /#grid-root > img \{[^}]*image-orientation: none;/,
    );
  });

  it('スクリーンショットの取得で失敗してもブラウザを閉じる', async () => {
    const { chromium, calls } = createFakeChromium(
      { width: 800, height: 600 },
      () => {
        throw new Error('screenshot failed');
      },
    );

    await assert.rejects(
      () => renderGridPreview(optsFor(path.join(tmp, 'x.png')), { chromium }),
      /screenshot failed/,
    );
    assert.equal(calls.closed, true);
  });
});
