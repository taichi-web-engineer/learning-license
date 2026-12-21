import { describe, expect, it } from 'vitest';
import type { FsrsStateFile, StudyLogEntry } from '../types';
import { ALL_CARDS } from './decks';
import {
  applyRating,
  buildStudyQueue,
  createEmptyState,
  remainingDailyNewCards,
} from './fsrsEngine';

const DAILY_NEW_LIMIT = 15;

/** 学習を1回始めて、キューのカードをすべて Good で解いた後の状態とログを返す */
function studyOnce(
  state: FsrsStateFile,
  logs: StudyLogEntry[],
  now: Date,
): { state: FsrsStateFile; logs: StudyLogEntry[]; newCount: number } {
  const queue = buildStudyQueue(ALL_CARDS, state, {
    maxNew: remainingDailyNewCards(DAILY_NEW_LIMIT, logs, now),
    maxTotal: 25,
    now,
  });
  let nextState = state;
  const nextLogs = [...logs];
  for (const item of queue) {
    nextState = applyRating(nextState, item.card.id, 3, now).nextState;
    nextLogs.push(logAt(item.card.id, now, item.card.deckId));
  }
  return {
    state: nextState,
    logs: nextLogs,
    newCount: queue.filter((q) => q.queueType === 'new').length,
  };
}

function logAt(cardId: string, at: Date, deckId = 'symbols'): StudyLogEntry {
  return {
    id: `${at.getTime()}-${cardId}`,
    ts: at.toISOString(),
    cardId,
    deckId,
    rating: 3,
    correct: true,
    elapsedMs: 1000,
    source: 'pwa',
  };
}

describe('daily new card limit', () => {
  it('keeps the total of new cards within the limit across two sessions on the same local day', () => {
    const morning = new Date(2026, 11, 21, 8, 0);
    const evening = new Date(2026, 11, 21, 20, 0);

    const first = studyOnce(createEmptyState(), [], morning);
    const second = studyOnce(first.state, first.logs, evening);

    expect(first.newCount).toBe(DAILY_NEW_LIMIT);
    expect(first.newCount + second.newCount).toBeLessThanOrEqual(
      DAILY_NEW_LIMIT,
    );
  });

  it('allows the full limit of new cards again on the next local day', () => {
    const today = new Date(2026, 11, 21, 8, 0);
    const tomorrow = new Date(2026, 11, 22, 8, 0);

    const first = studyOnce(createEmptyState(), [], today);

    expect(remainingDailyNewCards(DAILY_NEW_LIMIT, first.logs, tomorrow)).toBe(
      DAILY_NEW_LIMIT,
    );
  });

  it('does not count cards first studied on an earlier day and reviewed today', () => {
    const yesterday = new Date(2026, 11, 20, 8, 0);
    const today = new Date(2026, 11, 21, 8, 0);
    const logs = [
      logAt('sym-001', yesterday),
      logAt('sym-001', today),
      logAt('law-001', today),
    ];

    expect(remainingDailyNewCards(DAILY_NEW_LIMIT, logs, today)).toBe(
      DAILY_NEW_LIMIT - 1,
    );
  });
});
