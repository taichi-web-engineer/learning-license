import { describe, expect, it } from 'vitest';
import {
  formatRingSleeveCombinations,
  judgeRingSleeve,
  judgeRingSleeveCombinations,
  RING_SLEEVE_MAX_WIRE_COUNT,
} from './ringSleeve';

describe('judgeRingSleeve', () => {
  it('電線が2本未満のときは判定しない', () => {
    expect(judgeRingSleeve(0, 0).size).toBe('none');
    expect(judgeRingSleeve(1, 0).size).toBe('none');
    expect(judgeRingSleeve(0, 1).size).toBe('none');
  });

  it('1.6mm×2本だけが小スリーブ・刻印○で、他の2本接続は刻印小になる', () => {
    expect(judgeRingSleeve(2, 0)).toMatchObject({
      size: 'small',
      sleeve: '小',
      mark: '○',
    });
    expect(judgeRingSleeve(1, 1)).toMatchObject({
      size: 'small',
      sleeve: '小',
      mark: '小',
    });
    expect(judgeRingSleeve(0, 2)).toMatchObject({
      size: 'small',
      sleeve: '小',
      mark: '小',
    });
  });

  it('1.6mm×2本の判定理由に1.6・2.0mm単線限定の前提を含める', () => {
    expect(judgeRingSleeve(2, 0).rule).toBe('1.6・2.0単線：1.6×2のみ○');
  });

  it('7点以上でも換算断面積が14mm²以下（2.0×2＋1.6×3、2.0×4）は中スリーブ・刻印中になる', () => {
    expect(judgeRingSleeve(3, 2)).toMatchObject({
      size: 'medium',
      sleeve: '中',
      mark: '中',
    });
    expect(judgeRingSleeve(0, 4)).toMatchObject({
      size: 'medium',
      sleeve: '中',
      mark: '中',
    });
  });

  it('JIS付表4の大スリーブ適用組合せ（2.0×2＋1.6×4、2.0×3＋1.6×2、2.0×5）は大スリーブ・刻印大になる', () => {
    expect(judgeRingSleeve(4, 2)).toMatchObject({
      size: 'large',
      sleeve: '大',
      mark: '大',
    });
    expect(judgeRingSleeve(2, 3)).toMatchObject({
      size: 'large',
      sleeve: '大',
      mark: '大',
    });
    expect(judgeRingSleeve(0, 5)).toMatchObject({
      size: 'large',
      sleeve: '大',
      mark: '大',
    });
  });

  it('1.6mm×6本は中、1.6mm×7本はJIS付表4の大組合せ（換算法の例外）で大スリーブ・刻印大になる', () => {
    expect(judgeRingSleeve(6, 0)).toMatchObject({
      size: 'medium',
      sleeve: '中',
      mark: '中',
    });
    expect(judgeRingSleeve(7, 0)).toMatchObject({
      size: 'large',
      sleeve: '大',
      mark: '大',
      rule: 'JIS付表4の大組合せ・換算法の例外 → 大・大',
    });
  });

  it('判定理由のruleで学習用の換算目安とJIS付表4の組合せ規定を区別する', () => {
    expect(judgeRingSleeve(3, 0).rule).toBe('換算目安 8mm²以下 → 小・小');
    expect(judgeRingSleeve(5, 0).rule).toBe('換算目安 8超〜14mm² → 中・中');
    expect(judgeRingSleeve(0, 5).rule).toBe('JIS付表4の大組合せ → 大・大');
    expect(judgeRingSleeve(7, 0).rule).toBe(
      'JIS付表4の大組合せ・換算法の例外 → 大・大',
    );
  });

  it('JIS付表4の組合せ上限を超える異径・同径の接続は換算17.5mm²以下でも適用範囲外になる', () => {
    for (const [c16, c20] of [
      [8, 0],
      [7, 1],
      [5, 2],
      [3, 3],
      [2, 4],
      [1, 5],
      [0, 6],
    ] as const) {
      expect(judgeRingSleeve(c16, c20)).toMatchObject({
        size: 'out_of_range',
        sleeve: '範囲外',
        mark: '—',
      });
    }
  });
});

