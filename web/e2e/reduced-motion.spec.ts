import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  navigateToTab,
  openApp,
  photoExpandButton,
  revealAnswerWithPhoto,
  seedSyncConfig,
  startStudySession,
} from './helpers';

async function press(page: Page, button: Locator): Promise<void> {
  await expect(button).toBeEnabled();
  await button.hover();
  await page.mouse.down();
}

test('視差効果を減らす設定では、主ボタンとパネルの光が動きを付けずに切り替わる', async ({
  page,
}) => {
  await openApp(page);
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
  await openApp(page);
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
  await openApp(page);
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

test('視差効果を減らす設定では、スイッチのつまみが動きを付けずに、位置だけ切り替わる', async ({
  page,
}) => {
  await openApp(page);
  await navigateToTab(page, 2);
  const toggle = page.getByRole('switch', { name: '自動同期の切替' });
  const thumb = toggle.locator('span');
  await expect(thumb).toHaveCSS('transition-duration', '0s');

  const translateOf = () =>
    thumb.evaluate((el) => getComputedStyle(el).translate);
  const before = await translateOf();
  expect(before).not.toBe('none');
  await toggle.click();
  await expect.poll(translateOf).not.toBe(before);
});

test('視差効果を減らす設定では、変更のない設定の保存ボタンを押しても縮まない', async ({
  page,
}) => {
  await openApp(page);
  await navigateToTab(page, 2);
  const button = page.getByRole('button', { name: '設定を保存' });
  await expect(button).toHaveClass(/active:scale-/);
  await press(page, button);
  await expect(button).toHaveCSS('scale', 'none');
});

test('視差効果を減らす設定では、学習範囲のカードにポインターを載せても矢印が動かない', async ({
  page,
}) => {
  await openApp(page);
  const arrow = page
    .locator('main button.group svg[class*="translate"]')
    .first();
  await arrow.hover();
  await expect(arrow).toHaveCSS('translate', 'none');
});

test('視差効果を減らす設定では、解説の写真にポインターを載せても拡大しない', async ({
  page,
}) => {
  await openApp(page);
  await startStudySession(page);
  await revealAnswerWithPhoto(page);
  const image = photoExpandButton(page).locator('img');
  await expect(image).toHaveClass(/group-hover:scale-/);
  await image.hover();
  await expect(image).toHaveCSS('scale', 'none');
});
