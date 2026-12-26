import { expect, type Page, test } from '@playwright/test';
import { ANSWER_ANIMATION_IDS } from '../src/types';
import {
  ANIMATION_TEST_TIMEOUT_MS,
  openAnimationAnswer,
  revealAnswer,
} from './animation-cards';
import {
  openApp,
  photoExpandButton,
  seedDueCard,
  startStudySession,
} from './helpers';
import { waitForImageLoaded } from './image-loading';

interface HorizontalEdges {
  left: number;
  right: number;
}

interface BoxEdges extends HorizontalEdges {
  top: number;
  bottom: number;
  width: number;
  height: number;
}

interface DiagramFitSnapshot {
  scrollWidth: number;
  innerWidth: number;
  cardInner: HorizontalEdges;
  diagram: BoxEdges;
}

interface MediaAlignmentSnapshot {
  cardInner: HorizontalEdges;
  explanation: HorizontalEdges;
  diagram: BoxEdges | null;
  heading: {
    leftEdge: number;
    rowRight: number;
    buttonsMinLeft: number;
    buttonsMaxRight: number;
  } | null;
  animationCaption: HorizontalEdges | null;
  photo: BoxEdges;
  photoCaption: HorizontalEdges | null;
}

interface ExpandBadgeSnapshot {
  button: BoxEdges;
  image: BoxEdges;
  icon: BoxEdges;
  label: BoxEdges;
  labelVisible: boolean;
}

interface FocusOutlineSnapshot {
  focused: boolean;
  focusVisible: boolean;
  outlineStyle: string;
  outlineWidth: number;
  clippedSides: string[];
}

async function openCardAnswerWithPhoto(
  page: Page,
  cardId: string,
): Promise<void> {
  await seedDueCard(page, cardId);
  await openApp(page);
  await startStudySession(page);
  await revealAnswer(page);
  const expandButton = photoExpandButton(page);
  await expect(expandButton).toBeVisible();
  await waitForImageLoaded(expandButton.locator('img'));
}

async function tabToPhotoExpandButton(page: Page): Promise<void> {
  const expandButton = photoExpandButton(page);
  await expandButton.scrollIntoViewIfNeeded();
  // 先頭から Tab で順送りして実操作と同じ :focus-visible を発生させる
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (await expandButton.evaluate((el) => document.activeElement === el)) {
      return;
    }
  }
  throw new Error('Tab キーで写真の拡大ボタンへフォーカスできませんでした');
}

function measureDiagramFitInBrowser(): DiagramFitSnapshot {
  const section = document.querySelector<HTMLElement>(
    'section.instrument-panel',
  );
  if (!section) throw new Error('解答カードが見つかりません');
  const secRect = section.getBoundingClientRect();
  const secStyle = getComputedStyle(section);
  const diagram = section.querySelector<Element>(
    '[data-answer-animation] svg[role="img"], [data-answer-animation] canvas[role="img"]',
  );
  if (!diagram) throw new Error('図解要素が見つかりません');
  return {
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    cardInner: {
      left: secRect.left + Number.parseFloat(secStyle.borderLeftWidth),
      right: secRect.right - Number.parseFloat(secStyle.borderRightWidth),
    },
    diagram: diagram.getBoundingClientRect().toJSON() as BoxEdges,
  };
}

