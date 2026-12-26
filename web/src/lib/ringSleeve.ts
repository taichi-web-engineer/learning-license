export type RingSleeveSize =
  'none' | 'small' | 'medium' | 'large' | 'out_of_range';

export interface RingSleeveJudgment {
  /** 学習用の目安とする換算断面積合計（1.6mm = 2.0mm², 2.0mm = 3.5mm²）。JIS C 2806 付表 4 の規定式ではない */
  area: number;
  /** 学習用の目安とする点数法合計（1.6mm = 1点, 2.0mm = 2点）。JIS C 2806 付表 4 の規定ではない */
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

/**
 * JIS C 2806 付表 4（1.6mm・2.0mm 単線）の組合せ表における各電線径の最大本数。
 * シミュレーター等の入力上限を単一参照元（SSoT）として共有するために公開する。
 */
export const RING_SLEEVE_MAX_WIRE_COUNT = {
  count16: Math.max(...Object.values(MAX_16_BY_20)),
  count20: Math.max(...Object.keys(MAX_16_BY_20).map(Number)),
} as const;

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
      rule: '換算目安 8mm²以下 → 小・小',
    };
  }
  const isLargeBy16Count = count20 === 0 && count16 === 7;
  if (area <= 14 && !isLargeBy16Count) {
    return {
      size: 'medium',
      sleeve: '中',
      mark: '中',
      rule: '換算目安 8超〜14mm² → 中・中',
    };
  }
  const rule =
    area > 14
      ? 'JIS付表4の大組合せ → 大・大'
      : 'JIS付表4の大組合せ・換算法の例外 → 大・大';
  return { size: 'large', sleeve: '大', mark: '大', rule };
}

export interface RingSleeveCombination {
  count16: number;
  count20: number;
}

export interface RingSleeveVerdictPair {
  sleeve: '小' | '中' | '大';
  mark: '○' | '小' | '中' | '大';
}

/**
 * 1.6mm・2.0mm 単線の本数からリングスリーブと圧着マークを判定する。
 *
 * 適用範囲およびスリーブの呼びは JIS C 2806 付表 4 が規定する電線の径と本数の
 * 組合せに基づき、圧着マーク（○・小・中・大）は電気技術者試験センター公表の
 * 組合せ表に従う（2本未満は判定対象外、表外の組合せは適用範囲外）。
 * 返り値の {@link RingSleeveJudgment.area}・{@link RingSleeveJudgment.points} は
 * いずれも学習用の目安であり、これらの計算式や換算断面積による区分自体は
 * JIS C 2806 付表 4 の規定ではない（`points` は判定処理には使用しない）。
 * 実装上は、付表 4 の許容本数上限（`MAX_16_BY_20`）と個別条件（1.6×2 は小・○、
 * 1.6×7 は大・大）を適用したうえで、残る適用組合せを換算断面積の区分
 * （8mm² 以下を小、8mm² 超〜14mm² 以下を中、それ以外の表内組合せを大）で分類しており、
 * 1.6mm・2.0mm 単線の全適用組合せで付表 4 および試験センター公表表と一致する。
 */
export function judgeRingSleeve(
  count16: number,
  count20: number,
): RingSleeveJudgment {
  const area = count16 * 2.0 + count20 * 3.5;
  const points = count16 + count20 * 2;
  return { area, points, ...classifyRingSleeve(count16, count20, area) };
}

/**
 * 早見表の 1 行が表す 1 つ以上の電線組合せを判定し、すべてが同一の有効な
 * （sleeve, mark）へ収まることを検証して返す。
 */
export function judgeRingSleeveCombinations(
  combinations: ReadonlyArray<RingSleeveCombination>,
): RingSleeveVerdictPair {
  if (combinations.length === 0) {
    throw new Error('ringSleeve combination list must not be empty');
  }
  let resolved: RingSleeveVerdictPair | undefined;
  for (const { count16, count20 } of combinations) {
    const verdict = judgeRingSleeve(count16, count20);
    if (
      verdict.sleeve === '—' ||
      verdict.sleeve === '範囲外' ||
      verdict.mark === '—'
    ) {
      throw new Error(
        `Invalid ringSleeve combination (1.6mm×${count16}, 2.0mm×${count20}): ${verdict.rule}`,
      );
    }
    if (
      resolved &&
      (resolved.sleeve !== verdict.sleeve || resolved.mark !== verdict.mark)
    ) {
      throw new Error(
        `Inconsistent ringSleeve combinations: expected ${resolved.sleeve}/${resolved.mark}, got ${verdict.sleeve}/${verdict.mark}`,
      );
    }
    resolved = { sleeve: verdict.sleeve, mark: verdict.mark };
  }
  return resolved as RingSleeveVerdictPair;
}

function formatWireParts(count20Label: string, count16Label: string): string {
  const parts: string[] = [];
  if (count20Label) parts.push(`2.0mm × ${count20Label}`);
  if (count16Label) parts.push(`1.6mm × ${count16Label}`);
  return parts.join(' ＋ ');
}

function isContiguousAscending(values: ReadonlyArray<number>): boolean {
  for (let i = 1; i < values.length; i++) {
    if (values[i] !== values[i - 1] + 1) return false;
  }
  return true;
}

function formatSingleCombination({
  count16,
  count20,
}: RingSleeveCombination): string {
  return formatWireParts(
    count20 > 0 ? `${count20}本` : '',
    count16 > 0 ? `${count16}本` : '',
  );
}

/**
 * 1 つ以上の電線組合せ（1.6mm・2.0mm 単線）から、表示用の電線組合せ文字列を生成する。
 * 単一組合せ・片方の本数が連続する範囲（例: 1.6mm × 5〜6本）・列挙（/ 区切り）に対応する。
 */
export function formatRingSleeveCombinations(
  combinations: ReadonlyArray<RingSleeveCombination>,
): string {
  if (combinations.length === 0) {
    throw new Error('ringSleeve combination list must not be empty');
  }
  if (combinations.length === 1) {
    return formatSingleCombination(combinations[0]);
  }
  const same20 = combinations.every(
    (c) => c.count20 === combinations[0].count20,
  );
  if (same20) {
    const counts16 = combinations.map((c) => c.count16);
    if (isContiguousAscending(counts16)) {
      const c20 = combinations[0].count20;
      return formatWireParts(
        c20 > 0 ? `${c20}本` : '',
        `${counts16[0]}〜${counts16[counts16.length - 1]}本`,
      );
    }
  }
  const same16 = combinations.every(
    (c) => c.count16 === combinations[0].count16,
  );
  if (same16) {
    const counts20 = combinations.map((c) => c.count20);
    if (isContiguousAscending(counts20)) {
      const c16 = combinations[0].count16;
      return formatWireParts(
        `${counts20[0]}〜${counts20[counts20.length - 1]}本`,
        c16 > 0 ? `${c16}本` : '',
      );
    }
  }
  return combinations.map(formatSingleCombination).join(' / ');
}
