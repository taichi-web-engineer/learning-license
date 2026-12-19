import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Cloud,
  Flame,
  Keyboard,
  Layers,
  Play,
  Sparkles,
  Zap,
} from 'lucide-react';
import { filterLogsForLocalDay, formatLocalMonthDay } from '../lib/dateUtils';
import { ALL_CARDS, DECKS } from '../lib/decks';
import { isCardDue, isCardMastered } from '../lib/fsrsEngine';
import { useLocalDay } from '../lib/useLocalDay';
import type { DeckData, FsrsStateFile, StudyLogEntry, StudyMode, SyncStatus } from '../types';

interface HomeViewProps {
  fsrsState: FsrsStateFile;
  logs: StudyLogEntry[];
  studyMode: StudyMode;
  dailyGoalCards: number;
  dailyNewLimit: number;
  syncStatus: SyncStatus;
  hasToken: boolean;
  onChangeMode: (mode: StudyMode) => void;
  onStartStudy: (deckId: string | null) => void;
  onSyncNow: () => void;
}

const GAKKA_TARGET = '2027-04-25';
const GINOU_TARGET = '2027-07-18';

function daysUntil(dateStr: string, now: Date): number {
  const target = new Date(`${dateStr}T00:00:00+09:00`);
  return Math.max(0, Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));
}

function summarizeCards(cards: DeckData['cards'], fsrsState: FsrsStateFile, now: Date) {
  let due = 0;
  let unseen = 0;
  let mastered = 0;
  for (const c of cards) {
    const st = fsrsState.cards[c.id];
    if (!st) {
      unseen++;
    } else {
      if (isCardDue(st, now)) due++;
      if (isCardMastered(st)) mastered++;
    }
  }
  return { total: cards.length, due, unseen, mastered };
}

