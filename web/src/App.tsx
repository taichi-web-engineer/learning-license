import { BookMarked, Home, RefreshCw, Settings, Zap } from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CheatSheetView } from './components/CheatSheetView';
import { HomeView } from './components/HomeView';
import { SettingsView } from './components/SettingsView';
import { StudyView } from './components/StudyView';
import {
  SyncStatusLed,
  SyncStatusMessage,
} from './components/SyncStatusIndicators';
import { StatusLed } from './components/ui/Instruments';
import { type AnswerSignals, inferRating } from './lib/autoRating';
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

function NavButton({
  active,
  onSelect,
  className,
  children,
}: {
  active: boolean;
  onSelect: () => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onSelect}
      className={className}
    >
      {children}
    </button>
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

  return (
    <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-72 lg:flex-col lg:border-r lg:border-slate-300 lg:bg-white/95 lg:px-5 lg:py-6 lg:backdrop-blur-xl">
      {/* Brand Emblem */}
      <div className="flex items-center gap-3.5 px-1">
        <div className="relative flex size-11 shrink-0 items-center justify-center rounded-2xl border border-amber-700/45 bg-linear-to-br from-amber-100 via-amber-50 to-white shadow-xs">
          <Zap className="size-5 text-amber-800" />
          <span className="absolute -top-0.5 -right-0.5 flex size-2.5 items-center justify-center rounded-full bg-white">
            <StatusLed tone="amber" />
          </span>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-display text-base font-bold tracking-tight text-slate-900">
              VOLT
            </span>
            <span className="font-mono-tech rounded-md border border-amber-700/40 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold tracking-[0.14em] text-amber-900 uppercase">
              2種
            </span>
          </div>
          <div className="font-mono-tech mt-0.5 text-[10px] font-medium tracking-[0.12em] text-slate-600 uppercase">
            2027 FSRS Learning OS
          </div>
        </div>
      </div>

      {/* Live Mastery Mini Telemetry */}
      <div className="instrument-inset mt-6 rounded-2xl p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono-tech text-[10px] font-semibold tracking-[0.16em] text-slate-600 uppercase">
            MASTERY INDEX
          </span>
          <span className="font-display text-sm font-bold text-emerald-800">
            {masteredPct}%
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-300/75">
          <div
            className="h-full rounded-full bg-linear-to-r from-amber-600 to-emerald-600 transition-[width] duration-500"
            style={{ width: `${masteredPct}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-700">
          <span>復習待ち</span>
          <span
            className={`font-mono-tech font-bold ${dueCount > 0 ? 'text-amber-800' : 'text-emerald-800'}`}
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
        <div className="font-mono-tech px-2 pb-1 text-[10px] font-semibold tracking-[0.18em] text-slate-600 uppercase">
          MODULES
        </div>
        {NAV_ITEMS.map(({ id, code, desktopLabel, sublabel, icon: Icon }) => {
          const active = tab === id;
          return (
            <NavButton
              key={id}
              active={active}
              onSelect={() => onSelectTab(id)}
              className={`group relative flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition duration-200 ${
                active
                  ? 'border-amber-700 bg-amber-50 text-slate-950 shadow-xs'
                  : 'border-transparent text-slate-700 hover:border-slate-400 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              {active && (
                <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-amber-700" />
              )}
              <div
                className={`flex size-8 shrink-0 items-center justify-center rounded-xl transition ${
                  active
                    ? 'bg-amber-200/80 text-amber-900'
                    : 'bg-slate-100 text-slate-700 group-hover:bg-slate-200 group-hover:text-slate-900'
                }`}
              >
                <Icon className="size-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold tracking-tight">
                  {desktopLabel}
                </div>
                <div className="font-mono-tech text-[10px] tracking-[0.1em] text-slate-600">
                  {sublabel}
                </div>
              </div>
              <span
                className={`font-mono-tech text-[10px] font-bold ${
                  active ? 'text-amber-800' : 'text-slate-600'
                }`}
              >
                {code}
              </span>
            </NavButton>
          );
        })}
      </nav>

      {/* GitHub Sync Telemetry Dock */}
      <div className="instrument-panel rounded-2xl p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-2 font-bold text-slate-900">
            <SyncStatusLed syncStatus={syncStatus} hasToken={hasToken} />
            GitHub 同期
          </span>
          <span className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] text-slate-600 uppercase">
            {hasToken ? 'LINKED' : 'LOCAL'}
          </span>
        </div>
        <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-slate-700">
          <SyncStatusMessage
            syncStatus={syncStatus}
            renderIdle={(lastSyncedAt) =>
              lastSyncedAt
                ? `最終同期 ${new Date(lastSyncedAt).toLocaleTimeString('ja-JP')}`
                : '起動・終了時に自動マージ同期'
            }
          />
        </p>
        <button
          type="button"
          onClick={onSyncNow}
          disabled={isSyncing}
          className="mt-3 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-500 bg-white py-2 text-xs font-bold text-slate-900 transition hover:border-amber-700 hover:bg-amber-50 active:scale-[0.98] disabled:opacity-50"
        >
          <RefreshCw
            className={`size-3.5 ${isSyncing ? 'animate-spin text-amber-800' : ''}`}
          />
          {isSyncing ? '同期中…' : '今すぐ同期'}
        </button>
      </div>
    </aside>
  );
}