function measureMediaAlignmentInBrowser(): MediaAlignmentSnapshot {
  const contentEdges = (el: Element): HorizontalEdges => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return {
      left:
        r.left +
        Number.parseFloat(s.borderLeftWidth) +
        Number.parseFloat(s.paddingLeft),
      right:
        r.right -
        Number.parseFloat(s.borderRightWidth) -
        Number.parseFloat(s.paddingRight),
    };
  };

  const section = document.querySelector<HTMLElement>(
    'section.instrument-panel',
  );
  if (!section) throw new Error('解答カードが見つかりません');
  const secRect = section.getBoundingClientRect();
  const secStyle = getComputedStyle(section);
  const explanationEl = section.querySelector<HTMLElement>(':scope > p');
  if (!explanationEl) throw new Error('解説の段落が見つかりません');

  const animBlock = section.querySelector<HTMLElement>(
    '[data-answer-animation]',
  );
  const diagramEl = animBlock?.querySelector<Element>(
    'svg[role="img"], canvas[role="img"]',
  );
  const headerEl = animBlock?.querySelector<HTMLElement>(':scope > div > div');
  let heading: MediaAlignmentSnapshot['heading'] = null;
  if (headerEl) {
    const headerContent = contentEdges(headerEl);
    const firstChild = headerEl.firstElementChild;
    const icon = firstChild?.querySelector('svg');
    const firstLeft = firstChild
      ? firstChild.getBoundingClientRect().left
      : headerContent.left;
    const iconLeft = icon ? icon.getBoundingClientRect().left : firstLeft;
    const buttons = Array.from(headerEl.querySelectorAll('button')).map((b) =>
      b.getBoundingClientRect(),
    );
    heading = {
      leftEdge: Math.min(firstLeft, iconLeft),
      rowRight: headerContent.right,
      buttonsMinLeft: Math.min(...buttons.map((b) => b.left)),
      buttonsMaxRight: Math.max(...buttons.map((b) => b.right)),
    };
  }

  const animCaptionEl =
    animBlock?.querySelector<HTMLElement>(':scope > div > p');
  const photoButton = Array.from(
    section.querySelectorAll<HTMLButtonElement>('button'),
  ).find((b) => /拡大/.test(b.textContent ?? ''));
  const photoImg = photoButton?.querySelector<HTMLImageElement>('img');
  if (!photoButton || !photoImg) throw new Error('写真が見つかりません');
  const photoBlock = photoButton.closest<HTMLElement>('.instrument-inset');
  const photoCaptionEl = photoBlock?.querySelector<HTMLElement>(':scope > p');

  return {
    cardInner: {
      left: secRect.left + Number.parseFloat(secStyle.borderLeftWidth),
      right: secRect.right - Number.parseFloat(secStyle.borderRightWidth),
    },
    explanation: contentEdges(explanationEl),
    diagram: diagramEl
      ? (diagramEl.getBoundingClientRect().toJSON() as BoxEdges)
      : null,
    heading,
    animationCaption: animCaptionEl ? contentEdges(animCaptionEl) : null,
    photo: photoImg.getBoundingClientRect().toJSON() as BoxEdges,
    photoCaption: photoCaptionEl ? contentEdges(photoCaptionEl) : null,
  };
}

function measureExpandBadgeInBrowser(): ExpandBadgeSnapshot {
  const button = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      'section.instrument-panel button',
    ),
  ).find((b) => /拡大/.test(b.textContent ?? ''));
  if (!button) throw new Error('写真の拡大ボタンが見つかりません');
  const image = button.querySelector<HTMLImageElement>('img');
  const icon = button.querySelector<SVGSVGElement>('svg');
  const labelSpan = Array.from(button.querySelectorAll('span')).find(
    (s) => s.children.length === 0 && s.textContent?.trim() === '拡大',
  );
  if (!image || !icon || !labelSpan) {
    throw new Error('写真・拡大アイコン・拡大ラベルのいずれかがありません');
  }
  const labelStyle = getComputedStyle(labelSpan);
  const labelRect = labelSpan.getBoundingClientRect();
  const labelVisible =
    labelStyle.display !== 'none' &&
    labelStyle.visibility !== 'hidden' &&
    labelStyle.position !== 'absolute' &&
    labelRect.width > 2 &&
    labelRect.height > 2;

  return {
    button: button.getBoundingClientRect().toJSON() as BoxEdges,
    image: image.getBoundingClientRect().toJSON() as BoxEdges,
    icon: icon.getBoundingClientRect().toJSON() as BoxEdges,
    label: labelRect.toJSON() as BoxEdges,
    labelVisible,
  };
}

