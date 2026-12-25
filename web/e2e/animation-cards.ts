import { expect, type Locator, type Page } from '@playwright/test';
import { pickRepresentativeCards } from '../../scripts/animation_cards.mjs';
import type { AnswerAnimationId } from '../src/types';
import { CARDS_DIR, openApp, seedDueCard, startStudySession } from './helpers';

/** ボタン押下で始まるタイマー駆動の表示（遅延スイッチのカウントダウンなど）が終わるまで進める秒数 */
export const TIMER_SETTLE_SECONDS = 5;

/**
 * 全図解を開いて操作ボタンを順に押す spec の、テスト1件の上限（ミリ秒）。
 * 並行する別の検査でマシンの負荷が高いと最長の図解が既定の 30 秒を超えるので、低負荷での最長（約 6 秒）の 15 倍まで待つ
 */
export const ANIMATION_TEST_TIMEOUT_MS = 90_000;

const REPRESENTATIVE_CARDS = pickRepresentativeCards(CARDS_DIR);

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

/**
 * 図解の有効な操作ボタンを順に1回ずつ押し、切り替わった直後と、タイマーで進んだ先の状態（点滅表示灯や配色の変化）で check を呼ぶ。
 * 押下後に初めて現れる UI を検査するためのもの。呼ぶ前に page.clock.install() で、図解のタイマーを待たずに進められるようにしておく
 */
export async function checkAfterEachButtonPress(
  page: Page,
  diagramBlock: Locator,
  context: string,
  check: (context: string) => Promise<void>,
): Promise<void> {
  const buttons = diagramBlock.getByRole('button');
  const buttonCount = await buttons.count();
  for (let i = 0; i < buttonCount; i++) {
    const button = buttons.nth(i);
    if (await button.isDisabled()) continue;
    const label = (await button.innerText()).trim();
    await button.click();
    const pressed = `${context}/ボタン${i + 1}「${label}」押下`;
    await check(`${pressed}直後`);
    // タイマーが次のタイマーを予約する図解でも最後まで進むよう、1秒ずつ区切って描画を挟む
    for (let second = 0; second < TIMER_SETTLE_SECONDS; second++) {
      await page.clock.runFor(1000);
    }
    await check(`${pressed}の${TIMER_SETTLE_SECONDS}秒後`);
  }
}
