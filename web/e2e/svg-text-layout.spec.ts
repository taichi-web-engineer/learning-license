import { expect, type Page, test } from '@playwright/test';
import { routeFontsLocally } from './fonts';
import { MODAL_SELECTOR } from './helpers';
import { assertSvgTextLayout } from './svg-text-layout';

async function renderSvg(page: Page, body: string): Promise<void> {
  await routeFontsLocally(page);
  await page.setContent(`<!doctype html>
<html lang="ja">
<head>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700" />
  <style>
    body { margin: 0; background: #ffffff; font-family: "Noto Sans JP", sans-serif; }
  </style>
</head>
<body>
  <svg width="300" height="120" viewBox="0 0 300 120">${body}</svg>
</body>
</html>`);
}

for (const edge of [
  {
    name: '左端',
    text: '<text x="5" y="60" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえおかきくけこ</text>',
  },
  {
    name: '右端',
    text: '<text x="295" y="60" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえおかきくけこ</text>',
  },
  {
    name: '上端',
    text: '<text x="150" y="6" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえお</text>',
  },
  {
    name: '下端',
    text: '<text x="150" y="122" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえお</text>',
  },
]) {
  test(`SVG テキストが親 <svg> の${edge.name}からはみ出すと違反を検出する`, async ({
    page,
  }) => {
    await renderSvg(page, edge.text);
    await expect(
      assertSvgTextLayout(page, MODAL_SELECTOR, `overflow-${edge.name}`),
    ).rejects.toThrow(/SVG テキストが親 <svg> からはみ出している/);
  });
}

test('textLength と lengthAdjust="spacingAndGlyphs" で広がるテキストのはみ出しを検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="150" y="64" font-size="40" textLength="200" lengthAdjust="spacingAndGlyphs" fill="#0f172a">ff</text>
    `,
  );
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'overflow-spacing-and-glyphs'),
  ).rejects.toThrow(/SVG テキストが親 <svg> からはみ出している/);
});

test('同一行で隣接する <tspan> 境界を通る極細縦線（幅1px）の遮蔽を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="150" y="64" text-anchor="middle" font-family="monospace" font-size="20" fill="#0f172a">AA<tspan fill="#0284c7">AA</tspan></text>
    <line x1="150" y1="20" x2="150" y2="100" stroke="#dc2626" stroke-width="1" />
    `,
  );
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'inline-tspan-boundary-line'),
  ).rejects.toThrow(/SVG テキストが前面の <line> に遮蔽されている/);
});

test('文字サイズが異なる隣接 <tspan> で小さい文字の上の余白に前面図形があっても誤検知しない', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="20" y="64" font-size="40" fill="#0f172a">AA<tspan font-size="12">BBBBBBBB</tspan></text>
    <rect x="100" y="36" width="10" height="8" fill="#dc2626" />
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'mixed-font-size-margin');
});

test('行間が狭く左右にずれた別行の <tspan> の外端に隣接する図形で誤検知しない', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text font-family="monospace" font-size="20" fill="#0f172a">
      <tspan x="20" y="40">AA</tspan>
      <tspan x="44" y="60">BB</tspan>
    </text>
    <rect x="44" y="26" width="5" height="6" fill="#dc2626" />
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'staggered-multiline-tspan');
});

test('DOM 順で後の不透明な図形がテキストの端だけを覆うと違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="120" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">赤線（対地100V）</text>
    <rect x="172" y="40" width="80" height="50" fill="#ffffff" stroke="#047857" stroke-width="2" />
    `,
  );
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'front-rect-edge'),
  ).rejects.toThrow(/SVG テキストが前面の <rect> に遮蔽されている/);
});

for (const line of [
  { name: '幅3pxの縦線(x=112)', x: 112, width: 3 },
  { name: '幅3pxの縦線(x=115)', x: 115, width: 3 },
  { name: '幅1pxの極細縦線(x=115)', x: 115, width: 1 },
]) {
  test(`DOM 順で後の${line.name}がテキストの途中を横切ると違反を検出する`, async ({
    page,
  }) => {
    await renderSvg(
      page,
      `
      <text x="150" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえおかきくけこ</text>
      <line x1="${line.x}" y1="20" x2="${line.x}" y2="100" stroke="#dc2626" stroke-width="${line.width}" />
      `,
    );
    await expect(
      assertSvgTextLayout(page, MODAL_SELECTOR, `front-thin-line-${line.name}`),
    ).rejects.toThrow(/SVG テキストが前面の <line> に遮蔽されている/);
  });
}

test('DOM 順で後の広い外接矩形を持つ極細パス（幅1px）がテキストを横切ると違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="150" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえおかきくけこ</text>
    <path d="M 70 20 L 230 20 M 115 20 L 115 100" fill="none" stroke="#dc2626" stroke-width="1" />
    `,
  );
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'front-wide-thin-path'),
  ).rejects.toThrow(/SVG テキストが前面の <path> に遮蔽されている/);
});