describe('judgeRingSleeveCombinations', () => {
  it('同一のスリーブ・刻印になる複数組合せを解決して返す', () => {
    expect(
      judgeRingSleeveCombinations([
        { count16: 5, count20: 0 },
        { count16: 6, count20: 0 },
      ]),
    ).toEqual({ sleeve: '中', mark: '中' });
  });

  it('空の組合せ一覧を拒否する', () => {
    expect(() => judgeRingSleeveCombinations([])).toThrow(/must not be empty/);
  });

  it('2本未満やJIS付表4の範囲外の組合せを拒否する', () => {
    expect(() =>
      judgeRingSleeveCombinations([{ count16: 1, count20: 0 }]),
    ).toThrow(/Invalid ringSleeve combination/);
    expect(() =>
      judgeRingSleeveCombinations([{ count16: 8, count20: 0 }]),
    ).toThrow(/Invalid ringSleeve combination/);
  });

  it('スリーブまたは刻印が一致しない組合せの混在を拒否する', () => {
    // 同じ「小」スリーブだが刻印が「○」と「小」で異なる
    expect(() =>
      judgeRingSleeveCombinations([
        { count16: 2, count20: 0 },
        { count16: 3, count20: 0 },
      ]),
    ).toThrow(/Inconsistent ringSleeve combinations/);
    // スリーブ自体が「小」と「中」で異なる
    expect(() =>
      judgeRingSleeveCombinations([
        { count16: 4, count20: 0 },
        { count16: 5, count20: 0 },
      ]),
    ).toThrow(/Inconsistent ringSleeve combinations/);
  });
});

describe('formatRingSleeveCombinations', () => {
  it('単一組合せと連続範囲から表示用文字列を導出する', () => {
    expect(formatRingSleeveCombinations([{ count16: 2, count20: 0 }])).toBe(
      '1.6mm × 2本',
    );
    expect(formatRingSleeveCombinations([{ count16: 2, count20: 1 }])).toBe(
      '2.0mm × 1本 ＋ 1.6mm × 2本',
    );
    expect(
      formatRingSleeveCombinations([
        { count16: 5, count20: 0 },
        { count16: 6, count20: 0 },
      ]),
    ).toBe('1.6mm × 5〜6本');
    expect(
      formatRingSleeveCombinations([
        { count16: 1, count20: 1 },
        { count16: 2, count20: 1 },
      ]),
    ).toBe('2.0mm × 1本 ＋ 1.6mm × 1〜2本');
    expect(
      formatRingSleeveCombinations([
        { count16: 0, count20: 2 },
        { count16: 0, count20: 3 },
      ]),
    ).toBe('2.0mm × 2〜3本');
  });

  it('不連続または異種混在の複数組合せは「〜」で丸めず「 / 」で列挙する', () => {
    expect(
      formatRingSleeveCombinations([
        { count16: 3, count20: 0 },
        { count16: 5, count20: 0 },
      ]),
    ).toBe('1.6mm × 3本 / 1.6mm × 5本');
  });
});

describe('RING_SLEEVE_MAX_WIRE_COUNT', () => {
  it('JIS付表4（1.6mm・2.0mm単線）の最大許容本数（1.6mm=7本・2.0mm=5本）と一致する', () => {
    expect(RING_SLEEVE_MAX_WIRE_COUNT).toEqual({ count16: 7, count20: 5 });
    expect(judgeRingSleeve(RING_SLEEVE_MAX_WIRE_COUNT.count16, 0).size).toBe(
      'large',
    );
    expect(
      judgeRingSleeve(RING_SLEEVE_MAX_WIRE_COUNT.count16 + 1, 0).size,
    ).toBe('out_of_range');
    expect(judgeRingSleeve(0, RING_SLEEVE_MAX_WIRE_COUNT.count20).size).toBe(
      'large',
    );
    expect(
      judgeRingSleeve(0, RING_SLEEVE_MAX_WIRE_COUNT.count20 + 1).size,
    ).toBe('out_of_range');
  });
});
