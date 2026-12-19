export type Priority = 'S' | 'A' | 'B' | 'C';

export interface CardItem {
  id: string;
  category: string;
  priority: Priority;
  type: 'choice' | 'flashcard';
  question: string;
  svg?: string;
  choices?: string[];
  answerIndex?: number;
  answer: string;
  explanation: string;
  analogy?: string;
  tags?: string[];
  deckId: string;
  deckTitle: string;
}

export interface DeckData {
  deckId: string;
  deckTitle: string;
  priority: Priority;
  description: string;
  cards: CardItem[];
}

export interface StoredFsrsCard {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review?: string;
}

export interface FsrsStateFile {
  version: number;
  updatedAt: string;
  cards: Record<string, StoredFsrsCard>;
}

export interface StudyLogEntry {
  id: string;
  ts: string;
  cardId: string;
  deckId: string;
  rating: 1 | 2 | 3 | 4;
  correct: boolean;
  gaveUp?: boolean;
  elapsedMs: number;
  source: 'pwa' | 'ai-chat' | string;
}

export type StudyMode = 'choice' | 'flashcard';

export interface SyncConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
  autoSync: boolean;
  dailyNewLimit: number;
  dailyGoalCards: number;
}

export type SyncStatus =
  | { state: 'idle'; lastSyncedAt?: string; message?: string }
  | { state: 'syncing'; message: string }
  | { state: 'success'; lastSyncedAt: string; message: string }
  | { state: 'error'; message: string };
