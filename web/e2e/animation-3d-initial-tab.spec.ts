import { expect, test } from '@playwright/test';
import { readDecks } from '../../scripts/decks.mjs';
import {
  ANIMATION_TEST_TIMEOUT_MS,
  CANVAS_ANIMATION_IDS,
  revealAnswer,
} from './animation-cards';
import { CARDS_DIR, openApp, seedDueCard, startStudySession } from './helpers';

/** 3D 図解を使う問題ごとの、設問の答えを見せるタブ */
const ANSWER_TABS: Record<string, string> = {
  'rs-009': 'Step 1',
  'rs-010': 'Step 2',
  'rs-014': '渡り線で3本',
};

// 図解の代表カードだけを開くほかの spec と違い、3D 図解を使う全問を開く。同じ図解でも、問題によって開くタブが違うため
const CARDS_WITH_3D = readDecks(CARDS_DIR)
  .flatMap(({ data }) => data.cards ?? [])
  .filter(({ answerMedia }) =>
    CANVAS_ANIMATION_IDS.some((id) => id === answerMedia?.animation),
  );

test.describe.configure({ timeout: ANIMATION_TEST_TIMEOUT_MS });

for (const { id } of CARDS_WITH_3D) {
  test(`${id} の 3D 図解は、設問の答えを見せるタブで開く`, async ({ page }) => {
    const tab = ANSWER_TABS[id];
    expect(tab, `ANSWER_TABS に ${id} の答えを見せるタブを足す`).toBeTruthy();

    await seedDueCard(page, id);
    await openApp(page);
    await startStudySession(page);
    await revealAnswer(page);

    await expect(
      page
        .locator('[data-answer-animation]')
        .getByRole('button', { pressed: true }),
    ).toHaveText(tab);
  });
}
