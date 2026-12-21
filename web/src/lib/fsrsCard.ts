// progress/fsrs_state.json のカード1枚分と ts-fsrs の Card との相互変換。
// PWA（fsrsEngine.ts）と CLI（scripts/coach_cli.mjs）が同じファイルを読み書きするため、両方がこのモジュールを使う。
// CLI は Node の型注釈の除去でこのファイルを直接 import するので、型以外の TypeScript 固有の構文（enum など）と、
// 拡張子を省いた値の import は使わない。
import { type Card, createEmptyCard } from 'ts-fsrs';
import type { StoredFsrsCard } from '../types';

export function reviveCard(
  stored: StoredFsrsCard | undefined,
  now = new Date(),
): Card {
  if (!stored) return createEmptyCard(now);
  return {
    ...stored,
    due: new Date(stored.due),
    last_review: stored.last_review ? new Date(stored.last_review) : undefined,
  };
}

export function serializeCard(card: Card): StoredFsrsCard {
  return {
    due: card.due instanceof Date ? card.due.toISOString() : String(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps ?? 0,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review:
      card.last_review instanceof Date
        ? card.last_review.toISOString()
        : card.last_review
          ? String(card.last_review)
          : undefined,
  };
}
