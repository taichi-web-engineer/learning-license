import symbolsRaw from '@cards/symbols.json';
import numbersLawsRaw from '@cards/numbers_laws.json';
import ringSleeveRaw from '@cards/ring_sleeve.json';
import wiringToolsRaw from '@cards/wiring_tools.json';
import calculationsRaw from '@cards/calculations.json';
import customRaw from '@cards/custom.json';
import type { AnswerAnimationId, AnswerMedia, CardItem, DeckData, Priority } from '../types';

interface RawAnswerMedia {
  image?: string;
  alt?: string;
  caption?: string;
  animation?: string;
  callouts?: string[];
  credit?: string;
}

interface RawDeck {
  deckId: string;
  deckTitle: string;
  priority: string;
  description: string;
  cards: Array<
    Omit<CardItem, 'deckId' | 'deckTitle' | 'priority' | 'type' | 'answerMedia'> & {
      priority: string;
      type: string;
      answerMedia?: RawAnswerMedia;
    }
  >;
}

const rawDecks: RawDeck[] = [
  symbolsRaw as RawDeck,
  ringSleeveRaw as RawDeck,
  numbersLawsRaw as RawDeck,
  wiringToolsRaw as RawDeck,
  calculationsRaw as RawDeck,
  customRaw as RawDeck,
];

function normalizeAnswerMedia(raw?: RawAnswerMedia): AnswerMedia | undefined {
  if (!raw) return undefined;
  return {
    ...raw,
    animation: raw.animation as AnswerAnimationId | undefined,
  };
}

export const DECKS: DeckData[] = rawDecks.map((d) => ({
  deckId: d.deckId,
  deckTitle: d.deckTitle,
  priority: d.priority as Priority,
  description: d.description,
  cards: d.cards.map((c) => ({
    ...c,
    priority: c.priority as Priority,
    type: c.type === 'flashcard' ? 'flashcard' : 'choice',
    answerMedia: normalizeAnswerMedia(c.answerMedia),
    deckId: d.deckId,
    deckTitle: d.deckTitle,
  })),
}));

export const ALL_CARDS: CardItem[] = DECKS.flatMap((d) => d.cards);

export const CARD_BY_ID: Record<string, CardItem> = Object.fromEntries(
  ALL_CARDS.map((c) => [c.id, c])
);
