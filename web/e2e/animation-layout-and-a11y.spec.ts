import { test } from '@playwright/test';
import { REGISTERED_ANIMATION_IDS } from '../src/components/AnswerAnimations';
import { openAnimationAnswer } from './animation-cards';
import { assertScreenUiAndA11y, VIEWPORTS } from './helpers';

/**
 * モバイル配置（1024px 未満）と PC 配置（1024px 以上。サイドバーと2カラム）のそれぞれで、図解の列が最も狭くなる幅に絞る。
 * 折り返しによる重なりやターゲットサイズ不足は、列が狭いほど起きやすい。
 * VIEWPORTS からこの幅がなくなると、リテラル型どうしの比較が型エラーになって気づける
 */
const ANIMATION_VIEWPORTS = VIEWPORTS.filter(
  (viewport) => viewport.width === 320 || viewport.width === 1024,
);

for (const viewport of ANIMATION_VIEWPORTS) {
  test.describe(`幅 ${viewport.name} (${viewport.width}x${viewport.height})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const animationId of REGISTERED_ANIMATION_IDS) {
      test(`図解 ${animationId} の解答画面のレイアウトと WCAG 2.2 AA`, async ({
        page,
      }) => {
        const { context } = await openAnimationAnswer(page, animationId);
        await assertScreenUiAndA11y(page, `${viewport.name}/${context}`);
      });
    }
  });
}
