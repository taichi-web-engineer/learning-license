import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { parse as parseYaml } from 'yaml';
import { extractExamTargets } from '../src/lib/examTargets';
import { CARDS_DIR, FSRS_STATE_KEY, openApp, STUDY_LOG_KEY } from './helpers';

const PROFILE_EXAM_TARGETS = extractExamTargets(
  parseYaml(
    readFileSync(
      path.resolve(import.meta.dirname, '../../profile.yaml'),
      'utf8',
    ),
  ),
);

const ALL_CARD_IDS: string[] = readdirSync(CARDS_DIR)
  .filter((file) => file.endsWith('.json'))
  .flatMap((file) =>
    JSON.parse(readFileSync(path.join(CARDS_DIR, file), 'utf8')).cards.map(
      (card: { id: string }) => card.id,
    ),
  );
/** 期限を近くに置くカード（配線図記号デッキ） */
const SOON_DUE_CARD_ID = 'sym-001';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * アプリの時計を `now` に固定し、全カードを学習済み（期限は1週間後）にしてホームを開く。
 * 未学習カードも期限の来た復習もないので、開始ボタンは「今日の学習は完了」で押せない。
 * `soonDueInMs` を渡すと、配線図記号の1枚だけ期限を `now` のその時間後にする。
 * 今日の学習記録を1件入れる（日付が変わると今日の実績から外れる）
 */
async function openHomeWithAllCardsStudied(
  page: Page,
  now: Date,
  soonDueInMs?: number,
): Promise<void> {
  await page.clock.install({ time: now });
  await page.addInitScript(
    ([stateKey, logKey, ids, nowMs, farDueMs, soonId, soonDueMs]) => {
      const nowIso = new Date(nowMs).toISOString();
      window.localStorage.setItem(
        stateKey,
        JSON.stringify({
          version: 1,
          updatedAt: nowIso,
          cards: Object.fromEntries(
            ids.map((id) => [
              id,
              {
                due: new Date(
                  id === soonId && soonDueMs !== null ? soonDueMs : farDueMs,
                ).toISOString(),
                stability: 7,
                difficulty: 5,
                scheduled_days: 7,
                learning_steps: 0,
                reps: 1,
                lapses: 0,
                state: 2,
                last_review: nowIso,
              },
            ]),
          ),
        }),
      );
      window.localStorage.setItem(
        logKey,
        JSON.stringify([
          {
            id: `${nowMs}-${soonId}`,
            ts: nowIso,
            cardId: soonId,
            deckId: 'symbols',
            rating: 3,
            correct: true,
            elapsedMs: 1000,
            source: 'pwa',
          },
        ]),
      );
    },
    [
      FSRS_STATE_KEY,
      STUDY_LOG_KEY,
      ALL_CARD_IDS,
      now.getTime(),
      now.getTime() + 7 * DAY_MS,
      SOON_DUE_CARD_ID,
      soonDueInMs === undefined ? null : now.getTime() + soonDueInMs,
    ] as const,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
}

function startButton(page: Page) {
  return page.locator('main button.btn-volt').first();
}

/** 期限の来た1枚が、開始ボタンと配線図記号デッキの復習件数に入っている */
async function expectOneReviewReady(page: Page): Promise<void> {
  await expect(startButton(page)).toBeEnabled();
  await expect(startButton(page)).toContainText('学習を開始');
  await expect(startButton(page)).toContainText('要復習');
  await expect(startButton(page)).toContainText('1問');
  await expect(page.getByRole('button', { name: /配線図記号/ })).toContainText(
    '要復習 1',
  );
}

async function expectStudyDoneForToday(page: Page): Promise<void> {
  await expect(startButton(page)).toBeDisabled();
  await expect(startButton(page)).toContainText('今日の学習は完了');
}

test('ホームを表示したまま復習期限が来ると、復習件数に入り開始ボタンが押せるようになる', async ({
  page,
}) => {
  await openHomeWithAllCardsStudied(
    page,
    new Date('2026-12-20T09:20:00+09:00'),
    10 * MINUTE_MS,
  );
  await expectStudyDoneForToday(page);

  await page.clock.runFor(9 * MINUTE_MS);
  await expectStudyDoneForToday(page);

  await page.clock.runFor(MINUTE_MS);
  await expectOneReviewReady(page);
});

const RESUME_EVENTS = [
  { name: 'visibilitychange', target: 'document' },
  { name: 'focus', target: 'window' },
  { name: 'pageshow', target: 'window' },
] as const;

for (const { name, target } of RESUME_EVENTS) {
  test(`日付が変わっていなくても、アプリが画面に戻ったとき（${name}）は現在時刻で復習を数え直す`, async ({
    page,
  }) => {
    await openHomeWithAllCardsStudied(
      page,
      new Date('2026-12-20T09:20:00+09:00'),
      10 * MINUTE_MS,
    );

    // バックグラウンドでタイマーが止まっていた状況にするため、タイマーを動かさずに時刻だけ進める
    await page.clock.setSystemTime(new Date('2026-12-20T09:40:00+09:00'));
    await expectStudyDoneForToday(page);

    await page.evaluate(
      ([eventName, eventTarget]) => {
        (eventTarget === 'document' ? document : window).dispatchEvent(
          new Event(eventName),
        );
      },
      [name, target] as const,
    );
    await expectOneReviewReady(page);
  });
}

test('次の復習期限が先でも、ローカルの 0:00 で今日の集計が切り替わる', async ({
  page,
}) => {
  await openHomeWithAllCardsStudied(
    page,
    new Date('2026-12-20T23:59:00+09:00'),
  );
  const todayLabel = page.getByText(/^12\/2\d$/);
  const todayAccuracy = page.getByText(/^正答率/);
  await expect(todayLabel).toHaveText('12/20');
  await expect(todayAccuracy).toBeVisible();

  await page.clock.runFor(2 * MINUTE_MS);
  await expect(todayLabel).toHaveText('12/21');
  await expect(todayAccuracy).toBeHidden();
});

test('ホーム画面の学科・技能カウントダウンに profile.yaml の目標日と残日数が反映される', async ({
  page,
}) => {
  const now = new Date('2026-12-20T09:20:00+09:00');
  await openHomeWithAllCardsStudied(page, now);

  const expectedDays = (dateStr: string) =>
    Math.max(
      0,
      Math.ceil(
        (new Date(`${dateStr}T00:00:00+09:00`).getTime() - now.getTime()) /
          DAY_MS,
      ),
    );

  const panels = [
    ['学科試験まで', PROFILE_EXAM_TARGETS.gakka],
    ['技能試験まで', PROFILE_EXAM_TARGETS.ginou],
  ] as const;

  for (const [label, targetDate] of panels) {
    const panel = page
      .locator('section')
      .first()
      .locator('div', { hasText: new RegExp(`^${label}`) })
      .first();
    await expect(panel).toContainText(targetDate);
    await expect(panel).toContainText(`${expectedDays(targetDate)}日`);
  }
});
