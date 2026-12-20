import { expect, test } from '@playwright/test';
import { assertTextContrastAA } from './contrast';
import { MODAL_SELECTOR, openApp, startStudySession } from './helpers';

const FSRS_STATE_KEY = 'denko2_fsrs_state_v1';

test('パイロットランプ図解（rs-015）はスイッチ ON/OFF のいずれでも点滅最低不透明度を含め WCAG 2.2 AA を満たす', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((key) => {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        cards: {
          'rs-015': {
            due: '2020-01-01T00:00:00.000Z',
            stability: 1,
            difficulty: 5,
            elapsed_days: 0,
            scheduled_days: 0,
            learning_steps: 0,
            reps: 1,
            lapses: 1,
            state: 2,
          },
        },
      }),
    );
  }, FSRS_STATE_KEY);

  await openApp(page);
  await startStudySession(page);

  await page.keyboard.press('Space');
  const diagram = page.getByRole('img', {
    name: 'パイロットランプ同時点滅と常時点灯の比較',
  });
  await expect(diagram).toBeVisible();

  const toggleButton = page.getByRole('button', { name: 'スイッチ: ON' });
  await expect(toggleButton).toBeVisible();
  await expect(diagram.locator('.animate-pulse-glow')).toHaveCount(2);
  await assertTextContrastAA(page, MODAL_SELECTOR, 'rs-015/pilot-lamp-on');

  await toggleButton.click();
  await expect(
    page.getByRole('button', { name: 'スイッチ: OFF' }),
  ).toBeVisible();
  await expect(diagram.locator('.animate-pulse-glow')).toHaveCount(1);
  await assertTextContrastAA(page, MODAL_SELECTOR, 'rs-015/pilot-lamp-off');
});
