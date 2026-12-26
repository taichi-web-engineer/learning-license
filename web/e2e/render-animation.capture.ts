import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  diagramFileName,
  RENDER_ENV,
  stateFileName,
} from '../../scripts/render_animation.mjs';
import type { AnswerAnimationId } from '../src/types';
import { openAnimationAnswer, TIMER_SETTLE_SECONDS } from './animation-cards';
import { waitForFonts } from './fonts';

/**
 * 検査ではなく、scripts/render_animation.mjs が図解の各状態を PNG に書き出すための実行。
 * playwright.render.config.ts だけがこのファイルを実行する
 */
const animationId = process.env[RENDER_ENV.id] as AnswerAnimationId;
const outDir = process.env[RENDER_ENV.out] as string;
const diagramOnly = process.env[RENDER_ENV.diagramOnly] === '1';
const clickSequences = JSON.parse(process.env[RENDER_ENV.clicks] as string) as {
  name: string;
  count: number;
}[][];

const buttonLabel = async (button: Locator) =>
  (await button.getAttribute('aria-label')) ?? (await button.innerText());

/** block 内の、名前に name を含むただ 1 つの押せる操作ボタンを返す。なければ、図解にあるボタンの名前を添えて例外を投げる */
async function findClickTarget(block: Locator, name: string) {
  const matches = block.getByRole('button', { name });
  const count = await matches.count();
  if (count !== 1) {
    const labels = await Promise.all(
      (await (count ? matches : block.getByRole('button')).all()).map(
        buttonLabel,
      ),
    );
    throw new Error(
      count
        ? `--clicks のボタン名 "${name}" が複数の操作ボタンに一致します: ${labels.join(' / ')}`
        : `--clicks のボタン名 "${name}" に一致する操作ボタンがありません（図解 ${animationId} のボタン: ${labels.join(' / ') || 'なし'}）`,
    );
  }
  if (!(await matches.isEnabled())) {
    throw new Error(
      `--clicks のボタン名 "${name}" に一致する操作ボタン（${await buttonLabel(matches)}）は無効化されていて押せません`,
    );
  }
  return matches;
}

test.use({
  // 画面の下端に貼りつく「次へ」のバーが図解に重ならないよう、解答画面の全体が収まる高さにする
  viewport: { width: Number(process.env[RENDER_ENV.width]), height: 2400 },
  deviceScaleFactor: 2,
});

/** page の図解の状態を、連番の PNG として書き出していく関数群を返す */
function createWriter(page: Page) {
  let index = 0;
  /** block（diagramOnly なら、その中の図だけ）を撮り、previous と違う絵なら次の連番の PNG として書き出す。撮った絵を返す */
  const capture = async (block: Locator, label: string, previous?: Buffer) => {
    // 遅れて読み込む図解（3D）の読み込み中や読み込み失敗の表示を、図解として書き出さない
    await expect(block.getByText(/読み込み中/)).toHaveCount(0);
    await expect(block.getByText(/表示できません/)).toHaveCount(0);
    await waitForFonts(page);
    const target = diagramOnly ? block.getByRole('img') : block;
    const png = await target.screenshot({ type: 'png' });
    if (!previous?.equals(png)) {
      const fileName = diagramOnly
        ? diagramFileName(index)
        : stateFileName(animationId, index, label);
      writeFileSync(path.join(outDir, fileName), png);
      index += 1;
    }
    return png;
  };
  /** block で press を実行し、その直後と、タイマーで進んだ先（直後と絵が違うときだけ）を書き出す */
  const captureAfter = async (
    block: Locator,
    label: string,
    press: () => Promise<void>,
  ) => {
    // 前の操作で進めた分だけページの時計は先にあるので、ページの時刻を基準に止める。
    // 時刻を読んでから止めるまでに時計が追い越さないよう、余裕をもって先の時刻にする
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 10_000));
    await press();
    // 止めた時計では描画のフレームも進まないので、押した結果を描く 2 フレーム分だけ進める
    await page.clock.runFor(32);
    const pressed = await capture(block, label);
    // タイマーが次のタイマーを予約する図解でも最後まで進むよう、1秒ずつ区切って描画を挟む
    for (let second = 0; second < TIMER_SETTLE_SECONDS; second++) {
      await page.clock.runFor(1000);
    }
    await capture(block, `${label}-${TIMER_SETTLE_SECONDS}秒後`, pressed);
    await page.clock.resume();
  };
  return { capture, captureAfter, written: () => index };
}

test(`図解 ${animationId} の各状態を PNG に書き出す`, async ({ page }) => {
  const open = async () =>
    (await openAnimationAnswer(page, animationId)).diagramBlock;
  const { capture, captureAfter, written } = createWriter(page);

  // 押した直後の状態を撮る前に、図解のタイマー（漏電遮断器の動作など）が先の状態へ進めないよう、時計を操作できるようにする
  await page.clock.install();
  const initial = await open();
  const buttonCount = await initial.getByRole('button').count();
  await capture(initial, 'initial');

  for (let i = 0; i < buttonCount; i++) {
    // ほかのボタンを押した影響を残さないよう、ボタンを押した後は初期表示から開き直す
    const block = written() === 1 ? initial : await open();
    const button = block.getByRole('button').nth(i);
    if (!(await button.isEnabled())) continue;
    await captureAfter(block, await buttonLabel(button), () => button.click());
  }

  for (const sequence of clickSequences) {
    const block = await open();
    const label = sequence
      .map(({ name, count }) => `${name}-x${count}`)
      .join('-');
    await captureAfter(block, label, async () => {
      for (const { name, count } of sequence) {
        for (let n = 0; n < count; n++) {
          // 押すたびに名前や押せるかどうかが変わるボタンがあるので、毎回探し直す
          await (await findClickTarget(block, name)).click();
          // 止めた時計では描画のフレームも進まないので、押した結果を次の操作の前に描かせる
          await page.clock.runFor(32);
        }
      }
    });
  }
});
