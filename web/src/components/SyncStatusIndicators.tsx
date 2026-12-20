import type { ReactNode } from 'react';
import type { SyncStatus } from '../types';
import { StatusLed } from './ui/Instruments';

function getSyncLedTone(
  syncStatus: SyncStatus,
  hasToken: boolean,
): 'amber' | 'crimson' | 'emerald' | 'slate' {
  if (syncStatus.state === 'syncing') return 'amber';
  if (syncStatus.state === 'error') return 'crimson';
  return hasToken ? 'emerald' : 'slate';
}

export function SyncStatusLed({
  syncStatus,
  hasToken,
}: {
  syncStatus: SyncStatus;
  hasToken: boolean;
}) {
  return (
    <StatusLed
      tone={getSyncLedTone(syncStatus, hasToken)}
      pulse={syncStatus.state === 'syncing'}
    />
  );
}

// 同期中・成功・失敗はメッセージをそのまま出し、待機中の文言だけを呼び出し元が決める
export function SyncStatusMessage({
  syncStatus,
  renderIdle,
}: {
  syncStatus: SyncStatus;
  renderIdle: (lastSyncedAt: string | undefined) => ReactNode;
}) {
  if (syncStatus.state === 'syncing') return <>{syncStatus.message}</>;
  if (syncStatus.state === 'success') {
    return (
      <span className="font-semibold text-emerald-800">
        {syncStatus.message}
      </span>
    );
  }
  if (syncStatus.state === 'error') {
    return (
      <span className="font-semibold text-rose-800">{syncStatus.message}</span>
    );
  }
  return <>{renderIdle(syncStatus.lastSyncedAt)}</>;
}
