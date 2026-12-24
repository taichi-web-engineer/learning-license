type Rgb = [number, number, number];
export type Rgba = [number, number, number, number];

export interface RawLayer {
  opacity: number;
  bg: string;
  gradientStops: string[];
}

export interface DomNodeMeta {
  id: number;
  parentId: number;
  opacity: number;
  pulsing: boolean;
}

export interface PaintLayer {
  nodeId: number;
  color: string;
  paintOpacity: number;
}

export function resolveCssColorsInBrowser(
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

export function blend(top: Rgba, base: Rgb): Rgb {
  const [r, g, b] = blendOver(top, [base[0], base[1], base[2], 1]);
  return [Math.round(r), Math.round(g), Math.round(b)];
}

export function withOpacity([r, g, b, a]: Rgba, opacity: number): Rgba {
  return [r, g, b, a * opacity];
}

export function resolveBackgrounds(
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

export function contrastRatioRgb(c1: Rgb, c2: Rgb): number {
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
export function compositePaintLayers(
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
export function compositePaintStack(
  ...args: Parameters<typeof compositePaintLayers>
): Rgb {
  const out = blendOver(compositePaintLayers(...args), [255, 255, 255, 1]);
  return [Math.round(out[0]), Math.round(out[1]), Math.round(out[2])];
}
