import { expect, type Locator, type Page } from '@playwright/test';
import { pickRepresentativeCards } from '../../scripts/animation_cards.mjs';
import { ANSWER_ANIMATION_IDS, type AnswerAnimationId } from '../src/types';
import { CARDS_DIR, openApp, seedDueCard, startStudySession } from './helpers';

/** ボタン押下で始まるタイマー駆動の表示（遅延スイッチのカウントダウンなど）が終わるまで進める秒数 */
export const TIMER_SETTLE_SECONDS = 5;

/** 操作の結果を描く 2 フレーム分（ミリ秒）。止めた時計では描画のフレームも進まないので、操作のたびに進める */
export const REDRAW_MS = 32;

/**
 * 図解を開く spec の、テスト1件の上限（ミリ秒）。
 * 並行する別の検査でマシンの負荷が高いと最長の図解が既定の 30 秒を超えるので、低負荷での最長（約 6 秒）の 15 倍まで待つ
 */
export const ANIMATION_TEST_TIMEOUT_MS = 90_000;

/** canvas で描く図解（3D）。ID の付け方は animation-conventions.spec.ts が確かめる */
export const CANVAS_ANIMATION_IDS = ANSWER_ANIMATION_IDS.filter((id) =>
  id.endsWith('-3d'),
);

const REPRESENTATIVE_CARDS = pickRepresentativeCards(CARDS_DIR);

/**
 * 指定した図解の代表カードを学習セッションの先頭に出題し、問題文が出るまで進める。
 * 返す context は検査の失敗メッセージ用、diagramBlock は、解答解説を開くと出る図解のブロック（見出しと本体）
 */
export async function openAnimationQuestion(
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

  return {
    context: `${card.id}/${animationId}`,
    diagramBlock: page.locator('[data-answer-animation]'),
  };
}

/**
 * 解答解説を開き、図解があれば描画されるまで進める。遅れて読み込む図解（3D）の、読み込み中や読み込み失敗の表示を、図解として扱わない。
 * マシンの負荷が高いと、3D の最初の 1 枚を描く間（20 秒を超えることがある）はページが何にも答えないので、既定の 5 秒より長く待つ
 */
export async function revealAnswer(page: Page): Promise<void> {
  const slowExpect = expect.configure({ timeout: 60_000 });
  await page.keyboard.press('Space');
  await slowExpect(page.locator('.sticky button').first()).toBeVisible();
  await slowExpect(
    page
      .locator('[data-answer-animation]')
      .getByText(/読み込み中|表示できません/),
  ).toHaveCount(0);
}

/** openAnimationQuestion に続けて解答解説を開き、図解が描画されるまで進める */
export async function openAnimationAnswer(
  page: Page,
  animationId: AnswerAnimationId,
): Promise<{ context: string; diagramBlock: Locator }> {
  const answer = await openAnimationQuestion(page, animationId);
  await revealAnswer(page);
  // 図解ブロック内に本体（SVG か canvas）が出ていることを確かめてから検査する
  await expect(answer.diagramBlock.getByRole('img').first()).toBeVisible();
  return answer;
}

/**
 * ページの時計を止める。先に page.clock.install() を呼んでおく。
 * 時刻を読んでから止めるまでに時計が追い越さないよう、ページの時刻から余裕をもって先にする
 */
export async function pauseClock(page: Page): Promise<void> {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 10_000));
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
