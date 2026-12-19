import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Eye,
  HelpCircle,
  Keyboard,
  Lightbulb,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { previewRatings, shuffleChoices, type QueueItem } from '../lib/fsrsEngine';
import { AnswerAnimationBlock, AnswerPhotoBlock } from './AnswerMediaPanel';
import type { CardItem, FsrsStateFile, StudyMode, SyncStatus } from '../types';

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
    gaveUp?: boolean
  ) => void;
  onExit: () => void;
  onSyncNow: () => void;
}

const RATING_META: Array<{
  rating: 1 | 2 | 3 | 4;
  label: string;
  baseClass: string;
}> = [
  { rating: 1, label: 'もう一度', baseClass: 'bg-sol-red/12 text-sol-red-ink ring-sol-red/40' },
  { rating: 2, label: '難しい', baseClass: 'bg-sol-yellow/15 text-sol-yellow-ink ring-sol-yellow/45' },
  { rating: 3, label: '普通', baseClass: 'bg-sol-green/15 text-sol-green-ink ring-sol-green/45' },
  { rating: 4, label: '簡単', baseClass: 'bg-sol-blue/12 text-sol-blue-ink ring-sol-blue/40' },
];

function SessionComplete({
  total,
  correct,
  hasToken,
  syncStatus,
  onSyncNow,
  onExit,
}: {
  total: number;
  correct: number;
  hasToken: boolean;
  syncStatus: SyncStatus;
  onSyncNow: () => void;
  onExit: () => void;
}) {
  const pct = total > 0 ? Math.round((correct / total) * 100) : 100;

  return (
    <div className="flex min-h-[75vh] flex-col items-center justify-center space-y-6 text-center">
      <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/35">
        <Sparkles className="h-10 w-10" />
      </div>
      <div>
        <h2 className="text-2xl font-extrabold text-sol-base02">セッション完了！</h2>
        <p className="mt-2 text-sm text-sol-base00">
          {total}問演習・正答率 <span className="font-bold text-sol-orange">{pct}%</span>
        </p>
      </div>

      <div className="w-full max-w-xs space-y-2.5">
        {hasToken && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncStatus.state === 'syncing'}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-sol-green py-3.5 text-sm font-bold text-sol-base3 transition hover:brightness-95 active:scale-[0.98] disabled:opacity-60"
          >
            <Cloud className="h-4 w-4" />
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
          className="w-full rounded-2xl bg-sol-base2 py-3.5 text-sm font-bold text-sol-base02 ring-1 ring-sol-border hover:bg-sol-base2-hover active:scale-[0.98]"
        >
          ホームに戻る
        </button>
      </div>
    </div>
  );
}

