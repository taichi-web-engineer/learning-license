import { expect, type Page } from '@playwright/test';

/** 幅が高さよりこの px を超えて小さい正方形アイコンを縮小とみなす（サブピクセルの丸め誤差は許容する） */
const SHRINK_TOLERANCE_PX = 1;

function findShrunkFlexIconsInBrowser(args: {
  modalSelector: string;
  tolerance: number;
}): string[] {
  const modal = document.querySelector<HTMLElement>(args.modalSelector);
  const inRowFlex = (svg: SVGSVGElement) => {
    if (!svg.parentElement) return false;
    const ps = getComputedStyle(svg.parentElement);
    return (
      /^(inline-)?flex$/.test(ps.display) &&
      /^row(-reverse)?$/.test(ps.flexDirection)
    );
  };
  const hasSquareViewBox = (svg: SVGSVGElement) => {
    const viewBox = svg.viewBox.baseVal;
    return viewBox.width > 0 && viewBox.width === viewBox.height;
  };
  const isShrunk = (svg: SVGSVGElement) => {
    const s = getComputedStyle(svg);
    const r = svg.getBoundingClientRect();
    const visible =
      s.display !== 'none' &&
      s.visibility !== 'hidden' &&
      Number(s.opacity) > 0 &&
      r.width > 0 &&
      r.height > 0;
    return (
      visible && s.flexShrink !== '0' && r.width < r.height - args.tolerance
    );
  };
  return Array.from((modal ?? document).querySelectorAll<SVGSVGElement>('svg'))
    .filter((svg) => inRowFlex(svg) && hasSquareViewBox(svg) && isShrunk(svg))
    .map((svg) => {
      const r = svg.getBoundingClientRect();
      const label = (svg.parentElement?.textContent ?? '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 30);
      return `横向き flex 内で正方形アイコンが縮小している (${r.width.toFixed(1)}x${r.height.toFixed(1)}px、shrink-0 を付ける): <svg class="${svg.getAttribute('class') ?? ''}"> 親 "${label}"`;
    });
}

/**
 * 横向き flex コンテナ直下の正方形 viewBox の <svg>（アイコン）が、隣のテキストの折り返しなどで主軸方向に潰れていないことを検証する。
 * 非正方形の viewBox を持つ図解と、flex-shrink: 0 で意図した寸法を保つ <svg> は対象にしない
 */
export async function assertFlexIconsNotShrunk(
  page: Page,
  modalSelector: string,
  context: string,
): Promise<void> {
  const issues = await page.evaluate(findShrunkFlexIconsInBrowser, {
    modalSelector,
    tolerance: SHRINK_TOLERANCE_PX,
  });
  expect(issues, `[${context}] 横向き flex 内のアイコン縮小の違反`).toEqual([]);
}
