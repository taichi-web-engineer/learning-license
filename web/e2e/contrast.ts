import { expect, type Page } from '@playwright/test';
import { waitForFonts } from './fonts';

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
  /** 電流点線のクラス名（animate-current-*）。電流点線でなければ空文字 */
  flowClass: string;
  /** 始点と終点が一致する線（閉ループ）か */
  closedLoop: boolean;
  fill: string;
  stroke: string;
  fillOpacity: number;
  strokeOpacity: number;
  fontSize: number;
  fontWeight: string;
}

interface RawSvgSample extends RawSvgForeground {
  nodeId: number;
  bgStacks: PaintLayer[][];
  /** bgStacks と同じ並びの、標本点ごとの前面の塗り（電流点線でだけ採る。それ以外は空） */
  frontStacks: PaintLayer[][];
}

interface RawSvgBackingSnapshot {
  nodes: DomNodeMeta[];
  entries: Array<{
    nodeId: number;
    bgStacks: PaintLayer[][];
    frontStacks: PaintLayer[][];
  }>;
}

/** 電流点線（.animate-current-flow / -flow-fast / -ac / -ac-reverse）のクラス名の接頭辞 */
const FLOW_CLASS_PREFIX = 'animate-current-';

const SVG_TARGET_SELECTOR = `svg text, svg :is(rect, circle, ellipse, polygon, path).animate-pulse-glow, svg [class*="${FLOW_CLASS_PREFIX}"]`;

/**
 * 背景の標本点の取り方。
 * box: 外接矩形の格子、strokeOutline: 外接矩形の格子のうち輪郭線に乗る点、flowLine: 線に沿った点
 */
type SvgSampleMode = 'box' | 'strokeOutline' | 'flowLine';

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

function findSvgTargetsInBrowser([
  modalSelector,
  targetSelector,
  flowClassPrefix,
]: [string, string, string]): Element[] {
  const scope = document.querySelector<HTMLElement>(modalSelector) ?? document;
  const isPainted = (el: Element) => {
    for (let c: Element | null = el; c; c = c.parentElement) {
      if (Number(getComputedStyle(c).opacity) === 0) return false;
    }
    return true;
  };
  return Array.from(scope.querySelectorAll(targetSelector)).filter((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const isFlow = Array.from(el.classList).some((c) =>
      c.startsWith(flowClassPrefix),
    );
    // 水平・垂直な線は外接矩形の片辺が 1px 以下になるので、電流点線は線の長さで描画の有無を判定する
    const hasSize = isFlow
      ? el instanceof SVGGeometryElement &&
        el.getTotalLength() > 0 &&
        isPainted(el)
      : r.width > 1 && r.height > 1;
    return (
      !el.closest('[data-decorative="true"]') &&
      s.display !== 'none' &&
      s.visibility !== 'hidden' &&
      hasSize
    );
  });
}

function readSvgForegroundsInBrowser(
  targets: Element[],
  flowClassPrefix: string,
): RawSvgForeground[] {
  const isClosedLoop = (el: Element) => {
    if (!(el instanceof SVGGeometryElement)) return false;
    const start = el.getPointAtLength(0);
    const end = el.getPointAtLength(el.getTotalLength());
    return Math.hypot(end.x - start.x, end.y - start.y) < 0.01;
  };
  return targets.map((el) => {
    const cs = getComputedStyle(el);
    const ctm = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
    const scale = ctm ? Math.hypot(ctm.c, ctm.d) || 1 : 1;
    return {
      tag: el.tagName.toLowerCase(),
      text: (el.textContent ?? '').trim().slice(0, 30),
      flowClass:
        Array.from(el.classList).find((c) => c.startsWith(flowClassPrefix)) ??
        '',
      closedLoop: isClosedLoop(el),
      fill: cs.fill,
      stroke: cs.stroke,
      fillOpacity: Number(cs.fillOpacity),
      strokeOpacity: Number(cs.strokeOpacity),
      fontSize: (Number.parseFloat(cs.fontSize) || 12) * scale,
      fontWeight: cs.fontWeight,
    };
  });
}

