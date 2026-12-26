#!/usr/bin/env node

/**
 * 画像を一定の幅へ拡大・縮小し、その幅を基準にしたピクセル座標の格子線と目盛りを重ねた検品用 PNG を書き出す CLI。
 * 寸法比・露出長・配置を、候補画像の段階で 1 枚の PNG から数値で読み取るために使う。
 * --crop をつけると、格子線の代わりに、指定した領域だけを拡大した PNG を書き出す（細い線・ノイズ・文字の確認用）。
 *
 * 使い方は `node scripts/grid_preview.mjs --help` で確かめる。
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  formatOptions,
  parseOrExit,
  parseStrictArgs,
  toInteger,
} from './cli_args.mjs';
import { loadChromium } from './render_card_svg.mjs';

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const DEFAULT_OUT_DIR = 'tmp/grid-preview';
/** 表示する幅と、拡大・縮小後の高さ、--crop で切り出す領域の元の解像度での幅と高さの上限（px）。縦に極端に長い画像で、巨大なスクリーンショットを要求しない */
const MAX_SIDE = 8000;
/**
 * EXIF の回転を反映せずに画像を描く CSS。scripts/apply_media.mjs の WebP への変換（cwebp）は回転を反映しないので、
 * 適用後の画像と同じ向き・寸法で検品する
 */
const IGNORE_EXIF_ORIENTATION = 'image-orientation: none;';

/** 画像の外側に取る余白（px）。上と左は目盛りの数値、右と下は端の数値と線がはみ出す分 */
export const GUTTER = { top: 24, left: 44, right: 20, bottom: 12 };

const OPTIONS = {
  out: {
    type: 'string',
    valueName: 'file',
    description: `出力する PNG ファイルのパス（親ディレクトリは自動作成する。既定: ${DEFAULT_OUT_DIR}/<画像のファイル名から拡張子を除いたもの>.png。--crop のときは .crop.png）`,
  },
  width: {
    type: 'string',
    valueName: 'px',
    default: '800',
    description: `画像を表示する幅。座標の目盛りはこの幅を基準にする。--crop のときは切り出した領域をこの幅にする（1〜${MAX_SIDE}）`,
  },
  step: {
    type: 'string',
    valueName: 'px',
    default: '20',
    description: '細い格子線の間隔（1 以上）',
  },
  major: {
    type: 'string',
    valueName: 'px',
    default: '100',
    description:
      '太い格子線の間隔（1 以上）。座標の数値はこの位置に添え、間隔が狭いときは重ならないよう間引く',
  },
  crop: {
    type: 'string',
    valueName: 'x1,y1,x2,y2',
    description: `切り出す領域の左上 (x1, y1) と右下 (x2, y2)。画像の幅・高さに対する 0〜100 の割合（小数可）。領域は元の画像で幅・高さとも ${MAX_SIDE}px まで。格子線と目盛りを重ねず、この領域だけを --width の幅へ拡大して書き出す（--step と --major は使わない）`,
  },
  help: {
    type: 'boolean',
    short: 'h',
    description: 'この使い方を表示して終える（何も書き出さない）',
  },
};

function usage() {
  return [
    'Usage: node scripts/grid_preview.mjs <image> [--out <file>] [--width <px>] [--step <px>] [--major <px>] [--crop <x1,y1,x2,y2>]',
    '',
    `画像（${Object.keys(MIME_BY_EXT).join(' / ')}）を --width の幅へ拡大・縮小し、ピクセル座標の格子線と上辺・左辺の数値を重ねた PNG を書き出す。`,
    '  EXIF の回転は反映しない（apply_media.mjs で WebP に変換した後と同じ向きで描く）。',
    '  座標は拡大・縮小後の画像の左上を (0, 0) とする。出力 PNG は目盛りの余白の分だけ画像より大きい。',
    '  標準出力に、元の寸法（original）・拡大・縮小後の寸法（scaled）・縦横比（aspectRatio）・出力パス（out）を JSON で出す。',
    '  --crop をつけると、格子線と目盛りの代わりに、指定した領域だけを --width の幅へ拡大した PNG を書き出す（余白なし）。',
    '    JSON の aspectRatio の代わりに、切り出した領域（crop: 指定した割合と、元の画像での px の位置・寸法 source。領域を含む最小の整数 px の矩形）を出し、scaled は切り出した領域の拡大後の寸法になる。',
    '',
    'Options:',
    ...formatOptions(OPTIONS),
  ].join('\n');
}

/**
 * --crop の値 `x1,y1,x2,y2` を数にする。要素が 4 つでない、数でない、
 * 0 <= x1 < x2 <= 100 かつ 0 <= y1 < y2 <= 100 を満たさない値では例外を投げる
 */
