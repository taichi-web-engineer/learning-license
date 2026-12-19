import symbolsRaw from '@cards/symbols.json';
import numbersLawsRaw from '@cards/numbers_laws.json';
import ringSleeveRaw from '@cards/ring_sleeve.json';
import wiringToolsRaw from '@cards/wiring_tools.json';
import calculationsRaw from '@cards/calculations.json';
import customRaw from '@cards/custom.json';
import type { CardItem, DeckData, Priority } from '../types';

interface RawDeck {
  deckId: string;
  deckTitle: string;
  priority: string;
  description: string;
  cards: Array<Omit<CardItem, 'deckId' | 'deckTitle' | 'priority' | 'type'> & {
    priority: string;
    type: string;
  }>;
}

const rawDecks: RawDeck[] = [
  symbolsRaw as RawDeck,
  ringSleeveRaw as RawDeck,
  numbersLawsRaw as RawDeck,
  wiringToolsRaw as RawDeck,
  calculationsRaw as RawDeck,
  customRaw as RawDeck,
];

export const DECKS: DeckData[] = rawDecks.map((d) => ({
  deckId: d.deckId,
  deckTitle: d.deckTitle,
  priority: d.priority as Priority,
  description: d.description,
  cards: d.cards.map((c) => ({
    ...c,
    priority: c.priority as Priority,
    type: c.type === 'flashcard' ? 'flashcard' : 'choice',
    deckId: d.deckId,
    deckTitle: d.deckTitle,
  })),
}));

export const ALL_CARDS: CardItem[] = DECKS.flatMap((d) => d.cards);

export const CARD_BY_ID: Record<string, CardItem> = Object.fromEntries(
  ALL_CARDS.map((c) => [c.id, c])
);
