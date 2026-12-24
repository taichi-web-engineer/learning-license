// 図解（answerMedia.animation）の種別ごとの代表カードの選定。
// E2E（web/e2e/animation-cards.ts）と scripts/render_animation.mjs が同じカードで図解を開くよう、ここから読む
import fs from 'node:fs';
import path from 'node:path';

/**
 * @typedef {{ id: string, question: string, answerMedia?: { animation?: string } }} CardWithAnimation
 */

/**
 * 図解の種別ごとに、その図解を最初に使っているカード（デッキのファイル名順、デッキ内の並び順）を代表として選ぶ
 * @param {string} cardsDir
 * @returns {Map<string, CardWithAnimation>}
 */
export function pickRepresentativeCards(cardsDir) {
  const representatives = new Map();
  for (const file of fs.readdirSync(cardsDir).sort()) {
    if (!file.endsWith('.json')) continue;
    const deck = JSON.parse(fs.readFileSync(path.join(cardsDir, file), 'utf8'));
    for (const card of deck.cards ?? []) {
      const animation = card.answerMedia?.animation;
      if (animation && !representatives.has(animation)) {
        representatives.set(animation, card);
      }
    }
  }
  return representatives;
}
