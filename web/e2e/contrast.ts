import { expect, type Page } from '@playwright/test';

type Rgb = [number, number, number];
type Rgba = [number, number, number, number];

interface RawLayer {
  opacity: number;
  bg: string;
  gradientStops: string[];
}

interface RawTextSample {
  text: string;
  tag: string;
  fg: string;
  layers: RawLayer[];
  fontSize: number;
  fontWeight: number;
}

interface DomNodeMeta {
  id: number;
  parentId: number;
  opacity: number;
  pulsing: boolean;
}

interface PaintLayer {
  nodeId: number;
  color: string;
  paintOpacity: number;
}

interface RawSvgForeground {
  tag: string;
  text: string;
  fill: string;
  stroke: string;
  fillOpacity: number;
  strokeOpacity: number;
  fontSize: number;
  fontWeight: string;
}

interface RawSvgSample extends RawSvgForeground {
  nodeId: number;
  bgLayers: PaintLayer[];
}

interface RawSvgBackingSnapshot {
  nodes: DomNodeMeta[];
  entries: Array<{ nodeId: number; bgLayers: PaintLayer[] }>;
}

const SVG_TARGET_SELECTOR =
  'svg text, svg :is(rect, circle, ellipse, polygon, path).animate-pulse-glow';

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

function findSvgTargetsInBrowser([modalSelector, targetSelector]: [
  string,
  string,
]): Element[] {
  const scope = document.querySelector<HTMLElement>(modalSelector) ?? document;
  return Array.from(scope.querySelectorAll(targetSelector)).filter((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (
      !el.closest('[data-decorative="true"]') &&
      s.display !== 'none' &&
      s.visibility !== 'hidden' &&
      r.width > 1 &&
      r.height > 1
    );
  });
}

function readSvgForegroundsInBrowser(targets: Element[]): RawSvgForeground[] {
  return targets.map((el) => {
    const cs = getComputedStyle(el);
    const ctm = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
    const scale = ctm ? Math.hypot(ctm.c, ctm.d) || 1 : 1;
    return {
      tag: el.tagName.toLowerCase(),
      text: (el.textContent ?? '').trim().slice(0, 30),
      fill: cs.fill,
      stroke: cs.stroke,
      fillOpacity: Number(cs.fillOpacity),
      strokeOpacity: Number(cs.strokeOpacity),
      fontSize: (Number.parseFloat(cs.fontSize) || 12) * scale,
      fontWeight: cs.fontWeight,
    };
  });
}

function readSvgBackingsInBrowser(targets: Element[]): RawSvgBackingSnapshot {
  if (targets.length === 0) return { nodes: [], entries: [] };
  const prevScrollY = window.scrollY;
  const ids = new Map<Element, number>();
  const nodes: DomNodeMeta[] = [];
  const reg = (el: Element): number => {
    const hit = ids.get(el);
    if (hit !== undefined) return hit;
    const parentId = el.parentElement ? reg(el.parentElement) : -1;
    const id = nodes.length;
    ids.set(el, id);
    nodes.push({
      id,
      parentId,
      opacity: Number(getComputedStyle(el).opacity),
      pulsing: el.classList.contains('animate-pulse-glow'),
    });
    return id;
  };
  const entries = targets.map((el) => {
    const svg = el.closest('svg');
    svg?.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const stack = document.elementsFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2,
    );
    const bgLayers = stack
      .slice(stack.indexOf(el) + 1)
      .reverse()
      .flatMap((node) => {
        const s = getComputedStyle(node);
        const isShape = node instanceof SVGElement && node !== svg;
        const color = isShape ? s.fill : s.backgroundColor;
        const ok = color && color !== 'none' && color !== 'rgba(0, 0, 0, 0)';
        return ok
          ? [
              {
                nodeId: reg(node),
                color,
                paintOpacity: isShape ? Number(s.fillOpacity) : 1,
              },
            ]
          : [];
      });
    return { nodeId: reg(el), bgLayers };
  });
  window.scrollTo({ top: prevScrollY, behavior: 'instant' });
  return { nodes, entries };
}

