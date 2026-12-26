import { expect, type Locator } from '@playwright/test';

// 並列実行の高負荷では画像の読み込みが Playwright 既定の 5,000ms を一時的に超えるので、遅いだけの読み込みで落とさない上限にする
const IMAGE_LOAD_TIMEOUT_MS = 15_000;

/**
 * 対象画像の読み込み完了（naturalWidth > 0）を待ち、表示されていることを確かめる。
 * loading="lazy" の画像は画面外では読み込みが始まらないので、先に画面内へスクロールする。
 * 寸法の指定がない画像は読み込むまで高さ 0 で不可視なので、表示の確認は読み込みの後に置く。
 * 時間切れでは、failed（読み込み失敗）・loading（途中。currentSrc が空なので src も出す）・detached（アプリが失敗した画像を外した）を出す
 */
export async function waitForImageLoaded(
  img: Locator,
  { timeout = IMAGE_LOAD_TIMEOUT_MS }: { timeout?: number } = {},
): Promise<void> {
  await expect(img).toBeAttached();
  await img.scrollIntoViewIfNeeded();
  await expect
    .poll(
      () =>
        // evaluate は要素が現れるまで待つので、外れた画像を待ち続けない evaluateAll で読む
        img.evaluateAll(([el]: HTMLImageElement[]) => {
          if (!el) return 'detached';
          if (el.complete && el.naturalWidth > 0) return 'loaded';
          const status = el.complete ? 'failed' : 'loading';
          return `${status} (complete=${el.complete}, naturalWidth=${el.naturalWidth}, currentSrc=${el.currentSrc}, src=${el.src})`;
        }),
      { timeout },
    )
    .toBe('loaded');
  await expect(img).toBeVisible();
}
