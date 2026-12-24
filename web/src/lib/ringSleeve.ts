export type RingSleeveSize =
  'none' | 'small' | 'medium' | 'large' | 'out_of_range';

export interface RingSleeveJudgment {
  /** 1.6mm = 2.0mm², 2.0mm = 3.5mm² の選定用換算断面積合計（JIS C 2806） */
  area: number;
  /** 1.6mm = 1点, 2.0mm = 2点 の点数法合計 */
  points: number;
  size: RingSleeveSize;
  sleeve: '—' | '小' | '中' | '大' | '範囲外';
  mark: '—' | '○' | '小' | '中' | '大';
  rule: string;
}

type SleeveOutcome = Pick<
  RingSleeveJudgment,
  'size' | 'sleeve' | 'mark' | 'rule'
>;

/**
 * JIS C 2806 付表 4（1.6mm・2.0mm 単線）における、2.0mm の本数ごとの
 * 1.6mm 最大許容本数（大スリーブ上限）。これを超える組合せは適用範囲外。
 */
const MAX_16_BY_20: Record<number, number> = {
  0: 7,
  1: 6,
  2: 4,
  3: 2,
  4: 1,
  5: 0,
};

function classifyRingSleeve(
  count16: number,
  count20: number,
  area: number,
): SleeveOutcome {
  if (count16 + count20 < 2) {
    return { size: 'none', sleeve: '—', mark: '—', rule: '2本以上で判定' };
  }
  if (count16 === 2 && count20 === 0) {
    return {
      size: 'small',
      sleeve: '小',
      mark: '○',
      rule: '1.6・2.0単線：1.6×2のみ○',
    };
  }
  const max16 = MAX_16_BY_20[count20];
  if (max16 === undefined || count16 > max16) {
    return {
      size: 'out_of_range',
      sleeve: '範囲外',
      mark: '—',
      rule: 'JIS付表4 範囲外',
    };
  }
  if (area <= 8) {
    return {
      size: 'small',
      sleeve: '小',
      mark: '小',
      rule: '8mm²以下 → 小・小',
    };
  }
  const isLargeBy16Count = count20 === 0 && count16 === 7;
  if (area <= 14 && !isLargeBy16Count) {
    return {
      size: 'medium',
      sleeve: '中',
      mark: '中',
      rule: '8超〜14mm² → 中・中',
    };
  }
  const rule = area > 14 ? 'JIS付表4内 → 大・大' : '特例：1.6×7本 → 大・大';
  return { size: 'large', sleeve: '大', mark: '大', rule };
}

/**
 * 1.6mm・2.0mm 単線の本数からリングスリーブと圧着刻印を判定する（JIS C 2806 付表 4）。
 * 1.6mm は 2.0mm²、2.0mm は 3.5mm² として換算し、付表 4 の適用組合せ内で
 * 8mm² 以下を小（1.6×2 のみ ○）、8mm² 超〜14mm² 以下を中（ただし 1.6×7 は大）、
 * それ以外の付表 4 適用組合せを大、表外の組合せは適用範囲外とする。
 */
export function judgeRingSleeve(
  count16: number,
  count20: number,
): RingSleeveJudgment {
  const area = count16 * 2.0 + count20 * 3.5;
  const points = count16 + count20 * 2;
  return { area, points, ...classifyRingSleeve(count16, count20, area) };
}
