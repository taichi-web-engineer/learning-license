import { expect, type Page, test } from '@playwright/test';
import { openApp } from './helpers';

/** 本番が Google Fonts から読む family */
const PRODUCTION_FAMILIES = ['Noto Sans JP', 'Space Grotesk', 'JetBrains Mono'];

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

/**
 * 指定した太さで canvas に描いた文字列のインク量（各画素の不透明度の合計）。太いほど多い。
 * Linux の Chromium は文字送りを整数ピクセルに丸めるので、文字列の幅では太さの違いを見分けられない
 */
async function inkByWeight(
  page: Page,
  family: string,
  weights: number[],
): Promise<number[]> {
  return page.evaluate(
    async ({ family, weights }) => {
      const text = 'Grotesk 0123';
      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 100;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('canvas 2d を使えない');
      const ink: number[] = [];
      for (const w of weights) {
        ctx.font = `${w} 64px "${family}"`;
        await document.fonts.load(ctx.font, text);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillText(text, 10, 75);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        let sum = 0;
        for (let i = 3; i < data.length; i += 4) sum += data[i];
        ink.push(sum);
      }
      return ink;
    },
    { family, weights },
  );
}

test('アプリの文字を本番と同じ Noto Sans JP・Space Grotesk・JetBrains Mono で描画し、外部ホストへ通信しない', async ({
  page,
  baseURL,
}) => {
  const unhandled = await recordUnhandledExternalRequests(
    page,
    new URL(baseURL ?? '').origin,
  );
  await openApp(page);
  const fonts = await page.evaluate(
    (families) => ({
      loaded: families.filter((family) =>
        [...document.fonts].some(
          (f) =>
            f.family.replaceAll(/["']/g, '') === family &&
            f.status === 'loaded',
        ),
      ),
      checked: document.fonts.check('700 14px "Noto Sans JP"', 'あ'),
    }),
    PRODUCTION_FAMILIES,
  );
  expect(fonts).toEqual({ loaded: PRODUCTION_FAMILIES, checked: true });
  expect(unhandled).toEqual([]);
});

// 本番（web/index.html）は Noto Sans JP を 400・500・700・900、ほかの2つを 500・600・700 で読む。
// 読まない太さは、範囲の外でも内でも、本番と同じく読んでいる太さのうち最寄りのものと同じ字形で描く
for (const { family, weight, rendersAs, differsFrom } of [
  { family: 'Space Grotesk', weight: 400, rendersAs: 500, differsFrom: 700 },
  { family: 'JetBrains Mono', weight: 400, rendersAs: 500, differsFrom: 700 },
  { family: 'Noto Sans JP', weight: 600, rendersAs: 700, differsFrom: 500 },
]) {
  test(`本番が読まない ${weight} の ${family} は、本番と同じく ${rendersAs} で描く`, async ({
    page,
  }) => {
    await openApp(page);
    const [ink, nearest, other] = await inkByWeight(page, family, [
      weight,
      rendersAs,
      differsFrom,
    ]);
    expect(ink).toBe(nearest);
    // 太さの違いがインク量に出ることを確かめ、上の一致が太さを見分けられないせいでないことを示す
    expect(other).not.toBe(nearest);
  });
}
