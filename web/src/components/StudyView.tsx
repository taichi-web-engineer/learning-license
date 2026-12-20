import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Cloud,
  Eye,
  HelpCircle,
  Keyboard,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Target,
  XCircle,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  previewRatings,
  type QueueItem,
  shuffleChoices,
} from '../lib/fsrsEngine';
import type { CardItem, FsrsStateFile, StudyMode, SyncStatus } from '../types';
import { AnswerAnimationBlock, AnswerPhotoBlock } from './AnswerMediaPanel';
import {
  BlueprintStage,
  KbdKey,
  RadialGauge,
  SpotlightPanel,
  StatusLed,
} from './ui/Instruments';

interface StudyViewProps {
  queue: QueueItem[];
  fsrsState: FsrsStateFile;
  studyMode: StudyMode;
  syncStatus: SyncStatus;
  hasToken: boolean;
  onRate: (
    cardId: string,
    deckId: string,
    rating: 1 | 2 | 3 | 4,
    elapsedMs: number,
    gaveUp?: boolean,
  ) => void;
  onExit: () => void;
  onSyncNow: () => void;
}

type CardOutcome = 'correct' | 'wrong' | 'gaveup';

const RATING_META: Array<{
  rating: 1 | 2 | 3 | 4;
  label: string;
  baseClass: string;
  recommendedClass: string;
}> = [
  {
    rating: 1,
    label: 'もう一度',
    baseClass:
      'border-rose-700/70 bg-rose-50 text-rose-900 hover:border-rose-700 hover:bg-rose-100',
    recommendedClass:
      'border-2 border-rose-800 bg-rose-700 text-white shadow-md hover:bg-rose-800',
  },
  {
    rating: 2,
    label: '難しい',
    baseClass:
      'border-amber-700/70 bg-amber-50 text-amber-900 hover:border-amber-700 hover:bg-amber-100',
    recommendedClass:
      'border-2 border-amber-800 bg-amber-700 text-white shadow-md hover:bg-amber-800',
  },
  {
    rating: 3,
    label: '普通',
    baseClass:
      'border-emerald-700/70 bg-emerald-50 text-emerald-900 hover:border-emerald-700 hover:bg-emerald-100',
    recommendedClass:
      'border-2 border-emerald-800 bg-emerald-700 text-white shadow-md hover:bg-emerald-800',
  },
  {
    rating: 4,
    label: '簡単',
    baseClass:
      'border-sky-700/70 bg-sky-50 text-sky-900 hover:border-sky-700 hover:bg-sky-100',
    recommendedClass:
      'border-2 border-sky-800 bg-sky-700 text-white shadow-md hover:bg-sky-800',
  },
];

function SessionComplete({
  total,
  correct,
  totalElapsedMs,
  hasToken,
  syncStatus,
  onSyncNow,
  onExit,
}: {
  total: number;
  correct: number;
  totalElapsedMs: number;
  hasToken: boolean;
  syncStatus: SyncStatus;
  onSyncNow: () => void;
  onExit: () => void;
}) {
  const pct = total > 0 ? Math.round((correct / total) * 100) : 100;
  const avgSec = total > 0 ? (totalElapsedMs / total / 1000).toFixed(1) : '0.0';

  return (
    <div className="animate-reveal-up flex min-h-[78vh] flex-col items-center justify-center py-8 text-center">
      <SpotlightPanel className="w-full max-w-md p-7 sm:p-8">
        <div className="font-mono-tech inline-flex items-center gap-1.5 rounded-full border border-emerald-700/40 bg-emerald-100 px-3 py-1 text-[10px] font-bold tracking-[0.18em] text-emerald-900 uppercase">
          <Sparkles className="size-3.5" />
          SESSION COMPLETE
        </div>

        <h2 className="mt-4 text-2xl font-black tracking-tight text-slate-900">
          演習ミッション完了！
        </h2>
        <p className="mt-1 text-xs text-slate-700">
          FSRSアルゴリズムが次回最適復習タイミングを再計算しました。
        </p>

        <div className="my-6 flex justify-center">
          <RadialGauge
            value={pct}
            size={136}
            strokeWidth={8}
            accent={pct >= 75 ? 'emerald' : 'amber'}
            label={`${pct}%`}
            sublabel="ACCURACY"
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="instrument-inset rounded-2xl p-3">
            <div className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] text-slate-600 uppercase">
              CARDS
            </div>
            <div className="font-display mt-1 text-xl font-bold text-slate-900">
              {total}
            </div>
          </div>
          <div className="instrument-inset rounded-2xl p-3">
            <div className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] text-slate-600 uppercase">
              CORRECT
            </div>
            <div className="font-display mt-1 text-xl font-bold text-emerald-800">
              {correct}
            </div>
          </div>
          <div className="instrument-inset rounded-2xl p-3">
            <div className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] text-slate-600 uppercase">
              AVG PACE
            </div>
            <div className="font-display mt-1 text-xl font-bold text-amber-800">
              {avgSec}s
            </div>
          </div>
        </div>

        <div className="mt-6 space-y-2.5">
          {hasToken && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncStatus.state === 'syncing'}
              className="btn-volt flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-black disabled:opacity-60"
            >
              <Cloud className="size-4" />
              {syncStatus.state === 'syncing'
                ? 'GitHubに同期中…'
                : syncStatus.state === 'success'
                  ? '同期完了（再同期する）'
                  : 'GitHubへ進捗を同期する'}
            </button>
          )}
          <button
            type="button"
            onClick={onExit}
            className="w-full rounded-2xl border border-slate-500 bg-white py-3.5 text-sm font-bold text-slate-900 transition hover:border-amber-700 hover:bg-amber-50 active:scale-[0.98]"
          >
            ダッシュボードに戻る
          </button>
        </div>
      </SpotlightPanel>
    </div>
  );
}

