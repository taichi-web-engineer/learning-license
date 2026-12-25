import { expect, type Page, test } from '@playwright/test';
import { assertFlexIconsNotShrunk } from './flex-icon-shrink';
import { assertScreenUiAndA11y, MODAL_SELECTOR } from './helpers';

const VIOLATION = /横向き flex 内で正方形アイコンが縮小している/;

async function render(page: Page, body: string): Promise<void> {
  await page.setContent(`<!doctype html>
<html lang="ja">
<head><title>flex-icon-shrink</title></head>
<body style="margin: 0">${body}</body>
</html>`);
}

/**
 * 幅 120px のコンテナに収まらない兄弟を並べ、flex-shrink の効くアイコンを主軸方向に縮ませる。
 * アイコンは lucide と同じく、属性は 24px・CSS で 16px 角にした正方形 viewBox の <svg>
 */
function crampedRow(containerStyle: string): string {
  return `<div style="${containerStyle}; gap: 8px; width: 120px">
    <svg viewBox="0 0 24 24" width="24" height="24" style="width: 16px; height: 16px"><circle cx="12" cy="12" r="10" /></svg>
    <span style="width: 400px; height: 16px"></span>
  </div>`;
}

/** 幅を固定した <svg>（縮小ではなく、はじめから幅が高さより小さい）を 1 つ置く */
function fixedSvg(
  containerStyle: string,
  { viewBox = '0 0 24 24', width = 10, svgStyle = '' } = {},
): string {
  return `<div style="${containerStyle}; width: 300px">
    <svg viewBox="${viewBox}" style="width: ${width}px; height: 16px; ${svgStyle}"><rect width="100%" height="100%" /></svg>
  </div>`;
}

test('横向き flex で潰れた正方形アイコンを画面の検査が違反として検出する', async ({
  page,
}) => {
  await render(page, crampedRow('display: flex'));
  await expect(assertScreenUiAndA11y(page, 'shrunk-row')).rejects.toThrow(
    VIOLATION,
  );
});

test('inline-flex・row-reverse のコンテナで潰れた正方形アイコンも検出する', async ({
  page,
}) => {
  await render(
    page,
    crampedRow('display: inline-flex; flex-direction: row-reverse'),
  );
  await expect(
    assertFlexIconsNotShrunk(page, MODAL_SELECTOR, 'shrunk-inline-reverse'),
  ).rejects.toThrow(VIOLATION);
});

test('flex-shrink: 0 で意図して縦長にした正方形 viewBox の <svg> は違反にしない', async ({
  page,
}) => {
  await render(page, fixedSvg('display: flex', { svgStyle: 'flex-shrink: 0' }));
  await assertFlexIconsNotShrunk(page, MODAL_SELECTOR, 'shrink-0-tall');
});

test('非正方形の viewBox を持つ縦長の図解は違反にしない', async ({ page }) => {
  await render(page, fixedSvg('display: flex', { viewBox: '0 0 10 16' }));
  await assertFlexIconsNotShrunk(page, MODAL_SELECTOR, 'non-square-viewbox');
});

test('縦向き flex・ブロック配置の縦長の <svg> は違反にしない', async ({
  page,
}) => {
  await render(
    page,
    fixedSvg('display: flex; flex-direction: column; align-items: flex-start') +
      fixedSvg('display: block'),
  );
  await assertFlexIconsNotShrunk(page, MODAL_SELECTOR, 'column-and-block');
});

test('幅が高さより 1px 以内だけ小さいサブピクセルの差は許容する', async ({
  page,
}) => {
  await render(page, fixedSvg('display: flex', { width: 15.5 }));
  await assertFlexIconsNotShrunk(page, MODAL_SELECTOR, 'subpixel-allowed');
});
