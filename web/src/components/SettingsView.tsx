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
        <h1 className="flex items-center gap-2 text-lg font-bold text-sol-base02 lg:text-2xl">
          <Cloud className="h-5 w-5 text-sol-orange" />
          GitHub同期・学習設定
        </h1>
        <p className="mt-1 text-xs text-sol-base00">
          スマホ・PCの学習履歴をリポジトリの{' '}
          <code className="rounded bg-sol-base2 px-1 py-0.5 font-mono text-sol-yellow-ink">
            progress/
          </code>{' '}
          へ直接保存し、AIエージェントと完全同期します。
        </p>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left: Form */}
        <section className="space-y-3.5 rounded-2xl bg-sol-base2 p-4 ring-1 ring-sol-border lg:col-span-7 lg:p-5">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-sol-base02">
            <KeyRound className="h-4 w-4 text-sol-yellow" />
            GitHub リポジトリ連携
          </h2>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] text-sol-base00">Owner</span>
              <input
                type="text"
                value={draft.owner}
                onChange={(e) => setDraft({ ...draft, owner: e.target.value })}
                className="mt-1 w-full rounded-xl bg-sol-base3 px-3 py-2 text-xs text-sol-base02 ring-1 ring-sol-border focus:ring-sol-blue focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-sol-base00">Repo</span>
              <input
                type="text"
                value={draft.repo}
                onChange={(e) => setDraft({ ...draft, repo: e.target.value })}
                className="mt-1 w-full rounded-xl bg-sol-base3 px-3 py-2 text-xs text-sol-base02 ring-1 ring-sol-border focus:ring-sol-blue focus:outline-none"
              />
            </label>
          </div>

          <div>
            <label htmlFor="gh-pat-input" className="block text-[11px] text-sol-base00">
              Fine-Grained Personal Access Token（端末内のみ保存・PC/スマホ共通OK）
            </label>
            <div className="relative mt-1">
              <input
                id="gh-pat-input"
                type={showToken ? 'text' : 'password'}
                placeholder="github_pat_..."
                value={draft.token}
                onChange={(e) => setDraft({ ...draft, token: e.target.value.trim() })}
                className="w-full rounded-xl bg-sol-base3 py-2.5 pr-10 pl-3 font-mono text-xs text-sol-base02 placeholder:text-sol-base1 ring-1 ring-sol-border focus:ring-sol-blue focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-sol-base00 hover:text-sol-base02"
                aria-label="トークン表示切替"
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] text-sol-base00">1日の新規カード上限</span>
              <input
                type="number"
                min={1}
                max={50}
                value={draft.dailyNewLimit}
                onChange={(e) =>
                  setDraft({ ...draft, dailyNewLimit: Math.max(1, Number(e.target.value) || 15) })
                }
                className="mt-1 w-full rounded-xl bg-sol-base3 px-3 py-2 text-xs text-sol-base02 ring-1 ring-sol-border focus:ring-sol-blue focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-sol-base00">1日の目標問数（毎日0:00リセット）</span>
              <input
                type="number"
                min={5}
                max={100}
                value={draft.dailyGoalCards}
                onChange={(e) =>
                  setDraft({ ...draft, dailyGoalCards: Math.max(5, Number(e.target.value) || 20) })
                }
                className="mt-1 w-full rounded-xl bg-sol-base3 px-3 py-2 text-xs text-sol-base02 ring-1 ring-sol-border focus:ring-sol-blue focus:outline-none"
              />
            </label>
          </div>

          <label className="flex items-center justify-between rounded-xl bg-sol-base3 px-3 py-2.5 ring-1 ring-sol-border/80">
            <span className="text-xs text-sol-base02">
              アプリ起動時・セッション終了時に自動同期する
            </span>
            <input
              type="checkbox"
              checked={draft.autoSync}
              onChange={(e) => setDraft({ ...draft, autoSync: e.target.checked })}
              className="h-4 w-4 accent-sol-orange"
            />
          </label>

          <button
            type="button"
            onClick={handleSave}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-sol-base02 py-3 text-xs font-bold text-sol-base3 transition hover:bg-sol-base03 active:scale-[0.98]"
          >
            {savedNotice ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-sol-green" /> 保存しました
              </>
            ) : (
              '設定を保存'
            )}
          </button>
        </section>

        {/* Right: Sync status, guide, backup */}
        <div className="space-y-4 lg:col-span-5">
          <section className="rounded-2xl bg-sol-base2 p-4 ring-1 ring-sol-border">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-sol-base02">同期ステータス</div>
                <div className="mt-1 text-xs text-sol-base00">
                  {syncStatus.state === 'syncing' && syncStatus.message}
                  {syncStatus.state === 'success' && (
                    <span className="text-sol-green-ink">{syncStatus.message}</span>
                  )}
                  {syncStatus.state === 'error' && (
                    <span className="text-sol-red-ink">{syncStatus.message}</span>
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
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sol-orange px-3.5 py-2.5 text-xs font-bold text-sol-base3 transition hover:bg-sol-orange-hover active:scale-95 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncStatus.state === 'syncing' ? 'animate-spin' : ''}`}
                />
                今すぐ同期
              </button>
            </div>
          </section>

          <section className="rounded-2xl bg-sol-base2/80 p-4 text-xs leading-relaxed text-sol-base00 ring-1 ring-sol-border">
            <h3 className="font-bold text-sol-base02">Fine-Grained PAT の作成手順（1分）</h3>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>
                GitHub → Settings → Developer settings → Personal access tokens → Fine-grained
                tokens
              </li>
              <li>
                Repository access で{' '}
                <code className="rounded bg-sol-base3 px-1 py-0.5 text-sol-yellow-ink">
                  Only select repositories
                </code>{' '}
                →{' '}
                <code className="rounded bg-sol-base3 px-1 py-0.5 text-sol-yellow-ink">
                  {draft.repo}
                </code>{' '}
                のみ選択
              </li>
              <li>
                Permissions → Repository permissions →{' '}
                <strong className="text-sol-base02">Contents: Read and write</strong>
              </li>
              <li>発行されたトークンを貼り付けて「設定を保存」→「今すぐ同期」</li>
            </ol>
          </section>

          <button
            type="button"
            onClick={handleExportBackup}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-sol-base2 py-3 text-xs font-semibold text-sol-base02 ring-1 ring-sol-border hover:bg-sol-base2-hover active:scale-[0.99]"
          >
            <Download className="h-4 w-4" />
            ローカル学習データをJSONバックアップ
          </button>
        </div>
      </div>
    </div>
  );
}
