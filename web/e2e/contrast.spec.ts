import { expect, type Page, test } from '@playwright/test';
import { assertTextContrastAA } from './contrast';
import { routeFontsLocally } from './fonts';
import { MODAL_SELECTOR } from './helpers';

async function renderSvg(page: Page, body: string): Promise<void> {
  await routeFontsLocally(page);
  await page.setContent(`<!doctype html>
<html lang="ja">
<head>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700" />
  <style>
    body { margin: 0; background: #ffffff; font-family: "Noto Sans JP", sans-serif; }
    @keyframes pulse-glow {
      0%, 100% { opacity: 0.7; }
      50% { opacity: 1; }
    }
    .animate-pulse-glow { animation: pulse-glow 1.6s ease-in-out infinite; }
  </style>
</head>
<body>
  <svg width="300" height="120" viewBox="0 0 300 120">${body}</svg>
</body>
</html>`);
}

for (const edge of [
  { name: '上端', rect: 'x="80" y="40" width="140" height="16"' },
  { name: '下端', rect: 'x="80" y="63" width="140" height="16"' },
  { name: '左端', rect: 'x="70" y="45" width="25" height="30"' },
  { name: '右端', rect: 'x="205" y="45" width="25" height="30"' },
]) {
  test(`SVG 文字の中心は白背景でも ${edge.name} にだけ濃い図形が重なると違反を検出する`, async ({
    page,
  }) => {
    await renderSvg(
      page,
      `
      <rect ${edge.rect} fill="#e11d48" />
      <text x="150" y="65" text-anchor="middle" fill="#be123c" font-size="14" font-weight="700">あいうえおかきくけこ</text>
      `,
    );
    await expect(
      assertTextContrastAA(page, MODAL_SELECTOR, `text-edge-${edge.name}`),
    ).rejects.toThrow(/SVG 文字コントラスト不足/);
  });
}

test('点滅表示灯の中心は白背景でも端にだけ同系色の図形が重なると違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="40" y="40" width="20" height="40" fill="#be123c" />
    <rect x="50" y="40" width="100" height="40" fill="#e11d48" class="animate-pulse-glow" />
    `,
  );
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'pulse-edge'),
  ).rejects.toThrow(/SVG 点滅表示灯コントラスト不足/);
});

test('円形の点滅表示灯の外接矩形の四隅（円の外側）に同系色の図形があっても誤検出しない', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="70" y="20" width="6" height="6" fill="#0369a1" />
    <circle cx="100" cy="50" r="30" fill="#0369a1" class="animate-pulse-glow" />
    `,
  );
  await assertTextContrastAA(page, MODAL_SELECTOR, 'circle-corner-clear');
});

test('文字の背面に半透明の白い線分が重なっても既定の黒い fill で誤検出しない', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <line x1="60" y1="54" x2="240" y2="54" stroke="#ffffff" stroke-opacity="0.5" stroke-width="6" />
    <text x="150" y="65" text-anchor="middle" fill="#be123c" font-size="14" font-weight="700">あいうえおかきくけこ</text>
    `,
  );
  await assertTextContrastAA(page, MODAL_SELECTOR, 'white-line-backing');
});

test('文字の端に fill="none" の濃い輪郭線が重なると違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="70" y="36" width="160" height="14" fill="none" stroke="#e11d48" stroke-width="6" />
    <text x="150" y="65" text-anchor="middle" fill="#be123c" font-size="14" font-weight="700">あいうえおかきくけこ</text>
    `,
  );
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'stroke-only-backing'),
  ).rejects.toThrow(/SVG 文字コントラスト不足/);
});

test('細い輪郭線だけの点滅表示灯でも端に同系色の図形が重なると違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="40" y="40" width="20" height="40" fill="#be123c" />
    <rect x="50" y="40" width="100" height="40" fill="none" stroke="#e11d48" stroke-width="1" class="animate-pulse-glow" />
    `,
  );
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'thin-stroke-pulse-edge'),
  ).rejects.toThrow(/SVG 点滅表示灯コントラスト不足/);
});

test('太い輪郭線だけの点滅表示灯で内側の端にだけ同系色の図形が重なっても違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="51" y="40" width="4" height="40" fill="#be123c" />
    <rect x="50" y="40" width="100" height="40" fill="none" stroke="#e11d48" stroke-width="6" class="animate-pulse-glow" />
    `,
  );
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'thick-stroke-inner-edge'),
  ).rejects.toThrow(/SVG 点滅表示灯コントラスト不足/);
});

test('青成分が0の不透明な塗りの点滅表示灯を輪郭線のみと誤判定して隣接図形で誤検出しない', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="30" y="40" width="20.5" height="40" fill="#800000" />
    <rect x="50" y="40" width="100" height="40" fill="#800000" stroke="#800000" stroke-width="1" class="animate-pulse-glow" />
    `,
  );
  await assertTextContrastAA(page, MODAL_SELECTOR, 'opaque-rgb-zero-blue');
});

test('透明な塗りを持つ細い輪郭線の点滅表示灯では輪郭線の内側にある図形で誤検出しない', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="51" y="55" width="4" height="10" fill="#e11d48" />
    <rect x="50" y="40" width="100" height="40" fill="transparent" stroke="#e11d48" stroke-width="1" class="animate-pulse-glow" />
    `,
  );
  await assertTextContrastAA(
    page,
    MODAL_SELECTOR,
    'transparent-fill-inner-clear',
  );
});
