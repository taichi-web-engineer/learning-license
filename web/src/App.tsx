import { useCallback, useState } from 'react';
import { BookMarked, Home, Settings } from 'lucide-react';
import { ALL_CARDS } from './lib/decks';
import { applyRating, buildStudyQueue, type QueueItem } from './lib/fsrsEngine';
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

  const runSync = useCallback(
    async (stateToSync: FsrsStateFile, logsToSync: StudyLogEntry[], cfg: SyncConfig) => {
      if (!cfg.token.trim()) {
        setTab('settings');
        setSyncStatus({
          state: 'error',
          message: 'GitHub Token を設定すると自動同期できます。',
        });
        return;
      }

      setSyncStatus({ state: 'syncing', message: 'GitHubと双方向マージ同期中…' });
      try {
        const result = await syncWithGitHub(cfg, stateToSync, logsToSync);
        setFsrsState(result.mergedState);
        setLogs(result.mergedLogs);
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
    elapsedMs: number
  ) => {
    const now = new Date();
    const { nextState } = applyRating(fsrsState, cardId, rating, now);
    const entry: StudyLogEntry = {
      id: `${now.getTime()}-${cardId}`,
      ts: now.toISOString(),
      cardId,
      deckId,
      rating,
      correct: rating >= 3,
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
      void runSync(fsrsState, logs, config);
    }
  };

  const handleSaveConfig = (next: SyncConfig) => {
    setConfig(next);
    saveSyncConfig(next);
  };

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-slate-950 px-4 pt-5 text-slate-100">
      {activeQueue ? (
        <StudyView
          queue={activeQueue}
          fsrsState={fsrsState}
          studyMode={studyMode}
          syncStatus={syncStatus}
          hasToken={Boolean(config.token.trim())}
          onRate={handleRate}
          onExit={handleExitStudy}
          onSyncNow={() => void runSync(fsrsState, logs, config)}
        />
      ) : (
        <>
          {tab === 'home' && (
            <HomeView
              fsrsState={fsrsState}
              logs={logs}
              studyMode={studyMode}
              dailyGoalCards={config.dailyGoalCards}
              dailyNewLimit={config.dailyNewLimit}
              syncStatus={syncStatus}
              hasToken={Boolean(config.token.trim())}
              onChangeMode={setStudyMode}
              onStartStudy={handleStartStudy}
              onSyncNow={() => void runSync(fsrsState, logs, config)}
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
              onSyncNow={() => void runSync(fsrsState, logs, config)}
            />
          )}

          {/* Bottom Mobile Navigation */}
          <nav className="safe-bottom fixed right-0 bottom-0 left-0 z-20 border-t border-slate-800/90 bg-slate-950/95 backdrop-blur">
            <div className="mx-auto grid max-w-lg grid-cols-3 px-4 pt-2">
              <button
                type="button"
                onClick={() => setTab('home')}
                className={`flex flex-col items-center gap-1 py-1 text-[11px] font-semibold ${
                  tab === 'home' ? 'text-amber-400' : 'text-slate-500'
                }`}
              >
                <Home className="h-5 w-5" />
                今日
              </button>
              <button
                type="button"
                onClick={() => setTab('cheatsheet')}
                className={`flex flex-col items-center gap-1 py-1 text-[11px] font-semibold ${
                  tab === 'cheatsheet' ? 'text-amber-400' : 'text-slate-500'
                }`}
              >
                <BookMarked className="h-5 w-5" />
                早見表
              </button>
              <button
                type="button"
                onClick={() => setTab('settings')}
                className={`flex flex-col items-center gap-1 py-1 text-[11px] font-semibold ${
                  tab === 'settings' ? 'text-amber-400' : 'text-slate-500'
                }`}
              >
                <Settings className="h-5 w-5" />
                同期・設定
              </button>
            </div>
          </nav>
        </>
      )}
    </div>
  );
}
