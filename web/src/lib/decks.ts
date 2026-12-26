import type {
  AnswerAnimationId,
  AnswerMedia,
  CardItem,
  DeckData,
  Priority,
} from '../types';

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
    Omit<
      CardItem,
      'deckId' | 'deckTitle' | 'priority' | 'type' | 'answerMedia'
    > & {
      priority: string;
      type: string;
      answerMedia?: RawAnswerMedia;
    }
  >;
}

type RawCard = RawDeck['cards'][number];

/** ホームに並べるデッキの順。ここにないデッキは、この後ろにデッキ名順で並ぶ */
const DECK_ORDER = [
  'symbols',
  'ring_sleeve',
  'numbers_laws',
  'wiring_tools',
  'calculations',
  'custom',
];

/** 分割配置のデッキ（<deck>/）でメタ情報を持つファイルの、拡張子抜きの名前 */
const DECK_META_NAME = '_deck';

function compareDeckNames(a: string, b: string): number {
  const ai = DECK_ORDER.indexOf(a);
  const bi = DECK_ORDER.indexOf(b);
  if (ai !== -1 || bi !== -1) {
    return (
      (ai === -1 ? DECK_ORDER.length : ai) -
      (bi === -1 ? DECK_ORDER.length : bi)
    );
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * data/cards の JSON（パス → 中身）をデッキにまとめる。置き方は scripts/decks.mjs と同じ 2 通り:
 * `<deck>.json`（メタ情報と cards 配列）と、`<deck>/_deck.json`（メタ情報）+ `<deck>/<cardId>.json`（カード。並びはファイル名順）。
 * 配置の不備（併用・メタ情報なしなど）は `coach_cli.mjs validate` が検査するので、ここではメタ情報のないデッキだけを止める
 */
export function assembleRawDecks(files: Record<string, unknown>): RawDeck[] {
  const metaByDeck = new Map<string, Omit<RawDeck, 'cards'>>();
  const cardsByDeck = new Map<string, RawCard[]>();
  for (const filePath of Object.keys(files).sort()) {
    const segments = /\/cards\/(.+)\.json$/.exec(filePath)?.[1].split('/');
    if (!segments || segments.length > 2) continue;
    const [deck, name] = segments;
    if (name === undefined) {
      const { cards, ...meta } = files[filePath] as RawDeck;
      metaByDeck.set(deck, meta);
      cardsByDeck.set(deck, cards);
    } else if (name === DECK_META_NAME) {
      metaByDeck.set(deck, files[filePath] as Omit<RawDeck, 'cards'>);
    } else {
      const cards = cardsByDeck.get(deck) ?? [];
      cards.push(files[filePath] as RawCard);
      cardsByDeck.set(deck, cards);
    }
  }
  return [...cardsByDeck.keys()].sort(compareDeckNames).map((deck) => {
    const meta = metaByDeck.get(deck);
    if (!meta) {
      throw new Error(
        `data/cards/${deck}/ に ${DECK_META_NAME}.json がありません`,
      );
    }
    return { ...meta, cards: cardsByDeck.get(deck) ?? [] };
  });
}

const rawDecks = assembleRawDecks(
  import.meta.glob('@cards/**/*.json', { eager: true, import: 'default' }),
);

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
