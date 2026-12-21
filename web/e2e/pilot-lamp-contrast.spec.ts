import { expect, test } from '@playwright/test';
import { assertTextContrastAA } from './contrast';
import {
  MODAL_SELECTOR,
  openApp,
  seedDueCard,
  startStudySession,
} from './helpers';

test('パイロットランプ図解（rs-015）はスイッチ ON/OFF のいずれでも点滅最低不透明度を含め WCAG 2.2 AA を満たす', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedDueCard(page, 'rs-015');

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
