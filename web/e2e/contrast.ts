import { expect, type Page } from '@playwright/test';
import {
  blend,
  compositePaintLayers,
  compositePaintStack,
  contrastRatioRgb,
  type DomNodeMeta,
  type PaintLayer,
  type RawLayer,
  type Rgba,
  resolveBackgrounds,
  resolveCssColorsInBrowser,
  withOpacity,
} from './contrast-color';
import {
  collectSvgData,
  FLOW_SAMPLES_PER_DASH,
  type RawSvgSample,
} from './contrast-svg';
import { waitForFonts } from './fonts';

interface RawTextSample {
  text: string;
  tag: string;
  fg: string;
  layers: RawLayer[];
  fontSize: number;
  fontWeight: number;
}

function collectRawTextSamples(modalSelector: string): RawTextSample[] {
  const scope = document.querySelector<HTMLElement>(modalSelector) ?? document;
  const stopRe = /(?:rgba?|hsla?|oklch|oklab|color)\([^)]+\)|\btransparent\b/g;
  const elements = new Set<HTMLElement>();
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.textContent?.trim() && n.parentElement) elements.add(n.parentElement);
  }
  return [...elements]
    .filter((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return (
        !el.closest(
          'svg, script, style, [data-decorative="true"], :disabled',
        ) &&
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        r.width > 1 &&
        r.height > 1
      );
    })
    .map((el) => {
      const cs = getComputedStyle(el);
      const layers: RawLayer[] = [];
      for (let c: HTMLElement | null = el; c; c = c.parentElement) {
        const s = getComputedStyle(c);
        // radial-gradient は 1px ドット模様などの装飾用途のため、面塗りグラデーション（linear-gradient）のみ色停止点を評価する
        const stops = s.backgroundImage.includes('linear-gradient(')
          ? (s.backgroundImage.match(stopRe) ?? [])
          : [];
        layers.push({
          opacity: Number(s.opacity),
          bg: s.backgroundColor,
          gradientStops: stops,
        });
      }
      return {
        text: (el.textContent ?? '').trim().slice(0, 30),
        tag: el.tagName.toLowerCase(),
        fg: cs.color,
        layers: layers.reverse(),
        fontSize: Number.parseFloat(cs.fontSize),
        fontWeight: Number.parseInt(cs.fontWeight, 10) || 400,
      };
    });
}

function readMinPulseOpacityInBrowser(): number {
  const safeRules = (sheet: CSSStyleSheet): CSSRule[] => {
    try {
      return Array.from(sheet.cssRules);
    } catch {
      return [];
    }
  };
  const opacities = Array.from(document.styleSheets)
    .flatMap(safeRules)
    .filter(
      (r): r is CSSKeyframesRule =>
        r instanceof CSSKeyframesRule && r.name === 'pulse-glow',
    )
    .flatMap((r) => Array.from(r.cssRules))
    .filter((k): k is CSSKeyframeRule => k instanceof CSSKeyframeRule)
    .map((k) => Number.parseFloat(k.style.opacity))
    .filter((v) => !Number.isNaN(v));
  return opacities.length > 0 ? Math.min(...opacities) : 1;
}

function collectUniqueColors(
  textSamples: RawTextSample[],
  svgSamples: RawSvgSample[],
): string[] {
  const unique = new Set<string>();
  for (const s of textSamples) {
    unique.add(s.fg);
    for (const l of s.layers) {
      unique.add(l.bg);
      for (const stop of l.gradientStops) unique.add(stop);
    }
  }
  for (const s of svgSamples) {
    unique.add(s.fill);
    unique.add(s.stroke);
    for (const layers of [...s.bgStacks, ...s.frontStacks]) {
      for (const layer of layers) unique.add(layer.color);
    }
  }
  return [...unique];
}

/** 前面の塗りの合成アルファがこの値以上なら、背面を完全に隠す不透明な図形として扱う */
const OPAQUE_ALPHA = 0.999;

type SvgPaintChoice =
  | { kind: 'paint'; color: string; paintOpacity: number }
  | { kind: 'unresolvable'; raw: string };

function pickSvgPaint(
  s: RawSvgSample,
  palette: Record<string, Rgba | null>,
): SvgPaintChoice {
  // 電流点線は線そのものが検査対象なので、輪郭線の色だけを見る（<line> の既定の fill は描画されない）
  if (!s.flowClass && s.fill !== 'none') {
    const fillRgba = palette[s.fill];
    if (fillRgba === null) return { kind: 'unresolvable', raw: s.fill };
    if (fillRgba && fillRgba[3] * s.fillOpacity > 0) {
      return { kind: 'paint', color: s.fill, paintOpacity: s.fillOpacity };
    }
  }
  if (s.stroke !== 'none') {
    const strokeRgba = palette[s.stroke];
    if (strokeRgba === null) return { kind: 'unresolvable', raw: s.stroke };
    if (strokeRgba && strokeRgba[3] * s.strokeOpacity > 0) {
      return { kind: 'paint', color: s.stroke, paintOpacity: s.strokeOpacity };
    }
  }
  // 有効な塗りも輪郭線もない非装飾要素は、透明塗り（コントラスト 1.00:1）として違反にする
  return { kind: 'paint', color: 'transparent', paintOpacity: 0 };
}

/**
 * 電流点線と前面の図形が同じ半透明グループにあると、グループの中で隠れてから全体が透けるので、
 * 遮蔽の判定用に、検査対象の要素と祖先の不透明度を数えないノード一覧を作る
 */
