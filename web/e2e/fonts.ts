import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

const GSTATIC_ORIGIN = 'https://fonts.gstatic.com';
// フォントは CORS で取得されるので、page.setContent の文書（オリジンは null）からも読めるよう許可する
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
// Google Fonts の css2 は、family に wght を指定しなければ 400 だけを返す
const GOOGLE_FONTS_DEFAULT_WEIGHTS = [400];

/** 本番が Google Fonts から読む family と、同じ字形の @fontsource-variable パッケージ */
const LOCAL_FONTS = [
  {
    family: 'Noto Sans JP',
    css: import.meta.resolve('@fontsource-variable/noto-sans-jp/index.css'),
  },
  {
    family: 'Space Grotesk',
    css: import.meta.resolve('@fontsource-variable/space-grotesk/index.css'),
  },
  {
    family: 'JetBrains Mono',
    css: import.meta.resolve('@fontsource-variable/jetbrains-mono/index.css'),
  },
].map(({ family, css }) => {
  const cssPath = fileURLToPath(css);
  return {
    family,
    cssPath,
    filesDir: path.join(path.dirname(cssPath), 'files'),
    urlPrefix: `${GSTATIC_ORIGIN}/local/${family.replaceAll(' ', '-')}/`,
  };
});

type LocalFont = (typeof LOCAL_FONTS)[number];

/**
 * 本番の Google Fonts と同じ family 名で、パッケージのフォントを gstatic の URL から読む @font-face。
 * css2 は要求された太さごとに太さを固定した @font-face を返すので、可変フォントの @font-face を太さごとに複製して同じ形にする。
 * 本番にない太さ（例: 500・600・700 だけを読む family の 400）が、本番と同じく最寄りの太さで描かれる
 */
async function fontFaceCss(
  font: LocalFont,
  weights: number[],
): Promise<string> {
  const css = (await readFile(font.cssPath, 'utf8'))
    .replaceAll(/font-family: '[^']+';/g, `font-family: '${font.family}';`)
    .replaceAll('url(./files/', `url(${font.urlPrefix}`);
  return weights
    .map((w) => css.replaceAll(/font-weight: [^;]+;/g, `font-weight: ${w};`))
    .join('\n');
}

/** css2 の要求 URL の family（例: `Space Grotesk:wght@500;600;700`）ごとに、本番と同じ family 名の @font-face を返す */
async function stylesheetFor(requestUrl: string): Promise<string> {
  const families = new URL(requestUrl).searchParams.getAll('family');
  const sheets = families.map((spec) => {
    const [family, axes] = spec.split(':');
    const font = LOCAL_FONTS.find((f) => f.family === family);
    // 未対応の family を OS のフォントで描かせると OS によって検査の結果が変わるので、黙って続けずに止める
    if (!font)
      throw new Error(`e2e でローカルに用意していないフォント: ${family}`);
    const weights = axes?.startsWith('wght@')
      ? axes.slice('wght@'.length).split(';').map(Number)
      : GOOGLE_FONTS_DEFAULT_WEIGHTS;
    return fontFaceCss(font, weights);
  });
  return (await Promise.all(sheets)).join('\n');
}

/**
 * Google Fonts への要求を、@fontsource-variable のローカルファイルで応答する。
 * OS のフォントで描画すると macOS と Linux（CI）で文字幅が変わり、レイアウト・コントラスト検査の結果が OS によって変わるため。
 * 要求はすべてここで応答または遮断し、外部への通信は発生させない
 */
export async function routeFontsLocally(page: Page): Promise<void> {
  await page.route('https://fonts.googleapis.com/**', async (route) =>
    route.fulfill({
      contentType: 'text/css',
      body: await stylesheetFor(route.request().url()),
    }),
  );
  await page.route(`${GSTATIC_ORIGIN}/**`, (route) => {
    const url = route.request().url();
    const font = LOCAL_FONTS.find((f) => url.startsWith(f.urlPrefix));
    if (!font) return route.abort();
    return route.fulfill({
      path: path.join(font.filesDir, path.basename(new URL(url).pathname)),
      headers: CORS_HEADERS,
    });
  });
}

/**
 * 表示中の文字に要るフォントの読み込みを待つ。@font-face は unicode-range ごとに分かれていて、
 * 画面に初めて出た文字の分だけを遅れて読むため、文字の寸法や位置を測る前に毎回呼ぶ
 */
export async function waitForFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // レイアウトを確定させて、表示中の文字が要るフォントの読み込みを始めさせてから待つ
    document.body.getBoundingClientRect();
    await document.fonts.ready;
  });
}