function getChoiceStyle(
  idx: number,
  correctIdx: number,
  selectedIdx: number | null,
  showAnswer: boolean,
): string {
  if (!showAnswer) {
    return 'border-slate-500 bg-white text-slate-900 hover:border-amber-700 hover:bg-amber-50/70';
  }
  if (idx === correctIdx) {
    return 'border-2 border-emerald-700 bg-emerald-50 text-emerald-950 shadow-xs';
  }
  if (idx === selectedIdx) {
    return 'border-2 border-rose-700 bg-rose-50 text-rose-950 shadow-xs';
  }
  return 'border-slate-300 bg-slate-100 text-slate-600';
}

function ChoiceList({
  choices,
  correctIndex,
  selectedChoice,
  showAnswer,
  onSelect,
  onGiveUp,
}: {
  choices: string[];
  correctIndex: number;
  selectedChoice: number | null;
  showAnswer: boolean;
  onSelect: (idx: number) => void;
  onGiveUp: () => void;
}) {
  return (
    <div className="space-y-2.5">
      {choices.map((choiceText, idx) => {
        const isCorrectChoice = idx === correctIndex;
        const isPicked = selectedChoice === idx;
        return (
          <button
            key={choiceText}
            type="button"
            disabled={showAnswer}
            onClick={() => onSelect(idx)}
            className={`group flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left text-sm font-medium transition duration-150 active:scale-[0.99] lg:px-5 lg:py-4 lg:text-[15px] ${getChoiceStyle(
              idx,
              correctIndex,
              selectedChoice,
              showAnswer,
            )}`}
          >
            <span className="flex items-start gap-3.5">
              <span
                className={`font-mono-tech mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg border text-xs font-bold transition ${
                  showAnswer && isCorrectChoice
                    ? 'border-emerald-700 bg-emerald-100 text-emerald-900'
                    : showAnswer && isPicked && !isCorrectChoice
                      ? 'border-rose-700 bg-rose-100 text-rose-900'
                      : 'border-slate-500 bg-slate-100 text-slate-800 group-hover:border-amber-700 group-hover:bg-amber-100 group-hover:text-amber-950'
                }`}
              >
                {idx + 1}
              </span>
              <span className="leading-snug">{choiceText}</span>
            </span>
            {showAnswer && isCorrectChoice && (
              <CheckCircle2 className="size-5 shrink-0 text-emerald-700" />
            )}
            {showAnswer && isPicked && !isCorrectChoice && (
              <XCircle className="size-5 shrink-0 text-rose-700" />
            )}
          </button>
        );
      })}

      {!showAnswer && (
        <button
          type="button"
          onClick={onGiveUp}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-500 bg-white px-4 py-3 text-xs font-bold text-slate-800 transition hover:border-amber-700 hover:bg-amber-50 hover:text-amber-950 active:scale-[0.99] sm:text-sm"
        >
          <HelpCircle className="size-4 text-amber-700" />
          <span>わからない（カンで答えずに解説を見る）</span>
          <span className="ml-1 hidden items-center gap-1 lg:inline-flex">
            <KbdKey>Space</KbdKey>
            <KbdKey>0</KbdKey>
          </span>
        </button>
      )}
    </div>
  );
}

