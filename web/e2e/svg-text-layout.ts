import { expect, type Page } from '@playwright/test';
import { waitForFonts } from './fonts';

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

type Edges = Pick<Box, 'left' | 'top' | 'right' | 'bottom'>;

/** `data-text-container="true"` を持つ可視図形（画面座標） */
interface MeasuredContainer {
  tag: string;
  order: number;
  /** 枠線の中心線にあたる図形の外接矩形 */
  geometry: Edges;
  /** 画面上の枠線幅の半分（枠線がなければ 0） */
  halfStroke: number;
}

interface MeasuredText {
  label: string;
  order: number;
  boxes: Edges[];
}

/** はみ出し判定のためにブラウザから Node へ渡す、<svg> 1 つぶんの座標 */
interface MeasuredSvg {
  bounds: Edges;
  containers: MeasuredContainer[];
  texts: MeasuredText[];
}

interface TextSegment {
  node: Text;
  paintEl: Element;
  useElementRect: boolean;
}

interface OrderedText {
  el: SVGTextElement;
  order: number;
  segments: TextSegment[];
}

interface OrderedOccluder {
  el: SVGGeometryElement | SVGTextElement;
  order: number;
  segments?: TextSegment[];
}

interface SvgLayoutContext {
  svg: SVGSVGElement;
  texts: OrderedText[];
  occluders: OrderedOccluder[];
}

interface ResolvedText {
  el: SVGTextElement;
  order: number;
  boxes: Box[];
}

interface PaintedGeomOccluder {
  kind: 'geom';
  el: SVGGeometryElement;
  order: number;
  hasFill: boolean;
  hasStroke: boolean;
  strokeWidth: number;
}

interface ResolvedGeomOccluder extends PaintedGeomOccluder {
  rect: DOMRect;
  scale: number;
  pad: number;
  inv: DOMMatrix;
}

interface ResolvedTextOccluder {
  kind: 'text';
  el: SVGTextElement;
  order: number;
  boxes: Box[];
}

type PaintedOccluder = PaintedGeomOccluder | ResolvedTextOccluder;
type ResolvedOccluder = ResolvedGeomOccluder | ResolvedTextOccluder;

interface PaintedSvgContext {
  svg: SVGSVGElement;
  texts: ResolvedText[];
  occluders: PaintedOccluder[];
}

interface ResolvedSvgContext {
  svg: SVGSVGElement;
  texts: ResolvedText[];
  occluders: ResolvedOccluder[];
}

function collectSvgContextsInBrowser(
  modalSelector: string,
): SvgLayoutContext[] {
  const scope = document.querySelector<HTMLElement>(modalSelector) ?? document;
  const excluded =
    '[data-decorative="true"], defs, clipPath, mask, pattern, marker, symbol, title, desc, metadata';
  const ancestorsVisible = (el: Element): boolean => {
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
      const s = getComputedStyle(cur);
      if (s.display === 'none' || Number(s.opacity) <= 0) return false;
    }
    return true;
  };
  const isVisible = (el: Element, requireBothDims: boolean): boolean => {
    if (el.closest(excluded)) return false;
    const own = getComputedStyle(el).visibility;
    if (own === 'hidden' || own === 'collapse') return false;
    const r = el.getBoundingClientRect();
    const hasSize = requireBothDims
      ? r.width > 0 && r.height > 0
      : r.width > 0 || r.height > 0;
    return hasSize && ancestorsVisible(el);
  };
  const readSegments = (textEl: SVGTextElement): TextSegment[] => {
    const out: TextSegment[] = [];
    const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!n.textContent?.trim() || !parent || !isVisible(parent, true)) {
        continue;
      }
      const useElementRect =
        parent.children.length === 0 &&
        Array.from(parent.childNodes).filter((c) => c.textContent?.trim())
          .length === 1;
      out.push({ node: n as Text, paintEl: parent, useElementRect });
    }
    return out;
  };
  const classify = (svg: SVGSVGElement): SvgLayoutContext => {
    const ordered = Array.from(svg.querySelectorAll('*')).map((el, i) => ({
      el,
      order: i + 1,
    }));
    const textEntries = ordered.flatMap(({ el, order }) => {
      if (!(el instanceof SVGTextElement) || !isVisible(el, true)) return [];
      const segments = readSegments(el);
      return segments.length > 0 ? [{ el, order, segments }] : [];
    });
    const geomEntries = ordered.filter(
      (item): item is OrderedOccluder =>
        item.el instanceof SVGGeometryElement && isVisible(item.el, false),
    );
    return {
      svg,
      texts: textEntries.filter(({ el }) => el.closest('svg') === svg),
      occluders: [...textEntries, ...geomEntries],
    };
  };
  return Array.from(scope.querySelectorAll<SVGSVGElement>('svg'), classify);
}

