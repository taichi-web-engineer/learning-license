import { describe, expect, it } from 'vitest';
import { judgeRingSleeve } from './ringSleeve';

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

  it('1.6mm×6本は中、1.6mm×7本は特例で大スリーブ・刻印大になり専用理由を返す', () => {
    expect(judgeRingSleeve(6, 0)).toMatchObject({
      size: 'medium',
      sleeve: '中',
      mark: '中',
    });
    expect(judgeRingSleeve(7, 0)).toMatchObject({
      size: 'large',
      sleeve: '大',
      mark: '大',
      rule: '特例：1.6×7本 → 大・大',
    });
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