test('DOM 順で後の別の <text> が重なると違反を検出する', async ({ page }) => {
  await renderSvg(
    page,
    `
    <text x="140" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">ラベルA</text>
    <text x="155" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">ラベルB</text>
    `,
  );
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'front-text-overlap'),
  ).rejects.toThrow(/SVG テキストが前面の <text> .*ラベルB.* に遮蔽されている/);
});

test('DOM 順で後のグラデーション塗り図形（url(#...)）による遮蔽も検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <defs>
      <linearGradient id="g"><stop offset="0%" stop-color="#0f172a" /><stop offset="100%" stop-color="#334155" /></linearGradient>
    </defs>
    <text x="150" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">グラデーション遮蔽</text>
    <rect x="110" y="45" width="80" height="30" fill="url(#g)" />
    `,
  );
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'front-gradient-rect'),
  ).rejects.toThrow(/SVG テキストが前面の <rect> に遮蔽されている/);
});

test('DOM 順で前（背面）にある背景図形や枠線は許容する', async ({ page }) => {
  await renderSvg(
    page,
    `
    <rect x="60" y="40" width="180" height="40" rx="8" fill="#ffffff" stroke="#64748b" stroke-width="2" />
    <text x="150" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">背景カードの文字</text>
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'background-shape-allowed');
});

test('前面の data-decorative="true"・非表示・完全透明な要素は許容する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="150" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">可視テキスト</text>
    <rect x="70" y="40" width="160" height="40" fill="#f59e0b" opacity="0.25" data-decorative="true" />
    <g data-decorative="true"><rect x="70" y="40" width="160" height="40" fill="#000000" /></g>
    <rect x="70" y="40" width="160" height="40" fill="#000000" style="display: none" />
    <rect x="70" y="40" width="160" height="40" fill="#000000" style="visibility: hidden" />
    <rect x="70" y="40" width="160" height="40" fill="#000000" opacity="0" />
    <g opacity="0"><rect x="70" y="40" width="160" height="40" fill="#000000" /></g>
    <rect x="70" y="40" width="160" height="40" fill="none" stroke="none" />
    <rect x="70" y="40" width="160" height="40" fill="rgba(255, 0, 0, 0)" stroke="transparent" stroke-width="4" />
    <rect x="70" y="40" width="160" height="40" fill="#000000" fill-opacity="0" stroke="#000000" stroke-opacity="0" stroke-width="4" />
    <defs><rect x="70" y="40" width="160" height="40" fill="#000000" /></defs>
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'non-occluding-allowed');
});

test('前面の fill="none" 枠線がテキストを囲むだけで文字に重ならない場合は許容する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="150" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">枠内の文字</text>
    <rect x="70" y="34" width="160" height="52" rx="8" fill="none" stroke="#0284c7" stroke-width="3" />
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'hollow-frame-allowed');
});

test('非表示・塗りと線が不可視・data-decorative="true" の <text> は対象外として許容する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="5" y="60" text-anchor="middle" fill="#0f172a" font-size="14" style="display: none">はみ出す非表示テキスト</text>
    <text x="5" y="60" text-anchor="middle" fill="#0f172a" font-size="14" style="visibility: hidden">はみ出す非表示テキスト</text>
    <text x="5" y="60" text-anchor="middle" fill="#0f172a" font-size="14" opacity="0">はみ出す透明テキスト</text>
    <g opacity="0"><text x="5" y="60" text-anchor="middle" fill="#0f172a" font-size="14">親が透明なテキスト</text></g>
    <text x="5" y="60" text-anchor="middle" fill="none" stroke="none" font-size="14">塗りも線もないテキスト</text>
    <text x="5" y="60" text-anchor="middle" fill="#0f172a" fill-opacity="0" stroke="none" font-size="14">塗り不透明度0のテキスト</text>
    <text x="5" y="60" text-anchor="middle" fill="#0f172a" font-size="14" data-decorative="true">装飾テキスト</text>
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'hidden-texts-ignored');
});

test('複数行の <tspan> を持つ <text> で短い行の横の余白に前面図形があっても誤検知しない', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="150" y="48" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="700">
      <tspan x="150" dy="0">あいうえおかきくけこさしすせそ</tspan>
      <tspan x="150" dy="20">白線</tspan>
    </text>
    <rect x="65" y="57" width="30" height="14" fill="#dc2626" />
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'tspan-margin-allowed');
});

