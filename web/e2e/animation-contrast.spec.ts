import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { REGISTERED_ANIMATION_IDS } from '../src/components/AnswerAnimations';
import { assertTextContrastAA } from './contrast';
import {
  MODAL_SELECTOR,
  openApp,
  seedDueCard,
  startStudySession,
} from './helpers';

interface CardWithAnimation {
  id: string;
  question: string;
  answerMedia?: { animation?: string };
}

const CARDS_DIR = path.resolve(import.meta.dirname, '../../data/cards');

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
/** ボタン押下で始まるタイマー駆動の表示（遅延スイッチのカウントダウンなど）が終わるまで進める秒数 */
const TIMER_SETTLE_SECONDS = 5;

for (const animationId of REGISTERED_ANIMATION_IDS) {
  test(`図解 ${animationId} は初期表示と各操作ボタン押下後に WCAG 2.2 AA コントラストを満たす`, async ({
    page,
  }) => {
    const card = REPRESENTATIVE_CARDS.get(animationId);
    if (!card) {
      throw new Error(
        `図解 ${animationId} を使うカードが data/cards にないため検査できません`,
      );
    }

    // 図解のタイマー（遅延スイッチのカウントダウンなど）を、待たずに進められるようにする
    await page.clock.install();
    await seedDueCard(page, card.id);
    await openApp(page);
    await startStudySession(page);
    await expect(page.getByText(card.question, { exact: true })).toBeVisible();

    await page.keyboard.press('Space');
    const diagramBlock = page.locator('.instrument-inset', {
      hasText: 'LIVE SIM',
    });
    // 見出し（LIVE SIM）は図解本体と別に描画されるので、本体の SVG が出ていることを確かめてから検査する
    await expect(diagramBlock.getByRole('img').first()).toBeVisible();
    const context = `${card.id}/${animationId}`;
    await assertTextContrastAA(page, MODAL_SELECTOR, `${context}/初期表示`);

    // 図解の操作ボタンを順に1回ずつ押し、切り替わった直後と、タイマーで進んだ先の状態（点滅表示灯や配色の変化）も検査する
    const buttons = diagramBlock.getByRole('button');
    const buttonCount = await buttons.count();
    for (let i = 0; i < buttonCount; i++) {
      const button = buttons.nth(i);
      if (await button.isDisabled()) continue;
      const label = (await button.innerText()).trim();
      await button.click();
      const pressed = `${context}/ボタン${i + 1}「${label}」押下`;
      await assertTextContrastAA(page, MODAL_SELECTOR, `${pressed}直後`);
      // タイマーが次のタイマーを予約する図解でも最後まで進むよう、1秒ずつ区切って描画を挟む
      for (let second = 0; second < TIMER_SETTLE_SECONDS; second++) {
        await page.clock.runFor(1000);
      }
      await assertTextContrastAA(
        page,
        MODAL_SELECTOR,
        `${pressed}の${TIMER_SETTLE_SECONDS}秒後`,
      );
    }
  });
}
