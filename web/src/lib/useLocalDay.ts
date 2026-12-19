import { useEffect, useState } from 'react';
import { getLocalDateKey, getMsUntilNextLocalMidnight } from './dateUtils';

/**
 * Tracks the current local calendar day and automatically triggers a re-render
 * right at local 00:00 (and when the app/tab resumes after sleep or date change).
 */
export function useLocalDay(): { now: Date; dateKey: string } {
  const [now, setNow] = useState<Date>(() => new Date());
  const dateKey = getLocalDateKey(now);

  useEffect(() => {
    const syncIfDateChanged = () => {
      const current = new Date();
      if (getLocalDateKey(current) !== dateKey) {
        setNow(current);
      }
    };

    // Add a small buffer past 00:00:00.000 so `new Date()` is reliably on the new day
    const msUntilMidnight = getMsUntilNextLocalMidnight(new Date()) + 150;
    const timerId = window.setTimeout(() => {
      setNow(new Date());
    }, msUntilMidnight);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncIfDateChanged();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', syncIfDateChanged);
    window.addEventListener('pageshow', syncIfDateChanged);

    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', syncIfDateChanged);
      window.removeEventListener('pageshow', syncIfDateChanged);
    };
  }, [dateKey]);

  return { now, dateKey };
}
