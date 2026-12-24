import { expect, type Locator, type Page, test } from '@playwright/test';
import { openAnimationAnswer } from './animation-cards';
import { assertTextContrastAA } from './contrast';
import { MODAL_SELECTOR } from './helpers';
import { assertSvgTextLayout } from './svg-text-layout';

async function setWireCount(
  button: Locator,
  labelPrefix: string,
  target: number,
): Promise<void> {
  const expected = `${labelPrefix}: ${target}本 (+1)`;
  for (let clicks = 0; clicks < 8; clicks++) {
    if ((await button.innerText()).trim() === expected) return;
    await button.click();
  }
  await expect(button).toHaveText(expected);
}

async function assertWireBundleGeometry(
  svg: Locator,
  expectedW16: number,
  expectedW20: number,
): Promise<void> {
  const expectedTotal = expectedW16 + expectedW20;
  await expect(svg.locator('g')).toHaveCount(expectedTotal);

  const metrics = await svg.evaluate((svgEl: SVGSVGElement) => {
    const svgRect = svgEl.getBoundingClientRect();
    const wireGroups = Array.from(svgEl.querySelectorAll('g'));
    const wires = wireGroups.map((g) => {
      const rect = g.querySelector('rect');
      const line = g.querySelector('line');
      if (!rect || !line) {
        throw new Error('Wire group is missing rect or line');
      }
      return {
        rectHeightAttr: Number(rect.getAttribute('height')),
        rectBox: rect.getBoundingClientRect().toJSON(),
        lineBox: line.getBoundingClientRect().toJSON(),
      };
    });
    const directRects = Array.from(svgEl.children)
      .filter((el): el is SVGRectElement => el.tagName.toLowerCase() === 'rect')
      .map((el) => el.getBoundingClientRect().toJSON());

    return {
      svgBox: svgRect.toJSON(),
      wires,
      directRects,
    };
  });

  const thickWires = metrics.wires.filter((w) => w.rectHeightAttr === 10);
  const thinWires = metrics.wires.filter((w) => w.rectHeightAttr === 7);
  expect(thickWires).toHaveLength(expectedW20);
  expect(thinWires).toHaveLength(expectedW16);

  // スリーブと右パネルの <rect>（WireBundle より右に配置される直接の子要素）
  expect(metrics.directRects.length).toBeGreaterThanOrEqual(2);
  const sleeveLeft = Math.min(...metrics.directRects.map((r) => r.left));

  const sortedByTop = [...metrics.wires].sort(
    (a, b) => a.rectBox.top - b.rectBox.top,
  );
  for (const wire of sortedByTop) {
    // すべての電線と導体線が <svg> の描画領域内に収まること
    expect(wire.rectBox.left).toBeGreaterThan(metrics.svgBox.left);
    expect(wire.rectBox.top).toBeGreaterThan(metrics.svgBox.top);
    expect(wire.rectBox.bottom).toBeLessThan(metrics.svgBox.bottom);
    expect(wire.rectBox.right).toBeLessThan(sleeveLeft);

    expect(wire.lineBox.top).toBeGreaterThan(metrics.svgBox.top);
    expect(wire.lineBox.bottom).toBeLessThan(metrics.svgBox.bottom);
    expect(wire.lineBox.right).toBeLessThanOrEqual(metrics.svgBox.right);
  }

  // 隣接する電線どうしが上下に重なったり接触したりしないこと
  for (let i = 1; i < sortedByTop.length; i++) {
    expect(sortedByTop[i].rectBox.top).toBeGreaterThan(
      sortedByTop[i - 1].rectBox.bottom + 1,
    );
  }
}

async function assertCombination(
  page: Page,
  diagramBlock: Locator,
  w16: number,
  w20: number,
  expectedSleeve: string,
  expectedMark: string,
): Promise<void> {
  const button16 = diagramBlock.getByRole('button', { name: /^1\.6mm:/ });
  const button20 = diagramBlock.getByRole('button', { name: /^2\.0mm:/ });
  await setWireCount(button16, '1.6mm', w16);
  await setWireCount(button20, '2.0mm', w20);

  const svg = diagramBlock.getByRole('img', {
    name: 'リングスリーブ点数法インタラクティブ判定',
  });
  await expect(svg.getByText(expectedSleeve, { exact: true })).toBeVisible();
  await expect(
    svg.getByText(`刻印「${expectedMark}」`, { exact: true }),
  ).toBeVisible();

  await assertWireBundleGeometry(svg, w16, w20);
  const label = `ring-sleeve-matrix/${w16}x1.6+${w20}x2.0`;
  await assertSvgTextLayout(page, MODAL_SELECTOR, label);
  await assertTextContrastAA(page, MODAL_SELECTOR, label);
}

test('リングスリーブ点数法図解は 7〜8 本の組合せでも設定本数どおりの電線を重なり・はみ出しなく描画する', async ({
  page,
}) => {
  const { diagramBlock } = await openAnimationAnswer(
    page,
    'ring-sleeve-matrix',
  );

  // 7 本（JIS 付表 4 の大スリーブ正規組合せ）
  await assertCombination(page, diagramBlock, 6, 1, '大スリーブ', '大');
  // 8 本（操作上限の適用範囲外組合せ）
  await assertCombination(page, diagramBlock, 6, 2, '範囲外', '—');
});
