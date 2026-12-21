import { expect, test } from '@playwright/test';
import { openApp, STUDY_LOG_KEY, startStudySession } from './helpers';

test('1問1答で「思い出せなかった」にフォーカスして Enter / Space を押すと、不正解として記録される', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  await page.getByRole('button', { name: /1問1答/ }).click();
  await startStudySession(page);

  for (const key of ['Enter', 'Space'] as const) {
    await page.keyboard.press('Space');
    const forgot = page.getByRole('button', { name: /思い出せなかった/ });
    await forgot.focus();
    await page.keyboard.press(key);
    await expect(forgot).toHaveCount(0);
  }

  const logs = await page.evaluate(
    (storageKey) =>
      JSON.parse(window.localStorage.getItem(storageKey) ?? '[]') as Array<{
        rating: number;
        correct: boolean;
      }>,
    STUDY_LOG_KEY,
  );
  expect(logs.map(({ rating, correct }) => ({ rating, correct }))).toEqual([
    { rating: 1, correct: false },
    { rating: 1, correct: false },
  ]);
});
