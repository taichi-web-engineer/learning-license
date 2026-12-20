import type { State } from 'ts-fsrs';

export type Priority = 'S' | 'A' | 'B' | 'C';

export type AnswerAnimationId =
  | 'hotaru-switch'
  | 'kakunin-switch'
  | 'three-way-switch'
  | 'four-way-switch'
  | 'delay-switch'
  | 'double-pole-switch'
  | 'lock-outlet'
  | 'auto-switch'
  | 'ring-sleeve-crimp'
  | 'ring-sleeve-matrix'
  | 'fukusenzu-steps'
  | 'outlet-polarity'
  | 'pilot-lamp-modes'
  | 'nonoji-bend'
  | 'clamp-meter'
  | 'megger-test'
  | 'earth-tester-epc'
  | 'motor-reverse'
  | 'metal-conduit-eddy'
  | 'grounding-d-class'
  | 'elcb-trip'
  | 'ampacity-derating'
  | 'parallel-resistance'
  | 'wire-resistance-dim'
  | 'single-phase-2vs3'
  | 'single-phase-3wire-break'
  | 'ac-impedance-triangle';

export interface AnswerMedia {
  /** Path relative to `web/public/`, e.g. `media/cards/sym-002.webp` */
  image?: string;
  /** Accessible alt text for the real-world image */
  alt?: string;
  /** Short caption explaining the visual takeaway */
  caption?: string;
  /** Interactive / SVG animation component ID */
  animation?: AnswerAnimationId;
  /** Key visual checkpoints highlighted as chips under the media */
  callouts?: string[];
  /** Optional photo license/source credit (e.g., Wikimedia Commons CC BY-SA) */
  credit?: string;
}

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
  answerMedia?: AnswerMedia;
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
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: State;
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
