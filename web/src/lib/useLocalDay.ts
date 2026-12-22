import { useEffect, useState } from 'react';
import { getMsUntilNextLocalMidnight } from './dateUtils';

/**
 * 画面の集計に使う現在時刻。次のときに現在時刻へ更新して再描画させる。
 * - ローカルの 0:00（今日の集計を切り替える）
 * - `getNextRefreshMs` が返す時刻（同じ日のうちに来る復習期限など。`now` より後の時刻か、無ければ null を返す）
 * - アプリが画面に戻ったとき（バックグラウンドではタイマーが遅れる・止まるため、日付が同じでも数え直す）
 *
 * `getNextRefreshMs` は参照が変わるたびにタイマーを張り直すので、呼ぶ側で `useCallback` に包む
 */
export function useLocalDay(getNextRefreshMs?: (now: Date) => number | null): {
  now: Date;
} {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const refresh = () => setNow(new Date());

    // 0:00 ちょうどより少し後にして、`new Date()` が確実に新しい日付になるようにする
    const midnightMs = now.getTime() + getMsUntilNextLocalMidnight(now) + 150;
    const refreshAtMs = Math.min(
      midnightMs,
      getNextRefreshMs?.(now) ?? midnightMs,
    );
    // `now` を基準に求めるので、タイマーを張り直す時点で予定の時刻を過ぎていれば負になる。0 に切り上げてすぐ更新する
    const msUntilRefresh = Math.max(0, refreshAtMs - Date.now());
    const timerId = window.setTimeout(refresh, msUntilRefresh);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);

    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [now, getNextRefreshMs]);

  return { now };
}