function getVerdictMeta(
  isChoiceMode: boolean,
  isChoiceCorrect: boolean,
  gaveUp: boolean,
): { tone: string; kind: 'flashcard' | 'gaveup' | 'correct' | 'wrong' } {
  if (!isChoiceMode) {
    return {
      tone: 'border-amber-700/45 bg-amber-50 text-amber-950',
      kind: 'flashcard',
    };
  }
  if (gaveUp) {
    return {
      tone: 'border-amber-700/45 bg-amber-100 text-amber-950',
      kind: 'gaveup',
    };
  }
  if (isChoiceCorrect) {
    return {
      tone: 'border-emerald-700/45 bg-emerald-50 text-emerald-950',
      kind: 'correct',
    };
  }
  return {
    tone: 'border-rose-700/45 bg-rose-50 text-rose-950',
    kind: 'wrong',
  };
}

function VerdictBanner({
  isChoiceMode,
  isChoiceCorrect,
  gaveUp,
}: {
  isChoiceMode: boolean;
  isChoiceCorrect: boolean;
  gaveUp: boolean;
}) {
  const { tone, kind } = getVerdictMeta(isChoiceMode, isChoiceCorrect, gaveUp);

  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 ${tone}`}
    >
      {kind === 'gaveup' && (
        <span className="inline-flex items-center gap-2 text-xs font-extrabold sm:text-sm">
          <HelpCircle className="size-4 shrink-0" />
          わからない → 正解を確認（後半で再出題）
        </span>
      )}
      {kind === 'correct' && (
        <span className="inline-flex items-center gap-2 text-xs font-extrabold sm:text-sm">
          <CheckCircle2 className="size-4 shrink-0" />
          正解！ナイス想起
        </span>
      )}
      {kind === 'wrong' && (
        <span className="inline-flex items-center gap-2 text-xs font-extrabold sm:text-sm">
          <RotateCcw className="size-4 shrink-0" />
          不正解（セッション後半で再出題します）
        </span>
      )}
      {kind === 'flashcard' && (
        <span className="font-mono-tech inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
          <Zap className="size-3.5" />
          ANSWER & EXPLANATION
        </span>
      )}
    </div>
  );
}

function AnswerFeedbackCard({
  card,
  isChoiceMode,
  isChoiceCorrect,
  gaveUp,
}: {
  card: CardItem;
  isChoiceMode: boolean;
  isChoiceCorrect: boolean;
  gaveUp: boolean;
}) {
  return (
    <section className="instrument-panel animate-card-enter space-y-4 rounded-3xl p-5 lg:p-6">
      <VerdictBanner
        isChoiceMode={isChoiceMode}
        isChoiceCorrect={isChoiceCorrect}
        gaveUp={gaveUp}
      />

      {(!isChoiceMode || gaveUp) && (
        <div className="rounded-2xl border border-emerald-700/40 bg-emerald-50 px-4 py-3">
          <div className="font-mono-tech text-[10px] font-bold tracking-[0.16em] text-emerald-800 uppercase">
            CORRECT ANSWER
          </div>
          <p className="mt-1 text-base font-extrabold text-emerald-950">
            {card.answer}
          </p>
        </div>
      )}

      {/* 1. 図解（アニメーション） */}
      {card.answerMedia && (
        <AnswerAnimationBlock media={card.answerMedia} cardId={card.id} />
      )}

      {/* 2. 説明・ポイント・アナロジー */}
      <p className="text-sm leading-relaxed text-slate-800 lg:text-[15px]">
        {card.explanation}
      </p>

      {card.answerMedia?.callouts && card.answerMedia.callouts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {card.answerMedia.callouts.map((callout) => (
            <span
              key={callout}
              className="rounded-lg border border-sky-700/35 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-950"
            >
              ✓ {callout}
            </span>
          ))}
        </div>
      )}

      {card.analogy && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-700/35 bg-amber-50 p-3.5 text-xs leading-relaxed text-slate-900 lg:text-sm">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <div>
            <div className="font-mono-tech mb-0.5 text-[10px] font-bold tracking-[0.16em] text-amber-900 uppercase">
              DAILY ANALOGY
            </div>
            <span>{card.analogy}</span>
          </div>
        </div>
      )}

      {/* 3. 実物イメージ */}
      {card.answerMedia && (
        <AnswerPhotoBlock
          media={card.answerMedia}
          cardId={card.id}
          title={card.answer}
        />
      )}
    </section>
  );
}

function RatingBar({
  intervals,
  recommendedRating,
  onRate,
}: {
  intervals: Record<1 | 2 | 3 | 4, string>;
  recommendedRating: 1 | 3;
  onRate: (rating: 1 | 2 | 3 | 4) => void;
}) {
  return (
    <div className="instrument-panel animate-card-enter sticky bottom-3 z-20 space-y-2.5 rounded-3xl border-slate-400 p-4 shadow-[0_14px_34px_rgba(15,23,42,0.18)]">
      <div className="flex items-center justify-between px-1">
        <span className="font-mono-tech text-[10px] font-bold tracking-[0.16em] text-slate-600 uppercase">
          FSRS MEMORY RATING
        </span>
        <span className="font-mono-tech text-[10px] font-bold text-amber-800">
          推奨：{recommendedRating === 3 ? '普通 (Space)' : 'もう一度 (Space)'}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-2 lg:gap-2.5">
        {RATING_META.map((item) => {
          const isRecommended = item.rating === recommendedRating;
          return (
            <button
              key={item.rating}
              type="button"
              onClick={() => onRate(item.rating)}
              className={`relative flex min-h-14 flex-col items-center justify-center rounded-2xl border px-1.5 py-3 transition duration-150 active:scale-95 lg:py-3.5 ${
                isRecommended ? item.recommendedClass : item.baseClass
              }`}
            >
              <span className="mb-1 hidden lg:inline-block">
                <KbdKey>{item.rating}</KbdKey>
              </span>
              <span className="text-xs font-extrabold lg:text-sm">
                {item.label}
              </span>
              <span className="font-mono-tech mt-0.5 text-[10px] font-bold lg:text-[11px]">
                {intervals[item.rating]}
              </span>
            </button>
          );
        })}
      </div>

      <p className="hidden text-center text-[11px] text-slate-600 lg:block">
        キー操作：<KbdKey>1</KbdKey>〜<KbdKey>4</KbdKey> で評価 ／{' '}
        <KbdKey>Space</KbdKey> または <KbdKey>Enter</KbdKey> で推奨（
        {recommendedRating === 3 ? '普通' : 'もう一度'}）を確定
      </p>
    </div>
  );
}

function DesktopShortcutPanel({
  sessionStats,
  isChoiceMode,
}: {
  sessionStats: { total: number; correct: number; totalElapsedMs: number };
  isChoiceMode: boolean;
}) {
  const accuracy =
    sessionStats.total > 0
      ? Math.round((sessionStats.correct / sessionStats.total) * 100)
      : null;
  const avgSec =
    sessionStats.total > 0
      ? (sessionStats.totalElapsedMs / sessionStats.total / 1000).toFixed(1)
      : null;

  return (
    <aside className="instrument-panel hidden space-y-5 rounded-3xl p-5 lg:block">
      <div>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Keyboard className="size-4 text-amber-700" />
            PC CBT ショートカット
          </span>
          <span className="font-mono-tech text-[10px] font-semibold tracking-[0.16em] text-slate-600 uppercase">
            CONTROL
          </span>
        </div>
        <div className="mt-3.5 space-y-2.5 text-xs text-slate-700">
          {isChoiceMode ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span>選択肢を即答</span>
                <span className="flex items-center gap-1">
                  <KbdKey>1</KbdKey>
                  <span className="text-slate-600">–</span>
                  <KbdKey>4</KbdKey>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>わからない（解説を見る）</span>
                <span className="flex items-center gap-1">
                  <KbdKey>Space</KbdKey>
                  <KbdKey>0</KbdKey>
                </span>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span>答えと解説を表示</span>
              <span className="flex items-center gap-1">
                <KbdKey>Space</KbdKey>
                <KbdKey>Enter</KbdKey>
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span>解答後にFSRS評価</span>
            <span className="flex items-center gap-1">
              <KbdKey>1</KbdKey>
              <span className="text-slate-600">–</span>
              <KbdKey>4</KbdKey>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>推奨評価で次のカードへ</span>
            <KbdKey>Space</KbdKey>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>セッション終了＆同期</span>
            <KbdKey>Esc</KbdKey>
          </div>
        </div>
      </div>

      <div className="instrument-inset grid grid-cols-2 gap-2.5 rounded-2xl p-3.5">
        <div>
          <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-600">
            <Target className="size-3 text-emerald-700" />
            正答率
          </div>
          <div className="font-display mt-1 text-lg font-bold text-slate-900">
            {accuracy !== null ? `${accuracy}%` : '—'}
          </div>
          <div className="font-mono-tech text-[10px] text-slate-600">
            {sessionStats.correct}/{sessionStats.total} 問
          </div>
        </div>
        <div>
          <div className="flex items-center gap-1 text-[10px] font-semibold text-slate-600">
            <Clock className="size-3 text-amber-700" />
            平均ペース
          </div>
          <div className="font-display mt-1 text-lg font-bold text-amber-800">
            {avgSec !== null ? `${avgSec}s` : '—'}
          </div>
          <div className="font-mono-tech text-[10px] text-slate-600">
            PER CARD
          </div>
        </div>
      </div>
    </aside>
  );
}

/** 修飾キー付き・キーリピート・入力欄・モーダル表示中のキー操作はショートカットとして扱わない */
function isIgnoredKeyEvent(e: KeyboardEvent): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return true;
  if (
    document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')
  ) {
    return true;
  }
  const target = e.target as HTMLElement | null;
  return Boolean(
    target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName),
  );
}

interface CardKeyContext {
  showAnswer: boolean;
  isChoiceMode: boolean;
  choiceCount: number;
  recommendedRating: 1 | 3;
  onSelectChoice: (idx: number) => void;
  onGiveUp: () => void;
  onReveal: () => void;
  onRate: (rating: 1 | 2 | 3 | 4) => void;
}

/** 出題中のカードに対するキー操作を返す。ショートカットでないキーなら null（既定動作を止めない） */
function resolveCardKeyAction(
  key: string,
  ctx: CardKeyContext,
): (() => void) | null {
  if (!ctx.showAnswer && ctx.isChoiceMode && key === '0') {
    return () => ctx.onGiveUp();
  }
  const numKey = Number(key);
  if (numKey >= 1 && numKey <= 4) return () => pressNumberKey(numKey, ctx);
  if (key === ' ' || key === 'Enter') return () => pressConfirmKey(ctx);
  return null;
}

function pressNumberKey(numKey: number, ctx: CardKeyContext) {
  if (ctx.showAnswer) {
    ctx.onRate(numKey as 1 | 2 | 3 | 4);
    return;
  }
  if (ctx.isChoiceMode && numKey - 1 < ctx.choiceCount) {
    ctx.onSelectChoice(numKey - 1);
  }
}

function pressConfirmKey(ctx: CardKeyContext) {
  if (ctx.showAnswer) ctx.onRate(ctx.recommendedRating);
  else if (ctx.isChoiceMode) ctx.onGiveUp();
  else ctx.onReveal();
}

function useStudyKeyboardShortcuts(
  params: CardKeyContext & {
    hasCurrent: boolean;
    onExit: () => void;
  },
) {
  const {
    hasCurrent,
    showAnswer,
    isChoiceMode,
    choiceCount,
    recommendedRating,
    onSelectChoice,
    onGiveUp,
    onReveal,
    onRate,
    onExit,
  } = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isIgnoredKeyEvent(e)) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
        return;
      }
      if (!hasCurrent) return;

      const action = resolveCardKeyAction(e.key, {
        showAnswer,
        isChoiceMode,
        choiceCount,
        recommendedRating,
        onSelectChoice,
        onGiveUp,
        onReveal,
        onRate,
      });
      if (!action) return;
      e.preventDefault();
      action();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    choiceCount,
    hasCurrent,
    isChoiceMode,
    onExit,
    onGiveUp,
    onRate,
    onReveal,
    onSelectChoice,
    recommendedRating,
    showAnswer,
  ]);
}

function deriveAnswerState({
  hasCurrent,
  studyMode,
  shuffled,
  selectedChoice,
  revealed,
  gaveUp,
}: {
  hasCurrent: boolean;
  studyMode: StudyMode;
  shuffled: ReturnType<typeof shuffleChoices> | null;
  selectedChoice: number | null;
  revealed: boolean;
  gaveUp: boolean;
}): {
  isChoiceMode: boolean;
  isChoiceCorrect: boolean;
  showAnswer: boolean;
  recommendedRating: 1 | 3;
} {
  const isChoiceCorrect =
    selectedChoice !== null &&
    shuffled !== null &&
    selectedChoice === shuffled.correctShuffledIndex;
  return {
    isChoiceMode: hasCurrent && studyMode === 'choice' && shuffled !== null,
    isChoiceCorrect,
    showAnswer: revealed || selectedChoice !== null || gaveUp,
    recommendedRating:
      gaveUp || (selectedChoice !== null && !isChoiceCorrect) ? 1 : 3,
  };
}

type SessionStats = { total: number; correct: number; totalElapsedMs: number };

function ProgressSegments({
  activeList,
  outcomes,
  index,
}: {
  activeList: QueueItem[];
  outcomes: CardOutcome[];
  index: number;
}) {
  return (
    /* Segmented Circuit Node Progress Bar */
    <div className="mt-2 flex items-center gap-1">
      {activeList.map((item, i) => {
        const outcome = outcomes[i];
        const isCurrent = i === index;
        let colorClass = 'bg-slate-200';
        if (outcome === 'correct') colorClass = 'bg-emerald-600';
        else if (outcome === 'wrong') colorClass = 'bg-rose-600';
        else if (outcome === 'gaveup') colorClass = 'bg-amber-600';
        else if (isCurrent) {
          colorClass = 'bg-amber-700 ring-2 ring-amber-700/35';
        }
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: 再出題で同じカードが並ぶため位置で区別する。リストは末尾に足すだけで並びは変わらない
            key={`${item.card.id}-${i}`}
            className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${colorClass}`}
          />
        );
      })}
    </div>
  );
}