export function parseCrop(value) {
  const nums = value
    .split(',')
    .map((part) => part.trim())
    .map((part) => (/^\d+(\.\d+)?$/.test(part) ? Number(part) : Number.NaN));
  const [x1, y1, x2, y2] = nums;
  if (!(nums.length === 4 && x1 < x2 && x2 <= 100 && y1 < y2 && y2 <= 100)) {
    throw new Error(
      "Option '--crop' must be x1,y1,x2,y2 in percent with 0 <= x1 < x2 <= 100 and 0 <= y1 < y2 <= 100",
    );
  }
  return { x1, y1, x2, y2 };
}

/** 引数を解釈する。不明な引数、画像の指定が 1 つでないとき、未対応の拡張子、空白だけの値、範囲外の数では例外を投げる */
export function parseArgs(argv) {
  const { values, positionals } = parseStrictArgs(argv, OPTIONS, {
    allowPositionals: true,
  });
  if (values.help) return { help: true };
  if (positionals.length !== 1) {
    throw new Error(
      `Exactly one <image> is required (got ${positionals.length})`,
    );
  }
  const image = positionals[0].trim();
  if (!image) throw new Error('Positional argument is empty');
  const ext = path.extname(image).toLowerCase();
  if (!Object.hasOwn(MIME_BY_EXT, ext)) {
    throw new Error(
      `Unsupported image extension "${ext}" (supported: ${Object.keys(MIME_BY_EXT).join(', ')})`,
    );
  }
  const crop = values.crop === undefined ? null : parseCrop(values.crop);
  const out =
    values.out === undefined
      ? path.join(
          DEFAULT_OUT_DIR,
          `${path.basename(image, path.extname(image))}${crop ? '.crop' : ''}.png`,
        )
      : values.out.trim();
  if (!out) throw new Error("Option '--out' has an empty value");
  return {
    help: false,
    image: path.resolve(image),
    out: path.resolve(out),
    width: toInteger('width', values.width, { min: 1, max: MAX_SIDE }),
    step: toInteger('step', values.step, { min: 1 }),
    major: toInteger('major', values.major, { min: 1 }),
    crop,
  };
}

/** 元の寸法を幅 width へ縦横比を保って拡大・縮小した寸法（整数 px）を返す */
export function scaleToWidth(original, width) {
  return {
    width,
    height: Math.max(1, Math.round((original.height * width) / original.width)),
  };
}

/** 元の寸法の縦横比を、小数第 4 位までに丸めて返す */
export function aspectRatio({ width, height }) {
  const round = (n) => Math.round(n * 10000) / 10000;
  return {
    heightPerWidth: round(height / width),
    widthPerHeight: round(width / height),
  };
}

/**
 * 0 から length までの格子線の位置を昇順で返す。step の倍数と major の倍数に線を引き、
 * major の倍数を太線（major: true）にする
 */
export function gridLines(length, step, major) {
  const lines = [];
  for (let pos = 0; pos <= length; pos += 1) {
    const isMajor = pos % major === 0;
    if (isMajor || pos % step === 0) lines.push({ pos, major: isMajor });
  }
  return lines;
}

/** 座標の数値どうしが重ならずに読める最小の間隔（px）。12px の等幅で 4 桁までの幅と、1 行の高さ */
const LABEL_MIN_GAP = { x: 40, y: 16 };

/** 座標の数値を添える間隔。major の倍数のうち、minGap 以上になる最小のもの */
export function labelStep(major, minGap) {
  return major * Math.ceil(minGap / major);
}

