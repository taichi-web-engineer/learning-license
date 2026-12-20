import {
  type Card,
  createEmptyCard,
  fsrs,
  type Grade,
  Rating,
  State,
} from 'ts-fsrs';
import type {
  CardItem,
  FsrsStateFile,
  StoredFsrsCard,
  StudyLogEntry,
} from '../types';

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

function reviveCard(
  stored: StoredFsrsCard | undefined,
  now = new Date(),
): Card {
  if (!stored) return createEmptyCard(now);
  return {
    ...stored,
    due: new Date(stored.due),
    last_review: stored.last_review ? new Date(stored.last_review) : undefined,
  };
}

function serializeCard(card: Card): StoredFsrsCard {
  return {
    due: card.due instanceof Date ? card.due.toISOString() : String(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps ?? 0,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review:
      card.last_review instanceof Date
        ? card.last_review.toISOString()
        : card.last_review
          ? String(card.last_review)
          : undefined,
  };
}

function formatIntervalJa(due: Date, now: Date): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}分`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}時間`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}日`;
  const months = (days / 30).toFixed(1).replace(/\.0$/, '');
  return `${months}ヶ月`;
}

export function previewRatings(
  stored: StoredFsrsCard | undefined,
  now = new Date(),
): Record<1 | 2 | 3 | 4, string> {
  const card = reviveCard(stored, now);
  const outcomes = scheduler.repeat(card, now);
  return {
    1: formatIntervalJa(outcomes[Rating.Again].card.due, now),
    2: formatIntervalJa(outcomes[Rating.Hard].card.due, now),
    3: formatIntervalJa(outcomes[Rating.Good].card.due, now),
    4: formatIntervalJa(outcomes[Rating.Easy].card.due, now),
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

const PRIORITY_RANK: Record<string, number> = { S: 0, A: 1, B: 2, C: 3 };

export interface QueueItem {
  card: CardItem;
  queueType: 'due' | 'new';
}

export function buildStudyQueue(
  cards: CardItem[],
  state: FsrsStateFile,
  options: {
    deckId?: string | null;
    maxNew?: number;
    maxTotal?: number;
    now?: Date;
  } = {},
): QueueItem[] {
  const now = options.now ?? new Date();
  const maxNew = options.maxNew ?? 15;
  const maxTotal = options.maxTotal ?? 25;
  const targetCards = options.deckId
    ? cards.filter((c) => c.deckId === options.deckId)
    : cards;

  const dueItems: Array<{ card: CardItem; lapses: number; dueMs: number }> = [];
  const newItems: Array<{ card: CardItem; rank: number }> = [];

  for (const card of targetCards) {
    const st = state.cards[card.id];
    if (!st) {
      newItems.push({ card, rank: PRIORITY_RANK[card.priority] ?? 9 });
    } else if (new Date(st.due).getTime() <= now.getTime()) {
      dueItems.push({
        card,
        lapses: st.lapses ?? 0,
        dueMs: new Date(st.due).getTime(),
      });
    }
  }

  // Due cards: most lapsed first, then oldest due
  dueItems.sort((a, b) => b.lapses - a.lapses || a.dueMs - b.dueMs);
  // New cards: priority S -> A -> B -> C
  newItems.sort((a, b) => a.rank - b.rank);

  const queue: QueueItem[] = [
    ...dueItems.map((x) => ({ card: x.card, queueType: 'due' as const })),
    ...newItems
      .slice(0, maxNew)
      .map((x) => ({ card: x.card, queueType: 'new' as const })),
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