async function collectSvgData(
  page: Page,
  modalSelector: string,
): Promise<{ nodes: DomNodeMeta[]; samples: RawSvgSample[] }> {
  const handle = await page.evaluateHandle(findSvgTargetsInBrowser, [
    modalSelector,
    SVG_TARGET_SELECTOR,
  ] as [string, string]);
  try {
    const foregrounds = await handle.evaluate(readSvgForegroundsInBrowser);
    const backings = await handle.evaluate(readSvgBackingsInBrowser);
    const samples = foregrounds.map((fg, i) => ({
      ...fg,
      ...backings.entries[i],
    }));
    return { nodes: backings.nodes, samples };
  } finally {
    await handle.dispose();
  }
}

function resolveCssColorsInBrowser(
  colors: string[],
): Record<string, Rgba | null> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const map: Record<string, Rgba | null> = {};
  if (!ctx) return map;
  const parseWithSentinel = (color: string, sentinel: string): Rgba => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = sentinel;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  for (const color of colors) {
    const a = parseWithSentinel(color, '#010203');
    const b = parseWithSentinel(color, '#040506');
    const resolved =
      a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
    map[color] = resolved ? a : null;
  }
  return map;
}

function blendOver(top: Rgba, base: Rgba): Rgba {
  const a = top[3];
  const outA = a + base[3] * (1 - a);
  if (outA <= 0) return [0, 0, 0, 0];
  return [
    (top[0] * a + base[0] * base[3] * (1 - a)) / outA,
    (top[1] * a + base[1] * base[3] * (1 - a)) / outA,
    (top[2] * a + base[2] * base[3] * (1 - a)) / outA,
    outA,
  ];
}

function blend(top: Rgba, base: Rgb): Rgb {
  const [r, g, b] = blendOver(top, [base[0], base[1], base[2], 1]);
  return [Math.round(r), Math.round(g), Math.round(b)];
}

function withOpacity([r, g, b, a]: Rgba, opacity: number): Rgba {
  return [r, g, b, a * opacity];
}

function resolveBackgrounds(
  layers: RawLayer[],
  palette: Record<string, Rgba | null>,
): Rgb[] {
  let bases: Rgb[] = [[255, 255, 255]];
  for (const layer of layers) {
    const bg = palette[layer.bg] ?? [0, 0, 0, 0];
    if (bg[3] > 0) {
      const eff = withOpacity(bg, layer.opacity);
      bases = bases.map((b) => blend(eff, b));
    }
    if (layer.gradientStops.length > 0) {
      // 透明な停止点（alpha=0）もそのまま合成し、透過して見える下地色を候補に残す
      bases = layer.gradientStops.flatMap((stopColor) => {
        const stop = palette[stopColor] ?? ([0, 0, 0, 0] as Rgba);
        const eff = withOpacity(stop, layer.opacity);
        return bases.map((b) => blend(eff, b));
      });
    }
  }
  return bases;
}

