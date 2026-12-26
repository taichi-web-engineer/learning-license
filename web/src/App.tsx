import { BookMarked, Home, RefreshCw, Settings, Zap } from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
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
import { type AnswerSignals, inferRating } from './lib/autoRating';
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
  label: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'ホーム', icon: Home },
  { id: 'cheatsheet', label: '早見表', icon: BookMarked },
  { id: 'settings', label: '設定', icon: Settings },
];

function NavList({
  tab,
  onSelectTab,
  itemClassName,
  renderContent,
}: {
  tab: Tab;
  onSelectTab: (t: Tab) => void;
  itemClassName: (active: boolean) => string;
  renderContent: (
    item: (typeof NAV_ITEMS)[number],
    active: boolean,
  ) => ReactNode;
}) {
  return (
    <>
      {NAV_ITEMS.map((item) => {
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => onSelectTab(item.id)}
            className={itemClassName(active)}
          >
            {renderContent(item, active)}
          </button>
        );
      })}
    </>
  );
}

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
  const showSyncStatusMessage =
    syncStatus.state !== 'idle' || Boolean(syncStatus.lastSyncedAt);

  return (
    <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-300 lg:bg-white/95 lg:px-4 lg:py-6 lg:backdrop-blur-xl">
      <div className="flex items-center gap-3 px-1">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-amber-700/40 bg-linear-to-br from-amber-100 via-amber-50 to-white">
          <Zap className="size-5 text-amber-800" />
        </div>
        <span className="text-sm font-black tracking-tight text-slate-900">
          第二種電気工事士
        </span>
      </div>

      <nav
        className="mt-7 flex-1 space-y-1.5"
        aria-label="メインナビゲーション"
      >
        <NavList
          tab={tab}
          onSelectTab={onSelectTab}
          itemClassName={(active) =>
            `group relative flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition duration-200 ${
              active
                ? 'border-amber-700 bg-amber-50 text-slate-950 shadow-xs'
                : 'border-transparent text-slate-700 hover:border-slate-400 hover:bg-slate-100 hover:text-slate-950'
            }`
          }
          renderContent={({ label, icon: Icon }, active) => (
            <>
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
              <span className="min-w-0 flex-1 truncate text-sm font-bold tracking-tight">
                {label}
              </span>
            </>
          )}
        />
      </nav>

      <div className="instrument-panel rounded-2xl p-3.5">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <SyncStatusLed syncStatus={syncStatus} hasToken={hasToken} />
          <span>GitHub 同期</span>
        </div>
        {showSyncStatusMessage && (
          <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-slate-700">
            <SyncStatusMessage
              syncStatus={syncStatus}
              renderIdle={(lastSyncedAt) =>
                lastSyncedAt
                  ? `最終同期 ${new Date(lastSyncedAt).toLocaleTimeString('ja-JP')}`
                  : null
              }
            />
          </p>
        )}
        <button
          type="button"
          onClick={onSyncNow}
          disabled={isSyncing}
          className="mt-3 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-500 bg-white py-2 text-xs font-bold text-slate-900 transition hover:border-amber-700 hover:bg-amber-50 active:scale-[0.98] disabled:opacity-50"
        >
          <RefreshCw
            className={`size-3.5 ${isSyncing ? 'animate-spin text-amber-800 motion-reduce:animate-none' : ''}`}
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
    <main className="relative z-10 px-4 pt-5 lg:pl-64">
      <div className="mx-auto max-w-lg lg:max-w-6xl lg:px-8 lg:py-6">
        {tab === 'home' && (
          <HomeView
            fsrsState={fsrsState}
            logs={logs}
            studyMode={studyMode}
            dailyGoalCards={config.dailyGoalCards}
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
        <NavList
          tab={tab}
          onSelectTab={onSelectTab}
          itemClassName={(active) =>
            `relative flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-bold transition duration-200 ${
              active
                ? 'border border-amber-700/45 bg-amber-100 text-amber-950'
                : 'border border-transparent text-slate-700 hover:bg-slate-100 hover:text-slate-950 active:scale-95'
            }`
          }
          renderContent={({ label, icon: Icon }, active) => (
            <>
              {active && (
                <span className="absolute top-0 left-1/2 h-[2.5px] w-7 -translate-x-1/2 rounded-full bg-amber-700" />
              )}
              <Icon className="size-[18px]" />
              <span>{label}</span>
            </>
          )}
        />
      </div>
    </nav>
  );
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
            message: 'GitHub トークンを設定してください。',
          });
        }
        return;
      }

      setSyncStatus({
        state: 'syncing',
        message: '同期中…',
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

function isAutoSyncEnabled(config: SyncConfig): boolean {
  return config.autoSync && Boolean(config.token.trim());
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
    if (!isAutoSyncEnabled(config)) return;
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

/** 学習キューの開始・完了・終了と、それに伴う同期の呼び出し */
function useStudySession({
  config,
  fsrsState,
  logs,
  syncStatus,
  runSync,
}: {
  config: SyncConfig;
  fsrsState: FsrsStateFile;
  logs: StudyLogEntry[];
  syncStatus: SyncStatus;
  runSync: RunSync;
}) {
  const [activeQueue, setActiveQueue] = useState<QueueItem[] | null>(null);
  const [syncRequested, setSyncRequested] = useState(false);
  const completedRef = useRef(false);
  const autoSyncEnabled = isAutoSyncEnabled(config);

  // 進行中の同期は最後の回答を含まないことがあり、並行して送ると GitHub 側で競合するので、終わるのを待って送り直す。
  // 前回の同期の「同期完了」が結果画面に一瞬でも出ないよう、描画の前に「同期中」へ切り替える
  useLayoutEffect(() => {
    if (!syncRequested || syncStatus.state === 'syncing') return;
    setSyncRequested(false);
    if (autoSyncEnabled) void runSync(fsrsState, logs, config);
  }, [
    syncRequested,
    syncStatus.state,
    autoSyncEnabled,
    fsrsState,
    logs,
    config,
    runSync,
  ]);

  const handleStartStudy = (deckId: string | null) => {
    const queue = buildStudyQueue(ALL_CARDS, fsrsState, { deckId });
    if (queue.length === 0) return;
    completedRef.current = false;
    setActiveQueue(queue);
  };

  const handleCompleteStudy = useCallback(() => {
    completedRef.current = true;
    setSyncRequested(true);
  }, []);

  const handleExitStudy = () => {
    setActiveQueue(null);
    // 結果画面まで進んでいれば回答は同期済みか同期中なので、失敗したときだけ送り直す
    const needsSync = !completedRef.current || syncStatus.state === 'error';
    if (needsSync) setSyncRequested(true);
  };

  const handleManualSync = () => {
    void runSync(fsrsState, logs, config, { redirectOnMissingToken: true });
  };

  return {
    activeQueue,
    autoSyncEnabled,
    handleStartStudy,
    handleCompleteStudy,
    handleExitStudy,
    handleManualSync,
  };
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
  const session = useStudySession({
    config,
    fsrsState,
    logs,
    syncStatus,
    runSync,
  });

  const hasToken = Boolean(config.token.trim());

  if (session.activeQueue) {
    return (
      <StudyLayout>
        <StudyView
          queue={session.activeQueue}
          studyMode={studyMode}
          syncStatus={syncStatus}
          autoSyncEnabled={session.autoSyncEnabled}
          onAnswer={recordAnswer}
          onComplete={session.handleCompleteStudy}
          onExit={session.handleExitStudy}
          onSyncNow={session.handleManualSync}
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
        onSelectTab={setTab}
        onSyncNow={session.handleManualSync}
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
        onStartStudy={session.handleStartStudy}
        onSaveConfig={handleSaveConfig}
        onSyncNow={session.handleManualSync}
      />

      <MobileNav tab={tab} onSelectTab={setTab} />
    </div>
  );
}