function resolveSvgPaintsInBrowser(
  contexts: SvgLayoutContext[],
): PaintedSvgContext[] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const range = document.createRange();
  const sampleColor = (color: string, sentinel: string): number[] | null => {
    if (!ctx) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = sentinel;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  };
  const visiblePaint = (color: string, opacity: number): boolean => {
    if (!color || color === 'none' || opacity <= 0) return false;
    if (color === 'transparent' || color === 'rgba(0, 0, 0, 0)') return false;
    const a = sampleColor(color, '#010203');
    const b = sampleColor(color, '#040506');
    return !a || !b || !a.every((v, i) => v === b[i]) || a[3] > 0;
  };
  const readPaint = (el: Element) => {
    const cs = getComputedStyle(el);
    const strokeWidth = Number.parseFloat(cs.strokeWidth) || 0;
    const hasFill = visiblePaint(cs.fill, Number(cs.fillOpacity));
    const hasStroke =
      strokeWidth > 0 && visiblePaint(cs.stroke, Number(cs.strokeOpacity));
    return { hasFill, hasStroke, strokeWidth };
  };
  const segmentBoxes = (segments: TextSegment[]): Box[] =>
    segments.flatMap(({ node, paintEl, useElementRect }) => {
      const p = readPaint(paintEl);
      if (!p.hasFill && !p.hasStroke) return [];
      if (!useElementRect) range.selectNodeContents(node);
      const r = useElementRect
        ? paintEl.getBoundingClientRect()
        : range.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? [r] : [];
    });
  return contexts.map(({ svg, texts, occluders }) => ({
    svg,
    texts: texts.flatMap(({ el, order, segments }) => {
      const boxes = segmentBoxes(segments);
      return boxes.length > 0 ? [{ el, order, boxes }] : [];
    }),
    occluders: occluders.flatMap((occ): PaintedOccluder[] => {
      if (occ.el instanceof SVGTextElement) {
        const boxes = segmentBoxes(occ.segments ?? []);
        return boxes.length > 0
          ? [{ kind: 'text', el: occ.el, order: occ.order, boxes }]
          : [];
      }
      const p = readPaint(occ.el);
      return p.hasFill || p.hasStroke
        ? [{ kind: 'geom', el: occ.el, order: occ.order, ...p }]
        : [];
    }),
  }));
}

function resolveOccluderGeometryInBrowser(
  contexts: PaintedSvgContext[],
): ResolvedSvgContext[] {
  const withEdgeInsets = (boxes: Box[]): Box[] =>
    boxes.map((box, i) => {
      const ix = Math.min(1, box.width / 4);
      const sameRow = (other: Box) =>
        Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) >
        Math.min(box.height, other.height) * 0.5;
      const hasLeft = boxes.some(
        (o, j) =>
          j !== i &&
          sameRow(o) &&
          o.right >= box.left - 2 &&
          o.right <= box.left + 2,
      );
      const hasRight = boxes.some(
        (o, j) =>
          j !== i &&
          sameRow(o) &&
          o.left >= box.right - 2 &&
          o.left <= box.right + 2,
      );
      const iy = Math.min(1, box.height / 4);
      const left = box.left + (hasLeft ? 0 : ix);
      const right = box.right - (hasRight ? 0 : ix);
      const top = box.top + iy;
      const bottom = box.bottom - iy;
      return {
        left,
        top,
        right,
        bottom,
        width: right - left,
        height: bottom - top,
      };
    });
  return contexts.map(({ svg, texts, occluders }) => ({
    svg,
    texts: texts.map((t) => ({ ...t, boxes: withEdgeInsets(t.boxes) })),
    occluders: occluders.flatMap((occ): ResolvedOccluder[] => {
      if (occ.kind === 'text') return [occ];
      const ctm = occ.el.getScreenCTM();
      if (!ctm || ctm.a * ctm.d - ctm.b * ctm.c === 0) return [];
      const scale = Math.max(
        Math.hypot(ctm.a, ctm.b),
        Math.hypot(ctm.c, ctm.d),
      );
      const pad = occ.hasStroke ? Math.max(occ.strokeWidth * scale, 2) : 0;
      const rect = occ.el.getBoundingClientRect();
      return [{ ...occ, rect, scale, pad, inv: ctm.inverse() }];
    }),
  }));
}

