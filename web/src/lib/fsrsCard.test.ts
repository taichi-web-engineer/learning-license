import { describe, expect, it } from 'vitest';
import type { StoredFsrsCard } from '../types';
import { reviveCard, serializeCard } from './fsrsCard';

// 再学習中（learning_steps が 0 でない）で、復習済みのカード
const RELEARNING: StoredFsrsCard = {
  due: '2026-12-20T09:10:00.000Z',
  stability: 1.2,
  difficulty: 6.5,
  scheduled_days: 0,
  learning_steps: 1,
  reps: 4,
  lapses: 1,
  state: 3,
  last_review: '2026-12-20T09:00:00.000Z',
};

describe('fsrs_state.json card conversion shared by PWA and CLI', () => {
  it('round-trips a stored card without losing or changing any field', () => {
    expect(serializeCard(reviveCard(RELEARNING))).toStrictEqual(RELEARNING);
  });

  it('drops fields removed in ts-fsrs v6 (elapsed_days) when writing back a legacy record', () => {
    const legacy = { ...RELEARNING, elapsed_days: 0 } as StoredFsrsCard;
    expect(serializeCard(reviveCard(legacy))).toStrictEqual(RELEARNING);
  });
});