function withOpaqueAncestors(
  nodes: DomNodeMeta[],
  nodeId: number,
): DomNodeMeta[] {
  const ancestorIds = new Set<number>();
  for (let id = nodeId; id !== -1; id = nodes[id]?.parentId ?? -1) {
    ancestorIds.add(id);
  }
  return nodes.map((n) =>
    ancestorIds.has(n.id) ? { ...n, opacity: 1, pulsing: false } : n,
  );
}

/** 基準未満の標本点（null は隠れた点）が minRun 個以上続いた区間のうち、最も低いコントラスト比を求める */
function worstRunRatio(
  ratios: Array<number | null>,
  minRatio: number,
  minRun: number,
): number {
  let worst = Number.POSITIVE_INFINITY;
  let run: number[] = [];
  for (const ratio of ratios) {
    run = ratio !== null && ratio < minRatio ? [...run, ratio] : [];
    if (run.length >= minRun) worst = Math.min(worst, ...run);
  }
  return worst;
}

function checkSvgSample(
  s: RawSvgSample,
  nodes: DomNodeMeta[],
  palette: Record<string, Rgba | null>,
  minPulseOpacity: number,
): string | null {
  const isText = s.tag === 'text';
  const kindLabel = isText ? '文字' : s.flowClass ? '電流点線' : '点滅表示灯';
  const label = isText
    ? s.text
    : `${s.tag}.${s.flowClass || 'animate-pulse-glow'}`;
  const paint = pickSvgPaint(s, palette);
  if (paint.kind === 'unresolvable') {
    return `SVG ${kindLabel}の塗りを単色解決できない (${paint.raw}): "${label}"`;
  }
  const fgLayer: PaintLayer = {
    nodeId: s.nodeId,
    color: paint.color,
    paintOpacity: paint.paintOpacity,
  };
  const composite = (layers: PaintLayer[], animated: boolean) =>
    compositePaintStack(layers, nodes, palette, minPulseOpacity, animated);
  // 前面の不透明な図形に隠れた標本点は画面に見えないので、評価から外す（半透明の図形は前景・背景の両方に重ねて評価する）
  const occlusionNodes = withOpaqueAncestors(nodes, s.nodeId);
  const isHidden = (frontLayers: PaintLayer[], animated: boolean) =>
    compositePaintLayers(
      frontLayers,
      occlusionNodes,
      palette,
      minPulseOpacity,
      animated,
    )[3] >= OPAQUE_ALPHA;
  const weight = Number.parseInt(s.fontWeight, 10) || 400;
  const isLarge = s.fontSize >= 24 || (s.fontSize >= 18.66 && weight >= 700);
  const minRatio = !isText || isLarge ? 3.0 : 4.5;
  // 電流点線は、交差する線や枠線をまたぐだけの短い区間では点線の形を保つので、
  // 基準未満の標本点が点線1個分の長さにわたって続いた区間だけを違反にする
  const minRun = s.flowClass ? FLOW_SAMPLES_PER_DASH : 1;
  const worstFor = (animated: boolean) => {
    const ratios = s.bgStacks.map((bgLayers, index) => {
      const frontLayers = s.frontStacks[index];
      return isHidden(frontLayers, animated)
        ? null
        : contrastRatioRgb(
            composite([...bgLayers, fgLayer, ...frontLayers], animated),
            composite([...bgLayers, ...frontLayers], animated),
          );
    });
    // 閉ループは末尾と先頭の標本点が線上で続いているので、2 周たどって継ぎ目をまたぐ区間も拾う
    return worstRunRatio(
      s.closedLoop ? [...ratios, ...ratios] : ratios,
      minRatio,
      minRun,
    );
  };
  const worst = Math.min(worstFor(false), worstFor(true));
  return worst < minRatio
    ? `SVG ${kindLabel}コントラスト不足 (${worst.toFixed(2)}:1 < ${minRatio}:1): "${label}"`
    : null;
}

/** グラデーション背景上の文字および教材 SVG 図解・点滅表示灯・電流点線が WCAG 2.2 AA を満たすか検証する */
export async function assertTextContrastAA(
  page: Page,
  modalSelector: string,
  context: string,
): Promise<void> {
  await waitForFonts(page);
  const textSamples = await page.evaluate(collectRawTextSamples, modalSelector);
  const svgSnapshot = await collectSvgData(page, modalSelector);
  const minPulseOpacity = await page.evaluate(readMinPulseOpacityInBrowser);
  const palette = await page.evaluate(
    resolveCssColorsInBrowser,
    collectUniqueColors(textSamples, svgSnapshot.samples),
  );

  const failures: string[] = [];
  for (const s of textSamples) {
    const accOpacity = s.layers.reduce((acc, l) => acc * l.opacity, 1);
    if (accOpacity === 0) continue;
    const fg = withOpacity(palette[s.fg] ?? [0, 0, 0, 1], accOpacity);
    const backgrounds = resolveBackgrounds(s.layers, palette);
    const isLarge =
      s.fontSize >= 24 || (s.fontSize >= 18.66 && s.fontWeight >= 700);
    const minRatio = isLarge ? 3.0 : 4.5;
    const worst = Math.min(
      ...backgrounds.map((bg) => contrastRatioRgb(blend(fg, bg), bg)),
    );
    if (worst < minRatio) {
      failures.push(
        `コントラスト不足 (${worst.toFixed(2)}:1 < ${minRatio}:1): <${s.tag}> "${s.text}"`,
      );
    }
  }
  for (const s of svgSnapshot.samples) {
    const failure = checkSvgSample(
      s,
      svgSnapshot.nodes,
      palette,
      minPulseOpacity,
    );
    if (failure) failures.push(failure);
  }

  expect(failures, `[${context}] WCAG 2.2 AA コントラスト違反`).toEqual([]);
}