/** 幅 size.width・高さ size.height で表示した画像に、格子線と座標の数値を重ねる HTML を組み立てる */
export function buildGridHtml({ src, size, step, major }) {
  const { top, left, right, bottom } = GUTTER;
  const totalWidth = left + size.width + right;
  const totalHeight = top + size.height + bottom;
  const svg = [];
  const line = (x1, y1, x2, y2, isMajor) =>
    svg.push(
      `<line class="${isMajor ? 'major' : 'minor'}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`,
    );
  for (const { pos, major: isMajor } of gridLines(size.width, step, major)) {
    const x = left + pos;
    line(x, top, x, top + size.height, isMajor);
    if (pos % labelStep(major, LABEL_MIN_GAP.x) === 0) {
      svg.push(
        `<text class="label-x" x="${x}" y="${top - 7}" text-anchor="middle">${pos}</text>`,
      );
    }
  }
  for (const { pos, major: isMajor } of gridLines(size.height, step, major)) {
    const y = top + pos;
    line(left, y, left + size.width, y, isMajor);
    if (pos % labelStep(major, LABEL_MIN_GAP.y) === 0) {
      svg.push(
        `<text class="label-y" x="${left - 6}" y="${y}" text-anchor="end" dominant-baseline="central">${pos}</text>`,
      );
    }
  }

  return `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <style>
body { margin: 0; background: #ffffff; }
#grid-root {
  position: relative;
  width: ${totalWidth}px;
  height: ${totalHeight}px;
  background: #ffffff;
}
#grid-root > img {
  position: absolute;
  top: ${top}px;
  left: ${left}px;
  width: ${size.width}px;
  height: ${size.height}px;
  display: block;
  ${IGNORE_EXIF_ORIENTATION}
}
#grid-root > svg { position: absolute; top: 0; left: 0; }
line { shape-rendering: crispEdges; }
line.minor { stroke: rgba(0, 190, 255, 0.45); stroke-width: 1; }
line.major { stroke: rgba(255, 0, 100, 0.85); stroke-width: 2; }
text {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  font-weight: 700;
  fill: #0f172a;
}
    </style>
  </head>
  <body>
    <main id="grid-root">
      <img alt="" src="${src}" />
      <svg width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}">
        ${svg.join('\n        ')}
      </svg>
    </main>
  </body>
</html>`;
}

/** 割合から求めた px の位置で、浮動小数の誤差と見なす大きさ（px） */
const PX_EPSILON = 1e-9;

/**
 * 元の寸法 original の画像から crop（0〜100 の割合）で切り出す領域を、元の画像での px（source。領域を含む最小の整数 px の矩形）と、
 * 幅 width へ縦横比を保って拡大・縮小したときの寸法（size）で返す
 */
export function cropGeometry(original, crop, width) {
  // 16.1% のような割合の積に出る浮動小数の誤差（PX_EPSILON 未満）では、端を 1px 外へ広げない
  const start = (length, percent) =>
    Math.floor((length * percent) / 100 + PX_EPSILON);
  const end = (length, percent) =>
    Math.ceil((length * percent) / 100 - PX_EPSILON);
  // 誤差と区別できないほど小さい領域も、画像の中の 1px にする
  const x = Math.min(start(original.width, crop.x1), original.width - 1);
  const y = Math.min(start(original.height, crop.y1), original.height - 1);
  const source = {
    x,
    y,
    width: Math.max(1, end(original.width, crop.x2) - x),
    height: Math.max(1, end(original.height, crop.y2) - y),
  };
  return { source, size: scaleToWidth(source, width) };
}

/**
 * 画像の source の領域だけを、元の解像度のまま（拡大・縮小せずに）表示する HTML を組み立てる。
 * 画像全体を拡大してから隠すと、補間で領域の外の画素が端に混ざり、極小の領域では画像の寸法が Chromium の上限を超えるので、先に切り出す
 */
export function buildCropSourceHtml({ src, source }) {
  return `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <style>
body { margin: 0; background: #ffffff; }
#crop-source {
  position: relative;
  overflow: hidden;
  width: ${source.width}px;
  height: ${source.height}px;
}
#crop-source > img {
  position: absolute;
  top: ${-source.y}px;
  left: ${-source.x}px;
  display: block;
  ${IGNORE_EXIF_ORIENTATION}
}
    </style>
  </head>
  <body>
    <main id="crop-source">
      <img alt="" src="${src}" />
    </main>
  </body>
</html>`;
}

/** 切り出した画像 src を、格子線と目盛りを重ねずに size の寸法で表示する HTML を組み立てる */
export function buildCropHtml({ src, size }) {
  return `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <style>
body { margin: 0; background: #ffffff; }
#grid-root {
  display: block;
  width: ${size.width}px;
  height: ${size.height}px;
}
    </style>
  </head>
  <body>
    <img id="grid-root" alt="" src="${src}" />
  </body>
</html>`;
}

/**
 * page に画像の source の領域を元の解像度で描き、その PNG を data URL で返す。
 * 領域の幅か高さが上限を超えるときは、巨大なスクリーンショットを要求せずに例外を投げる
 */
async function captureCropSource(page, src, source) {
  if (source.width > MAX_SIDE || source.height > MAX_SIDE) {
    throw new Error(
      `Crop region is too large: ${source.width}x${source.height} px in the original image (max side ${MAX_SIDE}). Use a narrower --crop`,
    );
  }
  await page.setContent(buildCropSourceHtml({ src, source }), {
    waitUntil: 'load',
  });
  const png = await page.locator('#crop-source').screenshot({ type: 'png' });
  return `data:image/png;base64,${png.toString('base64')}`;
}

