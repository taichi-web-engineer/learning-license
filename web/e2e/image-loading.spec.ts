import { stripVTControlCharacters } from 'node:util';
import { expect, type Page, test } from '@playwright/test';
import { waitForImageLoaded } from './image-loading';

const IMAGE_URL = 'http://image.test/photo.png';
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** IMAGE_URL に、delayMs だけ待ってから 1px の PNG を返す */
async function servePng(page: Page, delayMs = 0): Promise<void> {
  await page.route(IMAGE_URL, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    await route.fulfill({ contentType: 'image/png', body: PNG_1PX });
  });
}

/** 画像の読み込み完了を待たずに（setContent の既定は load まで待つ）、HTML を表示する */
async function setHtml(page: Page, html: string): Promise<void> {
  await page.setContent(html, { waitUntil: 'domcontentloaded' });
}

/**
 * waitForImageLoaded が落ちたときのエラー文を返す（落ちなければ空文字列）。
 * Playwright は期待値と実際の値の差分に色の制御文字を挟むので、文言を比べられるよう取り除く
 */
async function failureMessage(waiting: Promise<void>): Promise<string> {
  return waiting.then(
    () => '',
    (error: Error) => stripVTControlCharacters(error.message),
  );
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('画面外にあり寸法の指定がない loading="lazy" の画像を、スクロールして読み込み完了まで待つ', async ({
  page,
}) => {
  await servePng(page);
  await setHtml(
    page,
    `<div style="height: 20000px"></div><img loading="lazy" src="${IMAGE_URL}">`,
  );

  await expect(
    waitForImageLoaded(page.locator('img'), { timeout: 3000 }),
  ).resolves.toBeUndefined();
});

test('読み込みに 5 秒を超えてかかる画像を、既定の上限のうちに待ち切る', async ({
  page,
}) => {
  await servePng(page, 6000);
  await setHtml(page, `<img width="10" height="10" src="${IMAGE_URL}">`);

  await expect(
    waitForImageLoaded(page.locator('img')),
  ).resolves.toBeUndefined();
});

test('壊れた画像では、読み込み失敗の状態を出して落ちる', async ({ page }) => {
  await page.route(IMAGE_URL, (route) =>
    route.fulfill({ contentType: 'image/png', body: 'not a png' }),
  );
  await setHtml(page, `<img width="10" height="10" src="${IMAGE_URL}">`);

  expect(
    await failureMessage(
      waitForImageLoaded(page.locator('img'), { timeout: 1000 }),
    ),
  ).toContain(
    `failed (complete=true, naturalWidth=0, currentSrc=${IMAGE_URL}, src=${IMAGE_URL})`,
  );
});

test('上限までに読み込みが終わらない画像では、読み込み途中の状態を出して落ちる', async ({
  page,
}) => {
  await servePng(page, 60_000);
  await setHtml(page, `<img width="10" height="10" src="${IMAGE_URL}">`);

  expect(
    await failureMessage(
      waitForImageLoaded(page.locator('img'), { timeout: 1000 }),
    ),
  ).toContain(
    `loading (complete=false, naturalWidth=0, currentSrc=, src=${IMAGE_URL})`,
  );
});

test('読み込み失敗でアプリが外した画像では、DOM から外れた状態を出して落ちる', async ({
  page,
}) => {
  await page.route(IMAGE_URL, (route) =>
    route.fulfill({ contentType: 'image/png', body: 'not a png' }),
  );
  // 画像を外すのがスクロールの後になるよう、スクロールで読み込みが始まる画面外の lazy 画像にする
  await setHtml(
    page,
    `<div style="height: 20000px"></div><img loading="lazy" width="10" height="10" onerror="this.remove()" src="${IMAGE_URL}">`,
  );

  expect(
    await failureMessage(
      waitForImageLoaded(page.locator('img'), { timeout: 1000 }),
    ),
  ).toContain('Received: "detached"');
});
