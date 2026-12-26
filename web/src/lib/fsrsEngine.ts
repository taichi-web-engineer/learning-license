import { fsrs, type Grade, Rating, State } from 'ts-fsrs';
import type {
  CardItem,
  FsrsStateFile,
  StoredFsrsCard,
  StudyLogEntry,
} from '../types';
import { reviveCard, serializeCard } from './fsrsCard';

const scheduler = fsrs();

const RATING_MAP: Record<1 | 2 | 3 | 4, Grade> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
};

export function createEmptyState(): FsrsStateFile {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    cards: {},
  };
}

export function applyRating(
  state: FsrsStateFile,
  cardId: string,
  rating: 1 | 2 | 3 | 4,
  now = new Date(),
): { nextState: FsrsStateFile; updatedCard: StoredFsrsCard } {
  const card = reviveCard(state.cards[cardId], now);
  const outcome = scheduler.repeat(card, now)[RATING_MAP[rating]];
  const updatedCard = serializeCard(outcome.card);
  return {
    updatedCard,
    nextState: {
      ...state,
      updatedAt: now.toISOString(),
      cards: {
        ...state.cards,
        [cardId]: updatedCard,
      },
    },
  };
}

export function isCardMastered(stored: StoredFsrsCard | undefined): boolean {
  return Boolean(
    stored && stored.state === State.Review && stored.stability >= 7,
  );
}

export function isCardDue(
  stored: StoredFsrsCard | undefined,
  now = new Date(),
): boolean {
  if (!stored) return false;
  return new Date(stored.due).getTime() <= now.getTime();
}

/** `now` より後に来る最も早い復習期限（ミリ秒）。無ければ null */
export function getNextDueMs(state: FsrsStateFile, now: Date): number | null {
  const nowMs = now.getTime();
  let next: number | null = null;
  for (const stored of Object.values(state.cards)) {
    const dueMs = new Date(stored.due).getTime();
    if (dueMs > nowMs && (next === null || dueMs < next)) next = dueMs;
  }
  return next;
}

const PRIORITY_RANK: Record<string, number> = { S: 0, A: 1, B: 2, C: 3 };

export interface QueueItem {
  card: CardItem;
  /** early は期限前の学習済みカード。デッキを指定したときだけキューに入る */
  queueType: 'due' | 'new' | 'early';
}

export const QUEUE_TYPE_LABELS: Record<QueueItem['queueType'], string> = {
  due: '要復習',
  new: '未学習',
  early: '先取り復習',
};

interface ReviewedItem {
  card: CardItem;
  lapses: number;
  dueMs: number;
}

/** 間違えた回数の多い順、次に期限の近い（古い）順 */
function byLapsesThenDue(a: ReviewedItem, b: ReviewedItem): number {
  return b.lapses - a.lapses || a.dueMs - b.dueMs;
}

/**
 * 1回の学習で出すカード。期限の来た復習を先に並べ、残りを未学習カードで埋める。
 * 未学習カードだけの上限は置かない（復習が溜まれば、その分だけ未学習カードが押し出される）。
 * デッキを指定したときは、そのデッキをやりたいという学習者の意思を優先し、さらに期限前のカードで埋める。
 * デッキ指定なし（ホームの開始ボタン）は期限前のカードを入れず、「今日の分は終わった」という区切りを残す
 */
export function buildStudyQueue(
  cards: CardItem[],
  state: FsrsStateFile,
  options: {
    deckId?: string | null;
    maxTotal?: number;
    now?: Date;
  } = {},
): QueueItem[] {
  const now = options.now ?? new Date();
  const maxTotal = options.maxTotal ?? 25;
  const targetCards = options.deckId
    ? cards.filter((c) => c.deckId === options.deckId)
    : cards;

  const dueItems: ReviewedItem[] = [];
  const earlyItems: ReviewedItem[] = [];
  const newItems: Array<{ card: CardItem; rank: number }> = [];

  for (const card of targetCards) {
    const st = state.cards[card.id];
    if (!st) {
      newItems.push({ card, rank: PRIORITY_RANK[card.priority] ?? 9 });
      continue;
    }
    const item = {
      card,
      lapses: st.lapses ?? 0,
      dueMs: new Date(st.due).getTime(),
    };
    if (item.dueMs <= now.getTime()) {
      dueItems.push(item);
    } else if (options.deckId) {
      earlyItems.push(item);
    }
  }

  dueItems.sort(byLapsesThenDue);
  earlyItems.sort(byLapsesThenDue);
  // New cards: priority S -> A -> B -> C
  newItems.sort((a, b) => a.rank - b.rank);

  const queue: QueueItem[] = [
    ...dueItems.map((x) => ({ card: x.card, queueType: 'due' as const })),
    ...newItems.map((x) => ({ card: x.card, queueType: 'new' as const })),
    ...earlyItems.map((x) => ({ card: x.card, queueType: 'early' as const })),
  ];

  return queue.slice(0, maxTotal);
}

function pickNewerCard(a: StoredFsrsCard, b: StoredFsrsCard): StoredFsrsCard {
  const aTime = a.last_review ? new Date(a.last_review).getTime() : 0;
  const bTime = b.last_review ? new Date(b.last_review).getTime() : 0;
  if (aTime !== bTime) return aTime > bTime ? a : b;
  return a.reps >= b.reps ? a : b;
}

/**
 * Conflict-free merge between local and remote FSRS state files.
 * For each cardId, keeps the record with the newer `last_review` timestamp (tie-break by reps).
 */
export function mergeFsrsStates(
  local: FsrsStateFile,
  remote: FsrsStateFile,
): FsrsStateFile {
  const mergedCards: Record<string, StoredFsrsCard> = {};
  const allIds = new Set([
    ...Object.keys(local.cards ?? {}),
    ...Object.keys(remote.cards ?? {}),
  ]);

  for (const id of allIds) {
    const a = local.cards?.[id];
    const b = remote.cards?.[id];
    if (!a) {
      mergedCards[id] = b;
      continue;
    }
    if (!b) {
      mergedCards[id] = a;
      continue;
    }
    mergedCards[id] = pickNewerCard(a, b);
  }

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    cards: mergedCards,
  };
}

export function mergeStudyLogs(
  local: StudyLogEntry[],
  remote: StudyLogEntry[],
): StudyLogEntry[] {
  const map = new Map<string, StudyLogEntry>();
  for (const entry of [...remote, ...local]) {
    if (entry?.id) map.set(entry.id, entry);
  }
  return Array.from(map.values()).sort((a, b) => a.ts.localeCompare(b.ts));
}

export function shuffleChoices(
  choices: string[],
  answerIndex: number,
): { shuffled: string[]; correctShuffledIndex: number } {
  const indexed = choices.map((text, idx) => ({
    text,
    isCorrect: idx === answerIndex,
  }));
  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }
  return {
    shuffled: indexed.map((x) => x.text),
    correctShuffledIndex: indexed.findIndex((x) => x.isCorrect),
  };
}
