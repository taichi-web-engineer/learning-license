import {
  CheckCircle2,
  Cloud,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Shield,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getLocalDateKey } from '../lib/dateUtils';
import { ALL_CARDS } from '../lib/decks';
import { isCardMastered } from '../lib/fsrsEngine';
import { DEFAULT_SYNC_CONFIG } from '../lib/githubSync';
import type {
  FsrsStateFile,
  StudyLogEntry,
  SyncConfig,
  SyncStatus,
} from '../types';
import { SyncStatusLed, SyncStatusMessage } from './SyncStatusIndicators';
import { SpotlightPanel } from './ui/Instruments';

interface SettingsViewProps {
  config: SyncConfig;
  syncStatus: SyncStatus;
  fsrsState: FsrsStateFile;
  logs: StudyLogEntry[];
  onSaveConfig: (next: SyncConfig) => void;
  onSyncNow: () => void;
}

function TelemetryStrip({
  fsrsState,
  logs,
}: {
  fsrsState: FsrsStateFile;
  logs: StudyLogEntry[];
}) {
  const stats = useMemo(() => {
    const totalReviews = logs.length;
    const correctReviews = logs.filter((l) => l.correct).length;
    const accuracy =
      totalReviews > 0
        ? Math.round((correctReviews / totalReviews) * 100)
        : null;
    const masteredCount = ALL_CARDS.filter((c) =>
      isCardMastered(fsrsState.cards[c.id]),
    ).length;
    const trackedCards = Object.keys(fsrsState.cards).length;
    return { totalReviews, accuracy, masteredCount, trackedCards };
  }, [fsrsState.cards, logs]);

  const items = [
    {
      label: 'TOTAL REVIEWS',
      value: String(stats.totalReviews),
      unit: '回',
      accent: 'text-white',
    },
    {
      label: 'LIFETIME ACC',
      value: stats.accuracy !== null ? `${stats.accuracy}%` : '—',
      unit: '',
      accent: 'text-emerald-300',
    },
    {
      label: 'MASTERED',
      value: String(stats.masteredCount),
      unit: `/ ${ALL_CARDS.length}`,
      accent: 'text-amber-300',
    },
    {
      label: 'TRACKED FSRS',
      value: String(stats.trackedCards),
      unit: 'cards',
      accent: 'text-sky-300',
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((item) => (
        <SpotlightPanel key={item.label} className="rounded-2xl p-4">
          <div className="font-mono-tech text-[10px] tracking-[0.16em] text-slate-500 uppercase">
            {item.label}
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className={`font-display text-2xl font-bold ${item.accent}`}>
              {item.value}
            </span>
            {item.unit && (
              <span className="font-mono-tech text-[11px] text-slate-500">
                {item.unit}
              </span>
            )}
          </div>
        </SpotlightPanel>
      ))}
    </section>
  );
}

interface DraftFieldProps {
  draft: SyncConfig;
  onChange: (next: SyncConfig) => void;
}

function RepositoryFields({ draft, onChange }: DraftFieldProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <label className="block">
        <span className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
          Repository Owner
        </span>
        <input
          type="text"
          value={draft.owner}
          onChange={(e) => onChange({ ...draft, owner: e.target.value })}
          className="instrument-inset mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-100 transition focus:border-amber-400/60 focus:outline-none"
        />
      </label>
      <label className="block">
        <span className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
          Repository Name
        </span>
        <input
          type="text"
          value={draft.repo}
          onChange={(e) => onChange({ ...draft, repo: e.target.value })}
          className="instrument-inset mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-100 transition focus:border-amber-400/60 focus:outline-none"
        />
      </label>
      <label className="block">
        <span className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase">
          Sync Branch
        </span>
        <input
          type="text"
          value={draft.branch}
          placeholder={DEFAULT_SYNC_CONFIG.branch}
          onChange={(e) =>
            onChange({ ...draft, branch: e.target.value.trim() })
          }
          className="instrument-inset font-mono-tech mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-xs font-medium text-slate-100 transition focus:border-amber-400/60 focus:outline-none"
        />
      </label>
    </div>
  );
}

function TokenField({ draft, onChange }: DraftFieldProps) {
  const [showToken, setShowToken] = useState(false);

  return (
    <div>
      <label
        htmlFor="gh-pat-input"
        className="flex items-center justify-between text-[11px] text-slate-400"
      >
        <span>Fine-Grained Personal Access Token</span>
        <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400/80">
          <Shield className="size-3" />
          端末ローカル保存のみ
        </span>
      </label>
      <div className="relative mt-1.5">
        <input
          id="gh-pat-input"
          type={showToken ? 'text' : 'password'}
          placeholder="github_pat_..."
          value={draft.token}
          onChange={(e) => onChange({ ...draft, token: e.target.value.trim() })}
          className="instrument-inset font-mono-tech w-full rounded-xl py-2.5 pr-11 pl-3.5 text-xs text-slate-100 transition focus:border-amber-400/60 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setShowToken((v) => !v)}
          className="absolute top-1/2 right-2.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
          aria-label="トークン表示切替"
        >
          {showToken ? (
            <EyeOff className="size-4" />
          ) : (
            <Eye className="size-4" />
          )}
        </button>
      </div>
    </div>
  );
}

