import { expect, type Page, type Route, test } from '@playwright/test';
import {
  assertScreenUiAndA11y,
  openApp,
  readStoredLogCount,
  startStudySession,
} from './helpers';

const SYNC_CONFIG_KEY = 'denko2_sync_config_v1';
const REMOTE_LOG_PATH = 'progress/study_log.jsonl';
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': '*',
};

/** GitHub の contents API を模したリポジトリ。古い sha での書き込みは本物と同じく 409 で断る */
class FakeGitHub {
  /** 値を入れると、以後の要求をこのエラー本文で断る */
  errorBody: string | null = null;
  requestCount = 0;
  private readonly files = new Map<string, { sha: string; content: string }>();
  private gate: Promise<void> = Promise.resolve();

  async install(page: Page): Promise<void> {
    await page.route('https://api.github.com/**', (route) =>
      this.respond(route),
    );
  }

  /** 以後の要求への応答を、返した関数を呼ぶまで止める */
  hold(): () => void {
    let release = () => {};
    this.gate = new Promise((resolve) => {
      release = resolve;
    });
    return release;
  }

  syncedAnswerCount(): number {
    const content = this.files.get(REMOTE_LOG_PATH)?.content ?? '';
    return Buffer.from(content, 'base64')
      .toString('utf8')
      .split('\n')
      .filter(Boolean).length;
  }

  private async respond(route: Route): Promise<void> {
    const request = route.request();
    if (request.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: CORS_HEADERS });
    this.requestCount++;
    await this.gate;
    if (this.errorBody !== null)
      return route.fulfill({
        status: 500,
        headers: CORS_HEADERS,
        body: this.errorBody,
      });

    const filePath = new URL(request.url()).pathname.split('/contents/')[1];
    const file = this.files.get(filePath);
    if (request.method() === 'GET')
      return route.fulfill({
        status: file ? 200 : 404,
        headers: CORS_HEADERS,
        json: file ?? {},
      });

    const { sha, content } = request.postDataJSON();
    if (sha !== file?.sha)
      return route.fulfill({ status: 409, headers: CORS_HEADERS, json: {} });
    this.files.set(filePath, { sha: `sha-${this.requestCount}`, content });
    return route.fulfill({ status: 200, headers: CORS_HEADERS, json: {} });
  }
}

/** トークンを設定した状態で、1問1答の学習を始める */
async function startSession(
  page: Page,
  github: FakeGitHub,
  { autoSync = true } = {},
): Promise<void> {
  await github.install(page);
  await page.addInitScript(
    ([key, config]) => window.localStorage.setItem(key, config),
    [SYNC_CONFIG_KEY, JSON.stringify({ token: 'e2e-token', autoSync })],
  );
  await openApp(page);
  await page.getByRole('button', { name: /1問1答/ }).click();
  await startStudySession(page);
}

async function answerOneCard(page: Page): Promise<void> {
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
}

async function answerAllCards(page: Page): Promise<void> {
  const completed = page.getByRole('heading', { name: 'お疲れさまでした' });
  await expect(async () => {
    await answerOneCard(page);
    await expect(completed).toBeVisible({ timeout: 1 });
  }).toPass({ intervals: [0] });
}

function homeHeading(page: Page) {
  return page.getByRole('heading', { name: '今日の学習' });
}

async function returnHome(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'ホームに戻る' }).click();
  await expect(homeHeading(page)).toBeVisible();
}

test('結果画面が出ると操作なしで全回答を GitHub に同期し、ホームに戻るときは送り直さない', async ({
  page,
}) => {
  const github = new FakeGitHub();
  await startSession(page, github);
  await answerAllCards(page);

  await expect(page.getByRole('status')).toContainText('同期完了');
  const answered = await readStoredLogCount(page);
  expect(answered).toBeGreaterThan(0);
  expect(github.syncedAnswerCount()).toBe(answered);

  const requestsBeforeExit = github.requestCount;
  await returnHome(page);
  await page.waitForTimeout(300);
  expect(github.requestCount).toBe(requestsBeforeExit);
});

test('起動時の同期が終わらないうちに結果画面へ進んでも、その同期の後に全回答を送る', async ({
  page,
}) => {
  const github = new FakeGitHub();
  const release = github.hold();
  await startSession(page, github);
  await answerAllCards(page);
  await expect(page.getByRole('status')).toHaveText('同期中…');

  release();
  await expect(page.getByRole('status')).toContainText('同期完了');
  expect(github.syncedAnswerCount()).toBe(await readStoredLogCount(page));
});

test('結果画面の同期に失敗すると理由と再試行ボタンが出て、再試行で全回答を送れる', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const github = new FakeGitHub();
  await startSession(page, github);
  // 画面の幅より長い、改行できる位置のないエラー本文
  github.errorBody = 'x'.repeat(200);
  await answerAllCards(page);

  const retry = page.getByRole('button', { name: '同期を再試行' });
  await expect(page.getByRole('status')).toContainText('GitHub読込エラー');
  await expect(retry).toBeVisible();
  const statusOverflow = await page
    .getByRole('status')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(statusOverflow).toBeLessThanOrEqual(0);
  await assertScreenUiAndA11y(page, '320px/session-complete-error');

  github.errorBody = null;
  await retry.click();
  await expect(page.getByRole('status')).toContainText('同期完了');
  await expect(retry).toBeHidden();
  expect(github.syncedAnswerCount()).toBe(await readStoredLogCount(page));
  await assertScreenUiAndA11y(page, '320px/session-complete');
});

test('結果画面の同期に失敗したままホームに戻ると、全回答を送り直す', async ({
  page,
}) => {
  const github = new FakeGitHub();
  await startSession(page, github);
  github.errorBody = 'unavailable';
  await answerAllCards(page);
  await expect(page.getByRole('status')).toContainText('GitHub読込エラー');

  github.errorBody = null;
  await returnHome(page);
  const answered = await readStoredLogCount(page);
  await expect.poll(() => github.syncedAnswerCount()).toBe(answered);
});

test('結果画面を見た後の次の学習を途中で終えても、その回答を同期する', async ({
  page,
}) => {
  const github = new FakeGitHub();
  await startSession(page, github);
  await answerAllCards(page);
  await expect(page.getByRole('status')).toContainText('同期完了');
  await returnHome(page);
  const answeredInFirstSession = await readStoredLogCount(page);

  await startStudySession(page);
  await answerOneCard(page);
  await page.keyboard.press('Escape');
  await expect(homeHeading(page)).toBeVisible();
  await expect
    .poll(() => github.syncedAnswerCount())
    .toBe(answeredInFirstSession + 1);
});

test('自動同期がオフなら、結果画面で同期せず、同期の状態も出さない', async ({
  page,
}) => {
  const github = new FakeGitHub();
  await startSession(page, github, { autoSync: false });
  await answerAllCards(page);

  await expect(page.getByRole('status')).toHaveCount(0);
  await returnHome(page);
  await page.waitForTimeout(300);
  expect(github.requestCount).toBe(0);
});
