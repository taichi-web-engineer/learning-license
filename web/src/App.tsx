import { BookMarked, Home, RefreshCw, Settings, Zap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheatSheetView } from './components/CheatSheetView';
import { HomeView } from './components/HomeView';
import { SettingsView } from './components/SettingsView';
import { StudyView } from './components/StudyView';
import { StatusLed } from './components/ui/Instruments';
import { ALL_CARDS } from './lib/decks';
import {
  applyRating,
  buildStudyQueue,
  isCardDue,
  isCardMastered,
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
import type {
  FsrsStateFile,
  StudyLogEntry,
  StudyMode,
  SyncConfig,
  SyncStatus,
} from './types';

type Tab = 'home' | 'cheatsheet' | 'settings';

const NAV_ITEMS: Array<{
  id: Tab;
  code: string;
  label: string;
  desktopLabel: string;
  sublabel: string;
  icon: typeof Home;
}> = [
  {
    id: 'home',
    code: '01',
    label: '今日',
    desktopLabel: 'ダッシュボード',
    sublabel: 'FSRS Mission',
    icon: Home,
  },
  {
    id: 'cheatsheet',
    code: '02',
    label: '早見表',
    desktopLabel: '電工チートシート',
    sublabel: 'Field Spec',
    icon: BookMarked,
  },
  {
    id: 'settings',
    code: '03',
    label: '同期・設定',
    desktopLabel: 'GitHub同期・設定',
    sublabel: 'Sync Console',
    icon: Settings,
  },
];

function getSyncLedTone(
  syncStatus: SyncStatus,
  hasToken: boolean,
): 'amber' | 'crimson' | 'emerald' | 'slate' {
  if (syncStatus.state === 'syncing') return 'amber';
  if (syncStatus.state === 'error') return 'crimson';
  return hasToken ? 'emerald' : 'slate';
}

function SyncStatusCaption({ syncStatus }: { syncStatus: SyncStatus }) {
  if (syncStatus.state === 'syncing') return <>{syncStatus.message}</>;
  if (syncStatus.state === 'success') {
    return <span className="text-emerald-300">{syncStatus.message}</span>;
  }
  if (syncStatus.state === 'error') {
    return <span className="text-rose-300">{syncStatus.message}</span>;
  }
  return (
    <>
      {syncStatus.lastSyncedAt
        ? `最終同期 ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString('ja-JP')}`
        : '起動・終了時に自動マージ同期'}
    </>
  );
}

function DesktopSidebar({
  tab,
  syncStatus,
  hasToken,
  dueCount,
  masteredPct,
  onSelectTab,
  onSyncNow,
}: {
  tab: Tab;
  syncStatus: SyncStatus;
  hasToken: boolean;
  dueCount: number;
  masteredPct: number;
  onSelectTab: (t: Tab) => void;
  onSyncNow: () => void;
}) {
  const isSyncing = syncStatus.state === 'syncing';
  const ledTone = getSyncLedTone(syncStatus, hasToken);

  return (
    <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-72 lg:flex-col lg:border-r lg:border-white/[0.07] lg:bg-[#070a10]/90 lg:px-5 lg:py-6 lg:backdrop-blur-2xl">
      {/* Brand Emblem */}
      <div className="flex items-center gap-3.5 px-1">
        <div className="relative flex size-11 shrink-0 items-center justify-center rounded-2xl border border-amber-400/30 bg-linear-to-br from-amber-400/20 via-amber-500/10 to-transparent shadow-[0_0_24px_-6px_rgba(245,184,46,0.45)]">
          <Zap className="size-5 text-amber-300" />
          <span className="absolute -top-0.5 -right-0.5 flex size-2.5 items-center justify-center rounded-full bg-[#070a10]">
            <StatusLed tone="amber" />
          </span>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-display text-base font-bold tracking-tight text-white">
              VOLT
            </span>
            <span className="font-mono-tech rounded-md border border-amber-400/25 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.16em] text-amber-300 uppercase">
              2種
            </span>
          </div>
          <div className="font-mono-tech mt-0.5 text-[10px] tracking-[0.12em] text-slate-400 uppercase">
            2027 FSRS Learning OS
          </div>
        </div>
      </div>

      {/* Live Mastery Mini Telemetry */}
      <div className="instrument-inset mt-6 rounded-2xl p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono-tech text-[10px] tracking-[0.16em] text-slate-500 uppercase">
            MASTERY INDEX
          </span>
          <span className="font-display text-sm font-bold text-emerald-300">
            {masteredPct}%
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className="h-full rounded-full bg-linear-to-r from-amber-400 to-emerald-400 transition-[width] duration-500"
            style={{ width: `${masteredPct}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
          <span>復習待ち</span>
          <span
            className={`font-mono-tech font-semibold ${dueCount > 0 ? 'text-amber-300' : 'text-emerald-300'}`}
          >
            {dueCount > 0 ? `${dueCount} DUE` : 'ALL CLEAR'}
          </span>
        </div>
      </div>

      {/* Primary Navigation */}
      <nav
        className="mt-6 flex-1 space-y-1.5"
        aria-label="メインナビゲーション"
      >
        <div className="font-mono-tech px-2 pb-1 text-[10px] tracking-[0.18em] text-slate-500 uppercase">
          MODULES
        </div>
        {NAV_ITEMS.map(({ id, code, desktopLabel, sublabel, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`group relative flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition duration-200 ${
                active
                  ? 'border border-amber-400/25 bg-linear-to-r from-amber-400/[0.14] via-amber-400/[0.06] to-transparent text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'border border-transparent text-slate-400 hover:border-white/[0.06] hover:bg-white/[0.03] hover:text-slate-100'
              }`}
            >
              {active && (
                <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-amber-400 shadow-[0_0_12px_rgba(245,184,46,0.9)]" />
              )}
              <div
                className={`flex size-8 shrink-0 items-center justify-center rounded-xl transition ${
                  active
                    ? 'bg-amber-400/20 text-amber-300'
                    : 'bg-white/[0.04] text-slate-400 group-hover:text-slate-200'
                }`}
              >
                <Icon className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold tracking-tight">
                  {desktopLabel}
                </div>
                <div className="font-mono-tech text-[10px] tracking-[0.1em] text-slate-500">
                  {sublabel}
                </div>
              </div>
              <span
                className={`font-mono-tech text-[10px] font-semibold ${
                  active ? 'text-amber-300' : 'text-slate-600'
                }`}
              >
                {code}
              </span>
            </button>
          );
        })}
      </nav>

      {/* GitHub Sync Telemetry Dock */}
      <div className="instrument-panel rounded-2xl p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-2 font-bold text-slate-200">
            <StatusLed tone={ledTone} pulse={isSyncing} />
            GitHub 同期
          </span>
          <span className="font-mono-tech text-[10px] tracking-[0.12em] text-slate-500 uppercase">
            {hasToken ? 'LINKED' : 'LOCAL'}
          </span>
        </div>
        <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
          <SyncStatusCaption syncStatus={syncStatus} />
        </p>
        <button
          type="button"
          onClick={onSyncNow}
          disabled={isSyncing}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.05] py-2 text-xs font-bold text-slate-100 transition hover:border-amber-400/35 hover:bg-white/[0.09] active:scale-[0.98] disabled:opacity-50"
        >
          <RefreshCw
            className={`size-3.5 ${isSyncing ? 'animate-spin text-amber-300' : ''}`}
          />
          {isSyncing ? '同期中…' : '今すぐ同期'}
        </button>
      </div>
    </aside>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [studyMode, setStudyMode] = useState<StudyMode>('choice');
  const [fsrsState, setFsrsState] = useState<FsrsStateFile>(() =>
    loadLocalState(),
  );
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

  const sidebarMetrics = useMemo(() => {
    const now = new Date();
    let dueCount = 0;
    let masteredCount = 0;
    for (const c of ALL_CARDS) {
      const st = fsrsState.cards[c.id];
      if (!st) continue;
      if (isCardDue(st, now)) dueCount++;
      if (isCardMastered(st)) masteredCount++;
    }
    const masteredPct =
      ALL_CARDS.length > 0
        ? Math.round((masteredCount / ALL_CARDS.length) * 100)
        : 0;
    return { dueCount, masteredPct };
  }, [fsrsState]);

  const runSync = useCallback(
    async (
      stateToSync: FsrsStateFile,
      logsToSync: StudyLogEntry[],
      cfg: SyncConfig,
      options: { redirectOnMissingToken?: boolean } = {},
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

      setSyncStatus({
        state: 'syncing',
        message: 'GitHubと双方向マージ同期中…',
      });
      try {
        const result = await syncWithGitHub(cfg, stateToSync, logsToSync);
        const mergedState = mergeFsrsStates(
          latestStateRef.current,
          result.mergedState,
        );
        const mergedLogs = mergeStudyLogs(
          latestLogsRef.current,
          result.mergedLogs,
        );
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
        const message =
          err instanceof Error ? err.message : '同期に失敗しました';
        setSyncStatus({ state: 'error', message });
      }
    },
    [],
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
    gaveUp?: boolean,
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
      <div className="volt-canvas-bg volt-grain min-h-dvh px-4 pt-5 text-slate-100 lg:px-8 lg:pt-8">
        <div className="relative z-10 mx-auto max-w-lg lg:max-w-6xl">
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
    <div className="volt-canvas-bg volt-grain min-h-dvh text-slate-100">
      <DesktopSidebar
        tab={tab}
        syncStatus={syncStatus}
        hasToken={hasToken}
        dueCount={sidebarMetrics.dueCount}
        masteredPct={sidebarMetrics.masteredPct}
        onSelectTab={setTab}
        onSyncNow={handleManualSync}
      />

      <main className="relative z-10 px-4 pt-5 lg:pl-72">
        <div className="mx-auto max-w-lg lg:max-w-6xl lg:px-8 lg:py-6">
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

      {/* Mobile Floating Glass Navigation Dock */}
      <nav
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 px-4 pt-2 lg:hidden"
        aria-label="モバイルナビゲーション"
      >
        <div className="mx-auto grid max-w-md grid-cols-3 gap-1 rounded-2xl border border-white/[0.1] bg-[#0a0e16]/88 p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`relative flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-bold transition duration-200 ${
                  active
                    ? 'bg-amber-400/15 text-amber-300 shadow-[inset_0_1px_0_rgba(252,211,77,0.22)]'
                    : 'text-slate-400 active:scale-95'
                }`}
              >
                {active && (
                  <span className="absolute top-0 left-1/2 h-[2px] w-7 -translate-x-1/2 rounded-full bg-amber-400 shadow-[0_0_10px_rgba(245,184,46,0.9)]" />
                )}
                <Icon className="size-[18px]" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
