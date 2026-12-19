import { useCallback, useEffect, useRef, useState } from 'react';
import { BookMarked, Cloud, Home, RefreshCw, Settings, Zap } from 'lucide-react';
import { ALL_CARDS } from './lib/decks';
import {
  applyRating,
  buildStudyQueue,
  mergeFsrsStates,
  mergeStudyLogs,
  type QueueItem,
} from './lib/fsrsEngine';
import {
  loadLastSyncedAt,
  loadLocalLogs,
  loadLocalState,
  loadSyncConfig,
  saveLocalLogs,
  saveLocalState,
  saveSyncConfig,
  syncWithGitHub,
} from './lib/githubSync';
import { CheatSheetView } from './components/CheatSheetView';
import { HomeView } from './components/HomeView';
import { SettingsView } from './components/SettingsView';
import { StudyView } from './components/StudyView';
import type {
  FsrsStateFile,
  StudyLogEntry,
  StudyMode,
  SyncConfig,
  SyncStatus,
} from './types';

type Tab = 'home' | 'cheatsheet' | 'settings';

const NAV_ITEMS: Array<{ id: Tab; label: string; desktopLabel: string; icon: typeof Home }> = [
  { id: 'home', label: '今日', desktopLabel: '今日の学習', icon: Home },
  { id: 'cheatsheet', label: '早見表', desktopLabel: '暗記チートシート', icon: BookMarked },
  { id: 'settings', label: '同期・設定', desktopLabel: 'GitHub同期・設定', icon: Settings },
];