function measureTextBoundsInBrowser(
  contexts: PaintedSvgContext[],
): MeasuredSvg[] {
  const edgesOf = (r: Edges): Edges => ({
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
  });
  const measureContainer = (occ: PaintedOccluder): MeasuredContainer[] => {
    if (occ.kind !== 'geom') return [];
    if (occ.el.getAttribute('data-text-container') !== 'true') return [];
    const ctm = occ.el.getScreenCTM();
    if (!ctm) return [];
    const bb = occ.el.getBBox();
    const a = new DOMPoint(bb.x, bb.y).matrixTransform(ctm);
    const b = new DOMPoint(bb.x + bb.width, bb.y + bb.height).matrixTransform(
      ctm,
    );
    const scale = Math.max(Math.hypot(ctm.a, ctm.b), Math.hypot(ctm.c, ctm.d));
    return [
      {
        tag: occ.el.tagName.toLowerCase(),
        order: occ.order,
        geometry: {
          left: Math.min(a.x, b.x),
          top: Math.min(a.y, b.y),
          right: Math.max(a.x, b.x),
          bottom: Math.max(a.y, b.y),
        },
        halfStroke: occ.hasStroke ? (occ.strokeWidth * scale) / 2 : 0,
      },
    ];
  };
  return contexts.map(({ svg, texts, occluders }) => ({
    bounds: edgesOf(svg.getBoundingClientRect()),
    containers: occluders.flatMap(measureContainer),
    texts: texts.map(({ el, order, boxes }) => ({
      label: (el.textContent ?? '').trim().slice(0, 30),
      order,
      boxes: boxes.map(edgesOf),
    })),
  }));
}

const inset = (r: Edges, d: number): Edges => ({
  left: r.left + d,
  top: r.top + d,
  right: r.right - d,
  bottom: r.bottom - d,
});

/** テキスト全体の外接矩形の重心が area の内にあるか */
function centroidInside(boxes: Edges[], area: Edges): boolean {
  const cx =
    (Math.min(...boxes.map((r) => r.left)) +
      Math.max(...boxes.map((r) => r.right))) /
    2;
  const cy =
    (Math.min(...boxes.map((r) => r.top)) +
      Math.max(...boxes.map((r) => r.bottom))) /
    2;
  return (
    cx >= area.left && cx <= area.right && cy >= area.top && cy <= area.bottom
  );
}

function overflowIssue(
  text: MeasuredText,
  subject: string,
  bounds: Edges,
): string[] {
  const tolerance = 1;
  const maxOver = (calc: (r: Edges) => number) =>
    Math.max(...text.boxes.map(calc));
  const edges: Array<[string, number]> = [
    ['左', maxOver((r) => bounds.left - r.left)],
    ['右', maxOver((r) => r.right - bounds.right)],
    ['上', maxOver((r) => bounds.top - r.top)],
    ['下', maxOver((r) => r.bottom - bounds.bottom)],
  ];
  const dirs = edges
    .filter(([, over]) => over > tolerance)
    .map(([dir, over]) => `${dir} ${over.toFixed(1)}px`);
  return dirs.length > 0
    ? [
        `SVG テキストが${subject}からはみ出している (${dirs.join(', ')}): "${text.label}"`,
      ]
    : [];
}

/**
 * 親 <svg> の外周と、テキストより背面にあって重心を含む `data-text-container="true"` 図形の
 * 枠線の内周（枠線幅の半分だけ内側）からのはみ出しを違反にする
 */
function findOverflowIssues(svgs: MeasuredSvg[]): string[] {
  return svgs.flatMap(({ bounds, containers, texts }) =>
    texts.flatMap((text) => [
      ...overflowIssue(text, '親 <svg> ', bounds),
      ...containers
        .filter(
          (c) =>
            c.order < text.order &&
            centroidInside(text.boxes, inset(c.geometry, -c.halfStroke)),
        )
        .flatMap((c) =>
          overflowIssue(
            text,
            `背面のテキストコンテナ <${c.tag}> の枠`,
            inset(c.geometry, c.halfStroke),
          ),
        ),
    ]),
  );
}

