import { expect, test } from '@playwright/test';
import { openApp, seedDueCard, startStudySession } from './helpers';

/** 3D 図解を使う問題と、その設問の答えを見せるタブ。ほかの spec は図解ごとに 1 問しか開かず、開くタブの取り違えに気づけない */
const ANSWER_TABS = [
  ['rs-009', 'Step 1'],
  ['rs-010', 'Step 2'],
  ['rs-014', '渡り線で3本'],
] as const;

for (const [cardId, tab] of ANSWER_TABS) {
  test(`${cardId} の 3D 図解は、設問の答えを見せるタブ「${tab}」で開く`, async ({
    page,
  }) => {
    await seedDueCard(page, cardId);
    await openApp(page);
    await startStudySession(page);
    await page.keyboard.press('Space');

    await expect(
      page
        .locator('[data-answer-animation]')
        .getByRole('button', { pressed: true }),
    ).toHaveText(tab);
  });
}
