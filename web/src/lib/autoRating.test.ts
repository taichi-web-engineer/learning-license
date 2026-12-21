import { describe, expect, it } from 'vitest';
import type { StudyLogEntry } from '../types';
import { type AnswerSignals, inferRating } from './autoRating';

let seq = 0;

function logEntry(overrides: Partial<StudyLogEntry> = {}): StudyLogEntry {
  seq += 1;
  return {
    id: `log-${seq}`,
    ts: new Date(Date.UTC(2026, 11, 1, 0, 0, seq)).toISOString(),
    cardId: `other-${seq}`,
    deckId: 'symbols',
    rating: 3,
    correct: true,
    elapsedMs: 20_000,
    answerMs: 10_000,
    reviewMs: 10_000,
    source: 'pwa',
    ...overrides,
  };
}

function correct(answerMs: number, reviewMs = 5_000): AnswerSignals {
  return { outcome: 'correct', answerMs, reviewMs };
}

function rate(signals: AnswerSignals, logs: StudyLogEntry[] = []) {
  return inferRating(signals, 'sym-001', 'symbols', logs);
}

describe('inferRating', () => {
  it('不正解と「わからない」は、どれだけ速くても「もう一度」にする', () => {
    const lastCorrect = [logEntry({ cardId: 'sym-001' })];
    for (const outcome of ['wrong', 'gaveup'] as const) {
      expect(
        rate({ outcome, answerMs: 1_000, reviewMs: 1_000 }, lastCorrect),
      ).toBe(1);
    }
  });

  it('初めて見るカードの即答は当て推量かもしれないので「簡単」にしない', () => {
    expect(rate(correct(2_000))).toBe(3);
  });

  it('前回も正解したカードを速く答えたら「簡単」にする', () => {
    expect(rate(correct(2_000), [logEntry({ cardId: 'sym-001' })])).toBe(4);
  });

  it('直近の回答が不正解なら、それより前に正解していても「簡単」にしない', () => {
    const logs = [
      logEntry({ cardId: 'sym-001' }),
      logEntry({ cardId: 'sym-001', rating: 1, correct: false }),
    ];
    expect(rate(correct(2_000), logs)).toBe(3);
  });

  it('普段より大幅に遅い正解は「難しい」にする', () => {
    expect(rate(correct(30_000))).toBe(2);
  });

  it('遅さは本人の普段の回答時間を基準に判断する', () => {
    const slowLearner = Array.from({ length: 5 }, () =>
      logEntry({ answerMs: 25_000 }),
    );
    expect(rate(correct(30_000), slowLearner)).toBe(3);
  });

  it('同じデッキの履歴が足りれば、所要時間の違う他デッキを基準に混ぜない', () => {
    const logs = [
      ...Array.from({ length: 5 }, () =>
        logEntry({ deckId: 'calculations', answerMs: 50_000 }),
      ),
      ...Array.from({ length: 5 }, () => logEntry({ answerMs: 8_000 })),
    ];
    expect(rate(correct(20_000), logs)).toBe(2);
  });

  it('離席とみなす長さの回答時間は「難しい」の根拠にしない', () => {
    expect(rate(correct(10 * 60_000))).toBe(3);
  });

  it('普通の速さで正解しても解説を長く読んだら「難しい」にする', () => {
    expect(rate(correct(10_000, 40_000))).toBe(2);
  });

  it('速く正解して解説を長く読んだ場合は「簡単」にせず「普通」にとどめる', () => {
    const logs = [logEntry({ cardId: 'sym-001' })];
    expect(rate(correct(2_000, 40_000), logs)).toBe(3);
  });

  it('離席とみなす長さの解説表示時間は評価を下げる根拠にしない', () => {
    expect(rate(correct(10_000, 10 * 60_000))).toBe(3);
  });
});
