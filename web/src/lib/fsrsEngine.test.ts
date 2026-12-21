import { describe, expect, it } from 'vitest';
import { REGISTERED_ANIMATION_IDS } from '../components/AnswerAnimations';
import type { StudyLogEntry } from '../types';
import { ALL_CARDS } from './decks';
import {
  applyRating,
  buildStudyQueue,
  createEmptyState,
  mergeFsrsStates,
  mergeStudyLogs,
} from './fsrsEngine';

describe('FSRS engine & conflict-free sync', () => {
  it('loads starter decks with unique card IDs', () => {
    expect(ALL_CARDS.length).toBeGreaterThanOrEqual(80);
    const ids = new Set(ALL_CARDS.map((c) => c.id));
    expect(ids.size).toBe(ALL_CARDS.length);
  });

  it('schedules next due date', () => {
    const now = new Date('2026-12-19T08:00:00.000Z');
    const empty = createEmptyState();
    const { nextState, updatedCard } = applyRating(empty, 'sym-001', 3, now);
    expect(updatedCard.reps).toBe(1);
    expect(new Date(updatedCard.due).getTime()).toBeGreaterThan(now.getTime());
    expect(nextState.cards['sym-001']).toEqual(updatedCard);
  });

  it('prioritizes due cards before unseen priority S cards', () => {
    const now = new Date('2026-12-19T08:00:00.000Z');
    const past = new Date('2026-12-18T08:00:00.000Z');
    const base = createEmptyState();
    const { nextState } = applyRating(base, 'calc-001', 1, past);
    // Force due in the past
    nextState.cards['calc-001'].due = past.toISOString();

    const queue = buildStudyQueue(ALL_CARDS, nextState, {
      maxTotal: 6,
      now,
    });
    expect(queue[0].card.id).toBe('calc-001');
    expect(queue[0].queueType).toBe('due');
    expect(queue.length).toBe(6);
  });

  it('fills a session with unseen cards up to the session size when no reviews are due', () => {
    const now = new Date('2026-12-19T08:00:00.000Z');

    const queue = buildStudyQueue(ALL_CARDS, createEmptyState(), { now });

    expect(queue.map((q) => q.queueType)).toEqual(Array(25).fill('new'));
  });

  it('merges local and remote FSRS states keeping newest last_review per card', () => {
    const t1 = new Date('2026-12-19T08:00:00.000Z');
    const t2 = new Date('2026-12-19T09:00:00.000Z');

    const local = applyRating(createEmptyState(), 'sym-001', 3, t2).nextState;
    const remoteStep1 = applyRating(
      createEmptyState(),
      'sym-001',
      1,
      t1,
    ).nextState;
    const remote = applyRating(remoteStep1, 'law-001', 4, t1).nextState;

    const merged = mergeFsrsStates(local, remote);
    expect(Object.keys(merged.cards).sort()).toEqual(['law-001', 'sym-001']);
    expect(merged.cards['sym-001'].last_review).toBe(t2.toISOString());
    expect(merged.cards['law-001'].last_review).toBe(t1.toISOString());
  });

  it('deduplicates and sorts study logs chronologically', () => {
    const a: StudyLogEntry = {
      id: '1-sym-001',
      ts: '2026-12-19T08:00:00.000Z',
      cardId: 'sym-001',
      deckId: 'symbols',
      rating: 3,
      correct: true,
      elapsedMs: 2500,
      source: 'pwa',
    };
    const b: StudyLogEntry = {
      id: '2-law-001',
      ts: '2026-12-19T08:05:00.000Z',
      cardId: 'law-001',
      deckId: 'numbers_laws',
      rating: 1,
      correct: false,
      elapsedMs: 4100,
      source: 'ai-chat',
    };
    const merged = mergeStudyLogs([b, a], [a]);
    expect(merged.map((x) => x.id)).toEqual(['1-sym-001', '2-law-001']);
  });

  it('registers all answerMedia animations referenced by cards', () => {
    const valid = new Set<string>(REGISTERED_ANIMATION_IDS);
    for (const card of ALL_CARDS) {
      if (card.answerMedia?.animation) {
        expect(valid.has(card.answerMedia.animation)).toBe(true);
      }
    }
  });
});