function checkSvgOcclusionInBrowser(contexts: ResolvedSvgContext[]): string[] {
  const axis = (start: number, end: number, step: number): number[] => {
    const steps = Math.max(2, Math.ceil((end - start) / step));
    return Array.from(
      { length: steps + 1 },
      (_, i) => start + ((end - start) * i) / steps,
    );
  };
  const hitsGeom = (occ: ResolvedGeomOccluder, r: Box): boolean => {
    const x0 = Math.max(r.left, occ.rect.left - occ.pad);
    const x1 = Math.min(r.right, occ.rect.right + occ.pad);
    const y0 = Math.max(r.top, occ.rect.top - occ.pad);
    const y1 = Math.min(r.bottom, occ.rect.bottom + occ.pad);
    if (x0 > x1 || y0 > y1) return false;
    const step = occ.hasStroke
      ? Math.max(0.5, Math.min(2, occ.strokeWidth * occ.scale * 0.5))
      : 2;
    const xs = axis(x0, x1, step);
    const hitPoint = (x: number, y: number): boolean => {
      const pt = new DOMPoint(x, y).matrixTransform(occ.inv);
      return (
        (occ.hasFill && occ.el.isPointInFill(pt)) ||
        (occ.hasStroke && occ.el.isPointInStroke(pt))
      );
    };
    return axis(y0, y1, step).some((y) => xs.some((x) => hitPoint(x, y)));
  };
  const hitsText = (occ: ResolvedTextOccluder, r: Box): boolean =>
    occ.boxes.some(
      (o) =>
        r.left <= o.right &&
        r.right >= o.left &&
        r.top <= o.bottom &&
        r.bottom >= o.top,
    );
  const occludes = (occ: ResolvedOccluder, text: ResolvedText): boolean =>
    text.boxes.some((box) =>
      occ.kind === 'text' ? hitsText(occ, box) : hitsGeom(occ, box),
    );
  return contexts.flatMap(({ texts, occluders }) =>
    texts.flatMap((text) => {
      const label = (text.el.textContent ?? '').trim().slice(0, 30);
      return occluders
        .filter((occ) => occ.order > text.order && !text.el.contains(occ.el))
        .filter((occ) => occludes(occ, text))
        .map((occ) => {
          const tag = occ.el.tagName.toLowerCase();
          const detail =
            occ.kind === 'text'
              ? ` "${(occ.el.textContent ?? '').trim().slice(0, 30)}"`
              : '';
          return `SVG テキストが前面の <${tag}>${detail} に遮蔽されている: "${label}"`;
        });
    }),
  );
}

/**
 * 可視の SVG テキストが親 <svg> からはみ出していないこと・前面の他 SVG 要素に遮蔽されていないこと・
 * 背面の `data-text-container="true"` 図形（パネル枠）の内に重心があるテキストがその枠線の内周に収まっていることを検証する
 */
export async function assertSvgTextLayout(
  page: Page,
  modalSelector: string,
  context: string,
): Promise<void> {
  await waitForFonts(page);
  const contextsHandle = await page.evaluateHandle(
    collectSvgContextsInBrowser,
    modalSelector,
  );
  try {
    const paintedHandle = await contextsHandle.evaluateHandle(
      resolveSvgPaintsInBrowser,
    );
    try {
      const overflowIssues = findOverflowIssues(
        await paintedHandle.evaluate(measureTextBoundsInBrowser),
      );
      const resolvedHandle = await paintedHandle.evaluateHandle(
        resolveOccluderGeometryInBrowser,
      );
      try {
        const occlusionIssues = await resolvedHandle.evaluate(
          checkSvgOcclusionInBrowser,
        );
        expect(
          [...overflowIssues, ...occlusionIssues],
          `[${context}] SVG テキストのはみ出し・前面遮蔽・コンテナ枠はみ出しの違反`,
        ).toEqual([]);
      } finally {
        await resolvedHandle.dispose();
      }
    } finally {
      await paintedHandle.dispose();
    }
  } finally {
    await contextsHandle.dispose();
  }
}