function DeckCard({
  deck,
  fsrsState,
  now,
  onStart,
}: {
  deck: DeckData;
  fsrsState: FsrsStateFile;
  now: Date;
  onStart: (deckId: string) => void;
}) {
  const { total, due, unseen, mastered } = summarizeCards(deck.cards, fsrsState, now);
  const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;

  return (
    <button
      type="button"
      disabled={total === 0}
      onClick={() => onStart(deck.deckId)}
      className="flex w-full flex-col justify-between rounded-2xl bg-sol-base2 p-4 text-left ring-1 ring-sol-border transition hover:bg-sol-base2-hover hover:ring-sol-yellow/60 active:scale-[0.99] disabled:opacity-50"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                deck.priority === 'S'
                  ? 'bg-sol-red/12 text-sol-red-ink ring-1 ring-sol-red/30'
                  : 'bg-sol-blue/12 text-sol-blue-ink ring-1 ring-sol-blue/30'
              }`}
            >
              優先 {deck.priority}
            </span>
            <span className="truncate text-sm font-bold text-sol-base02">{deck.deckTitle}</span>
          </div>
          <p className="mt-1.5 line-clamp-2 text-xs text-sol-base00">{deck.description}</p>
        </div>
        <div className="shrink-0 text-right">
          {total === 0 ? (
            <span className="text-xs text-sol-base0">AIで追加</span>
          ) : (
            <div className="flex flex-col items-end gap-1 text-xs font-semibold sm:flex-row sm:items-center">
              {due > 0 && (
                <span className="rounded-lg bg-sol-yellow/18 px-2 py-0.5 text-sol-yellow-ink">
                  復習 {due}
                </span>
              )}
              <span className="rounded-lg bg-sol-base3 px-2 py-0.5 text-sol-base01 ring-1 ring-sol-border">
                新規 {unseen}
              </span>
            </div>
          )}
        </div>
      </div>
      {total > 0 && (
        <div className="mt-3.5 flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sol-base3 ring-1 ring-sol-border/70">
            <div
              className="h-full rounded-full bg-sol-green transition-[width] duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="text-[11px] text-sol-base00">
            定着 {mastered}/{total}
          </span>
        </div>
      )}
    </button>
  );
}

export function HomeView({
  fsrsState,
  logs,
  studyMode,
  dailyGoalCards,
  dailyNewLimit,
  syncStatus,
  hasToken,
  onChangeMode,
  onStartStudy,
  onSyncNow,
}: HomeViewProps) {
  const { now } = useLocalDay();
  const todayLogs = filterLogsForLocalDay(logs, now);
  const todayCount = todayLogs.length;
  const todayAccuracy =
    todayCount > 0
      ? Math.round((todayLogs.filter((l) => l.correct).length / todayCount) * 100)
      : null;
  const todayLabel = formatLocalMonthDay(now);

  const totals = summarizeCards(ALL_CARDS, fsrsState, now);
  const plannedNew = Math.min(totals.unseen, dailyNewLimit);
  const plannedTotal = totals.due + plannedNew;
  const goalPct = Math.min(100, Math.round((todayCount / Math.max(1, dailyGoalCards)) * 100));
  const isSyncing = syncStatus.state === 'syncing';

  return (
    <div className="space-y-5 pb-24 lg:space-y-6 lg:pb-10">
      {/* Header */}
      <header className="flex items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-sol-orange/12 px-2.5 py-0.5 text-xs font-semibold text-sol-orange ring-1 ring-sol-orange/30 lg:hidden">
            <Zap className="h-3.5 w-3.5" />
            2027上期 電工2種 FSRS
          </div>
          <h1 className="mt-1.5 text-xl font-bold tracking-tight text-sol-base02 lg:mt-0 lg:text-2xl">
            最短合格ドリル ダッシュボード
          </h1>
          <p className="mt-1 hidden text-xs text-sol-base00 lg:block">
            FSRS間隔反復で忘れる直前に自動出題。PCではキーボード{' '}
            <code className="rounded bg-sol-base2 px-1 py-0.5 font-mono text-sol-yellow-ink">
              1〜4
            </code>{' '}
            /{' '}
            <code className="rounded bg-sol-base2 px-1 py-0.5 font-mono text-sol-yellow-ink">
              Space
            </code>{' '}
            で高速周回できます。
          </p>
        </div>
        <button
          type="button"
          onClick={onSyncNow}
          disabled={isSyncing}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sol-base2 px-3 py-2 text-xs font-medium text-sol-base02 ring-1 ring-sol-border active:scale-95 disabled:opacity-50 lg:hidden"
        >
          <Cloud
            className={`h-4 w-4 ${
              isSyncing
                ? 'animate-pulse text-sol-yellow'
                : hasToken
                  ? 'text-sol-green-ink'
                  : 'text-sol-base1'
            }`}
          />
          {isSyncing ? '同期中…' : hasToken ? '同期' : '未連携'}
        </button>
      </header>

      {/* Main Responsive Grid: 1 col on mobile, 12-col split on desktop */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Left Column: Countdown + Primary CTA + Tips */}
        <div className="space-y-5 lg:col-span-5">
          <section className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-sol-base2 p-3.5 ring-1 ring-sol-border">
              <div className="flex items-center gap-1.5 text-xs text-sol-base00">
                <Calendar className="h-3.5 w-3.5 text-sol-yellow" />
                CBT学科 目標まで
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-2xl font-extrabold text-sol-yellow-ink">
                  {daysUntil(GAKKA_TARGET, now)}
                </span>
                <span className="text-xs text-sol-base00">日 ({GAKKA_TARGET})</span>
              </div>
            </div>
            <div className="rounded-2xl bg-sol-base2 p-3.5 ring-1 ring-sol-border">
              <div className="flex items-center gap-1.5 text-xs text-sol-base00">
                <Sparkles className="h-3.5 w-3.5 text-sol-blue" />
                技能試験まで
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-2xl font-extrabold text-sol-blue-ink">
                  {daysUntil(GINOU_TARGET, now)}
                </span>
                <span className="text-xs text-sol-base00">日 ({GINOU_TARGET})</span>
              </div>
            </div>
          </section>

          <section className="rounded-3xl bg-sol-base2 p-5 ring-1 ring-sol-border">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-5 w-5 text-sol-orange" />
                <div>
                  <span className="text-sm font-semibold text-sol-base02">今日のスキマ目標</span>
                  <span className="ml-2 text-[11px] text-sol-base00">
                    {todayLabel}（0:00リセット）
                  </span>
                </div>
              </div>
              <span className="shrink-0 text-xs font-semibold text-sol-orange">
                {todayCount} / {dailyGoalCards} 問
                {todayAccuracy !== null ? `（正答率 ${todayAccuracy}%）` : ''}
              </span>
            </div>

            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-sol-base3 ring-1 ring-sol-border/80">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sol-yellow to-sol-green transition-[width] duration-300"
                style={{ width: `${goalPct}%` }}
              />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-sol-base3 p-1 ring-1 ring-sol-border">
              <button
                type="button"
                onClick={() => onChangeMode('choice')}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  studyMode === 'choice'
                    ? 'bg-sol-base02 text-sol-base3 shadow-xs'
                    : 'text-sol-base00 hover:text-sol-base02'
                }`}
              >
                4択CBTモード（高速）
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('flashcard')}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  studyMode === 'flashcard'
                    ? 'bg-sol-base02 text-sol-base3 shadow-xs'
                    : 'text-sol-base00 hover:text-sol-base02'
                }`}
              >
                1問1答（ガチ想起）
              </button>
            </div>

            <button
              type="button"
              onClick={() => onStartStudy(null)}
              disabled={plannedTotal === 0}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-sol-orange py-4 text-base font-bold text-sol-base3 shadow-md shadow-sol-orange/15 transition hover:bg-sol-orange-hover active:scale-[0.98] disabled:bg-sol-base2-hover disabled:text-sol-base0 disabled:shadow-none"
            >
              <Play className="h-5 w-5 fill-current" />
              {plannedTotal > 0
                ? `今日の最短ドリルを開始（復習${totals.due} ＋ 新規${plannedNew}）`
                : '今日の復習はすべて完了！'}
            </button>

            <div className="mt-3 flex items-center justify-between text-xs text-sol-base00">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-sol-green-ink" />
                定着済み {totals.mastered} / {totals.total} 枚
              </span>
              <span>未学習 {totals.unseen} 枚</span>
            </div>
          </section>

          <section className="hidden rounded-2xl bg-sol-base2/75 p-4 text-xs leading-relaxed text-sol-base00 ring-1 ring-sol-border lg:block">
            <div className="flex items-center gap-1.5 font-semibold text-sol-base02">
              <Keyboard className="h-3.5 w-3.5 text-sol-yellow" />
              PCキーボード操作
            </div>
            <ul className="mt-2 space-y-1">
              <li>
                • 回答時：
                <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
                  1
                </kbd>
                〜
                <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
                  4
                </kbd>{' '}
                で選択 ／{' '}
                <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
                  Space
                </kbd>
                ・
                <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
                  0
                </kbd>{' '}
                で「わからない（答えを見る）」
              </li>
              <li>
                • 評価時：
                <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
                  1
                </kbd>
                〜
                <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
                  4
                </kbd>{' '}
                でFSRS評価 /{' '}
                <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
                  Space
                </kbd>{' '}
                で推奨評価を確定
              </li>
            </ul>
          </section>
        </div>

        {/* Right Column: Decks */}
        <section className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between px-1">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-sol-base02">
              <Layers className="h-4 w-4 text-sol-yellow" />
              分野別デッキ（優先度 S → A）
            </h2>
            <span className="text-xs text-sol-base00">クリックで集中演習</span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:gap-3">
            {DECKS.map((deck) => (
              <DeckCard
                key={deck.deckId}
                deck={deck}
                fsrsState={fsrsState}
                now={now}
                onStart={onStartStudy}
              />
            ))}
          </div>

          <div className="rounded-2xl bg-sol-base2/75 p-4 text-xs leading-relaxed text-sol-base00 ring-1 ring-sol-border">
            <div className="flex items-center gap-1.5 font-semibold text-sol-base02">
              <BookOpen className="h-3.5 w-3.5 text-sol-yellow" />
              AIエージェント連携のコツ
            </div>
            <p className="mt-1">
              移動中にスマホで回した記録は起動時に自動マージされます。PCでAIに「今日のメニュー」「弱点クイズして」と話しかけると、間違えた問題だけを自動ピックアップしてくれます。
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
