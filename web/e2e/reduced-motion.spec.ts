import { expect, type Locator, type Page, test } from '@playwright/test';
import { routeFontsLocally } from './fonts';
import { navigateToTab } from './helpers';

// openApp はトランジションを一律に止めるスタイルを差し込み、アプリの CSS の停止漏れを隠すので使わない
test.beforeEach(async ({ page }) => {
  await routeFontsLocally(page);
  await page.goto('./');
});

async function press(page: Page, button: Locator): Promise<void> {
  await expect(button).toBeEnabled();
  await button.hover();
  await page.mouse.down();
}

test('視差効果を減らす設定では、主ボタンとパネルの光が動きを付けずに切り替わる', async ({
  page,
}) => {
  const button = page.locator('main button.btn-volt').first();
  await expect(button).toHaveCSS('transition-duration', '0s');
  await expect(page.locator('.spotlight-surface').first()).toHaveCSS(
    'transition-duration',
    '0s',
    { pseudo: 'after' },
  );

  await press(page, button);
  await expect(button).toHaveCSS('transform', 'none');
});

test('視差効果を減らす設定では、未保存の変更がある設定の保存ボタンを押しても縮まない', async ({
  page,
}) => {
  await navigateToTab(page, 2);
  await page.getByRole('switch', { name: '自動同期の切替' }).click();

  const button = page.getByRole('button', { name: '設定を保存' });
  await expect(button).toHaveClass(/btn-volt/);
  await press(page, button);
  await expect(button).toHaveCSS('transform', 'none');
  await expect(button).toHaveCSS('scale', 'none');
});