interface RawSvgBackingSample {
  dx: number;
  dy: number;
  behind: Element[];
  front: Element[];
}

interface RawSvgElementSamples {
  el: Element;
  svg: SVGSVGElement | null;
  samples: RawSvgBackingSample[];
}

interface RawBackingHit {
  node: Element;
  fill: boolean;
  stroke: boolean;
}

interface RawSvgElementHits {
  el: Element;
  svg: SVGSVGElement | null;
  hitStacks: RawBackingHit[][];
  frontHitStacks: RawBackingHit[][];
}

function isStrokeOnlySvg(fg: RawSvgForeground): boolean {
  const transparentFill =
    !fg.fill ||
    fg.fill === 'none' ||
    /^rgba\([^)]*,\s*0(?:\.0+)?\)$|\/\s*0(?:\.0+)?\s*\)$/.test(fg.fill) ||
    fg.fillOpacity === 0;
  return transparentFill && Boolean(fg.stroke) && fg.stroke !== 'none';
}

/**
 * sampleSvgBackingPointsInBrowser が外接矩形から採った電流点線の標本点を、線に沿った標本点に置き換える。折れ線・閉ループ・斜め線でも線上に点が乗るよう、線の長さに沿って等間隔
 * （点線1個あたり samplesPerDash 点）に採り、線に沿った順に並べる。
 * 点線の隙間は当たり判定に掛からないことがあるので、前面・背面は文書順（SVG の描画順）で分ける
 */
function sampleSvgFlowLinePointsInBrowser(
  sampled: RawSvgElementSamples[],
  [modes, samplesPerDash]: [SvgSampleMode[], number],
): RawSvgElementSamples[] {
  const prevScrollY = window.scrollY;
  const results = sampled.map((entry, index) => {
    const { el, svg } = entry;
    if (modes[index] !== 'flowLine' || !(el instanceof SVGGeometryElement)) {
      return entry;
    }
    svg?.scrollIntoView({ block: 'center', behavior: 'instant' });
    const sr = svg?.getBoundingClientRect();
    const ctm = el.getScreenCTM();
    const length = el.getTotalLength();
    // 点線でない線（stroke-dasharray: none）は、index.css の電流点線と同じ長さ 6 の点線として扱う
    const dash = Number.parseFloat(getComputedStyle(el).strokeDasharray) || 6;
    const count = Math.max(
      samplesPerDash,
      Math.ceil((length / dash) * samplesPerDash),
    );
    const isFront = (n: Element) =>
      Boolean(el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING);
    const samples = Array.from({ length: count }, (_, i) => {
      const local = el.getPointAtLength(((i + 0.5) / count) * length);
      return ctm ? new DOMPoint(local.x, local.y).matrixTransform(ctm) : local;
    })
      .filter(
        ({ x, y }) =>
          x >= 0 && x < window.innerWidth && y >= 0 && y < window.innerHeight,
      )
      .map(({ x, y }) => {
        const others = document.elementsFromPoint(x, y).filter((n) => n !== el);
        return {
          dx: x - (sr?.left ?? 0),
          dy: y - (sr?.top ?? 0),
          behind: others.filter((n) => !isFront(n)),
          // 文字は字面の外接矩形で当たるが、字間から線が見えるので前面の遮蔽に数えない
          front: others.filter(
            (n) => isFront(n) && !(n instanceof SVGTextContentElement),
          ),
        };
      });
    return { el, svg, samples };
  });
  window.scrollTo({ top: prevScrollY, behavior: 'instant' });
  return results;
}