function DailyLimitFields({ draft, onChange }: DraftFieldProps) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <label className="block">
        <span className="text-[11px] text-slate-400">1日の新規カード上限</span>
        <input
          type="number"
          min={1}
          max={50}
          value={draft.dailyNewLimit}
          onChange={(e) =>
            onChange({
              ...draft,
              dailyNewLimit: Math.max(1, Number(e.target.value) || 15),
            })
          }
          className="instrument-inset font-mono-tech mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-100 focus:border-amber-400/60 focus:outline-none"
        />
      </label>
      <label className="block">
        <span className="text-[11px] text-slate-400">
          1日の目標問数（0:00リセット）
        </span>
        <input
          type="number"
          min={5}
          max={100}
          value={draft.dailyGoalCards}
          onChange={(e) =>
            onChange({
              ...draft,
              dailyGoalCards: Math.max(5, Number(e.target.value) || 20),
            })
          }
          className="instrument-inset font-mono-tech mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-100 focus:border-amber-400/60 focus:outline-none"
        />
      </label>
    </div>
  );
}

function AutoSyncToggle({ draft, onChange }: DraftFieldProps) {
  return (
    <div className="instrument-inset flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
      <div>
        <div className="text-xs font-bold text-slate-200">
          自動双方向マージ同期
        </div>
        <div className="mt-0.5 text-[11px] text-slate-500">
          アプリ起動時・セッション終了時に自動でGitHubへ反映
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={draft.autoSync}
        aria-label="自動同期の切替"
        onClick={() => onChange({ ...draft, autoSync: !draft.autoSync })}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 ${
          draft.autoSync
            ? 'border-amber-300/60 bg-amber-400'
            : 'border-white/15 bg-white/[0.08]'
        }`}
      >
        <span
          className={`inline-block size-4 rounded-full bg-[#06080c] shadow transition-transform duration-200 ${
            draft.autoSync ? 'translate-x-5.5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

function SyncConfigForm({
  draft,
  isDirty,
  savedNotice,
  onChange,
  onSave,
}: {
  draft: SyncConfig;
  isDirty: boolean;
  savedNotice: boolean;
  onChange: (next: SyncConfig) => void;
  onSave: () => void;
}) {
  return (
    <SpotlightPanel className="space-y-4 p-5 lg:col-span-7 lg:p-6">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-white">
          <KeyRound className="size-4 text-amber-400" />
          GitHub リポジトリ連携・学習パラメータ
        </h2>
        {isDirty && (
          <span className="font-mono-tech rounded-md border border-amber-400/35 bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
            未保存の変更あり
          </span>
        )}
      </div>

      <RepositoryFields draft={draft} onChange={onChange} />

      <TokenField draft={draft} onChange={onChange} />

      <DailyLimitFields draft={draft} onChange={onChange} />

      <AutoSyncToggle draft={draft} onChange={onChange} />

      <button
        type="button"
        onClick={onSave}
        className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-xs font-black transition active:scale-[0.985] ${
          isDirty
            ? 'btn-volt'
            : 'border border-white/15 bg-white/[0.09] text-white hover:bg-white/[0.14]'
        }`}
      >
        {savedNotice ? (
          <>
            <CheckCircle2 className="size-4 text-emerald-400" />{' '}
            設定を保存しました
          </>
        ) : (
          '設定を保存'
        )}
      </button>
    </SpotlightPanel>
  );
}

function PatSetupGuide({ repo }: { repo: string }) {
  const steps = [
    {
      id: 'navigate',
      num: 1,
      content: (
        <>
          GitHub → Settings → Developer settings → Personal access tokens →{' '}
          <strong className="text-slate-200">Fine-grained tokens</strong>
        </>
      ),
    },
    {
      id: 'repo-access',
      num: 2,
      content: (
        <>
          Repository access で{' '}
          <code className="font-mono-tech text-amber-300">
            Only select repositories
          </code>{' '}
          → <code className="font-mono-tech text-amber-300">{repo}</code>{' '}
          のみ選択
        </>
      ),
    },
    {
      id: 'permissions',
      num: 3,
      content: (
        <>
          Permissions → Repository permissions →{' '}
          <strong className="text-slate-200">Contents: Read and write</strong>
        </>
      ),
    },
    {
      id: 'paste',
      num: 4,
      content: <>発行されたトークンを貼り付けて「設定を保存」→「今すぐ同期」</>,
    },
  ];

  return (
    <SpotlightPanel className="p-5 text-xs leading-relaxed text-slate-400">
      <div className="flex items-center justify-between">
        <h3 className="font-extrabold text-white">
          Fine-Grained PAT 作成ガイド
        </h3>
        <span className="font-mono-tech text-[10px] text-amber-300">
          1 MIN SETUP
        </span>
      </div>
      <ol className="mt-3.5 space-y-2.5">
        {steps.map((step) => (
          <li key={step.id} className="flex items-start gap-2.5">
            <span className="font-mono-tech mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/[0.05] text-[10px] font-bold text-amber-300">
              {step.num}
            </span>
            <span>{step.content}</span>
          </li>
        ))}
      </ol>
    </SpotlightPanel>
  );
}

function SettingsHeader() {
  return (
    <header>
      <span className="font-mono-tech inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.16em] text-amber-300 uppercase">
        <Cloud className="size-3" />
        SYNC & TELEMETRY CONSOLE
      </span>
      <h1 className="mt-2 text-2xl font-black tracking-tight text-white lg:text-3xl">
        GitHub同期・学習設定
      </h1>
      <p className="mt-1 text-xs leading-relaxed text-slate-400">
        スマホ・PCの学習履歴をリポジトリの{' '}
        <code className="font-mono-tech text-amber-300">progress/</code>{' '}
        へ直接保存し、AIコーチとコンフリクトレスに完全同期します。
      </p>
    </header>
  );
}

function SyncStatusPanel({
  syncStatus,
  hasToken,
  onSyncNow,
}: {
  syncStatus: SyncStatus;
  hasToken: boolean;
  onSyncNow: () => void;
}) {
  const isSyncing = syncStatus.state === 'syncing';

  return (
    <SpotlightPanel className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <SyncStatusLed syncStatus={syncStatus} hasToken={hasToken} />
            <span className="text-xs font-extrabold text-white">
              同期ステータス
            </span>
          </div>
          <div className="mt-2 text-xs leading-relaxed text-slate-400">
            <SyncStatusMessage
              syncStatus={syncStatus}
              renderIdle={(lastSyncedAt) =>
                lastSyncedAt
                  ? `最終同期: ${new Date(lastSyncedAt).toLocaleString('ja-JP')}`
                  : '未同期（オフラインローカル保存中）'
              }
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onSyncNow}
          disabled={isSyncing}
          className="btn-volt inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-black disabled:opacity-50"
        >
          <RefreshCw
            className={`size-3.5 ${isSyncing ? 'animate-spin' : ''}`}
          />
          今すぐ同期
        </button>
      </div>
    </SpotlightPanel>
  );
}

/** 設定フォームの編集中の値と、保存（ブランチ名の補完と保存完了表示）を扱う */
function useConfigDraft(
  config: SyncConfig,
  onSaveConfig: (next: SyncConfig) => void,
) {
  const [draft, setDraft] = useState<SyncConfig>(config);
  const [savedNotice, setSavedNotice] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null)
        window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  const isDirty =
    draft.owner !== config.owner ||
    draft.repo !== config.repo ||
    draft.branch !== config.branch ||
    draft.token !== config.token ||
    draft.autoSync !== config.autoSync ||
    draft.dailyNewLimit !== config.dailyNewLimit ||
    draft.dailyGoalCards !== config.dailyGoalCards;

  const handleSave = () => {
    const normalized: SyncConfig = {
      ...draft,
      branch: draft.branch.trim() || DEFAULT_SYNC_CONFIG.branch,
    };
    setDraft(normalized);
    onSaveConfig(normalized);
    setSavedNotice(true);
    if (savedTimerRef.current !== null)
      window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(
      () => setSavedNotice(false),
      2200,
    );
  };

  return { draft, setDraft, isDirty, savedNotice, handleSave };
}

/** FSRS 状態と学習ログを JSON ファイルとしてダウンロードさせる */
function exportBackup(fsrsState: FsrsStateFile, logs: StudyLogEntry[]) {
  const payload = {
    exportedAt: new Date().toISOString(),
    fsrsState,
    logs,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `denko2-backup-${getLocalDateKey(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function SettingsView({
  config,
  syncStatus,
  fsrsState,
  logs,
  onSaveConfig,
  onSyncNow,
}: SettingsViewProps) {
  const { draft, setDraft, isDirty, savedNotice, handleSave } = useConfigDraft(
    config,
    onSaveConfig,
  );

  return (
    <div className="animate-reveal-up space-y-5 pb-28 lg:space-y-6 lg:pb-12">
      <SettingsHeader />

      <TelemetryStrip fsrsState={fsrsState} logs={logs} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
        <SyncConfigForm
          draft={draft}
          isDirty={isDirty}
          savedNotice={savedNotice}
          onChange={setDraft}
          onSave={handleSave}
        />

        <div className="space-y-4 lg:col-span-5">
          <SyncStatusPanel
            syncStatus={syncStatus}
            hasToken={Boolean(config.token.trim())}
            onSyncNow={onSyncNow}
          />

          <PatSetupGuide repo={draft.repo} />

          <button
            type="button"
            onClick={() => exportBackup(fsrsState, logs)}
            className="instrument-panel flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-xs font-bold text-slate-200 transition hover:border-amber-400/35 hover:text-white active:scale-[0.99]"
          >
            <Database className="size-4 text-sky-400" />
            <Download className="size-3.5 text-slate-400" />
            ローカル学習データをJSONバックアップ
          </button>
        </div>
      </div>
    </div>
  );
}