/** 画像ファイルを data URL にする。ファイルがなければ例外を投げる */
function readImageAsDataUrl(imagePath) {
  if (!fs.existsSync(imagePath) || !fs.statSync(imagePath).isFile()) {
    throw new Error(`Image file not found: ${imagePath}`);
  }
  const mime = MIME_BY_EXT[path.extname(imagePath).toLowerCase()];
  return `data:${mime};base64,${fs.readFileSync(imagePath).toString('base64')}`;
}

/**
 * 出力先が入力の画像と同じファイルなら例外を投げる。既定の出力先に置いた候補画像や、別名（シンボリックリンク、
 * 大文字・小文字だけが違うパス）で指した画像を、格子線つきの PNG で上書きしないよう、パスではなくファイルの実体で比べる
 */
function assertOutIsNotImage(imagePath, outPath) {
  const out = fs.statSync(outPath, {
    throwIfNoEntry: false,
    bigint: true,
  });
  if (!out) return;
  // inode が Number の精度を超えるファイルシステムで、別のファイルを同じと見なさない
  const image = fs.statSync(imagePath, { bigint: true });
  if (out.dev === image.dev && out.ino === image.ino) {
    throw new Error(
      `Output would overwrite the input image: ${outPath} (use --out)`,
    );
  }
}

/** 画像を EXIF の回転を反映せずに page へ置き、その寸法を返す。画像として読めなければ例外を投げる */
async function measureImage(page, src, imagePath) {
  await page.setContent(
    `<img id="probe" alt="" style="${IGNORE_EXIF_ORIENTATION}" src="${src}" />`,
    {
      waitUntil: 'load',
    },
  );
  // 寸法はヘッダーだけで決まるので、画素データまで読めることを createImageBitmap で確かめる
  const { decodable, ...original } = await page.evaluate(async () => {
    const img = document.getElementById('probe');
    const decodable = await fetch(img.src)
      .then((res) => res.blob())
      .then((blob) => createImageBitmap(blob))
      .then(
        () => true,
        () => false,
      );
    // naturalWidth・naturalHeight は CSS の指定にかかわらず EXIF の回転後の値になるので、回転を反映せずに置いた寸法を読む
    const rect = img.getBoundingClientRect();
    return { width: rect.width, height: rect.height, decodable };
  });
  if (!(decodable && original.width > 0 && original.height > 0)) {
    throw new Error(`Cannot decode image: ${imagePath}`);
  }
  return original;
}

/**
 * 画像に格子線と目盛りを重ねた PNG（opts.crop があれば、その領域だけを拡大した PNG）を opts.out へ保存し、標準出力に出す内容
 * （元の寸法・拡大・縮小後の寸法・縦横比・出力パス。opts.crop があれば縦横比の代わりに切り出した領域）を返す。画像として読めないファイル、入力の画像と同じ出力先、拡大・縮小後の高さが上限を超える画像、
 * 元の解像度での幅か高さが上限を超える opts.crop の領域では例外を投げる
 */
export async function renderGridPreview(opts, { chromium } = {}) {
  const src = readImageAsDataUrl(opts.image);
  assertOutIsNotImage(opts.image, opts.out);
  const browserType = chromium ?? loadChromium();
  const browser = await browserType.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1024, height: 800 },
      // 出力 PNG の 1px を目盛りの 1px に一致させる
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const original = await measureImage(page, src, opts.image);
    const cropped = opts.crop
      ? cropGeometry(original, opts.crop, opts.width)
      : null;
    const size = cropped?.size ?? scaleToWidth(original, opts.width);
    if (size.height > MAX_SIDE) {
      throw new Error(
        `Scaled image is too tall: ${size.width}x${size.height} (max height ${MAX_SIDE}). Use a smaller --width`,
      );
    }
    await page.setContent(
      cropped
        ? buildCropHtml({
            src: await captureCropSource(page, src, cropped.source),
            size,
          })
        : buildGridHtml({ src, size, step: opts.step, major: opts.major }),
      { waitUntil: 'load' },
    );
    fs.mkdirSync(path.dirname(opts.out), { recursive: true });
    await page.locator('#grid-root').screenshot({
      path: opts.out,
      type: 'png',
    });
    return {
      image: opts.image,
      original,
      scaled: size,
      ...(cropped
        ? { crop: { ...opts.crop, source: cropped.source } }
        : { aspectRatio: aspectRatio(original) }),
      out: opts.out,
    };
  } finally {
    await browser.close();
  }
}

async function main() {
  const opts = parseOrExit(parseArgs, usage);
  try {
    console.log(JSON.stringify(await renderGridPreview(opts), null, 2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
