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
    .animate-current-ac { stroke-dasharray: 6 6; }
  </style>
</head>
<body>
  <svg width="300" height="120" viewBox="0 0 300 120">${body}</svg>
</body>
</html>`);
}

const H_LINE = 'line x1="40" y1="60" x2="260" y2="60"';
const BENT_PATH = 'path fill="none" d="M 40 30 L 150 30 L 150 90 L 260 90"';
/** 下地配線 #b45309 に対して約 4.0:1 の電流点線 */
const CLEAR_FLOW = 'stroke="#fde68a"';
/** 下地配線 #94a3b8 に対して約 1.3:1 の電流点線 */
const DIM_FLOW = 'stroke="#34d399" stroke-opacity="0.85"';
const FLOW_VIOLATION = /SVG 電流点線コントラスト不足/;

/** 下地配線と、同じ形でその前面に重ねた電流点線を描く */
function wireWithFlow(
  shape: string,
  baseStroke: string,
  flowAttrs: string,
): string {
  return `
    <${shape} stroke="${baseStroke}" stroke-width="3" />
    <${shape} ${flowAttrs} stroke-width="2" class="animate-current-ac" />
  `;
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

test('水平な線の電流点線は下地配線とのコントラストが 3:1 未満なら違反を検出し、3:1 以上なら通過する', async ({
  page,
}) => {
  await renderSvg(page, wireWithFlow(H_LINE, '#94a3b8', DIM_FLOW));
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'flow-line-dim'),
  ).rejects.toThrow(FLOW_VIOLATION);

  await renderSvg(page, wireWithFlow(H_LINE, '#b45309', CLEAR_FLOW));
  await assertTextContrastAA(page, MODAL_SELECTOR, 'flow-line-clear');
});

test('折れ線の電流点線は始点側が 3:1 以上でも終点側の区間が 3:1 未満なら違反を検出し、全区間が 3:1 以上なら通過する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <path fill="none" d="M 40 30 L 150 30 L 150 90" stroke="#b45309" stroke-width="3" />
    <path fill="none" d="M 150 90 L 260 90" stroke="#fcd34d" stroke-width="3" />
    <${BENT_PATH} ${CLEAR_FLOW} stroke-width="2" class="animate-current-ac" />
    `,
  );
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'flow-path-dim-leg'),
  ).rejects.toThrow(FLOW_VIOLATION);

  await renderSvg(page, wireWithFlow(BENT_PATH, '#b45309', CLEAR_FLOW));
  await assertTextContrastAA(page, MODAL_SELECTOR, 'flow-path-clear');
});

test('不透明なら 3:1 以上の色の電流点線でも stroke-opacity で薄まって 3:1 未満になると違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    wireWithFlow(H_LINE, '#cbd5e1', 'stroke="#0f172a" stroke-opacity="0.2"'),
  );
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'flow-stroke-opacity'),
  ).rejects.toThrow(FLOW_VIOLATION);
});

/** 電流点線の一部が、背面が同系色の区間で前面の不透明な図形に隠れている図 */
const FLOW_HIDDEN_BY_FRONT = `
  <${H_LINE} stroke="#b45309" stroke-width="3" />
  <rect x="120" y="50" width="60" height="20" fill="#fcd34d" />
  <${H_LINE} ${CLEAR_FLOW} stroke-width="2" class="animate-current-ac" />
  <rect x="115" y="45" width="70" height="30" fill="#ffffff" stroke="#64748b" stroke-width="2" />
`;

test('電流点線が前面の不透明な図形に隠れた区間では、背面が同系色でも誤検出しない', async ({
  page,
}) => {
  await renderSvg(page, FLOW_HIDDEN_BY_FRONT);
  await assertTextContrastAA(page, MODAL_SELECTOR, 'flow-hidden-by-front');
});

test('電流点線と前面の不透明な図形が同じ半透明グループにあっても、隠れた区間では誤検出しない', async ({
  page,
}) => {
  await renderSvg(page, `<g opacity="0.9">${FLOW_HIDDEN_BY_FRONT}</g>`);
  await assertTextContrastAA(page, MODAL_SELECTOR, 'flow-hidden-in-group');
});

test('電流点線に半透明の図形が前面から重なって 3:1 未満に薄まると違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <${H_LINE} stroke="#0f172a" stroke-width="2" class="animate-current-ac" />
    <rect x="30" y="50" width="240" height="20" fill="#ffffff" opacity="0.8" />
    `,
  );
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'flow-translucent-front'),
  ).rejects.toThrow(FLOW_VIOLATION);
});

test('閉ループの電流点線は 3:1 未満の区間が始点と終点の継ぎ目をまたいでいても違反を検出する', async ({
  page,
}) => {
  // 継ぎ目 (150, 30) の前後 3.5 ずつだけ同系色の下地にする（片側だけでは点線1個分の長さに満たない）
  const loop =
    'path fill="none" d="M 150 30 L 200 30 L 200 90 L 100 90 L 100 30 L 150 30"';
  await renderSvg(
    page,
    `
    <${loop} stroke="#b45309" stroke-width="3" />
    <rect x="146.5" y="25" width="7" height="10" fill="#fcd34d" />
    <${loop} ${CLEAR_FLOW} stroke-width="2" class="animate-current-ac" />
    `,
  );
  await expect(
    assertTextContrastAA(page, MODAL_SELECTOR, 'flow-loop-seam'),
  ).rejects.toThrow(FLOW_VIOLATION);
});

for (const group of [
  { name: 'data-decorative="true" の子孫', attrs: 'data-decorative="true"' },
  { name: 'opacity="0" の子孫', attrs: 'opacity="0"' },
]) {
  test(`${group.name}にある電流点線は 3:1 未満でも検査の対象外にする`, async ({
    page,
  }) => {
    await renderSvg(
      page,
      `<g ${group.attrs}>${wireWithFlow(H_LINE, '#94a3b8', DIM_FLOW)}</g>`,
    );
    await assertTextContrastAA(page, MODAL_SELECTOR, 'flow-not-painted');
  });
}
