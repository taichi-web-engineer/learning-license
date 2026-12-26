import { describe, expect, it } from 'vitest';
import { assembleRawDecks } from './decks';

const meta = (deckId: string) => ({
  deckId,
  deckTitle: `${deckId} Deck`,
  priority: 'S',
  description: '',
});
const card = (id: string) => ({ id });

describe('assembleRawDecks', () => {
  it('分割配置のデッキは _deck.json のメタ情報とファイル名順のカードを 1 デッキにまとめ、1 ファイルのデッキと合わせて決まった順に並べる', () => {
    const decks = assembleRawDecks({
      '../../../data/cards/zzz/z-002.json': card('z-002'),
      '../../../data/cards/zzz/_deck.json': meta('zzz'),
      '../../../data/cards/zzz/z-001.json': card('z-001'),
      '../../../data/cards/custom.json': {
        ...meta('custom'),
        cards: [card('custom-001')],
      },
      '../../../data/cards/aaa.json': { ...meta('aaa'), cards: [] },
      '../../../data/cards/symbols/_deck.json': meta('symbols'),
      '../../../data/cards/symbols/sym-001.json': card('sym-001'),
    });

    expect(decks).toEqual([
      { ...meta('symbols'), cards: [card('sym-001')] },
      { ...meta('custom'), cards: [card('custom-001')] },
      { ...meta('aaa'), cards: [] },
      { ...meta('zzz'), cards: [card('z-001'), card('z-002')] },
    ]);
  });

  it('_deck.json のない分割配置のデッキは例外で止める', () => {
    expect(() =>
      assembleRawDecks({
        '../../../data/cards/nometa/n-001.json': card('n-001'),
      }),
    ).toThrow('data/cards/nometa/ に _deck.json がありません');
  });
});