function DesktopSidebar({
  tab,
  syncStatus,
  hasToken,
  onSelectTab,
  onSyncNow,
}: {
  tab: Tab;
  syncStatus: SyncStatus;
  hasToken: boolean;
  onSelectTab: (t: Tab) => void;
  onSyncNow: () => void;
}) {
  const isSyncing = syncStatus.state === 'syncing';
  return (
    <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-sol-border lg:bg-sol-base2 lg:p-5">
      <div className="flex items-center gap-2.5">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sol-orange/12 text-sol-orange ring-1 ring-sol-orange/30">
          <Zap className="h-5 w-5" />
        </div>
        <div>
          <div className="text-sm font-extrabold tracking-tight text-sol-base02">電工2種 FSRS</div>
          <div className="text-[11px] text-sol-base00">2027上期 最短合格OS</div>
        </div>
      </div>

      <nav className="mt-7 flex-1 space-y-1.5">
        {NAV_ITEMS.map(({ id, desktopLabel, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                active
                  ? 'bg-sol-base3 text-sol-base02 shadow-xs ring-1 ring-sol-border'
                  : 'text-sol-base00 hover:bg-sol-base2-hover hover:text-sol-base02'
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? 'text-sol-orange' : ''}`} />
              {desktopLabel}
            </button>
          );
        })}
      </nav>

      <div className="rounded-2xl bg-sol-base3 p-3.5 ring-1 ring-sol-border">
        <div className="flex items-center justify-between text-xs font-semibold text-sol-base02">
          <span className="inline-flex items-center gap-1.5">
            <Cloud
              className={`h-4 w-4 ${
                isSyncing
                  ? 'animate-pulse text-sol-yellow'
                  : hasToken
                    ? 'text-sol-green-ink'
                    : 'text-sol-base1'
              }`}
            />
            GitHub 同期
          </span>
          <span className="text-[10px] text-sol-base00">{hasToken ? '接続済' : '未設定'}</span>
        </div>
        <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-sol-base00">
          {syncStatus.state === 'syncing' && syncStatus.message}
          {syncStatus.state === 'success' && (
            <span className="text-sol-green-ink">{syncStatus.message}</span>
          )}
          {syncStatus.state === 'error' && (
            <span className="text-sol-red-ink">{syncStatus.message}</span>
          )}
          {syncStatus.state === 'idle' &&
            (syncStatus.lastSyncedAt
              ? `最終: ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString('ja-JP')}`
              : '起動時・終了時に自動同期')}
        </p>
        <button
          type="button"
          onClick={onSyncNow}
          disabled={isSyncing}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-sol-base2 py-2 text-xs font-bold text-sol-base02 ring-1 ring-sol-border transition hover:bg-sol-base2-hover disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          {isSyncing ? '同期中…' : '今すぐ同期'}
        </button>
      </div>
    </aside>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [studyMode, setStudyMode] = useState<StudyMode>('choice');
  const [fsrsState, setFsrsState] = useState<FsrsStateFile>(() => loadLocalState());
  const [logs, setLogs] = useState<StudyLogEntry[]>(() => loadLocalLogs());
  const [config, setConfig] = useState<SyncConfig>(() => loadSyncConfig());
  const [activeQueue, setActiveQueue] = useState<QueueItem[] | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => ({
    state: 'idle',
    lastSyncedAt: loadLastSyncedAt(),
  }));
  const didStartupSyncRef = useRef(false);
  const latestStateRef = useRef(fsrsState);
  const latestLogsRef = useRef(logs);

  useEffect(() => {
    latestStateRef.current = fsrsState;
    latestLogsRef.current = logs;
  }, [fsrsState, logs]);

  const runSync = useCallback(
    async (
      stateToSync: FsrsStateFile,
      logsToSync: StudyLogEntry[],
      cfg: SyncConfig,
      options: { redirectOnMissingToken?: boolean } = {}
    ) => {
      if (!cfg.token.trim()) {
        if (options.redirectOnMissingToken) {
          setTab('settings');
          setSyncStatus({
            state: 'error',
            message: 'GitHub Token を設定すると自動同期できます。',
          });
        }
        return;
      }

      setSyncStatus({ state: 'syncing', message: 'GitHubと双方向マージ同期中…' });
      try {
        const result = await syncWithGitHub(cfg, stateToSync, logsToSync);
        const mergedState = mergeFsrsStates(latestStateRef.current, result.mergedState);
        const mergedLogs = mergeStudyLogs(latestLogsRef.current, result.mergedLogs);
        saveLocalState(mergedState);
        saveLocalLogs(mergedLogs);
        setFsrsState(mergedState);
        setLogs(mergedLogs);
        setSyncStatus({
          state: 'success',
          lastSyncedAt: result.syncedAt,
          message: `同期完了（${new Date(result.syncedAt).toLocaleTimeString('ja-JP')}）`,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : '同期に失敗しました';
        setSyncStatus({ state: 'error', message });
      }
    },
    []
  );

  // Automatic bidirectional pull/merge sync on app startup
  useEffect(() => {
    if (didStartupSyncRef.current) return;
    didStartupSyncRef.current = true;
    if (!config.autoSync || !config.token.trim()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void runSync(fsrsState, logs, config, { redirectOnMissingToken: false });
  }, [config, fsrsState, logs, runSync]);

  const handleStartStudy = (deckId: string | null) => {
    const queue = buildStudyQueue(ALL_CARDS, fsrsState, {
      deckId,
      maxNew: config.dailyNewLimit,
      maxTotal: 25,
    });
    if (queue.length === 0) return;
    setActiveQueue(queue);
  };

  const handleRate = (
    cardId: string,
    deckId: string,
    rating: 1 | 2 | 3 | 4,
    elapsedMs: number,
    gaveUp?: boolean
  ) => {
    const now = new Date();
    const { nextState } = applyRating(fsrsState, cardId, rating, now);
    const entry: StudyLogEntry = {
      id: `${now.getTime()}-${cardId}`,
      ts: now.toISOString(),
      cardId,
      deckId,
      rating,
      correct: rating >= 3 && !gaveUp,
      ...(gaveUp ? { gaveUp: true } : {}),
      elapsedMs,
      source: 'pwa',
    };
    const nextLogs = [...logs, entry];
    setFsrsState(nextState);
    setLogs(nextLogs);
    saveLocalState(nextState);
    saveLocalLogs(nextLogs);
  };

  const handleExitStudy = () => {
    setActiveQueue(null);
    if (config.autoSync && config.token.trim()) {
      void runSync(fsrsState, logs, config, { redirectOnMissingToken: false });
    }
  };

  const handleSaveConfig = (next: SyncConfig) => {
    setConfig(next);
    saveSyncConfig(next);
  };

  const handleManualSync = () => {
    void runSync(fsrsState, logs, config, { redirectOnMissingToken: true });
  };

  const hasToken = Boolean(config.token.trim());

  if (activeQueue) {
    return (
      <div className="min-h-screen bg-sol-base3 px-4 pt-5 text-sol-base01 lg:px-8 lg:pt-8">
        <div className="mx-auto max-w-lg lg:max-w-5xl">
          <StudyView
            queue={activeQueue}
            fsrsState={fsrsState}
            studyMode={studyMode}
            syncStatus={syncStatus}
            hasToken={hasToken}
            onRate={handleRate}
            onExit={handleExitStudy}
            onSyncNow={handleManualSync}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-sol-base3 text-sol-base01">
      <DesktopSidebar
        tab={tab}
        syncStatus={syncStatus}
        hasToken={hasToken}
        onSelectTab={setTab}
        onSyncNow={handleManualSync}
      />

      <main className="px-4 pt-5 lg:pl-64">
        <div className="mx-auto max-w-lg lg:max-w-5xl lg:px-8 lg:py-4">
          {tab === 'home' && (
            <HomeView
              fsrsState={fsrsState}
              logs={logs}
              studyMode={studyMode}
              dailyGoalCards={config.dailyGoalCards}
              dailyNewLimit={config.dailyNewLimit}
              syncStatus={syncStatus}
              hasToken={hasToken}
              onChangeMode={setStudyMode}
              onStartStudy={handleStartStudy}
              onSyncNow={handleManualSync}
            />
          )}
          {tab === 'cheatsheet' && <CheatSheetView />}
          {tab === 'settings' && (
            <SettingsView
              config={config}
              syncStatus={syncStatus}
              fsrsState={fsrsState}
              logs={logs}
              onSaveConfig={handleSaveConfig}
              onSyncNow={handleManualSync}
            />
          )}
        </div>
      </main>

      {/* Bottom Mobile Navigation (hidden on desktop where sidebar is shown) */}
      <nav className="safe-bottom fixed right-0 bottom-0 left-0 z-20 border-t border-sol-border bg-sol-base2/95 backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-3 px-4 pt-2">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-col items-center gap-1 py-1 text-[11px] font-semibold transition ${
                tab === id ? 'text-sol-orange' : 'text-sol-base00'
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