function TabContent({
  tab,
  fsrsState,
  logs,
  studyMode,
  config,
  syncStatus,
  hasToken,
  onChangeMode,
  onStartStudy,
  onSaveConfig,
  onSyncNow,
}: {
  tab: Tab;
  fsrsState: FsrsStateFile;
  logs: StudyLogEntry[];
  studyMode: StudyMode;
  config: SyncConfig;
  syncStatus: SyncStatus;
  hasToken: boolean;
  onChangeMode: (mode: StudyMode) => void;
  onStartStudy: (deckId: string | null) => void;
  onSaveConfig: (next: SyncConfig) => void;
  onSyncNow: () => void;
}) {
  return (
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
            onChangeMode={onChangeMode}
            onStartStudy={onStartStudy}
            onSyncNow={onSyncNow}
          />
        )}
        {tab === 'cheatsheet' && <CheatSheetView />}
        {tab === 'settings' && (
          <SettingsView
            config={config}
            syncStatus={syncStatus}
            fsrsState={fsrsState}
            logs={logs}
            onSaveConfig={onSaveConfig}
            onSyncNow={onSyncNow}
          />
        )}
      </div>
    </main>
  );
}

function MobileNav({
  tab,
  onSelectTab,
}: {
  tab: Tab;
  onSelectTab: (t: Tab) => void;
}) {
  return (
    <nav
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 px-4 pt-2 lg:hidden"
      aria-label="モバイルナビゲーション"
    >
      <div className="mx-auto grid max-w-md grid-cols-3 gap-1 rounded-2xl border border-slate-400 bg-white/95 p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.16)] backdrop-blur-xl">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <NavButton
              key={id}
              active={active}
              onSelect={() => onSelectTab(id)}
              className={`relative flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-bold transition duration-200 ${
                active
                  ? 'border border-amber-700/45 bg-amber-100 text-amber-950'
                  : 'border border-transparent text-slate-700 hover:bg-slate-100 hover:text-slate-950 active:scale-95'
              }`}
            >
              {active && (
                <span className="absolute top-0 left-1/2 h-[2.5px] w-7 -translate-x-1/2 rounded-full bg-amber-700" />
              )}
              <Icon className="size-[18px]" />
              <span>{label}</span>
            </NavButton>
          );
        })}
      </div>
    </nav>
  );
}

