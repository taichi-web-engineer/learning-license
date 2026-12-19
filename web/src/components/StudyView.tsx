import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Eye,
  Lightbulb,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { previewRatings, shuffleChoices, type QueueItem } from '../lib/fsrsEngine';
import type { FsrsStateFile, StudyMode, SyncStatus } from '../types';

interface StudyViewProps {
  queue: QueueItem[];
  fsrsState: FsrsStateFile;
  studyMode: StudyMode;
  syncStatus: SyncStatus;
  hasToken: boolean;
  onRate: (cardId: string, deckId: string, rating: 1 | 2 | 3 | 4, elapsedMs: number) => void;
  onExit: () => void;
  onSyncNow: () => void;
}

const RATING_META: Array<{
  rating: 1 | 2 | 3 | 4;
  label: string;
  baseClass: string;
}> = [
  { rating: 1, label: 'もう一度', baseClass: 'bg-rose-500/15 text-rose-300 ring-rose-500/40' },
  { rating: 2, label: '難しい', baseClass: 'bg-amber-500/15 text-amber-300 ring-amber-500/40' },
  { rating: 3, label: '普通', baseClass: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40' },
  { rating: 4, label: '簡単', baseClass: 'bg-sky-500/15 text-sky-300 ring-sky-500/40' },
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
      <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/30">
        <Sparkles className="h-10 w-10" />
      </div>
      <div>
        <h2 className="text-2xl font-extrabold text-white">セッション完了！</h2>
        <p className="mt-2 text-sm text-slate-400">
          {total}問演習・正答率 <span className="font-bold text-amber-300">{pct}%</span>
        </p>
      </div>

      <div className="w-full max-w-xs space-y-2.5">
        {hasToken && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncStatus.state === 'syncing'}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-400 py-3.5 text-sm font-bold text-slate-950 active:scale-[0.98] disabled:opacity-60"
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
          className="w-full rounded-2xl bg-slate-800 py-3.5 text-sm font-bold text-slate-100 active:scale-[0.98]"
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
  selectedIdx: number | null
): string {
  if (selectedIdx === null) {
    return 'bg-slate-900 text-slate-100 ring-slate-800 hover:ring-amber-400/40';
  }
  if (idx === correctIdx) return 'bg-emerald-500/20 text-emerald-200 ring-emerald-400';
  if (idx === selectedIdx) return 'bg-rose-500/20 text-rose-200 ring-rose-400';
  return 'bg-slate-900/50 text-slate-500 ring-slate-800/50';
}

function ChoiceList({
  choices,
  correctIndex,
  selectedChoice,
  onSelect,
}: {
  choices: string[];
  correctIndex: number;
  selectedChoice: number | null;
  onSelect: (idx: number) => void;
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
            disabled={selectedChoice !== null}
            onClick={() => onSelect(idx)}
            className={`flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left text-sm font-medium ring-1 transition active:scale-[0.99] ${getChoiceStyle(
              idx,
              correctIndex,
              selectedChoice
            )}`}
          >
            <span className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-950/60 text-xs font-bold text-slate-400">
                {idx + 1}
              </span>
              <span className="leading-snug">{choiceText}</span>
            </span>
            {selectedChoice !== null && isCorrectChoice && (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
            )}
            {selectedChoice !== null && isPicked && !isCorrectChoice && (
              <XCircle className="h-5 w-5 shrink-0 text-rose-400" />
            )}
          </button>
        );
      })}
    </div>
  );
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

  const isChoiceMode = studyMode === 'choice' && shuffled !== null;
  const isChoiceCorrect =
    selectedChoice !== null && shuffled !== null && selectedChoice === shuffled.correctShuffledIndex;
  const showAnswer = revealed || selectedChoice !== null;
  const recommendedRating: 1 | 3 = selectedChoice !== null && !isChoiceCorrect ? 1 : 3;

  const handleSelectChoice = (choiceIdx: number) => {
    if (selectedChoice !== null) return;
    if (cardShownAtRef.current === null) cardShownAtRef.current = Date.now();
    setSelectedChoice(choiceIdx);
    setRevealed(true);
  };

  const handleRate = (rating: 1 | 2 | 3 | 4) => {
    const nowMs = Date.now();
    const elapsedMs = cardShownAtRef.current ? Math.max(0, nowMs - cardShownAtRef.current) : 0;
    onRate(current.card.id, current.card.deckId, rating, elapsedMs);

    setSessionStats((prev) => ({
      total: prev.total + 1,
      correct: prev.correct + (rating >= 3 ? 1 : 0),
    }));

    if (rating === 1 && !requeueItems.some((item) => item.card.id === current.card.id)) {
      setRequeueItems((prev) => [...prev, { card: current.card, queueType: 'due' }]);
    }

    setSelectedChoice(null);
    setRevealed(false);
    cardShownAtRef.current = nowMs;
    setIndex((i) => i + 1);
  };

  const progressPct = Math.round(((index + 1) / activeList.length) * 100);

  return (
    <div className="flex min-h-[82vh] flex-col pb-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 ring-1 ring-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          終了
        </button>
        <div className="flex-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="truncate font-medium text-slate-300">{current.card.deckTitle}</span>
            <span>
              {index + 1} / {activeList.length}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-amber-400 transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mt-4 flex-1 space-y-4">
        <article className="rounded-3xl bg-slate-900 p-5 ring-1 ring-slate-800">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                current.queueType === 'due'
                  ? 'bg-amber-400/15 text-amber-300'
                  : 'bg-sky-400/15 text-sky-300'
              }`}
            >
              {current.queueType === 'due' ? 'FSRS復習' : '新規カード'}
            </span>
            <span className="text-[11px] font-mono text-slate-500">{current.card.id}</span>
          </div>

          <h2 className="mt-3 text-base leading-relaxed font-bold text-white">
            {current.card.question}
          </h2>

          {current.card.svg && (
            <div
              className="mt-4 flex items-center justify-center rounded-2xl bg-slate-950 p-4 text-amber-300 ring-1 ring-slate-800 [&>svg]:h-24 [&>svg]:w-auto"
              dangerouslySetInnerHTML={{ __html: current.card.svg }}
            />
          )}
        </article>

        {isChoiceMode && shuffled && (
          <ChoiceList
            choices={shuffled.shuffled}
            correctIndex={shuffled.correctShuffledIndex}
            selectedChoice={selectedChoice}
            onSelect={handleSelectChoice}
          />
        )}

        {!isChoiceMode && !showAnswer && (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-400 py-4 text-base font-bold text-slate-950 shadow-lg active:scale-[0.98]"
          >
            <Eye className="h-5 w-5" />
            答えと解説を見る
          </button>
        )}

        {showAnswer && (
          <section className="space-y-3 rounded-3xl bg-slate-900/95 p-5 ring-1 ring-slate-700">
            <div className="flex items-center gap-2">
              {isChoiceMode ? (
                isChoiceCorrect ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" /> 正解！
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-rose-400">
                    <RotateCcw className="h-4 w-4" /> 不正解（セッション後半で再出題します）
                  </span>
                )
              ) : (
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  正解
                </span>
              )}
            </div>

            {!isChoiceMode && (
              <p className="text-base font-bold text-emerald-300">{current.card.answer}</p>
            )}

            <p className="text-sm leading-relaxed text-slate-200">{current.card.explanation}</p>

            {current.card.analogy && (
              <div className="flex items-start gap-2 rounded-2xl bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200 ring-1 ring-amber-400/20">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>{current.card.analogy}</span>
              </div>
            )}
          </section>
        )}
      </div>

      {showAnswer && intervals && (
        <div className="mt-5 grid grid-cols-4 gap-2">
          {RATING_META.map((item) => {
            const isRecommended = item.rating === recommendedRating;
            return (
              <button
                key={item.rating}
                type="button"
                onClick={() => handleRate(item.rating)}
                className={`flex flex-col items-center justify-center rounded-2xl px-1.5 py-3 ring-1 transition active:scale-95 ${item.baseClass} ${
                  isRecommended ? 'scale-[1.02] font-extrabold ring-2' : 'opacity-90'
                }`}
              >
                <span className="text-xs font-bold">{item.label}</span>
                <span className="mt-0.5 text-[10px] opacity-80">{intervals[item.rating]}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
