import { type Page, test } from '@playwright/test';
import { REGISTERED_ANIMATION_IDS } from '../src/components/AnswerAnimations';
import { openAnimationAnswer } from './animation-cards';
import { assertTextContrastAA } from './contrast';
import { MODAL_SELECTOR } from './helpers';
import { assertSvgTextLayout } from './svg-text-layout';

/** ボタン押下で始まるタイマー駆動の表示（遅延スイッチのカウントダウンなど）が終わるまで進める秒数 */
const TIMER_SETTLE_SECONDS = 5;

async function assertAnimationVisuals(
  page: Page,
  context: string,
): Promise<void> {
  await assertTextContrastAA(page, MODAL_SELECTOR, context);
  await assertSvgTextLayout(page, MODAL_SELECTOR, context);
}

for (const animationId of REGISTERED_ANIMATION_IDS) {
  test(`図解 ${animationId} は初期表示と各操作ボタン押下後に WCAG 2.2 AA コントラストと SVG テキスト配置を満たす`, async ({
    page,
  }) => {
    // 図解のタイマー（遅延スイッチのカウントダウンなど）を、待たずに進められるようにする
    await page.clock.install();
    const { context, diagramBlock } = await openAnimationAnswer(
      page,
      animationId,
    );
    await assertAnimationVisuals(page, `${context}/初期表示`);

    // 図解の操作ボタンを順に1回ずつ押し、切り替わった直後と、タイマーで進んだ先の状態（点滅表示灯や配色の変化）も検査する
    const buttons = diagramBlock.getByRole('button');
    const buttonCount = await buttons.count();
    for (let i = 0; i < buttonCount; i++) {
      const button = buttons.nth(i);
      if (await button.isDisabled()) continue;
      const label = (await button.innerText()).trim();
      await button.click();
      const pressed = `${context}/ボタン${i + 1}「${label}」押下`;
      await assertAnimationVisuals(page, `${pressed}直後`);
      // タイマーが次のタイマーを予約する図解でも最後まで進むよう、1秒ずつ区切って描画を挟む
      for (let second = 0; second < TIMER_SETTLE_SECONDS; second++) {
        await page.clock.runFor(1000);
      }
      await assertAnimationVisuals(
        page,
        `${pressed}の${TIMER_SETTLE_SECONDS}秒後`,
      );
    }
  });
}
