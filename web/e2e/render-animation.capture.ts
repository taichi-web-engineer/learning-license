import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Locator, test } from '@playwright/test';
import { RENDER_ENV, stateFileName } from '../../scripts/render_animation.mjs';
import type { AnswerAnimationId } from '../src/types';
import { openAnimationAnswer, TIMER_SETTLE_SECONDS } from './animation-cards';
import { waitForFonts } from './fonts';

/**
 * 検査ではなく、scripts/render_animation.mjs が図解の各状態を PNG に書き出すための実行。
 * playwright.render.config.ts だけがこのファイルを実行する
 */
const animationId = process.env[RENDER_ENV.id] as AnswerAnimationId;
const outDir = process.env[RENDER_ENV.out] as string;

test.use({
  // 画面の下端に貼りつく「次へ」のバーが図解に重ならないよう、解答画面の全体が収まる高さにする
  viewport: { width: Number(process.env[RENDER_ENV.width]), height: 2400 },
  deviceScaleFactor: 2,
});

test(`図解 ${animationId} の各状態を PNG に書き出す`, async ({ page }) => {
  const open = async () =>
    (await openAnimationAnswer(page, animationId)).diagramBlock;
  let index = 0;
  /** block を撮り、previous と違う絵なら次の連番の PNG として書き出す。撮った絵を返す */
  const capture = async (block: Locator, label: string, previous?: Buffer) => {
    // 遅れて読み込む図解（3D）の読み込み中や読み込み失敗の表示を、図解として書き出さない
    await expect(block.getByText(/読み込み中/)).toHaveCount(0);
    await expect(block.getByText(/表示できません/)).toHaveCount(0);
    await waitForFonts(page);
    const png = await block.screenshot({ type: 'png' });
    if (!previous?.equals(png)) {
      writeFileSync(
        path.join(outDir, stateFileName(animationId, index, label)),
        png,
      );
      index += 1;
    }
    return png;
  };

  // 押した直後の状態を撮る前に、図解のタイマー（漏電遮断器の動作など）が先の状態へ進めないよう、時計を操作できるようにする
  await page.clock.install();
  const initial = await open();
  const buttonCount = await initial.getByRole('button').count();
  await capture(initial, 'initial');

  for (let i = 0; i < buttonCount; i++) {
    // ほかのボタンを押した影響を残さないよう、ボタンを押した後は初期表示から開き直す
    const block = index === 1 ? initial : await open();
    const button = block.getByRole('button').nth(i);
    if (!(await button.isEnabled())) continue;
    const label =
      (await button.getAttribute('aria-label')) ?? (await button.innerText());
    // 前のボタンで進めた分だけページの時計は先にあるので、ページの時刻を基準に止める。
    // 時刻を読んでから止めるまでに時計が追い越さないよう、余裕をもって先の時刻にする
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 10_000));
    await button.click();
    // 止めた時計では描画のフレームも進まないので、押した結果を描く 2 フレーム分だけ進める
    await page.clock.runFor(32);
    const pressed = await capture(block, label);
    // タイマーが次のタイマーを予約する図解でも最後まで進むよう、1秒ずつ区切って描画を挟む
    for (let second = 0; second < TIMER_SETTLE_SECONDS; second++) {
      await page.clock.runFor(1000);
    }
    await capture(block, `${label}-${TIMER_SETTLE_SECONDS}秒後`, pressed);
    await page.clock.resume();
  }
});