function getChoiceStyle(
  idx: number,
  correctIdx: number,
  selectedIdx: number | null,
  showAnswer: boolean
): string {
  if (!showAnswer) {
    return 'bg-sol-base2 text-sol-base02 ring-sol-border hover:bg-sol-base2-hover hover:ring-sol-yellow/60';
  }
  if (idx === correctIdx) return 'bg-sol-green/18 text-sol-base02 ring-sol-green';
  if (idx === selectedIdx) return 'bg-sol-red/14 text-sol-red-ink ring-sol-red';
  return 'bg-sol-base2/50 text-sol-base0 ring-sol-border/60';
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
            className={`flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left text-sm font-medium ring-1 transition active:scale-[0.99] lg:py-4 lg:text-base ${getChoiceStyle(
              idx,
              correctIndex,
              selectedChoice,
              showAnswer
            )}`}
          >
            <span className="flex items-start gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-sol-base3 font-mono text-xs font-bold text-sol-base01 ring-1 ring-sol-border">
                {idx + 1}
              </span>
              <span className="leading-snug">{choiceText}</span>
            </span>
            {showAnswer && isCorrectChoice && (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-sol-green-ink" />
            )}
            {showAnswer && isPicked && !isCorrectChoice && (
              <XCircle className="h-5 w-5 shrink-0 text-sol-red-ink" />
            )}
          </button>
        );
      })}

      {!showAnswer && (
        <button
          type="button"
          onClick={onGiveUp}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-sol-border bg-sol-base2/55 px-4 py-3 text-sm font-semibold text-sol-base01 transition hover:border-sol-yellow hover:bg-sol-base2 hover:text-sol-base02 active:scale-[0.99]"
        >
          <HelpCircle className="h-4 w-4 text-sol-yellow-ink" />
          わからない（カンで答えずに解説を見る）
          <kbd className="ml-1 hidden rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-[11px] text-sol-base00 ring-1 ring-sol-border lg:inline">
            Space / 0
          </kbd>
        </button>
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
    <section className="space-y-3 rounded-3xl bg-sol-base2 p-5 ring-1 ring-sol-border lg:p-6">
      <div className="flex items-center gap-2">
        {isChoiceMode ? (
          gaveUp ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-sol-yellow-ink">
              <HelpCircle className="h-4 w-4" /> わからない → 正解と解説を確認（後半で再出題）
            </span>
          ) : isChoiceCorrect ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-sol-green-ink">
              <CheckCircle2 className="h-4 w-4" /> 正解！
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-sol-red-ink">
              <RotateCcw className="h-4 w-4" /> 不正解（セッション後半で再出題します）
            </span>
          )
        ) : (
          <span className="text-xs font-bold uppercase tracking-wider text-sol-yellow-ink">
            正解
          </span>
        )}
      </div>

      {(!isChoiceMode || gaveUp) && (
        <p className="text-base font-bold text-sol-green-ink">{card.answer}</p>
      )}

      {/* 1. 図解（アニメーション） */}
      {card.answerMedia && (
        <AnswerAnimationBlock media={card.answerMedia} cardId={card.id} />
      )}

      {/* 2. 説明・ポイント・アナロジー */}
      <p className="text-sm leading-relaxed text-sol-base02 lg:text-[15px]">{card.explanation}</p>

      {card.answerMedia?.callouts && card.answerMedia.callouts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {card.answerMedia.callouts.map((callout) => (
            <span
              key={callout}
              className="rounded-lg bg-sol-blue/12 px-2 py-0.5 text-[11px] font-bold text-sol-blue-ink ring-1 ring-sol-blue/30"
            >
              ✓ {callout}
            </span>
          ))}
        </div>
      )}

      {card.analogy && (
        <div className="flex items-start gap-2 rounded-2xl bg-sol-yellow/12 p-3.5 text-xs leading-relaxed text-sol-base02 ring-1 ring-sol-yellow/30 lg:text-sm">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-sol-yellow-ink" />
          <span>{card.analogy}</span>
        </div>
      )}

      {/* 3. 実物イメージ */}
      {card.answerMedia && (
        <AnswerPhotoBlock media={card.answerMedia} cardId={card.id} title={card.answer} />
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
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-2 lg:gap-3">
        {RATING_META.map((item) => {
          const isRecommended = item.rating === recommendedRating;
          return (
            <button
              key={item.rating}
              type="button"
              onClick={() => onRate(item.rating)}
              className={`relative flex flex-col items-center justify-center rounded-2xl px-1.5 py-3 ring-1 transition hover:brightness-95 active:scale-95 lg:py-3.5 ${item.baseClass} ${
                isRecommended ? 'scale-[1.02] font-extrabold ring-2' : 'opacity-90'
              }`}
            >
              <kbd className="hidden rounded bg-sol-base3/90 px-1.5 py-0.5 font-mono text-[10px] text-sol-base01 ring-1 ring-sol-border lg:absolute lg:top-1.5 lg:left-2 lg:inline-block">
                {item.rating}
              </kbd>
              <span className="text-xs font-bold lg:text-sm">{item.label}</span>
              <span className="mt-0.5 text-[10px] opacity-85 lg:text-xs">
                {intervals[item.rating]}
              </span>
            </button>
          );
        })}
      </div>
      <p className="hidden text-center text-[11px] text-sol-base00 lg:block">
        キー操作：
        <kbd className="rounded bg-sol-base2 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
          1
        </kbd>
        〜
        <kbd className="rounded bg-sol-base2 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
          4
        </kbd>{' '}
        で評価 ／{' '}
        <kbd className="rounded bg-sol-base2 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
          Space
        </kbd>{' '}
        または{' '}
        <kbd className="rounded bg-sol-base2 px-1.5 py-0.5 text-sol-base02 ring-1 ring-sol-border">
          Enter
        </kbd>{' '}
        で推奨（
        {recommendedRating === 3 ? '普通' : 'もう一度'}）を確定
      </p>
    </div>
  );
}

