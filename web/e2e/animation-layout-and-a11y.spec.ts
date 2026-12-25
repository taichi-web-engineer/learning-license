import { test } from '@playwright/test';
import { REGISTERED_ANIMATION_IDS } from '../src/components/AnswerAnimations';
import {
  checkAfterEachButtonPress,
  openAnimationAnswer,
} from './animation-cards';
import { assertScreenUiAndA11y, VIEWPORTS } from './helpers';

/**
 * モバイル配置（1024px 未満）と PC 配置（1024px 以上。サイドバーと2カラム）のそれぞれで、図解の列が最も狭くなる幅に絞る。
 * 折り返しによる重なりやターゲットサイズ不足は、列が狭いほど起きやすい。
 * VIEWPORTS からこの幅がなくなると、リテラル型どうしの比較が型エラーになって気づける
 */
const ANIMATION_VIEWPORTS = VIEWPORTS.filter(
  (viewport) => viewport.width === 320 || viewport.width === 1024,
);

// 並行する別の検査でマシンの負荷が高いと最長の図解が既定の 30 秒を超えるので、低負荷での最長（約 6 秒）の 16 倍まで待つ
test.describe.configure({ timeout: 90_000 });

for (const viewport of ANIMATION_VIEWPORTS) {
  test.describe(`幅 ${viewport.name} (${viewport.width}x${viewport.height})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const animationId of REGISTERED_ANIMATION_IDS) {
      test(`図解 ${animationId} の解答画面は初期表示と各操作ボタン押下後にレイアウトと WCAG 2.2 AA を満たす`, async ({
        page,
      }) => {
        // 図解のタイマー（遅延スイッチのカウントダウンなど）を、待たずに進められるようにする
        await page.clock.install();
        const { context, diagramBlock } = await openAnimationAnswer(
          page,
          animationId,
        );
        const screen = `${viewport.name}/${context}`;
        await assertScreenUiAndA11y(page, `${screen}/初期表示`);
        // 押下後に初めて現れるボタンや長い文言が、狭い列ではみ出し・重なり・ターゲットサイズ不足を起こさないことを確かめる
        await checkAfterEachButtonPress(page, diagramBlock, screen, (state) =>
          assertScreenUiAndA11y(page, state),
        );
      });
    }
  });
}
