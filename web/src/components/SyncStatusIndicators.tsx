import type { ReactNode } from 'react';
import type { SyncStatus } from '../types';
import { StatusLed } from './ui/Instruments';

function getSyncLedMeta(
  syncStatus: SyncStatus,
  hasToken: boolean,
): { tone: 'amber' | 'crimson' | 'emerald' | 'slate'; label: string } {
  if (syncStatus.state === 'syncing') return { tone: 'amber', label: '同期中' };
  if (syncStatus.state === 'error')
    return { tone: 'crimson', label: '同期エラー' };
  return hasToken
    ? { tone: 'emerald', label: '連携済み' }
    : { tone: 'slate', label: '未連携' };
}

export function SyncStatusLed({
  syncStatus,
  hasToken,
}: {
  syncStatus: SyncStatus;
  hasToken: boolean;
}) {
  const { tone, label } = getSyncLedMeta(syncStatus, hasToken);
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex">
      <StatusLed tone={tone} pulse={syncStatus.state === 'syncing'} />
    </span>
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
