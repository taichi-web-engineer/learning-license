import {
  ArrowUpRight,
  BookOpen,
  Calculator,
  Calendar,
  CheckCircle2,
  Cloud,
  Cpu,
  Flame,
  Keyboard,
  Layers,
  Play,
  Scale,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import { useMemo } from 'react';
import {
  filterLogsForLocalDay,
  formatLocalMonthDay,
  getLocalDateKey,
} from '../lib/dateUtils';
import { ALL_CARDS, DECKS } from '../lib/decks';
import { isCardDue, isCardMastered } from '../lib/fsrsEngine';
import { useLocalDay } from '../lib/useLocalDay';
import type {
  DeckData,
  FsrsStateFile,
  StudyLogEntry,
  StudyMode,
  SyncStatus,
} from '../types';
import {
  KbdKey,
  RadialGauge,
  SpotlightButton,
  SpotlightPanel,
  StatusLed,
} from './ui/Instruments';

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
  return Math.max(
    0,
    Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)),
  );
}

function summarizeCards(
  cards: DeckData['cards'],
  fsrsState: FsrsStateFile,
  now: Date,
) {
  let due = 0;
  let unseen = 0;
  let mastered = 0;
  let weak = 0;
  for (const c of cards) {
    const st = fsrsState.cards[c.id];
    if (!st) {
      unseen++;
    } else {
      if (isCardDue(st, now)) due++;
      if (isCardMastered(st)) mastered++;
      else if ((st.lapses ?? 0) > 0) weak++;
    }
  }
  return { total: cards.length, due, unseen, mastered, weak };
}

interface DayActivity {
  key: string;
  label: string;
  count: number;
  isToday: boolean;
}

function computeActivityTelemetry(logs: StudyLogEntry[], now: Date) {
  const countsByDay = new Map<string, number>();
  for (const entry of logs) {
    if (!entry.ts) continue;
    const d = new Date(entry.ts);
    if (Number.isNaN(d.getTime())) continue;
    const key = getLocalDateKey(d);
    countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
  }

  const days: DayActivity[] = [];
  const weekdayJa = ['日', '月', '火', '水', '木', '金', '土'];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - offset,
    );
    const key = getLocalDateKey(d);
    days.push({
      key,
      label: weekdayJa[d.getDay()],
      count: countsByDay.get(key) ?? 0,
      isToday: offset === 0,
    });
  }

  let streak = 0;
  const startOffset = (countsByDay.get(getLocalDateKey(now)) ?? 0) > 0 ? 0 : 1;
  for (let offset = startOffset; offset < 365; offset++) {
    const d = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - offset,
    );
    if ((countsByDay.get(getLocalDateKey(d)) ?? 0) > 0) streak++;
    else break;
  }

  return { days, streak };
}

function getDeckIcon(deckId: string) {
  switch (deckId) {
    case 'symbols':
      return Zap;
    case 'ring_sleeve':
      return Wrench;
    case 'numbers_laws':
      return Scale;
    case 'wiring_tools':
      return Cpu;
    case 'calculations':
      return Calculator;
    default:
      return Sparkles;
  }
}

