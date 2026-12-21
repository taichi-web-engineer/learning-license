import { expect, type Page, test } from '@playwright/test';
import { FSRS_STATE_KEY, openApp, STUDY_LOG_KEY } from './helpers';

/** 以前の「1日の新規問題数」の初期値。この枚数を今日学習すると、以前は新規カードが出なくなった */
const NEW_CARDS_STUDIED_TODAY = 15;

/**
 * 今日すでに新規カードを NEW_CARDS_STUDIED_TODAY 枚学習し、期限の来た復習がない状態にする（アプリを開く前に呼ぶ）。
 * 学習済みにするのは図記号デッキのカードだけで、ほかのデッキは未学習のまま残る
 */
async function seedNewCardsStudiedToday(page: Page): Promise<void> {
  await page.addInitScript(
    ([stateKey, logKey, count]) => {
      const now = new Date();
      const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      const ids = Array.from(
        { length: Number(count) },
        (_, i) => `sym-${String(i + 1).padStart(3, '0')}`,
      );
      window.localStorage.setItem(
        String(stateKey),
        JSON.stringify({
          version: 1,
          updatedAt: now.toISOString(),
          cards: Object.fromEntries(
            ids.map((id) => [
              id,
              {
                due: nextWeek.toISOString(),
                stability: 7,
                difficulty: 5,
                scheduled_days: 7,
                learning_steps: 0,
                reps: 1,
                lapses: 0,
                state: 2,
                last_review: now.toISOString(),
              },
            ]),
          ),
        }),
      );
      window.localStorage.setItem(
        String(logKey),
        JSON.stringify(
          ids.map((id) => ({
            id: `${now.getTime()}-${id}`,
            ts: now.toISOString(),
            cardId: id,
            deckId: 'symbols',
            rating: 3,
            correct: true,
            elapsedMs: 1000,
            source: 'pwa',
          })),
        ),
      );
    },
    [FSRS_STATE_KEY, STUDY_LOG_KEY, NEW_CARDS_STUDIED_TODAY],
  );
}

/** 学習画面にだけ出る「終了」ボタンで、学習が始まったことを確かめる */
async function expectStudyStarted(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: /^終了/ })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedNewCardsStudiedToday(page);
  await openApp(page);
});

test('今日すでに新規カードを多く学習していても、ホームの開始ボタンから未学習カードの学習を始められる', async ({
  page,
}) => {
  const startButton = page.locator('main button.btn-volt').first();
  await expect(startButton).toBeEnabled();
  await expect(startButton).toContainText('学習を開始');
  await expect(startButton).toContainText('25問');

  await startButton.click();
  await expectStudyStarted(page);
});

test('今日すでに新規カードを多く学習していても、未学習カードが残るデッキのボタンから学習を始められる', async ({
  page,
}) => {
  await page.getByRole('button', { name: /頻出計算/ }).click();
  await expectStudyStarted(page);
});
