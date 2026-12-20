import { expect, test } from '@playwright/test';
import {
  MODAL_SELECTOR,
  openApp,
  photoExpandButton,
  revealAnswerWithPhoto,
  startStudySession,
  waitForImageLoaded,
} from './helpers';

const STUDY_LOG_KEY = 'denko2_study_logs_v1';

async function readStoredLogCount(
  page: import('@playwright/test').Page,
): Promise<number> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  }, STUDY_LOG_KEY);
}

test('画像拡大モーダル表示中のキー操作が背面の学習セッションへ誤発火せず、閉じた後も状態が保たれる', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  await startStudySession(page);
  await revealAnswerWithPhoto(page);

  const progressCounter = page.locator('header span.font-mono-tech').first();
  const ratingBar = page.locator('.sticky');
  const expandButton = photoExpandButton(page);
  const openDialog = page.locator(MODAL_SELECTOR);

  const progressBefore = (await progressCounter.textContent())?.trim();
  const logsBefore = await readStoredLogCount(page);

  // 1. モーダルを開き、閉じるボタン以外へフォーカスした状態で各キーを押しても背面に漏れないこと
  await expandButton.click();
  await expect(openDialog).toBeVisible();
  await waitForImageLoaded(openDialog.locator('img'));
  await openDialog.locator('img').click();

  for (const key of ['1', '2', '3', '4', '0', 'Enter', 'Space']) {
    await page.keyboard.press(key);
    expect(
      await readStoredLogCount(page),
      `キー ${key} で背面評価が誤記録されない`,
    ).toBe(logsBefore);
    expect((await progressCounter.textContent())?.trim()).toBe(progressBefore);
    await expect(openDialog, `キー ${key} 押下後もモーダル維持`).toBeVisible();
  }

  // Escape でモーダルだけが閉じ、学習セッション終了は誤発火しないこと
  await page.keyboard.press('Escape');
  await expect(openDialog).toHaveCount(0);
  await expect(ratingBar).toBeVisible();
  expect((await progressCounter.textContent())?.trim()).toBe(progressBefore);
  expect(await readStoredLogCount(page)).toBe(logsBefore);

  // 2. 閉じるボタンにフォーカスがある状態での Enter / Space でも背面評価が誤発火しないこと
  for (const closeKey of ['Enter', 'Space'] as const) {
    await expandButton.click();
    await expect(openDialog).toBeVisible();
    await expect(
      openDialog.locator('button[aria-label="閉じる"]'),
    ).toBeFocused();

    await page.keyboard.press(closeKey);
    await expect(openDialog).toHaveCount(0);
    await expect(ratingBar).toBeVisible();
    expect((await progressCounter.textContent())?.trim()).toBe(progressBefore);
    expect(
      await readStoredLogCount(page),
      `閉じるボタン上の ${closeKey} で背面評価が誤記録されない`,
    ).toBe(logsBefore);
  }

  // 3. モーダルを閉じた後は通常の学習ショートカットが機能することを確かめる
  await page.keyboard.press('3');
  await expect.poll(() => readStoredLogCount(page)).toBe(logsBefore + 1);
  expect((await progressCounter.textContent())?.trim()).not.toBe(
    progressBefore,
  );
});