function DesktopShortcutPanel({
  sessionStats,
  isChoiceMode,
}: {
  sessionStats: { total: number; correct: number };
  isChoiceMode: boolean;
}) {
  const accuracy =
    sessionStats.total > 0
      ? Math.round((sessionStats.correct / sessionStats.total) * 100)
      : null;

  return (
    <aside className="hidden rounded-3xl bg-sol-base2/80 p-5 ring-1 ring-sol-border lg:block">
      <div className="flex items-center gap-2 text-sm font-bold text-sol-base02">
        <Keyboard className="h-4 w-4 text-sol-yellow" />
        PC CBTモード ショートカット
      </div>
      <ul className="mt-3 space-y-2 text-xs text-sol-base00">
        {isChoiceMode ? (
          <>
            <li>
              <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
                1
              </kbd>{' '}
              〜{' '}
              <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
                4
              </kbd>
              ：選択肢を即答
            </li>
            <li>
              <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
                Space
              </kbd>{' '}
              /{' '}
              <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
                0
              </kbd>
              ：わからない（答えを見る）
            </li>
          </>
        ) : (
          <li>
            <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
              Space
            </kbd>{' '}
            /{' '}
            <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
              Enter
            </kbd>
            ：答えを表示
          </li>
        )}
        <li>
          <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
            1
          </kbd>
          〜
          <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
            4
          </kbd>
          ：解答後にFSRS評価
        </li>
        <li>
          <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
            Space
          </kbd>
          ：解答後に推奨評価で次へ
        </li>
        <li>
          <kbd className="rounded bg-sol-base3 px-1.5 py-0.5 font-mono text-sol-base02 ring-1 ring-sol-border">
            Esc
          </kbd>
          ：セッション終了＆同期
        </li>
      </ul>
      <div className="mt-5 border-t border-sol-border pt-4 text-xs text-sol-base00">
        このセッション：{sessionStats.total} 問完了
        {accuracy !== null && (
          <span className="ml-2 font-bold text-sol-orange">正答率 {accuracy}%</span>
        )}
      </div>
    </aside>
  );
}