function relativeLuminance([r, g, b]: Rgb): number {
  const linear = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatioRgb(c1: Rgb, c2: Rgb): number {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function nodeGroupAlpha(
  meta: DomNodeMeta | undefined,
  minPulseOpacity: number,
  animated: boolean,
): number {
  if (!meta) return 1;
  return animated && meta.pulsing ? minPulseOpacity : meta.opacity;
}

type CompositeItem =
  { kind: 'paint'; rgba: Rgba } | { kind: 'group'; groupId: number };

/**
 * グループ不透明度（< 1）を持つ祖先だけを分離グループとしてまとめ、
 * それ以外の要素は elementsFromPoint の描画順のまま合成して最終ピクセル色を求める
 */
function compositePaintStack(
  layers: PaintLayer[],
  nodes: DomNodeMeta[],
  palette: Record<string, Rgba | null>,
  minPulseOpacity: number,
  animated: boolean,
): Rgb {
  const groupItems = new Map<number, CompositeItem[]>();
  const attachedGroups = new Set<number>();

  const nearestOpacityGroup = (startId: number): number => {
    for (let id = startId; id !== -1; id = nodes[id]?.parentId ?? -1) {
      if (nodeGroupAlpha(nodes[id], minPulseOpacity, animated) < 1) return id;
    }
    return -1;
  };

  const ensureGroupAttached = (groupId: number) => {
    if (groupId === -1 || attachedGroups.has(groupId)) return;
    attachedGroups.add(groupId);
    const parentGroup = nearestOpacityGroup(nodes[groupId]?.parentId ?? -1);
    ensureGroupAttached(parentGroup);
    const list = groupItems.get(parentGroup) ?? [];
    list.push({ kind: 'group', groupId });
    groupItems.set(parentGroup, list);
  };

  for (const layer of layers) {
    const ownerGroup = nearestOpacityGroup(layer.nodeId);
    ensureGroupAttached(ownerGroup);
    const rgba = withOpacity(
      palette[layer.color] ?? [0, 0, 0, 0],
      layer.paintOpacity,
    );
    const list = groupItems.get(ownerGroup) ?? [];
    list.push({ kind: 'paint', rgba });
    groupItems.set(ownerGroup, list);
  }

  const renderGroup = (groupId: number): Rgba => {
    let acc: Rgba = [0, 0, 0, 0];
    for (const item of groupItems.get(groupId) ?? []) {
      const next =
        item.kind === 'paint' ? item.rgba : renderGroup(item.groupId);
      acc = blendOver(next, acc);
    }
    return withOpacity(
      acc,
      nodeGroupAlpha(nodes[groupId], minPulseOpacity, animated),
    );
  };

  const out = blendOver(renderGroup(-1), [255, 255, 255, 1]);
  return [Math.round(out[0]), Math.round(out[1]), Math.round(out[2])];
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
    for (const bg of s.bgLayers) unique.add(bg.color);
  }
  return [...unique];
}

type SvgPaintChoice =
  | { kind: 'paint'; color: string; paintOpacity: number }
  | { kind: 'unresolvable'; raw: string };

function pickSvgPaint(
  s: RawSvgSample,
  palette: Record<string, Rgba | null>,
): SvgPaintChoice {
  if (s.fill !== 'none') {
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

function checkSvgSample(
  s: RawSvgSample,
  nodes: DomNodeMeta[],
  palette: Record<string, Rgba | null>,
  minPulseOpacity: number,
): string | null {
  const isText = s.tag === 'text';
  const kindLabel = isText ? '文字' : '点滅表示灯';
  const label = isText ? s.text : `${s.tag}.animate-pulse-glow`;
  const paint = pickSvgPaint(s, palette);
  if (paint.kind === 'unresolvable') {
    return `SVG ${kindLabel}の塗りを単色解決できない (${paint.raw}): "${label}"`;
  }
  const fgLayer: PaintLayer = {
    nodeId: s.nodeId,
    color: paint.color,
    paintOpacity: paint.paintOpacity,
  };
  const ratioFor = (animated: boolean) => {
    const bgRgb = compositePaintStack(
      s.bgLayers,
      nodes,
      palette,
      minPulseOpacity,
      animated,
    );
    const fgRgb = compositePaintStack(
      [...s.bgLayers, fgLayer],
      nodes,
      palette,
      minPulseOpacity,
      animated,
    );
    return contrastRatioRgb(fgRgb, bgRgb);
  };
  const worst = Math.min(ratioFor(false), ratioFor(true));
  const weight = Number.parseInt(s.fontWeight, 10) || 400;
  const isLarge = s.fontSize >= 24 || (s.fontSize >= 18.66 && weight >= 700);
  const minRatio = !isText || isLarge ? 3.0 : 4.5;
  return worst < minRatio
    ? `SVG ${kindLabel}コントラスト不足 (${worst.toFixed(2)}:1 < ${minRatio}:1): "${label}"`
    : null;
}

/** グラデーション背景上の文字および教材 SVG 図解・点滅表示灯が WCAG 2.2 AA を満たすか検証する */
export async function assertTextContrastAA(
  page: Page,
  modalSelector: string,
  context: string,
): Promise<void> {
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
