import type { State } from 'ts-fsrs';

export type Priority = 'S' | 'A' | 'B' | 'C';

/** 図解の ID。カードの検証（scripts/coach_cli.mjs validate）と E2E も、この一覧を読む */
export const ANSWER_ANIMATION_IDS = [
  'hotaru-switch',
  'kakunin-switch',
  'three-way-switch',
  'four-way-switch',
  'delay-switch',
  'double-pole-switch',
  'lock-outlet',
  'auto-switch',
  'ring-sleeve-crimp',
  'ring-sleeve-matrix',
  'fukusenzu-steps-3d',
  'strap-wire-count-3d',
  'outlet-polarity',
  'pilot-lamp-modes',
  'nonoji-bend',
  'clamp-meter',
  'megger-test',
  'earth-tester-epc',
  'motor-reverse',
  'metal-conduit-eddy',
  'grounding-d-class',
  'elcb-trip',
  'ampacity-derating',
  'parallel-resistance',
  'wire-resistance-dim',
  'single-phase-2vs3',
  'single-phase-3wire-break',
  'ac-impedance-triangle',
] as const;

export type AnswerAnimationId = (typeof ANSWER_ANIMATION_IDS)[number];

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
  /** 表示から次のカードへ進むまでの合計（answerMs + reviewMs） */
  elapsedMs: number;
  /** 表示から回答まで。自動評価を導入する前の記録と ai-chat の記録にはない */
  answerMs?: number;
  /** 回答から次のカードへ進むまで、答えと解説を見ていた時間 */
  reviewMs?: number;
  source: 'pwa' | 'ai-chat' | string;
}

export type StudyMode = 'choice' | 'flashcard';

export interface SyncConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
  autoSync: boolean;
  dailyGoalCards: number;
}

export type SyncStatus =
  | { state: 'idle'; lastSyncedAt?: string; message?: string }
  | { state: 'syncing'; message: string }
  | { state: 'success'; lastSyncedAt: string; message: string }
  | { state: 'error'; message: string };
