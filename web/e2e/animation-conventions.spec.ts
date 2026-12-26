import { expect, type Locator, test } from '@playwright/test';
import {
  DIAGRAM_WIDTH_PX,
  MIN_DIAGRAM_TEXT_PX,
} from '../src/components/animations/animationTheme';
import { ANSWER_ANIMATION_IDS, type AnswerAnimationId } from '../src/types';
import {
  ANIMATION_TEST_TIMEOUT_MS,
  checkAfterEachButtonPress,
  openAnimationAnswer,
} from './animation-cards';

/** タブと、入／切などの切り替えを合わせた、図解のボタンの上限（ユーザーの指示） */
const MAX_BUTTONS = 4;

/** MIN_DIAGRAM_TEXT_PX ができる前に描いた、小さい文字の残る図解。描き直したものはここから外し、新しい図解は足さない */
const SMALL_TEXT_IDS: readonly AnswerAnimationId[] = [
  'hotaru-switch',
  'kakunin-switch',
  'three-way-switch',
  'four-way-switch',
  'delay-switch',
  'double-pole-switch',
  'lock-outlet',
  'auto-switch',
  'ring-sleeve-crimp',
  'ring-sleeve-matrix',
  'outlet-polarity',
  'pilot-lamp-modes',
  'nonoji-bend',
  'clamp-meter',
  'megger-test',
  'earth-tester-epc',
  'motor-reverse',
  'metal-conduit-eddy',
  'grounding-d-class',
  'elcb-trip',
  'ampacity-derating',
  'parallel-resistance',
  'wire-resistance-dim',
  'single-phase-2vs3',
  'single-phase-3wire-break',
  'ac-impedance-triangle',
];

test.describe.configure({ timeout: ANIMATION_TEST_TIMEOUT_MS });
test.use({ viewport: { width: 375, height: 812 } });

/** SVG の中で、いちばん小さい文字の、画面での実寸（px）。文字がなければ Infinity */
const minSvgTextPx = (diagramBlock: Locator) =>
  diagramBlock.locator('svg text, svg tspan').evaluateAll((elements) =>
    Math.min(
      ...elements
        .filter((element) =>
          [...element.childNodes].some(
            (node) => node instanceof Text && node.data.trim(),
          ),
        )
        .map((element) => {
          const matrix = (element as SVGTextContentElement).getScreenCTM();
          if (!matrix) return Number.POSITIVE_INFINITY;
          const fontSize = Number.parseFloat(
            getComputedStyle(element).fontSize,
          );
          return fontSize * Math.hypot(matrix.a, matrix.b);
        }),
    ),
  );

for (const animationId of ANSWER_ANIMATION_IDS) {
  test(`図解 ${animationId} は、ボタンの数、文字の大きさ、ID の付け方の決まりを満たす`, async ({
    page,
  }) => {
    // 図解のタイマー（遅延スイッチのカウントダウンなど）を、待たずに進められるようにする
    await page.clock.install();
    const { context, diagramBlock } = await openAnimationAnswer(
      page,
      animationId,
    );
    let minTextPx = Number.POSITIVE_INFINITY;
    const check = async (state: string) => {
      expect(
        await diagramBlock.getByRole('button').count(),
        `${state}: 図解のボタンが多すぎる`,
      ).toBeLessThanOrEqual(MAX_BUTTONS);
      minTextPx = Math.min(minTextPx, await minSvgTextPx(diagramBlock));
    };
    await check(`${context}/初期表示`);
    await checkAfterEachButtonPress(page, diagramBlock, context, check);

    // canvas で描く図解だけを確かめる spec は、ID で対象を選ぶ（CANVAS_ANIMATION_IDS）
    const canvasWidths = await diagramBlock
      .locator('canvas')
      .evaluateAll((canvases) => canvases.map((canvas) => canvas.clientWidth));
    expect(
      canvasWidths.length > 0,
      `${context}: canvas で描く図解だけ、ID の末尾を -3d にする`,
    ).toBe(animationId.endsWith('-3d'));
    // canvas の中の文字は測れないので、文字の大きさを決めるもとにした幅を確かめる
    for (const width of canvasWidths) {
      expect(
        width,
        `${context}: 図が狭く、3D のラベルが下限より小さくなる`,
      ).toBeGreaterThanOrEqual(DIAGRAM_WIDTH_PX);
    }

    if (SMALL_TEXT_IDS.includes(animationId)) {
      expect(
        minTextPx,
        `${context}: 小さい文字がなくなったので、SMALL_TEXT_IDS から外す`,
      ).toBeLessThan(MIN_DIAGRAM_TEXT_PX);
    } else {
      expect(
        minTextPx,
        `${context}: 図の中の文字が小さすぎる（viewBox の幅が 360 なら、fontSize は 15 以上にする）`,
      ).toBeGreaterThanOrEqual(MIN_DIAGRAM_TEXT_PX);
    }
  });
}