function measurePhotoFocusOutlineInBrowser(): FocusOutlineSnapshot {
  const button = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      'section.instrument-panel button',
    ),
  ).find((b) => /拡大/.test(b.textContent ?? ''));
  if (!button) throw new Error('写真の拡大ボタンが見つかりません');

  const style = getComputedStyle(button);
  const outlineWidth = Number.parseFloat(style.outlineWidth) || 0;
  const outlineOffset = Number.parseFloat(style.outlineOffset) || 0;
  const btnRect = button.getBoundingClientRect();
  const outset = outlineOffset + outlineWidth;
  const outlineOuter = {
    left: btnRect.left - outset,
    top: btnRect.top - outset,
    right: btnRect.right + outset,
    bottom: btnRect.bottom + outset,
  };
  const clipValues = new Set(['hidden', 'clip', 'scroll', 'auto']);

  const collectAncestorClips = (el: HTMLElement): string[] => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const sides: Array<[boolean, string]> = [
      [
        clipValues.has(cs.overflowX) &&
          outlineOuter.left <
            r.left + Number.parseFloat(cs.borderLeftWidth) - 0.1,
        `left(${tag})`,
      ],
      [
        clipValues.has(cs.overflowX) &&
          outlineOuter.right >
            r.right - Number.parseFloat(cs.borderRightWidth) + 0.1,
        `right(${tag})`,
      ],
      [
        clipValues.has(cs.overflowY) &&
          outlineOuter.top < r.top + Number.parseFloat(cs.borderTopWidth) - 0.1,
        `top(${tag})`,
      ],
      [
        clipValues.has(cs.overflowY) &&
          outlineOuter.bottom >
            r.bottom - Number.parseFloat(cs.borderBottomWidth) + 0.1,
        `bottom(${tag})`,
      ],
    ];
    return sides.filter(([clipped]) => clipped).map(([, name]) => name);
  };

  const clippedSides: string[] = [];
  for (
    let cur = button.parentElement;
    cur && cur !== document.documentElement;
    cur = cur.parentElement
  ) {
    clippedSides.push(...collectAncestorClips(cur));
  }

  return {
    focused: document.activeElement === button,
    focusVisible: button.matches(':focus-visible'),
    outlineStyle: style.outlineStyle,
    outlineWidth,
    clippedSides,
  };
}

test.describe.configure({ timeout: ANIMATION_TEST_TIMEOUT_MS });

test.describe('幅 375px で全図解が 330px 以上で描かれ横スクロールが出ない', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const animationId of ANSWER_ANIMATION_IDS) {
    test(`図解 ${animationId} は幅 330px 以上で解答カード内に収まり横スクロールしない`, async ({
      page,
    }) => {
      await openAnimationAnswer(page, animationId);
      const m = await page.evaluate(measureDiagramFitInBrowser);

      expect(m.diagram.width).toBeGreaterThanOrEqual(330);
      expect(m.diagram.left).toBeGreaterThanOrEqual(m.cardInner.left - 0.5);
      expect(m.diagram.right).toBeLessThanOrEqual(m.cardInner.right + 0.5);
      expect(m.scrollWidth).toBeLessThanOrEqual(m.innerWidth);
    });
  }
});

for (const viewport of [
  { name: '375px', width: 375, height: 812 },
  { name: '768px', width: 768, height: 1024 },
] as const) {
  test.describe(`幅 ${viewport.name} で図・写真・見出し・説明文・caption の左右端がそろう`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const sample of [
      {
        label: '3D 図解つき (rs-009)',
        cardId: 'rs-009',
        hasDiagram: true,
        hasAnimationCaption: true,
      },
      {
        label: 'アイコン見出し 2D 図解つき (law-003)',
        cardId: 'law-003',
        hasDiagram: true,
        hasAnimationCaption: false,
      },
      {
        label: 'アイコン見出し＋複数ボタン 2D 図解つき (rs-016)',
        cardId: 'rs-016',
        hasDiagram: true,
        hasAnimationCaption: false,
      },
      {
        label: '写真のみ (calc-004)',
        cardId: 'calc-004',
        hasDiagram: false,
        hasAnimationCaption: false,
      },
    ] as const) {
      test(`${sample.label} の図・写真がカード内側にそろい、見出し・説明文・caption が解説段落に収まる`, async ({
        page,
      }) => {
        await openCardAnswerWithPhoto(page, sample.cardId);
        const m = await page.evaluate(measureMediaAlignmentInBrowser);

        // 写真そのものの左右端が解答カード枠線のすぐ内側にそろう（自分の枠線 1px 分まで許容）
        expect(m.photo.left).toBeGreaterThanOrEqual(m.cardInner.left - 0.5);
        expect(m.photo.left).toBeLessThanOrEqual(m.cardInner.left + 1.5);
        expect(m.photo.right).toBeLessThanOrEqual(m.cardInner.right + 0.5);
        expect(m.photo.right).toBeGreaterThanOrEqual(m.cardInner.right - 1.5);

        // caption は解説の段落と左端がそろい、右端からはみ出さない
        expect(m.photoCaption).not.toBeNull();
        expect(m.photoCaption?.left).toBeCloseTo(m.explanation.left, 0);
        expect(m.photoCaption?.right).toBeLessThanOrEqual(
          m.explanation.right + 0.5,
        );

        if (sample.hasDiagram) {
          expect(m.diagram).not.toBeNull();
          expect(m.diagram?.left).toBeCloseTo(m.cardInner.left, 0);
          expect(m.diagram?.right).toBeCloseTo(m.cardInner.right, 0);

          // 見出し（前のアイコン含む）は解説の段落と左端がそろい、ボタンも含めて左右にはみ出さない
          expect(m.heading).not.toBeNull();
          expect(m.heading?.leftEdge).toBeCloseTo(m.explanation.left, 0);
          expect(m.heading?.rowRight).toBeLessThanOrEqual(
            m.explanation.right + 0.5,
          );
          expect(m.heading?.buttonsMinLeft).toBeGreaterThanOrEqual(
            m.explanation.left - 0.5,
          );
          expect(m.heading?.buttonsMaxRight).toBeLessThanOrEqual(
            m.explanation.right + 0.5,
          );
        }

        if (sample.hasAnimationCaption) {
          expect(m.animationCaption).not.toBeNull();
          expect(m.animationCaption?.left).toBeCloseTo(m.explanation.left, 0);
          expect(m.animationCaption?.right).toBeLessThanOrEqual(
            m.explanation.right + 0.5,
          );
        }
      });
    }
  });
}