function useStudyKeyboardShortcuts(params: {
  hasCurrent: boolean;
  showAnswer: boolean;
  isChoiceMode: boolean;
  choiceCount: number;
  recommendedRating: 1 | 3;
  onSelectChoice: (idx: number) => void;
  onGiveUp: () => void;
  onReveal: () => void;
  onRate: (rating: 1 | 2 | 3 | 4) => void;
  onExit: () => void;
}) {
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
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
        return;
      }
      if (!hasCurrent) return;

      if (!showAnswer && isChoiceMode && e.key === '0') {
        e.preventDefault();
        onGiveUp();
        return;
      }

      const numKey = Number(e.key);
      if (numKey >= 1 && numKey <= 4) {
        e.preventDefault();
        if (!showAnswer) {
          if (isChoiceMode && numKey - 1 < choiceCount) onSelectChoice(numKey - 1);
        } else {
          onRate(numKey as 1 | 2 | 3 | 4);
        }
        return;
      }

      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!showAnswer) {
          if (isChoiceMode) {
            onGiveUp();
          } else {
            onReveal();
          }
        } else {
          onRate(recommendedRating);
        }
      }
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
  const [index, setIndex] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [sessionStats, setSessionStats] = useState({ total: 0, correct: 0 });
  const [requeueItems, setRequeueItems] = useState<QueueItem[]>([]);
  const cardShownAtRef = useRef<number | null>(null);

  const activeList = useMemo(() => [...queue, ...requeueItems], [queue, requeueItems]);
  const current = activeList[index];

  const shuffled = useMemo(() => {
    if (!current?.card.choices || current.card.answerIndex === undefined) return null;
    return shuffleChoices(current.card.choices, current.card.answerIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, current?.card.id]);

  const intervals = useMemo(() => {
    if (!current) return null;
    return previewRatings(fsrsState.cards[current.card.id]);
  }, [current, fsrsState.cards]);

  const isChoiceMode = Boolean(current && studyMode === 'choice' && shuffled !== null);
  const isChoiceCorrect =
    selectedChoice !== null && shuffled !== null && selectedChoice === shuffled.correctShuffledIndex;
  const showAnswer = revealed || selectedChoice !== null || gaveUp;
  const recommendedRating: 1 | 3 =
    gaveUp || (selectedChoice !== null && !isChoiceCorrect) ? 1 : 3;

  const handleSelectChoice = useCallback(
    (choiceIdx: number) => {
      if (showAnswer) return;
      if (cardShownAtRef.current === null) cardShownAtRef.current = Date.now();
      setSelectedChoice(choiceIdx);
      setRevealed(true);
    },
    [showAnswer]
  );

  const handleGiveUp = useCallback(() => {
    if (showAnswer) return;
    if (cardShownAtRef.current === null) cardShownAtRef.current = Date.now();
    setGaveUp(true);
    setRevealed(true);
  }, [showAnswer]);

  const handleReveal = useCallback(() => {
    if (cardShownAtRef.current === null) cardShownAtRef.current = Date.now();
    setRevealed(true);
  }, []);

  const handleRate = useCallback(
    (rating: 1 | 2 | 3 | 4) => {
      if (!current) return;
      const nowMs = Date.now();
      const elapsedMs = cardShownAtRef.current ? Math.max(0, nowMs - cardShownAtRef.current) : 0;
      onRate(current.card.id, current.card.deckId, rating, elapsedMs, gaveUp);

      setSessionStats((prev) => ({
        total: prev.total + 1,
        correct: prev.correct + (rating >= 3 && !gaveUp ? 1 : 0),
      }));

      if (rating === 1) {
        setRequeueItems((prev) =>
          prev.some((item) => item.card.id === current.card.id)
            ? prev
            : [...prev, { card: current.card, queueType: 'due' }]
        );
      }

      setSelectedChoice(null);
      setGaveUp(false);
      setRevealed(false);
      cardShownAtRef.current = nowMs;
      setIndex((i) => i + 1);
    },
    [current, gaveUp, onRate]
  );

  useStudyKeyboardShortcuts({
    hasCurrent: Boolean(current),
    showAnswer,
    isChoiceMode,
    choiceCount: shuffled?.shuffled.length ?? 0,
    recommendedRating,
    onSelectChoice: handleSelectChoice,
    onGiveUp: handleGiveUp,
    onReveal: handleReveal,
    onRate: handleRate,
    onExit,
  });

  if (!current) {
    return (
      <SessionComplete
        total={sessionStats.total}
        correct={sessionStats.correct}
        hasToken={hasToken}
        syncStatus={syncStatus}
        onSyncNow={onSyncNow}
        onExit={onExit}
      />
    );
  }

  const progressPct = Math.round(((index + 1) / activeList.length) * 100);

  return (
    <div className="flex min-h-[82vh] flex-col pb-8">
      {/* Top progress header */}
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sol-base2 px-3 py-2 text-xs font-semibold text-sol-base02 ring-1 ring-sol-border hover:bg-sol-base2-hover"
        >
          <ArrowLeft className="h-4 w-4" />
          終了
          <kbd className="ml-1 hidden rounded bg-sol-base3 px-1 py-0.5 font-mono text-[10px] text-sol-base00 ring-1 ring-sol-border lg:inline">
            Esc
          </kbd>
        </button>
        <div className="flex-1">
          <div className="flex items-center justify-between text-xs text-sol-base00">
            <span className="truncate font-semibold text-sol-base02">{current.card.deckTitle}</span>
            <span className="font-mono">
              {index + 1} / {activeList.length}
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-sol-base2 ring-1 ring-sol-border/70">
            <div
              className="h-full rounded-full bg-sol-orange transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Main Responsive Content: 1-col mobile, 2-col desktop CBT layout */}
      <div className="mt-5 grid flex-1 grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
        <div className="space-y-4 lg:col-span-7">
          <article className="rounded-3xl bg-sol-base2 p-5 ring-1 ring-sol-border lg:p-6">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  current.queueType === 'due'
                    ? 'bg-sol-yellow/18 text-sol-yellow-ink'
                    : 'bg-sol-blue/12 text-sol-blue-ink'
                }`}
              >
                {current.queueType === 'due' ? 'FSRS復習' : '新規カード'}
              </span>
              <span className="font-mono text-[11px] text-sol-base0">{current.card.id}</span>
            </div>

            <h2 className="mt-3 text-base leading-relaxed font-bold text-sol-base02 lg:text-lg">
              {current.card.question}
            </h2>

            {current.card.svg && (
              <div
                className="mt-4 flex items-center justify-center rounded-2xl bg-sol-base3 p-5 text-sol-base02 ring-1 ring-sol-border [&>svg]:h-24 [&>svg]:w-auto lg:[&>svg]:h-32"
                dangerouslySetInnerHTML={{ __html: current.card.svg }}
              />
            )}
          </article>

          {isChoiceMode && shuffled && (
            <ChoiceList
              choices={shuffled.shuffled}
              correctIndex={shuffled.correctShuffledIndex}
              selectedChoice={selectedChoice}
              showAnswer={showAnswer}
              onSelect={handleSelectChoice}
              onGiveUp={handleGiveUp}
            />
          )}

          {!isChoiceMode && !showAnswer && (
            <button
              type="button"
              onClick={handleReveal}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-sol-orange py-4 text-base font-bold text-sol-base3 shadow-md shadow-sol-orange/15 transition hover:bg-sol-orange-hover active:scale-[0.98]"
            >
              <Eye className="h-5 w-5" />
              答えと解説を見る
              <kbd className="ml-1 hidden rounded bg-sol-base3/20 px-1.5 py-0.5 font-mono text-xs lg:inline">
                Space
              </kbd>
            </button>
          )}
        </div>

        {/* Right Side Panel on Desktop / Below on Mobile */}
        <div className="space-y-4 lg:col-span-5">
          {showAnswer ? (
            <>
              <AnswerFeedbackCard
                card={current.card}
                isChoiceMode={isChoiceMode}
                isChoiceCorrect={isChoiceCorrect}
                gaveUp={gaveUp}
              />
              {intervals && (
                <RatingBar
                  intervals={intervals}
                  recommendedRating={recommendedRating}
                  onRate={handleRate}
                />
              )}
            </>
          ) : (
            <DesktopShortcutPanel sessionStats={sessionStats} isChoiceMode={isChoiceMode} />
          )}
        </div>
      </div>
    </div>
  );
}
