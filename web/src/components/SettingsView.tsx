import { useState } from 'react';
import { CheckCircle2, Cloud, Download, Eye, EyeOff, KeyRound, RefreshCw } from 'lucide-react';
import { getLocalDateKey } from '../lib/dateUtils';
import type { FsrsStateFile, StudyLogEntry, SyncConfig, SyncStatus } from '../types';

interface SettingsViewProps {
  config: SyncConfig;
  syncStatus: SyncStatus;
  fsrsState: FsrsStateFile;
  logs: StudyLogEntry[];
  onSaveConfig: (next: SyncConfig) => void;
  onSyncNow: () => void;
}

export function SettingsView({
  config,
  syncStatus,
  fsrsState,
  logs,
  onSaveConfig,
  onSyncNow,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<SyncConfig>(config);
  const [showToken, setShowToken] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = () => {
    onSaveConfig(draft);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      fsrsState,
      logs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `denko2-backup-${getLocalDateKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 pb-24 lg:pb-10">
      <header>
        <h1 className="flex items-center gap-2 text-lg font-bold text-white lg:text-2xl">
          <Cloud className="h-5 w-5 text-amber-400" />
          GitHub同期・学習設定
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          スマホ・PCの学習履歴をリポジトリの <code className="text-amber-300">progress/</code>{' '}
          へ直接保存し、AIエージェントと完全同期します。
        </p>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left: Form */}
        <section className="space-y-3.5 rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800 lg:col-span-7 lg:p-5">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-200">
            <KeyRound className="h-4 w-4 text-amber-400" />
            GitHub リポジトリ連携
          </h2>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] text-slate-400">Owner</span>
              <input
                type="text"
                value={draft.owner}
                onChange={(e) => setDraft({ ...draft, owner: e.target.value })}
                className="mt-1 w-full rounded-xl bg-slate-950 px-3 py-2 text-xs text-slate-100 ring-1 ring-slate-800 focus:ring-amber-400 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-400">Repo</span>
              <input
                type="text"
                value={draft.repo}
                onChange={(e) => setDraft({ ...draft, repo: e.target.value })}
                className="mt-1 w-full rounded-xl bg-slate-950 px-3 py-2 text-xs text-slate-100 ring-1 ring-slate-800 focus:ring-amber-400 focus:outline-none"
              />
            </label>
          </div>

          <div>
            <label htmlFor="gh-pat-input" className="block text-[11px] text-slate-400">
              Fine-Grained Personal Access Token（端末内のみ保存・PC/スマホ共通OK）
            </label>
            <div className="relative mt-1">
              <input
                id="gh-pat-input"
                type={showToken ? 'text' : 'password'}
                placeholder="github_pat_..."
                value={draft.token}
                onChange={(e) => setDraft({ ...draft, token: e.target.value.trim() })}
                className="w-full rounded-xl bg-slate-950 py-2.5 pr-10 pl-3 font-mono text-xs text-slate-100 ring-1 ring-slate-800 focus:ring-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400"
                aria-label="トークン表示切替"
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] text-slate-400">1日の新規カード上限</span>
              <input
                type="number"
                min={1}
                max={50}
                value={draft.dailyNewLimit}
                onChange={(e) =>
                  setDraft({ ...draft, dailyNewLimit: Math.max(1, Number(e.target.value) || 15) })
                }
                className="mt-1 w-full rounded-xl bg-slate-950 px-3 py-2 text-xs text-slate-100 ring-1 ring-slate-800"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-slate-400">1日の目標問数（毎日0:00リセット）</span>
              <input
                type="number"
                min={5}
                max={100}
                value={draft.dailyGoalCards}
                onChange={(e) =>
                  setDraft({ ...draft, dailyGoalCards: Math.max(5, Number(e.target.value) || 20) })
                }
                className="mt-1 w-full rounded-xl bg-slate-950 px-3 py-2 text-xs text-slate-100 ring-1 ring-slate-800"
              />
            </label>
          </div>

          <label className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2.5">
            <span className="text-xs text-slate-200">
              アプリ起動時・セッション終了時に自動同期する
            </span>
            <input
              type="checkbox"
              checked={draft.autoSync}
              onChange={(e) => setDraft({ ...draft, autoSync: e.target.checked })}
              className="h-4 w-4 accent-amber-400"
            />
          </label>

          <button
            type="button"
            onClick={handleSave}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 py-3 text-xs font-bold text-slate-950 hover:bg-white active:scale-[0.98]"
          >
            {savedNotice ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> 保存しました
              </>
            ) : (
              '設定を保存'
            )}
          </button>
        </section>

        {/* Right: Sync status, guide, backup */}
        <div className="space-y-4 lg:col-span-5">
          <section className="rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-300">同期ステータス</div>
                <div className="mt-1 text-xs text-slate-400">
                  {syncStatus.state === 'syncing' && syncStatus.message}
                  {syncStatus.state === 'success' && (
                    <span className="text-emerald-300">{syncStatus.message}</span>
                  )}
                  {syncStatus.state === 'error' && (
                    <span className="text-rose-300">{syncStatus.message}</span>
                  )}
                  {syncStatus.state === 'idle' &&
                    (syncStatus.lastSyncedAt
                      ? `最終同期: ${new Date(syncStatus.lastSyncedAt).toLocaleString('ja-JP')}`
                      : '未同期（オフラインローカル保存中）')}
                </div>
              </div>
              <button
                type="button"
                onClick={onSyncNow}
                disabled={syncStatus.state === 'syncing'}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-300 active:scale-95 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncStatus.state === 'syncing' ? 'animate-spin' : ''}`}
                />
                今すぐ同期
              </button>
            </div>
          </section>

          <section className="rounded-2xl bg-slate-900/70 p-4 text-xs leading-relaxed text-slate-400 ring-1 ring-slate-800">
            <h3 className="font-bold text-slate-200">Fine-Grained PAT の作成手順（1分）</h3>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>
                GitHub → Settings → Developer settings → Personal access tokens → Fine-grained
                tokens
              </li>
              <li>
                Repository access で <code className="text-amber-300">Only select repositories</code>{' '}
                → <code className="text-amber-300">{draft.repo}</code> のみ選択
              </li>
              <li>
                Permissions → Repository permissions →{' '}
                <strong className="text-slate-200">Contents: Read and write</strong>
              </li>
              <li>発行されたトークンを貼り付けて「設定を保存」→「今すぐ同期」</li>
            </ol>
          </section>

          <button
            type="button"
            onClick={handleExportBackup}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 py-3 text-xs font-semibold text-slate-300 ring-1 ring-slate-800 hover:bg-slate-800 active:scale-[0.99]"
          >
            <Download className="h-4 w-4" />
            ローカル学習データをJSONバックアップ
          </button>
        </div>
      </div>
    </div>
  );
}