function ProgressHeader({
  deckTitle,
  activeList,
  outcomes,
  index,
  onExit,
}: {
  deckTitle: string;
  activeList: QueueItem[];
  outcomes: CardOutcome[];
  index: number;
  onExit: () => void;
}) {
  return (
    /* Top Circuit Progress Telemetry Bar */
    <header className="instrument-panel flex items-center gap-3.5 rounded-2xl px-3.5 py-3 sm:px-4">
      <button
        type="button"
        onClick={onExit}
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-500 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 transition hover:border-amber-700 hover:bg-amber-50 active:scale-95"
      >
        <ArrowLeft className="size-3.5" />
        <span>終了</span>
        <KbdKey className="ml-0.5 hidden lg:inline-flex">Esc</KbdKey>
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate font-bold text-slate-900">{deckTitle}</span>
          <span className="font-mono-tech shrink-0 font-bold text-amber-800">
            {String(index + 1).padStart(2, '0')}
            <span className="text-slate-600">
              {' '}
              / {String(activeList.length).padStart(2, '0')}
            </span>
          </span>
        </div>

        <ProgressSegments
          activeList={activeList}
          outcomes={outcomes}
          index={index}
        />
      </div>
    </header>
  );
}

function QuestionPanel({ item }: { item: QueueItem }) {
  return (
    <SpotlightPanel className="p-5 lg:p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`font-mono-tech inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-[10px] font-bold tracking-[0.12em] uppercase ${
              item.queueType === 'due'
                ? 'border-amber-700/45 bg-amber-100 text-amber-900'
                : 'border-sky-700/45 bg-sky-100 text-sky-900'
            }`}
          >
            <StatusLed tone={item.queueType === 'due' ? 'amber' : 'cyan'} />
            {item.queueType === 'due' ? 'FSRS 復習' : '新規カード'}
          </span>
          <span className="font-mono-tech rounded-md border border-slate-400 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-800">
            P-{item.card.priority}
          </span>
        </div>
        <span className="font-mono-tech text-[11px] font-medium text-slate-600">
          {item.card.id}
        </span>
      </div>

      <h2 className="mt-4 text-base leading-relaxed font-extrabold tracking-tight text-slate-900 lg:text-xl">
        {item.card.question}
      </h2>

      {item.card.svg && (
        <div className="mt-5">
          <BlueprintStage code={item.card.id}>
            <div
              className="text-slate-900 [&>svg]:h-24 [&>svg]:w-auto lg:[&>svg]:h-32"
              // biome-ignore lint/security/noDangerouslySetInnerHtml: svg はビルド時に同梱する data/cards の JSON からだけ来る
              dangerouslySetInnerHTML={{ __html: item.card.svg }}
            />
          </BlueprintStage>
        </div>
      )}
    </SpotlightPanel>
  );
}

function QuestionColumn({
  item,
  isChoiceMode,
  shuffled,
  selectedChoice,
  showAnswer,
  onSelectChoice,
  onGiveUp,
  onReveal,
}: {
  item: QueueItem;
  isChoiceMode: boolean;
  shuffled: ReturnType<typeof shuffleChoices> | null;
  selectedChoice: number | null;
  showAnswer: boolean;
  onSelectChoice: (idx: number) => void;
  onGiveUp: () => void;
  onReveal: () => void;
}) {
  return (
    <div className="animate-card-enter space-y-4 lg:col-span-7">
      <QuestionPanel item={item} />

      {isChoiceMode && shuffled && (
        <ChoiceList
          choices={shuffled.shuffled}
          correctIndex={shuffled.correctShuffledIndex}
          selectedChoice={selectedChoice}
          showAnswer={showAnswer}
          onSelect={onSelectChoice}
          onGiveUp={onGiveUp}
        />
      )}

      {!isChoiceMode && !showAnswer && (
        <button
          type="button"
          onClick={onReveal}
          className="btn-volt flex w-full items-center justify-center gap-2.5 rounded-2xl py-4 text-base font-black"
        >
          <Eye className="size-5" />
          <span>答えと解説を見る</span>
          <span className="ml-1 hidden rounded-md bg-slate-900/12 px-2 py-0.5 font-mono text-xs font-bold text-slate-950 lg:inline">
            Space
          </span>
        </button>
      )}
    </div>
  );
}

function AnswerSidePanel({
  card,
  showAnswer,
  isChoiceMode,
  isChoiceCorrect,
  gaveUp,
  intervals,
  recommendedRating,
  sessionStats,
  onRate,
}: {
  card: CardItem;
  showAnswer: boolean;
  isChoiceMode: boolean;
  isChoiceCorrect: boolean;
  gaveUp: boolean;
  intervals: Record<1 | 2 | 3 | 4, string> | null;
  recommendedRating: 1 | 3;
  sessionStats: SessionStats;
  onRate: (rating: 1 | 2 | 3 | 4) => void;
}) {
  return (
    /* Right Side Panel on Desktop / Below on Mobile */
    <div className="space-y-4 lg:col-span-5">
      {showAnswer ? (
        <>
          <AnswerFeedbackCard
            card={card}
            isChoiceMode={isChoiceMode}
            isChoiceCorrect={isChoiceCorrect}
            gaveUp={gaveUp}
          />
          {intervals && (
            <RatingBar
              intervals={intervals}
              recommendedRating={recommendedRating}
              onRate={onRate}
            />
          )}
        </>
      ) : (
        <DesktopShortcutPanel
          sessionStats={sessionStats}
          isChoiceMode={isChoiceMode}
        />
      )}
    </div>
  );
}

/** セッション内の出題位置・各カードの結果・成績と、「もう一度」の再出題を扱う */
function useSessionProgress(queue: QueueItem[]) {
  const [index, setIndex] = useState(0);
  const [outcomes, setOutcomes] = useState<CardOutcome[]>([]);
  const [sessionStats, setSessionStats] = useState<SessionStats>({
    total: 0,
    correct: 0,
    totalElapsedMs: 0,
  });
  const [requeueItems, setRequeueItems] = useState<QueueItem[]>([]);

  const activeList = useMemo(
    () => [...queue, ...requeueItems],
    [queue, requeueItems],
  );

  const recordResult = useCallback(
    (
      item: QueueItem,
      rating: 1 | 2 | 3 | 4,
      gaveUp: boolean,
      elapsedMs: number,
    ) => {
      const isCorrect = rating >= 3 && !gaveUp;
      setSessionStats((prev) => ({
        total: prev.total + 1,
        correct: prev.correct + (isCorrect ? 1 : 0),
        totalElapsedMs: prev.totalElapsedMs + elapsedMs,
      }));

      setOutcomes((prev) => [
        ...prev,
        gaveUp ? 'gaveup' : isCorrect ? 'correct' : 'wrong',
      ]);

      if (rating === 1) {
        setRequeueItems((prev) =>
          prev.some((x) => x.card.id === item.card.id)
            ? prev
            : [...prev, { card: item.card, queueType: 'due' }],
        );
      }
      setIndex((i) => i + 1);
    },
    [],
  );

  return {
    index,
    current: activeList[index],
    activeList,
    outcomes,
    sessionStats,
    recordResult,
  };
}

/** 出題中カードの選択肢の並べ替えと、評価ごとの次回間隔の見込み */
function useCardPresentation(
  index: number,
  current: QueueItem | undefined,
  fsrsState: FsrsStateFile,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: 選択肢は出題ごとに1回だけ並べ替える。current は描画のたびに作り直されうるため、出題位置とカード ID だけで再計算する
  const shuffled = useMemo(() => {
    if (!current?.card.choices || current.card.answerIndex === undefined)
      return null;
    return shuffleChoices(current.card.choices, current.card.answerIndex);
  }, [index, current?.card.id]);

  const intervals = useMemo(() => {
    if (!current) return null;
    return previewRatings(fsrsState.cards[current.card.id]);
  }, [current, fsrsState.cards]);

  return { shuffled, intervals };
}

/** カードを表示してからの経過時間を測る */
function useCardTimer() {
  const shownAtRef = useRef<number | null>(null);

  useEffect(() => {
    shownAtRef.current = Date.now();
  }, []);

  const ensureStarted = useCallback(() => {
    if (shownAtRef.current === null) shownAtRef.current = Date.now();
  }, []);

  /** 経過ミリ秒を返し、次のカードの計測を今から始める */
  const lap = useCallback(() => {
    const nowMs = Date.now();
    const elapsedMs = shownAtRef.current
      ? Math.max(0, nowMs - shownAtRef.current)
      : 0;
    shownAtRef.current = nowMs;
    return elapsedMs;
  }, []);

  return { ensureStarted, lap };
}

/** 出題中カードへの回答（選択・ギブアップ・答えを見る）と、表示からの経過時間を扱う */
function useCardAnswer({
  hasCurrent,
  studyMode,
  shuffled,
}: {
  hasCurrent: boolean;
  studyMode: StudyMode;
  shuffled: ReturnType<typeof shuffleChoices> | null;
}) {
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const { ensureStarted, lap } = useCardTimer();

  const answerState = deriveAnswerState({
    hasCurrent,
    studyMode,
    shuffled,
    selectedChoice,
    revealed,
    gaveUp,
  });
  const { showAnswer } = answerState;

  const handleSelectChoice = useCallback(
    (choiceIdx: number) => {
      if (showAnswer) return;
      ensureStarted();
      setSelectedChoice(choiceIdx);
      setRevealed(true);
    },
    [showAnswer, ensureStarted],
  );

  const handleGiveUp = useCallback(() => {
    if (showAnswer) return;
    ensureStarted();
    setGaveUp(true);
    setRevealed(true);
  }, [showAnswer, ensureStarted]);

  const handleReveal = useCallback(() => {
    ensureStarted();
    setRevealed(true);
  }, [ensureStarted]);

  /** 回答状態を次のカード向けに戻し、このカードの表示からの経過ミリ秒を返す */
  const finishCard = useCallback(() => {
    setSelectedChoice(null);
    setGaveUp(false);
    setRevealed(false);
    return lap();
  }, [lap]);

  return {
    ...answerState,
    selectedChoice,
    gaveUp,
    handleSelectChoice,
    handleGiveUp,
    handleReveal,
    finishCard,
  };
}

/** 出題の進行・回答・評価とキー操作をまとめた、学習画面の状態 */
function useStudyFlow({
  queue,
  fsrsState,
  studyMode,
  onRate,
  onExit,
}: Pick<
  StudyViewProps,
  'queue' | 'fsrsState' | 'studyMode' | 'onRate' | 'onExit'
>) {
  const progress = useSessionProgress(queue);
  const { index, current, recordResult } = progress;
  const { shuffled, intervals } = useCardPresentation(
    index,
    current,
    fsrsState,
  );
  const answer = useCardAnswer({
    hasCurrent: Boolean(current),
    studyMode,
    shuffled,
  });
  const { gaveUp, finishCard } = answer;

  const handleRate = useCallback(
    (rating: 1 | 2 | 3 | 4) => {
      if (!current) return;
      const elapsedMs = finishCard();
      onRate(current.card.id, current.card.deckId, rating, elapsedMs, gaveUp);
      recordResult(current, rating, gaveUp, elapsedMs);
    },
    [current, gaveUp, onRate, finishCard, recordResult],
  );

  useStudyKeyboardShortcuts({
    hasCurrent: Boolean(current),
    showAnswer: answer.showAnswer,
    isChoiceMode: answer.isChoiceMode,
    choiceCount: shuffled?.shuffled.length ?? 0,
    recommendedRating: answer.recommendedRating,
    onSelectChoice: answer.handleSelectChoice,
    onGiveUp: answer.handleGiveUp,
    onReveal: answer.handleReveal,
    onRate: handleRate,
    onExit,
  });

  return { ...progress, shuffled, intervals, answer, handleRate };
}

export function StudyView({
  queue,
  fsrsState,
  studyMode,
  syncStatus,
  hasToken,
  onRate,
  onExit,
  onSyncNow,
}: StudyViewProps) {
  const flow = useStudyFlow({ queue, fsrsState, studyMode, onRate, onExit });
  const { index, current, sessionStats, answer } = flow;

  if (!current) {
    return (
      <SessionComplete
        total={sessionStats.total}
        correct={sessionStats.correct}
        totalElapsedMs={sessionStats.totalElapsedMs}
        hasToken={hasToken}
        syncStatus={syncStatus}
        onSyncNow={onSyncNow}
        onExit={onExit}
      />
    );
  }

  return (
    <div className="flex min-h-[85vh] flex-col pb-10">
      <ProgressHeader
        deckTitle={current.card.deckTitle}
        activeList={flow.activeList}
        outcomes={flow.outcomes}
        index={index}
        onExit={onExit}
      />

      {/* Main Responsive Focus Studio: 1-col mobile, 12-col desktop CBT layout */}
      <div className="mt-5 grid flex-1 grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
        <QuestionColumn
          key={`${current.card.id}-${index}`}
          item={current}
          isChoiceMode={answer.isChoiceMode}
          shuffled={flow.shuffled}
          selectedChoice={answer.selectedChoice}
          showAnswer={answer.showAnswer}
          onSelectChoice={answer.handleSelectChoice}
          onGiveUp={answer.handleGiveUp}
          onReveal={answer.handleReveal}
        />

        <AnswerSidePanel
          card={current.card}
          showAnswer={answer.showAnswer}
          isChoiceMode={answer.isChoiceMode}
          isChoiceCorrect={answer.isChoiceCorrect}
          gaveUp={answer.gaveUp}
          intervals={flow.intervals}
          recommendedRating={answer.recommendedRating}
          sessionStats={sessionStats}
          onRate={flow.handleRate}
        />
      </div>
    </div>
  );
}
