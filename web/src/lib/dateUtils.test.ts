import { describe, expect, it } from 'vitest';
import {
  filterLogsForLocalDay,
  formatLocalMonthDay,
  getLocalDateKey,
  getMsUntilNextLocalMidnight,
  isSameLocalDay,
} from './dateUtils';

describe('local date & 00:00 daily goal reset utilities', () => {
  it('formats local calendar date key as YYYY-MM-DD', () => {
    const localMorning = new Date(2026, 11, 20, 7, 30, 0);
    expect(getLocalDateKey(localMorning)).toBe('2026-12-20');
    expect(formatLocalMonthDay(localMorning)).toBe('12/20');
  });

  it('resets daily log count at local 00:00:00 boundary', () => {
    const beforeMidnight = new Date(2026, 11, 19, 23, 59, 59, 999);
    const atMidnight = new Date(2026, 11, 20, 0, 0, 0, 0);
    const earlyMorning = new Date(2026, 11, 20, 7, 28, 0, 0);

    const logs = [
      { id: 'yesterday-late', ts: beforeMidnight.toISOString() },
      { id: 'today-midnight', ts: atMidnight.toISOString() },
      { id: 'today-morning', ts: earlyMorning.toISOString() },
      { id: 'invalid', ts: 'not-a-date' },
    ];

    expect(
      filterLogsForLocalDay(logs, beforeMidnight).map((l) => l.id),
    ).toEqual(['yesterday-late']);
    expect(filterLogsForLocalDay(logs, atMidnight).map((l) => l.id)).toEqual([
      'today-midnight',
      'today-morning',
    ]);
    expect(isSameLocalDay(beforeMidnight.toISOString(), atMidnight)).toBe(
      false,
    );
    expect(isSameLocalDay(atMidnight.toISOString(), earlyMorning)).toBe(true);
  });

  it('computes milliseconds remaining until next local 00:00:00', () => {
    const oneSecBeforeMidnight = new Date(2026, 11, 19, 23, 59, 59, 0);
    expect(getMsUntilNextLocalMidnight(oneSecBeforeMidnight)).toBe(1000);

    const exactMidnight = new Date(2026, 11, 20, 0, 0, 0, 0);
    expect(getMsUntilNextLocalMidnight(exactMidnight)).toBe(
      24 * 60 * 60 * 1000,
    );
  });
});
