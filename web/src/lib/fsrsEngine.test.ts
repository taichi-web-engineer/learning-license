import { describe, expect, it } from 'vitest';
import { REGISTERED_ANIMATION_IDS } from '../components/AnswerAnimations';
import type { FsrsStateFile, StudyLogEntry } from '../types';
import { ALL_CARDS } from './decks';
import {
  applyRating,
  buildStudyQueue,
  createEmptyState,
  getNextDueMs,
  mergeFsrsStates,
  mergeStudyLogs,
} from './fsrsEngine';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 指定カードを学習済みにし、期限（now からの日数）と間違えた回数を与える */
function studiedState(
  now: Date,
  entries: Array<{ id: string; dueInDays: number; lapses: number }>,
): FsrsStateFile {
  const state = createEmptyState();
  for (const { id, dueInDays, lapses } of entries) {
    const { updatedCard } = applyRating(state, id, 3, now);
    state.cards[id] = {
      ...updatedCard,
      due: new Date(now.getTime() + dueInDays * DAY_MS).toISOString(),
      lapses,
    };
  }
  return state;
}

const SYMBOL_CARDS = ALL_CARDS.filter((c) => c.deckId === 'symbols');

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

  it('starts a deck whose cards are all studied and none are due yet', () => {
    const now = new Date('2026-12-19T08:00:00.000Z');
    const state = studiedState(
      now,
      SYMBOL_CARDS.map((c) => ({ id: c.id, dueInDays: 7, lapses: 0 })),
    );

    const queue = buildStudyQueue(ALL_CARDS, state, {
      deckId: 'symbols',
      now,
    });

    expect(queue.map((q) => q.queueType)).toEqual(Array(25).fill('early'));
  });

  it('orders a deck queue as due reviews, unseen cards, then not-yet-due cards by lapses and due date', () => {
    const now = new Date('2026-12-19T08:00:00.000Z');
    const state = studiedState(now, [
      { id: 'sym-001', dueInDays: -1, lapses: 0 },
      { id: 'sym-003', dueInDays: 1, lapses: 0 },
      { id: 'sym-004', dueInDays: 5, lapses: 2 },
      { id: 'sym-005', dueInDays: 3, lapses: 2 },
      { id: 'sym-006', dueInDays: 2, lapses: 1 },
    ]);

    const queue = buildStudyQueue(SYMBOL_CARDS.slice(0, 6), state, {
      deckId: 'symbols',
      now,
    });

    expect(queue.map((q) => [q.card.id, q.queueType])).toEqual([
      ['sym-001', 'due'],
      ['sym-002', 'new'],
      ['sym-005', 'early'],
      ['sym-004', 'early'],
      ['sym-006', 'early'],
      ['sym-003', 'early'],
    ]);
  });

  it('leaves not-yet-due cards out of the queue when no deck is chosen', () => {
    const now = new Date('2026-12-19T08:00:00.000Z');
    const state = studiedState(now, [
      { id: 'sym-001', dueInDays: -1, lapses: 0 },
      { id: 'sym-003', dueInDays: 1, lapses: 3 },
    ]);

    const queue = buildStudyQueue(SYMBOL_CARDS.slice(0, 3), state, { now });

    expect(queue.map((q) => q.card.id)).toEqual(['sym-001', 'sym-002']);
  });

  it('finds the earliest due time strictly after now, or null when nothing is scheduled ahead', () => {
    const now = new Date('2026-12-19T08:00:00.000Z');
    const alreadyDue = [
      { id: 'sym-001', dueInDays: -1, lapses: 0 },
      { id: 'sym-002', dueInDays: 0, lapses: 0 },
    ];
    const state = studiedState(now, [
      ...alreadyDue,
      { id: 'sym-003', dueInDays: 3, lapses: 0 },
      { id: 'sym-004', dueInDays: 1, lapses: 0 },
      { id: 'sym-005', dueInDays: 2, lapses: 0 },
    ]);

    expect(getNextDueMs(state, now)).toBe(now.getTime() + DAY_MS);
    expect(getNextDueMs(studiedState(now, alreadyDue), now)).toBeNull();
    expect(getNextDueMs(createEmptyState(), now)).toBeNull();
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