function sampleSvgBackingPointsInBrowser(
  targets: Element[],
  modes: SvgSampleMode[],
): RawSvgElementSamples[] {
  if (targets.length === 0) return [];
  const prevScrollY = window.scrollY;
  const behindAt = (el: Element, x: number, y: number, fallback: boolean) => {
    const stack = document.elementsFromPoint(x, y);
    const idx = stack.reduce((acc, n, i) => (el.contains(n) ? i : acc), -1);
    if (idx !== -1) return stack.slice(idx + 1);
    if (!fallback) return null;
    return stack.filter((n) =>
      Boolean(n.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
  };
  const grid = (xs: number[], ys: number[]) =>
    ys.flatMap((y) => xs.map((x) => [x, y] as const));
  const results = targets.map((el, index) => {
    const svg = el.closest('svg');
    svg?.scrollIntoView({ block: 'center', behavior: 'instant' });
    const sr = svg?.getBoundingClientRect();
    const [ox, oy] = [sr?.left ?? 0, sr?.top ?? 0];
    const r = el.getBoundingClientRect();
    const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
    const [ix, iy] = [Math.min(1, r.width / 4), Math.min(1, r.height / 4)];
    const points = [
      ...grid([r.left + ix, cx, r.right - ix], [r.top + iy, cy, r.bottom - iy]),
      ...(modes[index] === 'strokeOutline'
        ? grid([r.left, cx, r.right], [r.top, cy, r.bottom]).filter(
            ([x, y]) => x !== cx || y !== cy,
          )
        : []),
    ];
    // Linux の Chromium では、macOS と同じフォント（Noto Sans JP）でも文字の当たり判定が外接矩形の右端より狭いことがあり
    // （「W」などの欧文で右端の点が拾えない）、端の点を捨てると右端の重なりを Linux でだけ見逃す。
    // 文字の外接矩形は字面の背景そのものなので、文字に限り文書順で背面にある要素を背景として採る
    const isText = el instanceof SVGTextElement;
    const samples: RawSvgBackingSample[] = points
      .filter(
        ([x, y]) =>
          x >= 0 && x < window.innerWidth && y >= 0 && y < window.innerHeight,
      )
      .flatMap(([x, y]) => {
        const behind = behindAt(el, x, y, isText);
        return behind ? [{ dx: x - ox, dy: y - oy, behind, front: [] }] : [];
      });
    if (samples.length === 0) {
      samples.push({
        dx: cx - ox,
        dy: cy - oy,
        behind: behindAt(el, cx, cy, true) ?? [],
        front: [],
      });
    }
    return { el, svg, samples };
  });
  window.scrollTo({ top: prevScrollY, behavior: 'instant' });
  return results;
}

function resolveSvgPaintHitsInBrowser(
  sampled: RawSvgElementSamples[],
  modes: SvgSampleMode[],
): RawSvgElementHits[] {
  const toLocal = (node: SVGGeometryElement, x: number, y: number) => {
    const ctm = node.getScreenCTM();
    return ctm && ctm.a * ctm.d - ctm.b * ctm.c !== 0
      ? new DOMPoint(x, y).matrixTransform(ctm.inverse())
      : null;
  };
  const hitOf = (node: Element, x: number, y: number): RawBackingHit => {
    if (!(node instanceof SVGGeometryElement)) {
      return { node, fill: true, stroke: false };
    }
    const pt = toLocal(node, x, y);
    return pt
      ? { node, fill: node.isPointInFill(pt), stroke: node.isPointInStroke(pt) }
      : { node, fill: true, stroke: false };
  };
  return sampled.map(({ el, svg, samples }, index) => {
    const sr = svg?.getBoundingClientRect();
    const [ox, oy] = [sr?.left ?? 0, sr?.top ?? 0];
    const active =
      modes[index] === 'strokeOutline' && el instanceof SVGGeometryElement
        ? samples.filter(({ dx, dy }) => {
            const pt = toLocal(el, ox + dx, oy + dy);
            return !pt || el.isPointInStroke(pt);
          })
        : samples;
    const chosen = active.length > 0 ? active : samples;
    return {
      el,
      svg,
      hitStacks: chosen.map(({ dx, dy, behind }) =>
        behind.map((node) => hitOf(node, ox + dx, oy + dy)),
      ),
      frontHitStacks: chosen.map(({ dx, dy, front }) =>
        front.map((node) => hitOf(node, ox + dx, oy + dy)),
      ),
    };
  });
}

function serializeSvgBackingsInBrowser(
  rawBackings: RawSvgElementHits[],
): RawSvgBackingSnapshot {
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
  const isPaint = (c: string) =>
    Boolean(c) && c !== 'none' && c !== 'rgba(0, 0, 0, 0)';
  const pushLayer = (
    out: PaintLayer[],
    node: Element,
    color: string,
    paintOpacity: number,
  ) => {
    if (isPaint(color)) out.push({ nodeId: reg(node), color, paintOpacity });
  };
  const hitLayers = (hit: RawBackingHit, svg: SVGSVGElement | null) => {
    const s = getComputedStyle(hit.node);
    const out: PaintLayer[] = [];
    if (!(hit.node instanceof SVGElement) || hit.node === svg) {
      pushLayer(out, hit.node, s.backgroundColor, 1);
      return out;
    }
    if (hit.fill) pushLayer(out, hit.node, s.fill, Number(s.fillOpacity));
    if (hit.stroke) pushLayer(out, hit.node, s.stroke, Number(s.strokeOpacity));
    return out;
  };
  const toStacks = (stacks: RawBackingHit[][], svg: SVGSVGElement | null) =>
    stacks.map((hits) =>
      [...hits].reverse().flatMap((hit) => hitLayers(hit, svg)),
    );
  const entries = rawBackings.map(({ el, svg, hitStacks, frontHitStacks }) => ({
    nodeId: reg(el),
    bgStacks: toStacks(hitStacks, svg),
    frontStacks: toStacks(frontHitStacks, svg),
  }));
  return { nodes, entries };
}

async function collectSvgData(
  page: Page,
  modalSelector: string,
): Promise<{ nodes: DomNodeMeta[]; samples: RawSvgSample[] }> {
  const handle = await page.evaluateHandle(findSvgTargetsInBrowser, [
    modalSelector,
    SVG_TARGET_SELECTOR,
    FLOW_CLASS_PREFIX,
  ] as [string, string, string]);
  try {
    const foregrounds = await handle.evaluate(
      readSvgForegroundsInBrowser,
      FLOW_CLASS_PREFIX,
    );
    const modes = foregrounds.map(
      (fg): SvgSampleMode =>
        fg.flowClass
          ? 'flowLine'
          : isStrokeOnlySvg(fg)
            ? 'strokeOutline'
            : 'box',
    );
    const boxSampledHandle = await handle.evaluateHandle(
      sampleSvgBackingPointsInBrowser,
      modes,
    );
    const sampledHandle = await boxSampledHandle
      .evaluateHandle(sampleSvgFlowLinePointsInBrowser, [
        modes,
        FLOW_SAMPLES_PER_DASH,
      ] as [SvgSampleMode[], number])
      .finally(() => boxSampledHandle.dispose());
    try {
      const hitsHandle = await sampledHandle.evaluateHandle(
        resolveSvgPaintHitsInBrowser,
        modes,
      );
      try {
        const backings = await hitsHandle.evaluate(
          serializeSvgBackingsInBrowser,
        );
        const samples = foregrounds.map((fg, i) => ({
          ...fg,
          ...backings.entries[i],
        }));
        return { nodes: backings.nodes, samples };
      } finally {
        await hitsHandle.dispose();
      }
    } finally {
      await sampledHandle.dispose();
    }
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
 * それ以外の要素は elementsFromPoint の描画順のまま合成した色（下地に重ねる前、アルファ付き）を求める
 */
function compositePaintLayers(
  layers: PaintLayer[],
  nodes: DomNodeMeta[],
  palette: Record<string, Rgba | null>,
  minPulseOpacity: number,
  animated: boolean,
): Rgba {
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

  return renderGroup(-1);
}

/** compositePaintLayers の結果を白い下地に重ねた最終ピクセル色を求める */
function compositePaintStack(
  ...args: Parameters<typeof compositePaintLayers>
): Rgb {
  const out = blendOver(compositePaintLayers(...args), [255, 255, 255, 1]);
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
    for (const layers of [...s.bgStacks, ...s.frontStacks]) {
      for (const layer of layers) unique.add(layer.color);
    }
  }
  return [...unique];
}

/** 電流点線の線に沿った標本点の数（点線1個の長さあたり） */
const FLOW_SAMPLES_PER_DASH = 4;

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
