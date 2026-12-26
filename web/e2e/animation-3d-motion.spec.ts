import { expect, type Locator, type Page, test } from '@playwright/test';
import { FLOW_TAB } from '../src/components/animations/practiceBoardTexts';
import {
  ANIMATION_TEST_TIMEOUT_MS,
  CANVAS_ANIMATION_IDS,
  openAnimationAnswer,
  pauseClock,
  REDRAW_MS,
} from './animation-cards';

/**
 * canvas の中の絵は DOM から読めず、ほかの spec は canvas が壊れていても通るので、ここでは絵（PNG）どうしを比べる。
 * 同じ状態の絵はバイト単位で一致する。時計を止めて、進めた分だけ動かすので、絵の差は操作か進めた時間だけで生じる
 */

/** 電流の粒が動き続けるタブ。ほかのタブは、動きが終わって止まるものとして確かめる */
const FLOW_TABS = [FLOW_TAB.label];

test.describe.configure({ timeout: ANIMATION_TEST_TIMEOUT_MS });
test.use({
  viewport: { width: 375, height: 812 },
  reducedMotion: 'no-preference',
});

async function openWithStoppedClock(
  page: Page,
  animationId: (typeof CANVAS_ANIMATION_IDS)[number],
) {
  await page.clock.install();
  const { context, diagramBlock } = await openAnimationAnswer(
    page,
    animationId,
  );
  // 解答欄が出るときの CSS の動きは、終わった後も、図の画素をわずかに変える。動きを減らす設定の絵と比べられるよう、止めておく
  await page.addStyleTag({ content: '* { animation: none !important; }' });
  const canvas = diagramBlock.locator('canvas');
  // 図は画面に入るまで動かないので、入ったことが図の側に伝わってから時計を止める
  await canvas.scrollIntoViewIfNeeded();
  await expect(canvas).toBeInViewport();
  await pauseClock(page);
  return {
    context,
    canvas,
    tabs: await diagramBlock.getByRole('button').allInnerTexts(),
    snap: () => canvas.screenshot({ type: 'png' }),
    async select(tab: string) {
      await diagramBlock
        .getByRole('button', { name: tab, exact: true })
        .click();
      await page.clock.runFor(REDRAW_MS);
    },
  };
}

/**
 * 終わりのある動きが必ず終わる 2.5 秒後まで進める。終わり際まで 1 コマで飛ばす
 * （毎コマ描かせると、GPU のない環境では 1 回に数十秒かかることがある）
 */
async function settle(page: Page): Promise<void> {
  await page.clock.fastForward(1400);
  await page.clock.runFor(1100);
}

/** 端末のメモリ不足や、アプリの切り替えで起きる WebGL の描画の消失と復旧を起こす */
async function loseAndRestoreWebGl(canvas: Locator): Promise<void> {
  const webGl = await canvas.evaluateHandle((element: HTMLCanvasElement) => {
    // 描画を失っている間は getExtension が null を返すので、失う前に取っておく
    const extension = element
      .getContext('webgl2')
      ?.getExtension('WEBGL_lose_context');
    if (!extension) throw new Error('WEBGL_lose_context を使えない');
    return {
      run: (method: 'loseContext' | 'restoreContext', event: string) =>
        new Promise<void>((resolve) => {
          element.addEventListener(event, () => resolve(), { once: true });
          extension[method]();
        }),
    };
  });
  // ブラウザが復旧を許すのは消失のイベントを配り終えた後なので、別々の evaluate に分ける
  await webGl.evaluate(({ run }) => run('loseContext', 'webglcontextlost'));
  await webGl.evaluate(({ run }) =>
    run('restoreContext', 'webglcontextrestored'),
  );
  await webGl.dispose();
}

for (const animationId of CANVAS_ANIMATION_IDS) {
  test(`3D 図解 ${animationId} は、タブを替えると動きが始まって終わりの絵で止まり、WebGL の描画が失われて復旧してもその絵に戻る`, async ({
    page,
  }) => {
    const { context, canvas, tabs, snap, select } = await openWithStoppedClock(
      page,
      animationId,
    );
    const endingTabs = tabs.filter((tab) => !FLOW_TABS.includes(tab));
    expect(endingTabs.length).toBeGreaterThan(1);

    // 動きを減らす設定では、動きの途中を見せずに終わりの絵を出す
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const endings: { tab: string; ending: Buffer }[] = [];
    for (const tab of endingTabs) {
      await select(tab);
      endings.push({ tab, ending: await snap() });
    }

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const { tab, ending } of endings) {
      const state = `${context}/${tab}`;
      const isEnding = async () => ending.equals(await snap());
      await select(tab);
      expect(await isEnding(), `${state}: 切り替えた直後から終わりの絵`).toBe(
        false,
      );
      await settle(page);
      expect(await isEnding(), `${state}: 動いた後は終わりの絵`).toBe(true);

      await loseAndRestoreWebGl(canvas);
      await page.clock.runFor(REDRAW_MS);
      expect(await isEnding(), `${state}: 復旧した後も終わりの絵`).toBe(true);
    }
  });

  test(`3D 図解 ${animationId} は、電気の流れのタブで、電流の粒が動き続ける`, async ({
    page,
  }) => {
    const { context, tabs, snap, select } = await openWithStoppedClock(
      page,
      animationId,
    );
    for (const tab of tabs.filter((name) => FLOW_TABS.includes(name))) {
      await select(tab);
      // ほかのタブの動きが終わる長さを過ぎても、動きが続いていることを確かめる
      await settle(page);
      const before = await snap();
      await page.clock.runFor(REDRAW_MS);
      expect(before.equals(await snap()), `${context}/${tab}: 同じ絵`).toBe(
        false,
      );
    }
  });

  test(`3D 図解 ${animationId} は、どのタブでも、横にドラッグすると向きが変わる`, async ({
    page,
  }) => {
    const { context, canvas, tabs, snap, select } = await openWithStoppedClock(
      page,
      animationId,
    );
    const drag = (dx: number) =>
      canvas.dragTo(canvas, {
        sourcePosition: { x: 170, y: 100 },
        targetPosition: { x: 170 + dx, y: 100 },
      });
    for (const tab of tabs) {
      await select(tab);
      const before = await snap();
      await drag(-60);
      expect(before.equals(await snap()), `${context}/${tab}: 同じ絵`).toBe(
        false,
      );
      // 次のタブも、回せる範囲の端に当たらない向きから始める
      await drag(60);
    }
  });
}
