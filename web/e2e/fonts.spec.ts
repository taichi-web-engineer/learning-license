import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers';

/** アプリの配信元以外への要求を記録して遮断する。後から登録した route が優先されるので、フォントの差し替えより先に登録する */
async function recordUnhandledExternalRequests(
  page: Page,
  appOrigin: string,
): Promise<string[]> {
  const unhandled: string[] = [];
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === appOrigin) return route.fallback();
    unhandled.push(url.href);
    return route.abort();
  });
  return unhandled;
}

test('アプリの文字を本番と同じ Noto Sans JP で描画し、外部ホストへ通信しない', async ({
  page,
  baseURL,
}) => {
  const unhandled = await recordUnhandledExternalRequests(
    page,
    new URL(baseURL ?? '').origin,
  );
  await openApp(page);
  const font = await page.evaluate(() => ({
    checked: document.fonts.check('700 14px "Noto Sans JP"', 'あ'),
    loaded: [...document.fonts].some(
      (f) =>
        f.family.replaceAll(/["']/g, '') === 'Noto Sans JP' &&
        f.status === 'loaded',
    ),
  }));
  expect(font).toEqual({ checked: true, loaded: true });
  expect(unhandled).toEqual([]);
});
