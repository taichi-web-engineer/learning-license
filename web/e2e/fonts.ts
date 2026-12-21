import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

const FONT_CSS_PATH = fileURLToPath(
  import.meta.resolve('@fontsource-variable/noto-sans-jp/index.css'),
);
const FONT_FILES_DIR = path.join(path.dirname(FONT_CSS_PATH), 'files');
const GSTATIC_ORIGIN = 'https://fonts.gstatic.com';
const GSTATIC_PREFIX = `${GSTATIC_ORIGIN}/local/noto-sans-jp/`;
// フォントは CORS で取得されるので、page.setContent の文書（オリジンは null）からも読めるよう許可する
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };

let fontFaceCss: Promise<string> | undefined;

/** 本番の Google Fonts と同じ family 名で、パッケージのフォントを gstatic の URL から読む @font-face */
function loadFontFaceCss(): Promise<string> {
  fontFaceCss ??= readFile(FONT_CSS_PATH, 'utf8').then((css) =>
    css
      .replaceAll("'Noto Sans JP Variable'", "'Noto Sans JP'")
      .replaceAll('url(./files/', `url(${GSTATIC_PREFIX}`),
  );
  return fontFaceCss;
}

/**
 * Google Fonts への要求を、@fontsource-variable/noto-sans-jp のローカルファイルで応答する。
 * OS のフォントで描画すると macOS と Linux（CI）で文字幅が変わり、レイアウト・コントラスト検査の結果が OS によって変わるため。
 * 要求はすべてここで応答または遮断し、外部への通信は発生させない（JetBrains Mono・Space Grotesk は OS のフォントのまま）
 */
export async function routeFontsLocally(page: Page): Promise<void> {
  await page.route('https://fonts.googleapis.com/**', async (route) =>
    route.fulfill({ contentType: 'text/css', body: await loadFontFaceCss() }),
  );
  await page.route(`${GSTATIC_ORIGIN}/**`, (route) => {
    const url = route.request().url();
    if (!url.startsWith(GSTATIC_PREFIX)) return route.abort();
    return route.fulfill({
      path: path.join(FONT_FILES_DIR, path.basename(new URL(url).pathname)),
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
