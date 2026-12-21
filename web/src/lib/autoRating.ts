import type { StudyLogEntry } from '../types';

export type AnswerOutcome = 'correct' | 'wrong' | 'gaveup';

export interface AnswerSignals {
  outcome: AnswerOutcome;
  /** カードを表示してから回答（選択・答えを見る）までのミリ秒 */
  answerMs: number;
  /** 回答してから次のカードへ進むまで、答えと解説を見ていたミリ秒 */
  reviewMs: number;
}

/** これより長い時間は離席とみなし、速さ・迷いの判断材料にしない */
const IDLE_MS = 3 * 60_000;
/** 自分の基準値を出すのに要る、正解した回答の最小件数 */
const MIN_BASELINE_SAMPLES = 5;
/** 基準値には直近のこの件数だけを使い、慣れによる速度の変化に追従する */
const BASELINE_WINDOW = 50;
/** 履歴が足りない間の、正解までの時間と解説を見る時間の中央値の仮定 */
const DEFAULT_MEDIAN_ANSWER_MS = 12_000;
const DEFAULT_MEDIAN_REVIEW_MS = 10_000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 正解した回答の所要時間の中央値。計算問題と記号問題では所要時間が違うので、
 * 同じデッキの履歴が足りればそれを使い、足りなければ全デッキ、それも足りなければ既定値にする。
 */
function personalMedian(
  logs: StudyLogEntry[],
  deckId: string,
  pick: (entry: StudyLogEntry) => number | undefined,
  fallback: number,
): number {
  const samples = logs.flatMap((entry) => {
    const ms = pick(entry);
    return entry.correct && ms !== undefined && ms <= IDLE_MS
      ? [{ deckId: entry.deckId, ms }]
      : [];
  });
  const sameDeck = samples.filter((sample) => sample.deckId === deckId);
  const source =
    sameDeck.length >= MIN_BASELINE_SAMPLES
      ? sameDeck
      : samples.length >= MIN_BASELINE_SAMPLES
        ? samples
        : null;
  if (!source) return fallback;
  return median(source.slice(-BASELINE_WINDOW).map((sample) => sample.ms));
}

/**
 * 回答の正誤・回答までの時間・解説を見ていた時間・そのカードの過去の結果から、
 * FSRS の評価（1: もう一度 / 2: 難しい / 3: 普通 / 4: 簡単）を決める。
 *
 * - 不正解・わからない → 1
 * - 正解でも、自分の普段より大幅に遅い、または普通の速さで答えたのに解説を長く読んだ（当て推量の疑い） → 2
 * - 前回も正解していたカードを、普段より速く答え、解説も長く読まなかった → 4
 * - それ以外の正解 → 3
 */
export function inferRating(
  signals: AnswerSignals,
  cardId: string,
  deckId: string,
  logs: StudyLogEntry[],
): StudyLogEntry['rating'] {
  if (signals.outcome !== 'correct') return 1;

  const medianAnswerMs = personalMedian(
    logs,
    deckId,
    (entry) => entry.answerMs,
    DEFAULT_MEDIAN_ANSWER_MS,
  );
  const medianReviewMs = personalMedian(
    logs,
    deckId,
    (entry) => entry.reviewMs,
    DEFAULT_MEDIAN_REVIEW_MS,
  );
  const fastMs = clamp(medianAnswerMs * 0.7, 4_000, 15_000);
  const slowMs = clamp(medianAnswerMs * 2, 15_000, 60_000);
  const lingerMs = clamp(medianReviewMs * 2, 15_000, 90_000);

  const fast = signals.answerMs <= fastMs;
  const slow = signals.answerMs >= slowMs && signals.answerMs <= IDLE_MS;
  const lingered = signals.reviewMs >= lingerMs && signals.reviewMs <= IDLE_MS;

  if (slow) return 2;
  if (lingered) return fast ? 3 : 2;

  const previous = logs.filter((entry) => entry.cardId === cardId).pop();
  return fast && previous?.correct ? 4 : 3;
}
