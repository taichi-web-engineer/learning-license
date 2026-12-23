import { expect, type Locator, type Page, test } from '@playwright/test';
import { routeFontsLocally } from './fonts';
import { navigateToTab, seedSyncConfig } from './helpers';

// openApp はトランジションを一律に止めるスタイルを差し込み、アプリの CSS の停止漏れを隠すので使わない
test.beforeEach(async ({ page }) => {
  await routeFontsLocally(page);
});

async function press(page: Page, button: Locator): Promise<void> {
  await expect(button).toBeEnabled();
  await button.hover();
  await page.mouse.down();
}

test('視差効果を減らす設定では、主ボタンとパネルの光が動きを付けずに切り替わる', async ({
  page,
}) => {
  await page.goto('./');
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
  await page.goto('./');
  await navigateToTab(page, 2);
  await page.getByRole('switch', { name: '自動同期の切替' }).click();

  const button = page.getByRole('button', { name: '設定を保存' });
  await expect(button).toHaveClass(/btn-volt/);
  await press(page, button);
  await expect(button).toHaveCSS('transform', 'none');
  await expect(button).toHaveCSS('scale', 'none');
});

test('視差効果を減らす設定では、同期中も同期アイコンの回転と状態ランプの点滅が続かない', async ({
  page,
}) => {
  // 応答を返さず、同期中の表示のままにする
  await page.route('https://api.github.com/**', () => {});
  await seedSyncConfig(page);
  await page.goto('./');
  await navigateToTab(page, 2);
  await expect(page.getByRole('button', { name: '同期中…' })).toBeVisible();
  await expect(page.locator('main').getByLabel('同期中')).toBeVisible();

  const endlessAnimations = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations === Infinity)
      .map((a) => (a as CSSAnimation).animationName),
  );
  expect(endlessAnimations).toEqual([]);
});