for (const viewport of [
  { name: '375px', width: 375, height: 812 },
  { name: '1280px', width: 1280, height: 800 },
] as const) {
  test.describe(`幅 ${viewport.name} で拡大の印とキーボードのフォーカス枠線を確認する`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('拡大の印と文字が写真と同じ button の中に見えていて写真に重ならない', async ({
      page,
    }) => {
      await openCardAnswerWithPhoto(page, 'rs-009');
      const m = await page.evaluate(measureExpandBadgeInBrowser);

      // 印は写真のすぐ下にあり、写真と重ならない
      expect(m.icon.top).toBeGreaterThanOrEqual(m.image.bottom - 0.5);
      expect(m.labelVisible).toBe(true);
      expect(m.label.top).toBeGreaterThanOrEqual(m.image.bottom - 0.5);
      expect(m.icon.width).toBeGreaterThan(0);
      expect(m.icon.height).toBeGreaterThan(0);

      // 印と文字は button の外周の内側に収まる
      expect(m.icon.left).toBeGreaterThanOrEqual(m.button.left - 0.5);
      expect(m.icon.right).toBeLessThanOrEqual(m.button.right + 0.5);
      expect(m.icon.bottom).toBeLessThanOrEqual(m.button.bottom + 0.5);
      expect(m.label.left).toBeGreaterThanOrEqual(m.button.left - 0.5);
      expect(m.label.right).toBeLessThanOrEqual(m.button.right + 0.5);
      expect(m.label.bottom).toBeLessThanOrEqual(m.button.bottom + 0.5);
    });

    test('Tab で写真の button へ移ると枠線（outline）の四辺が祖先の overflow に切られない', async ({
      page,
    }) => {
      await openCardAnswerWithPhoto(page, 'rs-009');
      await tabToPhotoExpandButton(page);
      const m = await page.evaluate(measurePhotoFocusOutlineInBrowser);

      expect(m.focused).toBe(true);
      expect(m.focusVisible).toBe(true);
      expect(m.outlineStyle).not.toBe('none');
      expect(m.outlineWidth).toBeGreaterThan(0);
      expect(m.clippedSides.join(', ')).toBe('');
    });
  });
}

for (const desktop of [
  {
    name: '1024px',
    width: 1024,
    height: 768,
    diagramW: 306,
    diagramH: 191.25,
    photoW: 304,
    photoH: 228,
  },
  {
    name: '1280px',
    width: 1280,
    height: 800,
    diagramW: 386,
    diagramH: 241.25,
    photoW: 384,
    photoH: 288,
  },
] as const) {
  test(`幅 ${desktop.name}（1024px 以上）では図解と写真の幅と高さが変わらず枠内に収まる`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: desktop.width,
      height: desktop.height,
    });
    await openCardAnswerWithPhoto(page, 'rs-009');
    const m = await page.evaluate(measureMediaAlignmentInBrowser);

    expect(m.diagram?.width).toBeCloseTo(desktop.diagramW, 0);
    expect(m.diagram?.height).toBeCloseTo(desktop.diagramH, 0);
    expect(m.photo.width).toBeCloseTo(desktop.photoW, 0);
    expect(m.photo.height).toBeCloseTo(desktop.photoH, 0);
  });
}