function MiniRing({
  pct,
  accent,
}: {
  pct: number;
  accent: 'emerald' | 'amber';
}) {
  const r = 13;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
  const stroke = accent === 'emerald' ? '#059669' : '#b45309';
  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 34 34"
      className="shrink-0 -rotate-90"
      aria-hidden="true"
    >
      <circle
        cx="17"
        cy="17"
        r={r}
        fill="none"
        stroke="#cbd5e1"
        strokeWidth="3"
      />
      <circle
        cx="17"
        cy="17"
        r={r}
        fill="none"
        stroke={stroke}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        style={{
          transition: 'stroke-dashoffset 500ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
    </svg>
  );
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
  const { total, due, unseen, mastered, weak } = summarizeCards(
    deck.cards,
    fsrsState,
    now,
  );
  const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;
  const Icon = getDeckIcon(deck.deckId);
  const isPriorityS = deck.priority === 'S';

  return (
    <SpotlightButton
      disabled={total === 0}
      onClick={() => onStart(deck.deckId)}
      className="group flex w-full flex-col justify-between rounded-2xl p-4 hover:border-amber-700 hover:bg-amber-50/40 active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-55"
    >
      <div>
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className={`flex size-9 shrink-0 items-center justify-center rounded-xl border transition duration-200 ${
                isPriorityS
                  ? 'border-amber-700/40 bg-amber-100 text-amber-900 group-hover:border-amber-700'
                  : 'border-sky-700/40 bg-sky-100 text-sky-900 group-hover:border-sky-700'
              }`}
            >
              <Icon className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className={`font-mono-tech shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-[0.1em] uppercase ${
                    isPriorityS
                      ? 'border border-rose-700/40 bg-rose-100 text-rose-900'
                      : 'border border-sky-700/40 bg-sky-100 text-sky-900'
                  }`}
                >
                  P-{deck.priority}
                </span>
                {weak > 0 && (
                  <span className="font-mono-tech rounded border border-amber-700/40 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                    弱点 {weak}
                  </span>
                )}
              </div>
              <h3 className="mt-1 line-clamp-2 text-sm leading-snug font-bold tracking-tight text-slate-900 group-hover:text-slate-950">
                {deck.deckTitle}
              </h3>
            </div>
          </div>

          <ArrowUpRight className="size-4 shrink-0 text-slate-600 transition duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-amber-800" />
        </div>

        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-700">
          {deck.description}
        </p>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-200 pt-3">
        {total === 0 ? (
          <span className="font-mono-tech text-[11px] text-slate-600">
            AIコーチから追加
          </span>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              {due > 0 && (
                <span className="font-mono-tech inline-flex items-center gap-1 rounded-lg border border-amber-700/45 bg-amber-100 px-2 py-0.5 text-amber-900">
                  <StatusLed tone="amber" />
                  復習 {due}
                </span>
              )}
              <span className="font-mono-tech rounded-lg border border-slate-400 bg-slate-100 px-2 py-0.5 text-slate-800">
                新規 {unseen}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="text-right">
                <div className="font-display text-xs leading-none font-bold text-slate-900">
                  {pct}%
                </div>
                <div className="font-mono-tech mt-0.5 text-[10px] text-slate-600">
                  {mastered}/{total}
                </div>
              </div>
              <MiniRing pct={pct} accent={pct >= 70 ? 'emerald' : 'amber'} />
            </div>
          </>
        )}
      </div>
    </SpotlightButton>
  );
}

function CountdownTelemetryStrip({
  gakkaDays,
  ginouDays,
  masteryPct,
  masteredCount,
  totalCards,
}: {
  gakkaDays: number;
  ginouDays: number;
  masteryPct: number;
  masteredCount: number;
  totalCards: number;
}) {
  const countdowns = [
    {
      id: 'gakka',
      code: 'CBT WRITTEN',
      days: gakkaDays,
      label: 'CBT学科 目標',
      target: GAKKA_TARGET,
      accentText: 'text-amber-800',
      iconClass: 'text-amber-700',
      Icon: Calendar,
    },
    {
      id: 'ginou',
      code: 'PRACTICAL EXAM',
      days: ginouDays,
      label: '技能試験まで',
      target: GINOU_TARGET,
      accentText: 'text-sky-800',
      iconClass: 'text-sky-700',
      Icon: Sparkles,
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      {countdowns.map(
        ({ id, code, days, label, target, accentText, iconClass, Icon }) => (
          <SpotlightPanel key={id} className="rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span
                className={`font-mono-tech text-[10px] font-bold tracking-[0.16em] uppercase ${accentText}`}
              >
                {code}
              </span>
              <Icon className={`size-3.5 ${iconClass}`} />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="font-display text-3xl leading-none font-bold tracking-tight text-slate-900 lg:text-4xl">
                {days}
              </span>
              <span className="text-xs font-semibold text-slate-700">日</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
              <span>{label}</span>
              <span className="font-mono-tech font-medium text-slate-700">
                {target}
              </span>
            </div>
          </SpotlightPanel>
        ),
      )}

      <SpotlightPanel className="col-span-2 rounded-2xl p-4 lg:col-span-1">
        <div className="flex items-center justify-between">
          <span className="font-mono-tech text-[10px] font-bold tracking-[0.16em] text-emerald-800 uppercase">
            MEMORY RETENTION
          </span>
          <CheckCircle2 className="size-3.5 text-emerald-700" />
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-3xl leading-none font-bold tracking-tight text-emerald-800 lg:text-4xl">
              {masteryPct}
            </span>
            <span className="font-display text-sm font-bold text-emerald-700">
              %
            </span>
          </div>
          <span className="font-mono-tech text-xs font-medium text-slate-700">
            {masteredCount} / {totalCards} 枚定着
          </span>
        </div>
        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-linear-to-r from-amber-600 via-emerald-600 to-teal-600 transition-[width] duration-500"
            style={{ width: `${masteryPct}%` }}
          />
        </div>
      </SpotlightPanel>
    </section>
  );
}

function dayBarTone(day: DayActivity, dailyGoalCards: number): string {
  if (day.isToday) {
    return day.count > 0
      ? 'bg-linear-to-t from-amber-700 to-amber-500'
      : 'border border-amber-700/60 bg-amber-200';
  }
  if (day.count >= dailyGoalCards) return 'bg-emerald-600';
  return day.count > 0 ? 'bg-sky-600' : 'bg-slate-300';
}

function SevenDaySparkBars({
  days,
  dailyGoalCards,
}: {
  days: DayActivity[];
  dailyGoalCards: number;
}) {
  const maxDayCount = Math.max(dailyGoalCards, ...days.map((d) => d.count), 1);
  const weekTotal = days.reduce((sum, d) => sum + d.count, 0);

  return (
    <div className="instrument-inset relative z-10 mt-5 rounded-2xl p-3.5">
      <div className="flex items-center justify-between">
        <span className="font-mono-tech text-[10px] font-semibold tracking-[0.16em] text-slate-600 uppercase">
          7-DAY OUTPUT
        </span>
        <span className="font-mono-tech text-[10px] font-semibold text-slate-700">
          直近7日 {weekTotal}問
        </span>
      </div>
      <div className="mt-3 grid h-12 grid-cols-7 items-end gap-2">
        {days.map((day) => {
          const hPct =
            day.count > 0
              ? Math.max(16, Math.round((day.count / maxDayCount) * 100))
              : 8;
          const barTone = dayBarTone(day, dailyGoalCards);

          return (
            <div
              key={day.key}
              className="flex h-full flex-col items-center justify-end gap-1.5"
            >
              <div className="flex w-full flex-1 items-end">
                <div
                  title={`${day.key}: ${day.count}問`}
                  className={`w-full rounded-md transition-[height] duration-500 ${barTone}`}
                  style={{ height: `${hPct}%` }}
                />
              </div>
              <span
                className={`font-mono-tech text-[10px] font-bold ${
                  day.isToday ? 'text-amber-800' : 'text-slate-600'
                }`}
              >
                {day.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MissionConsole({
  todayCount,
  dailyGoalCards,
  todayAccuracy,
  todayLabel,
  goalPct,
  days,
  studyMode,
  totals,
  plannedNew,
  plannedTotal,
  onChangeMode,
  onStartStudy,
}: {
  todayCount: number;
  dailyGoalCards: number;
  todayAccuracy: number | null;
  todayLabel: string;
  goalPct: number;
  days: DayActivity[];
  studyMode: StudyMode;
  totals: { due: number; unseen: number; mastered: number; weak: number };
  plannedNew: number;
  plannedTotal: number;
  onChangeMode: (mode: StudyMode) => void;
  onStartStudy: (deckId: string | null) => void;
}) {
  return (
    <SpotlightPanel className="relative p-5 lg:p-6">
      <div className="pointer-events-none absolute -top-20 -right-20 size-44 rounded-full bg-amber-300/20 blur-3xl" />

      <div className="relative z-10 flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono-tech text-[10px] font-bold tracking-[0.18em] whitespace-nowrap text-amber-800 uppercase">
              DAILY TARGET
            </span>
            <span className="font-mono-tech rounded-md border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-slate-700">
              {todayLabel} · 0:00リセット
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold tracking-tight text-slate-900">
              {todayCount}
            </span>
            <span className="font-display text-base font-medium text-slate-600">
              / {dailyGoalCards} 問
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
            {todayAccuracy !== null ? (
              <span className="font-mono-tech inline-flex items-center gap-1 rounded-lg border border-emerald-700/40 bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                正答率 {todayAccuracy}%
              </span>
            ) : (
              <span className="text-slate-700">本日の最初の1問を始めよう</span>
            )}
          </div>
        </div>

        <RadialGauge
          value={goalPct}
          size={98}
          strokeWidth={7}
          accent={goalPct >= 100 ? 'emerald' : 'amber'}
          label={`${goalPct}%`}
          sublabel={goalPct >= 100 ? 'CLEARED' : 'GOAL'}
        />
      </div>

      <SevenDaySparkBars days={days} dailyGoalCards={dailyGoalCards} />

      <div className="instrument-inset relative z-10 mt-4 grid grid-cols-2 rounded-2xl border-slate-500 p-1">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-xl bg-white shadow-xs ring-1 ring-slate-500 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            studyMode === 'flashcard' ? 'translate-x-full' : 'translate-x-0'
          }`}
        />
        <button
          type="button"
          aria-pressed={studyMode === 'choice'}
          onClick={() => onChangeMode('choice')}
          className={`relative z-10 min-h-10 rounded-xl py-2.5 text-xs font-bold transition ${
            studyMode === 'choice'
              ? 'text-amber-900'
              : 'text-slate-700 hover:text-slate-950'
          }`}
        >
          4択CBTモード（高速）
        </button>
        <button
          type="button"
          aria-pressed={studyMode === 'flashcard'}
          onClick={() => onChangeMode('flashcard')}
          className={`relative z-10 min-h-10 rounded-xl py-2.5 text-xs font-bold transition ${
            studyMode === 'flashcard'
              ? 'text-amber-900'
              : 'text-slate-700 hover:text-slate-950'
          }`}
        >
          1問1答（ガチ想起）
        </button>
      </div>

      <button
        type="button"
        onClick={() => onStartStudy(null)}
        disabled={plannedTotal === 0}
        className="btn-volt relative z-10 mt-4 flex w-full items-center justify-between rounded-2xl px-5 py-4 text-left disabled:cursor-not-allowed disabled:border-slate-400 disabled:bg-slate-200 disabled:bg-none disabled:text-slate-600 disabled:shadow-none"
      >
        <span className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-slate-900/12">
            <Play className="size-4 fill-current" />
          </span>
          <span>
            <span className="block text-sm font-black tracking-tight sm:text-[15px]">
              {plannedTotal > 0
                ? '今日の最短ドリルを開始'
                : '今日の復習はすべて完了！'}
            </span>
            <span className="font-mono-tech mt-0.5 block text-[11px] font-bold text-slate-800">
              {plannedTotal > 0
                ? `復習 ${totals.due}問 ＋ 新規 ${plannedNew}問`
                : 'ALL SCHEDULED REVIEWS CLEARED'}
            </span>
          </span>
        </span>
        {plannedTotal > 0 && (
          <span className="font-mono-tech rounded-lg bg-slate-900/12 px-2.5 py-1 text-xs font-bold text-slate-950">
            {Math.min(plannedTotal, 25)}問
          </span>
        )}
      </button>

      <div className="relative z-10 mt-3.5 flex items-center justify-between text-[11px] font-medium text-slate-700">
        <span className="inline-flex items-center gap-1.5">
          <StatusLed tone="emerald" />
          定着 {totals.mastered}枚
        </span>
        <span className="font-mono-tech text-slate-600">
          未学習 {totals.unseen}枚
        </span>
        {totals.weak > 0 && (
          <span className="font-mono-tech font-bold text-amber-800">
            要強化 {totals.weak}枚
          </span>
        )}
      </div>
    </SpotlightPanel>
  );
}

const DESKTOP_HOTKEYS = [
  { id: 'choose', label: '選択肢を即答', keys: ['1', '4'], range: true },
  {
    id: 'giveup',
    label: 'わからない（答えを見る）',
    keys: ['Space', '0'],
    range: false,
  },
  {
    id: 'confirm',
    label: '推奨評価で次カードへ',
    keys: ['Space', 'Enter'],
    range: false,
  },
];

function HomeHeader({
  streak,
  syncStatus,
  hasToken,
  onSyncNow,
}: {
  streak: number;
  syncStatus: SyncStatus;
  hasToken: boolean;
  onSyncNow: () => void;
}) {
  const isSyncing = syncStatus.state === 'syncing';

  return (
    <header className="flex items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="font-mono-tech inline-flex items-center gap-1.5 rounded-full border border-amber-700/40 bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold tracking-[0.16em] text-amber-900 uppercase">
            <Zap className="size-3" />
            {'VOLT OS // 2027上期'}
          </span>
          {streak > 0 && (
            <span className="font-mono-tech inline-flex items-center gap-1 rounded-full border border-emerald-700/40 bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
              <Flame className="size-3" />
              {streak}日連続
            </span>
          )}
        </div>
        <h1 className="mt-2 text-xl font-black tracking-tight text-slate-900 sm:text-2xl lg:text-3xl">
          最短合格ミッション制御
        </h1>
        <p className="mt-1 hidden text-xs leading-relaxed text-slate-700 lg:block">
          パレート60点戦略 ×
          FSRS間隔反復。忘却曲線の臨界点で自動出題し、最短ルートで合格ラインを突破します。
        </p>
      </div>

      <button
        type="button"
        onClick={onSyncNow}
        disabled={isSyncing}
        className="instrument-panel inline-flex min-h-10 shrink-0 items-center gap-2 rounded-2xl border-slate-500 px-3.5 py-2 text-xs font-bold text-slate-900 transition hover:border-amber-700 hover:bg-amber-50 active:scale-95 disabled:opacity-50 lg:hidden"
      >
        <StatusLed
          tone={isSyncing ? 'amber' : hasToken ? 'emerald' : 'slate'}
          pulse={isSyncing}
        />
        <Cloud className="size-3.5 text-slate-700" />
        <span>{isSyncing ? '同期中' : hasToken ? '同期' : '未連携'}</span>
      </button>
    </header>
  );
}

function HotkeysPanel() {
  return (
    <section className="instrument-panel hidden rounded-2xl p-4 text-xs leading-relaxed text-slate-700 lg:block">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <Keyboard className="size-4 text-amber-700" />
          PC CBT キーボード高速周回
        </div>
        <span className="font-mono-tech text-[10px] font-semibold tracking-[0.16em] text-slate-600 uppercase">
          HOTKEYS
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {DESKTOP_HOTKEYS.map((item) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-2"
          >
            <span>{item.label}</span>
            <span className="flex items-center gap-1">
              <KbdKey>{item.keys[0]}</KbdKey>
              {item.range && <span className="text-slate-600">–</span>}
              <KbdKey>{item.keys[1]}</KbdKey>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function DeckSection({
  fsrsState,
  now,
  onStartStudy,
}: {
  fsrsState: FsrsStateFile;
  now: Date;
  onStartStudy: (deckId: string | null) => void;
}) {
  return (
    <section className="space-y-3.5 lg:col-span-7">
      <div className="flex items-end justify-between px-1">
        <div>
          <span className="font-mono-tech text-[10px] font-bold tracking-[0.18em] text-amber-800 uppercase">
            PARETO PRIORITY S → A
          </span>
          <h2 className="mt-0.5 flex items-center gap-2 text-base font-extrabold tracking-tight text-slate-900">
            <Layers className="size-4 text-amber-700" />
            分野別サーキットデッキ
          </h2>
        </div>
        <span className="font-mono-tech text-[11px] font-medium text-slate-600">
          タップで集中演習
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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

      <div className="instrument-panel rounded-2xl p-4 text-xs leading-relaxed text-slate-700">
        <div className="flex items-center gap-2 font-bold text-slate-900">
          <div className="flex size-6 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
            <BookOpen className="size-3.5" />
          </div>
          AIエージェント連携のコツ
        </div>
        <p className="mt-2 leading-relaxed">
          移動中にスマホで回した記録は起動時に自動マージされます。PCでAIコーチに「今日のメニュー」「弱点クイズして」と話しかけると、間違えた問題だけを自動ピックアップしてくれます。
        </p>
      </div>
    </section>
  );
}

/** ホーム画面に出す今日の実績・カード集計・学習計画の数値 */
function useHomeMetrics({
  fsrsState,
  logs,
  now,
  dailyGoalCards,
  dailyNewLimit,
}: {
  fsrsState: FsrsStateFile;
  logs: StudyLogEntry[];
  now: Date;
  dailyGoalCards: number;
  dailyNewLimit: number;
}) {
  const todayLogs = useMemo(
    () => filterLogsForLocalDay(logs, now),
    [logs, now],
  );
  const todayCount = todayLogs.length;
  const todayAccuracy =
    todayCount > 0
      ? Math.round(
          (todayLogs.filter((l) => l.correct).length / todayCount) * 100,
        )
      : null;

  const totals = useMemo(
    () => summarizeCards(ALL_CARDS, fsrsState, now),
    [fsrsState, now],
  );
  const activity = useMemo(
    () => computeActivityTelemetry(logs, now),
    [logs, now],
  );

  const plannedNew = Math.min(totals.unseen, dailyNewLimit);
  const plannedTotal = totals.due + plannedNew;
  const goalPct = Math.min(
    100,
    Math.round((todayCount / Math.max(1, dailyGoalCards)) * 100),
  );
  const masteryPct =
    totals.total > 0 ? Math.round((totals.mastered / totals.total) * 100) : 0;

  return {
    todayCount,
    todayAccuracy,
    totals,
    activity,
    plannedNew,
    plannedTotal,
    goalPct,
    masteryPct,
  };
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
  const {
    todayCount,
    todayAccuracy,
    totals,
    activity,
    plannedNew,
    plannedTotal,
    goalPct,
    masteryPct,
  } = useHomeMetrics({ fsrsState, logs, now, dailyGoalCards, dailyNewLimit });

  return (
    <div className="animate-reveal-up space-y-5 pb-28 lg:space-y-6 lg:pb-12">
      <HomeHeader
        streak={activity.streak}
        syncStatus={syncStatus}
        hasToken={hasToken}
        onSyncNow={onSyncNow}
      />

      <CountdownTelemetryStrip
        gakkaDays={daysUntil(GAKKA_TARGET, now)}
        ginouDays={daysUntil(GINOU_TARGET, now)}
        masteryPct={masteryPct}
        masteredCount={totals.mastered}
        totalCards={totals.total}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
        <div className="space-y-5 lg:col-span-5">
          <MissionConsole
            todayCount={todayCount}
            dailyGoalCards={dailyGoalCards}
            todayAccuracy={todayAccuracy}
            todayLabel={formatLocalMonthDay(now)}
            goalPct={goalPct}
            days={activity.days}
            studyMode={studyMode}
            totals={totals}
            plannedNew={plannedNew}
            plannedTotal={plannedTotal}
            onChangeMode={onChangeMode}
            onStartStudy={onStartStudy}
          />

          <HotkeysPanel />
        </div>

        <DeckSection
          fsrsState={fsrsState}
          now={now}
          onStartStudy={onStartStudy}
        />
      </div>
    </div>
  );
}