test('複数行の <tspan> を持つ <text> の短い行本体に前面図形が重なると違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="150" y="48" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="700">
      <tspan x="150" dy="0">あいうえおかきくけこさしすせそ</tspan>
      <tspan x="150" dy="20">白線</tspan>
    </text>
    <rect x="142" y="57" width="16" height="14" fill="#dc2626" />
    `,
  );
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'tspan-short-line-occluded'),
  ).rejects.toThrow(/SVG テキストが前面の <rect> に遮蔽されている/);
});

test('<svg> 境界から 1px 以内のサブピクセル丸め誤差は許容する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="-0.5" y="64" text-anchor="start" fill="#0f172a" font-size="14" font-weight="700">端ギリギリ</text>
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'subpixel-margin-allowed');
});

const CONTAINER_RECT =
  '<rect x="60" y="30" width="180" height="60" rx="8" fill="#ffffff" stroke="#64748b" stroke-width="4" data-text-container="true" />';

for (const edge of [
  {
    name: '左',
    text: '<text x="56" y="64" text-anchor="start" fill="#0f172a" font-size="14" font-weight="700">あいうえお</text>',
  },
  {
    name: '右',
    text: '<text x="244" y="64" text-anchor="end" fill="#0f172a" font-size="14" font-weight="700">あいうえお</text>',
  },
  {
    name: '上',
    text: '<text x="150" y="40" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえお</text>',
  },
  {
    name: '下',
    text: '<text x="150" y="92" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえお</text>',
  },
]) {
  test(`背面の data-text-container 枠の${edge.name}へテキストがはみ出すと違反を検出する`, async ({
    page,
  }) => {
    await renderSvg(page, `${CONTAINER_RECT}${edge.text}`);
    await expect(
      assertSvgTextLayout(page, MODAL_SELECTOR, `container-${edge.name}`),
    ).rejects.toThrow(
      new RegExp(
        `SVG テキストが背面のテキストコンテナ <rect> の枠からはみ出している \\(${edge.name} [0-9.]+px\\): .*あいうえお`,
      ),
    );
  });
}

test('背面の data-text-container 枠の枠線に文字が掛かる（外周は出ない）だけでも違反を検出する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    ${CONTAINER_RECT}
    <text x="59.5" y="64" text-anchor="start" fill="#0f172a" font-size="14" font-weight="700">あいうえお</text>
    `,
  );
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'container-stroke-touch'),
  ).rejects.toThrow(/の枠からはみ出している \(左 2\.5px\)/);
});

test('viewBox で拡大された data-text-container 枠は画面上の枠線幅で内周を判定する', async ({
  page,
}) => {
  await routeFontsLocally(page);
  await page.setContent(`<!doctype html>
<body style="margin: 0">
  <svg width="600" height="240" viewBox="0 0 300 120">
    ${CONTAINER_RECT}
    <text x="61" y="64" text-anchor="start" fill="#0f172a" font-size="14" font-family="monospace">AAAA</text>
  </svg>
</body>`);
  await expect(
    assertSvgTextLayout(page, MODAL_SELECTOR, 'container-scaled-stroke'),
  ).rejects.toThrow(/の枠からはみ出している \(左 2\.0px\)/);
});

test('data-text-container 枠の内周に収まるテキストは許容する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    ${CONTAINER_RECT}
    <text x="63" y="54" text-anchor="start" fill="#0f172a" font-size="14" font-weight="700">あいうえお</text>
    <text x="237" y="80" text-anchor="end" fill="#0f172a" font-size="14" font-weight="700">かきくけこ</text>
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'container-inside-allowed');
});

test('data-text-container のない背面図形の枠をテキストがはみ出しても許容する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="120" y="40" width="60" height="40" rx="8" fill="#ffffff" stroke="#64748b" stroke-width="2" />
    <text x="150" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">枠を跨ぐ見出しの文字</text>
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'plain-back-shape-allowed');
});

test('data-text-container 枠の外に重心があるテキストは枠に掛かっていても許容する', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <rect x="200" y="30" width="80" height="60" fill="#ffffff" stroke="#64748b" stroke-width="2" data-text-container="true" />
    <text x="205" y="64" text-anchor="end" fill="#0f172a" font-size="14" font-weight="700">枠外のキャプション</text>
    <text x="210" y="64" text-anchor="start" fill="#0f172a" font-size="14" font-weight="700">枠内</text>
    `,
  );
  await assertSvgTextLayout(page, MODAL_SELECTOR, 'container-outside-allowed');
});

test('data-text-container 枠より背面のテキストはコンテナ枠はみ出しの対象にしない', async ({
  page,
}) => {
  await renderSvg(
    page,
    `
    <text x="150" y="64" text-anchor="middle" fill="#0f172a" font-size="14" font-weight="700">あいうえおかきくけこ</text>
    <rect x="120" y="40" width="60" height="40" fill="none" stroke="#64748b" stroke-width="2" data-text-container="true" />
    `,
  );
  const error: Error = await assertSvgTextLayout(
    page,
    MODAL_SELECTOR,
    'container-in-front',
  ).then(
    () => new Error('違反が検出されなかった'),
    (e: Error) => e,
  );
  expect(error.message).toContain(
    'SVG テキストが前面の <rect> に遮蔽されている',
  );
  expect(error.message).not.toContain('テキストコンテナ');
});
