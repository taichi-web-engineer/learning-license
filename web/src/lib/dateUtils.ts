/**
 * Local-timezone calendar date helpers so daily goals reset at 00:00 local time
 * (e.g. 00:00 JST) rather than 00:00 UTC.
 */

export function getLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isSameLocalDay(
  isoTimestamp: string | undefined,
  referenceDate: Date,
): boolean {
  if (!isoTimestamp) return false;
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return false;
  return getLocalDateKey(parsed) === getLocalDateKey(referenceDate);
}

export function filterLogsForLocalDay<T extends { ts?: string }>(
  logs: T[],
  referenceDate: Date,
): T[] {
  const targetKey = getLocalDateKey(referenceDate);
  return logs.filter((entry) => {
    if (!entry.ts) return false;
    const parsed = new Date(entry.ts);
    if (Number.isNaN(parsed.getTime())) return false;
    return getLocalDateKey(parsed) === targetKey;
  });
}

/**
 * Returns milliseconds remaining until the next local 00:00:00.000.
 */
export function getMsUntilNextLocalMidnight(now: Date): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0,
  );
  return Math.max(0, nextMidnight.getTime() - now.getTime());
}

export function formatLocalMonthDay(date: Date): string {
  return `${date.getMonth() + 1}/${date.getDate()}`;
}