function useSidebarMetrics(fsrsState: FsrsStateFile) {
  return useMemo(() => {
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
}

/** FSRS 状態と学習ログを localStorage と同期して持つ */
function useStudyRecords() {
  const [fsrsState, setFsrsState] = useState<FsrsStateFile>(() =>
    loadLocalState(),
  );
  const [logs, setLogs] = useState<StudyLogEntry[]>(() => loadLocalLogs());
  const latestStateRef = useRef(fsrsState);
  const latestLogsRef = useRef(logs);

  useEffect(() => {
    latestStateRef.current = fsrsState;
    latestLogsRef.current = logs;
  }, [fsrsState, logs]);

  // 同期の通信中に進んだ手元の評価を失わないよう、最新の手元の値とマージする
  const mergeRemote = useCallback(
    (remoteState: FsrsStateFile, remoteLogs: StudyLogEntry[]) => {
      const mergedState = mergeFsrsStates(latestStateRef.current, remoteState);
      const mergedLogs = mergeStudyLogs(latestLogsRef.current, remoteLogs);
      saveLocalState(mergedState);
      saveLocalLogs(mergedLogs);
      setFsrsState(mergedState);
      setLogs(mergedLogs);
    },
    [],
  );

  const recordAnswer = (
    cardId: string,
    deckId: string,
    signals: AnswerSignals,
  ) => {
    const now = new Date();
    const rating = inferRating(signals, cardId, deckId, logs);
    const { nextState } = applyRating(fsrsState, cardId, rating, now);
    const entry: StudyLogEntry = {
      id: `${now.getTime()}-${cardId}`,
      ts: now.toISOString(),
      cardId,
      deckId,
      rating,
      correct: signals.outcome === 'correct',
      ...(signals.outcome === 'gaveup' ? { gaveUp: true } : {}),
      elapsedMs: signals.answerMs + signals.reviewMs,
      answerMs: signals.answerMs,
      reviewMs: signals.reviewMs,
      source: 'pwa',
    };
    const nextLogs = [...logs, entry];
    setFsrsState(nextState);
    setLogs(nextLogs);
    saveLocalState(nextState);
    saveLocalLogs(nextLogs);
  };

  return { fsrsState, logs, mergeRemote, recordAnswer };
}

type RunSync = (
  stateToSync: FsrsStateFile,
  logsToSync: StudyLogEntry[],
  cfg: SyncConfig,
  options?: { redirectOnMissingToken?: boolean },
) => Promise<void>;

function useGitHubSync({
  mergeRemote,
  onMissingToken,
}: {
  mergeRemote: (state: FsrsStateFile, logs: StudyLogEntry[]) => void;
  onMissingToken: () => void;
}) {
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => ({
    state: 'idle',
    lastSyncedAt: loadLastSyncedAt(),
  }));

  const runSync = useCallback<RunSync>(
    async (stateToSync, logsToSync, cfg, options = {}) => {
      if (!cfg.token.trim()) {
        if (options.redirectOnMissingToken) {
          onMissingToken();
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
        mergeRemote(result.mergedState, result.mergedLogs);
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
    [mergeRemote, onMissingToken],
  );

  return { syncStatus, runSync };
}

/** 起動時に1回だけ、自動同期が有効でオンラインなら GitHub と双方向マージ同期する */
function useStartupSync(
  config: SyncConfig,
  fsrsState: FsrsStateFile,
  logs: StudyLogEntry[],
  runSync: RunSync,
) {
  const didStartupSyncRef = useRef(false);
  useEffect(() => {
    if (didStartupSyncRef.current) return;
    didStartupSyncRef.current = true;
    if (!config.autoSync || !config.token.trim()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    void runSync(fsrsState, logs, config, { redirectOnMissingToken: false });
  }, [config, fsrsState, logs, runSync]);
}

/** 手元の学習記録と GitHub 同期をつなぎ、起動時の自動同期まで済ませる */
function useSyncedStudyRecords(config: SyncConfig, onMissingToken: () => void) {
  const { fsrsState, logs, mergeRemote, recordAnswer } = useStudyRecords();
  const { syncStatus, runSync } = useGitHubSync({
    mergeRemote,
    onMissingToken,
  });
  useStartupSync(config, fsrsState, logs, runSync);
  return { fsrsState, logs, recordAnswer, syncStatus, runSync };
}

/** 学習キューの開始・終了と、それに伴う同期の呼び出し */
function useStudySession({
  config,
  fsrsState,
  logs,
  runSync,
}: {
  config: SyncConfig;
  fsrsState: FsrsStateFile;
  logs: StudyLogEntry[];
  runSync: RunSync;
}) {
  const [activeQueue, setActiveQueue] = useState<QueueItem[] | null>(null);

  const handleStartStudy = (deckId: string | null) => {
    const queue = buildStudyQueue(ALL_CARDS, fsrsState, {
      deckId,
      maxNew: config.dailyNewLimit,
      maxTotal: 25,
    });
    if (queue.length === 0) return;
    setActiveQueue(queue);
  };

  const handleExitStudy = () => {
    setActiveQueue(null);
    if (config.autoSync && config.token.trim()) {
      void runSync(fsrsState, logs, config, { redirectOnMissingToken: false });
    }
  };

  const handleManualSync = () => {
    void runSync(fsrsState, logs, config, { redirectOnMissingToken: true });
  };

  return { activeQueue, handleStartStudy, handleExitStudy, handleManualSync };
}

function useSyncConfig() {
  const [config, setConfig] = useState<SyncConfig>(() => loadSyncConfig());
  const handleSaveConfig = (next: SyncConfig) => {
    setConfig(next);
    saveSyncConfig(next);
  };
  return { config, handleSaveConfig };
}

function StudyLayout({ children }: { children: ReactNode }) {
  return (
    <div className="volt-canvas-bg volt-grain min-h-dvh px-4 pt-5 text-slate-900 lg:px-8 lg:pt-8">
      <div className="relative z-10 mx-auto max-w-lg lg:max-w-6xl">
        {children}
      </div>
    </div>
  );
}

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [studyMode, setStudyMode] = useState<StudyMode>('choice');
  const { config, handleSaveConfig } = useSyncConfig();
  const openSettings = useCallback(() => setTab('settings'), []);
  const { fsrsState, logs, recordAnswer, syncStatus, runSync } =
    useSyncedStudyRecords(config, openSettings);
  const sidebarMetrics = useSidebarMetrics(fsrsState);
  const { activeQueue, handleStartStudy, handleExitStudy, handleManualSync } =
    useStudySession({ config, fsrsState, logs, runSync });

  const hasToken = Boolean(config.token.trim());

  if (activeQueue) {
    return (
      <StudyLayout>
        <StudyView
          queue={activeQueue}
          studyMode={studyMode}
          syncStatus={syncStatus}
          hasToken={hasToken}
          onAnswer={recordAnswer}
          onExit={handleExitStudy}
          onSyncNow={handleManualSync}
        />
      </StudyLayout>
    );
  }

  return (
    <div className="volt-canvas-bg volt-grain min-h-dvh text-slate-900">
      <DesktopSidebar
        tab={tab}
        syncStatus={syncStatus}
        hasToken={hasToken}
        dueCount={sidebarMetrics.dueCount}
        masteredPct={sidebarMetrics.masteredPct}
        onSelectTab={setTab}
        onSyncNow={handleManualSync}
      />

      <TabContent
        tab={tab}
        fsrsState={fsrsState}
        logs={logs}
        studyMode={studyMode}
        config={config}
        syncStatus={syncStatus}
        hasToken={hasToken}
        onChangeMode={setStudyMode}
        onStartStudy={handleStartStudy}
        onSaveConfig={handleSaveConfig}
        onSyncNow={handleManualSync}
      />

      <MobileNav tab={tab} onSelectTab={setTab} />
    </div>
  );
}
