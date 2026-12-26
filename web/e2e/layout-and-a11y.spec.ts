import { expect, test } from '@playwright/test';
import {
  advanceToAnimationCard,
  assertModalNotObscured,
  assertScreenUiAndA11y,
  MODAL_SELECTOR,
  navigateToTab,
  openApp,
  photoExpandButton,
  revealAnswerWithPhoto,
  startStudySession,
  VIEWPORTS,
} from './helpers';
import { waitForImageLoaded } from './image-loading';

for (const viewport of VIEWPORTS) {
  test.describe(`幅 ${viewport.name} (${viewport.width}x${viewport.height})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('ダッシュボード・チートシート・設定画面のレイアウトと WCAG 2.2 AA', async ({
      page,
    }) => {
      await openApp(page);
      await assertScreenUiAndA11y(page, `${viewport.name}/home`);

      await navigateToTab(page, 1);
      await assertScreenUiAndA11y(page, `${viewport.name}/cheatsheet`);

      await navigateToTab(page, 2);
      await assertScreenUiAndA11y(page, `${viewport.name}/settings`);
    });

    test('学習画面（出題・解答解説・「次へ」バー・画像拡大モーダル・図解）のレイアウトと WCAG 2.2 AA', async ({
      page,
    }) => {
      await openApp(page);
      await startStudySession(page);
      await assertScreenUiAndA11y(page, `${viewport.name}/study-question`);

      await revealAnswerWithPhoto(page);
      await assertScreenUiAndA11y(page, `${viewport.name}/study-answer`);

      const expandButton = photoExpandButton(page);
      await expandButton.scrollIntoViewIfNeeded();
      await expandButton.click();
      const modal = page.locator(MODAL_SELECTOR);
      await expect(modal).toBeVisible();
      await waitForImageLoaded(modal.locator('img'));

      await assertModalNotObscured(page, `${viewport.name}/study-lightbox`);
      await assertScreenUiAndA11y(page, `${viewport.name}/study-lightbox`);

      await modal.locator('button[aria-label="閉じる"]').click();
      await expect(modal).toHaveCount(0);

      await advanceToAnimationCard(page);
      await assertScreenUiAndA11y(page, `${viewport.name}/study-animation`);
    });
  });
}
