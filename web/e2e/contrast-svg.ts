import type { Page } from '@playwright/test';
import type { DomNodeMeta, PaintLayer } from './contrast-color';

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

export interface RawSvgSample extends RawSvgForeground {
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
export const FLOW_CLASS_PREFIX = 'animate-current-';

const SVG_TARGET_SELECTOR = `svg text, svg :is(rect, circle, ellipse, polygon, path).animate-pulse-glow, svg [class*="${FLOW_CLASS_PREFIX}"]`;

/**
 * 背景の標本点の取り方。
 * box: 外接矩形の格子、strokeOutline: 外接矩形の格子のうち輪郭線に乗る点、flowLine: 線に沿った点
 */
type SvgSampleMode = 'box' | 'strokeOutline' | 'flowLine';

/** 電流点線の線に沿った標本点の数（点線1個の長さあたり） */
export const FLOW_SAMPLES_PER_DASH = 4;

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

export function readSvgForegroundsInBrowser(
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

export async function collectSvgData(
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
