import { type Page, test } from '@playwright/test';
import { REGISTERED_ANIMATION_IDS } from '../src/components/AnswerAnimations';
import {
  ANIMATION_TEST_TIMEOUT_MS,
  checkAfterEachButtonPress,
  openAnimationAnswer,
} from './animation-cards';
import { assertTextContrastAA } from './contrast';
import { MODAL_SELECTOR } from './helpers';
import { assertSvgTextLayout } from './svg-text-layout';

async function assertAnimationVisuals(
  page: Page,
  context: string,
): Promise<void> {
  await assertTextContrastAA(page, MODAL_SELECTOR, context);
  await assertSvgTextLayout(page, MODAL_SELECTOR, context);
}

test.describe.configure({ timeout: ANIMATION_TEST_TIMEOUT_MS });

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

    await checkAfterEachButtonPress(page, diagramBlock, context, (state) =>
      assertAnimationVisuals(page, state),
    );
  });
}
