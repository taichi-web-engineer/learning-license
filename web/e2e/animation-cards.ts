import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import type { AnswerAnimationId } from '../src/types';
import { CARDS_DIR, openApp, seedDueCard, startStudySession } from './helpers';

interface CardWithAnimation {
  id: string;
  question: string;
  answerMedia?: { animation?: string };
}

/** 図解の種別ごとに、その図解を最初に使っているカードを代表として選ぶ */
function pickRepresentativeCards(): Map<string, CardWithAnimation> {
  const representatives = new Map<string, CardWithAnimation>();
  for (const file of readdirSync(CARDS_DIR).sort()) {
    if (!file.endsWith('.json')) continue;
    const deck = JSON.parse(
      readFileSync(path.join(CARDS_DIR, file), 'utf8'),
    ) as {
      cards: CardWithAnimation[];
    };
    for (const card of deck.cards) {
      const animation = card.answerMedia?.animation;
      if (animation && !representatives.has(animation)) {
        representatives.set(animation, card);
      }
    }
  }
  return representatives;
}

const REPRESENTATIVE_CARDS = pickRepresentativeCards();

/**
 * 指定した図解の代表カードを学習セッションの先頭に出題し、解答解説を開く（図解の本体の描画は待たない）。
 * 返す context は検査の失敗メッセージ用、diagramBlock は図解のブロック（見出しと本体）
 */
export async function revealAnimationAnswer(
  page: Page,
  animationId: AnswerAnimationId,
): Promise<{ context: string; diagramBlock: Locator }> {
  const card = REPRESENTATIVE_CARDS.get(animationId);
  if (!card) {
    throw new Error(
      `図解 ${animationId} を使うカードが data/cards にないため検査できません`,
    );
  }

  await seedDueCard(page, card.id);
  await openApp(page);
  await startStudySession(page);
  await expect(page.getByText(card.question, { exact: true })).toBeVisible();

  await page.keyboard.press('Space');
  return {
    context: `${card.id}/${animationId}`,
    diagramBlock: page.locator('[data-answer-animation]'),
  };
}

/** revealAnimationAnswer に続けて、図解が描画されるまで進める */
export async function openAnimationAnswer(
  page: Page,
  animationId: AnswerAnimationId,
): Promise<{ context: string; diagramBlock: Locator }> {
  const answer = await revealAnimationAnswer(page, animationId);
  // 図解ブロック内に本体の SVG が出ていることを確かめてから検査する
  await expect(answer.diagramBlock.getByRole('img').first()).toBeVisible();
  return answer;
}
