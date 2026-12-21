import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { CARDS_DIR, FSRS_STATE_KEY, openApp, STUDY_LOG_KEY } from './helpers';

/** 配線図記号デッキの全カード。以前の「1日の新規問題数」の初期値（15枚）より多い */
const SYMBOL_CARD_IDS: string[] = JSON.parse(
  readFileSync(path.join(CARDS_DIR, 'symbols.json'), 'utf8'),
).cards.map((card: { id: string }) => card.id);

/**
 * 今日、配線図記号デッキの全カードを新規カードとして学習し終え、期限の来た復習がない状態にする（アプリを開く前に呼ぶ）。
 * 以前は、この枚数を今日学習すると新規カードが出なくなり、学習済みのカードだけのデッキは押しても学習が始まらなかった。
 * ほかのデッキは未学習のまま残る
 */
async function seedNewCardsStudiedToday(page: Page): Promise<void> {
  await page.addInitScript(
    ([stateKey, logKey, ids]) => {
      const now = new Date();
      const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      window.localStorage.setItem(
        stateKey,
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
        logKey,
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
    [FSRS_STATE_KEY, STUDY_LOG_KEY, SYMBOL_CARD_IDS] as const,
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

test('デッキのカードをすべて学習済みで期限の来た復習がなくても、そのデッキのボタンから学習を始められる', async ({
  page,
}) => {
  await page.getByRole('button', { name: /配線図記号/ }).click();
  await expectStudyStarted(page);
});
