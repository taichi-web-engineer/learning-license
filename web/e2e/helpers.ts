import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { assertTextContrastAA } from './contrast';
import { assertFlexIconsNotShrunk } from './flex-icon-shrink';
import { routeFontsLocally, waitForFonts } from './fonts';
import { assertSvgTextLayout } from './svg-text-layout';

export const VIEWPORTS = [
  { name: '320px', width: 320, height: 640 },
  { name: '375px', width: 375, height: 812 },
  { name: '1024px', width: 1024, height: 768 },
  { name: '1280px', width: 1280, height: 800 },
] as const;

export const MODAL_SELECTOR =
  'dialog[open], [role="dialog"][aria-modal="true"]';

const CONTROL_SELECTOR =
  'button, a[href], input, select, textarea, [role="button"], [role="switch"], [role="tab"]';
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TARGET_PX = 24;
const TARGET_EPSILON = 0.05;

type SelectorArgs = { modalSelector: string; controlSelector: string };

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface ControlSnapshot {
  index: number;
  tag: string;
  label: string;
  rect: Box;
  contentLeft: number;
  contentRight: number;
  pinned: boolean;
  parentIndex: number;
  inlineLink: boolean;
  ancestorIndices: number[];
}

interface LayoutSnapshot {
  hasModal: boolean;
  scrollWidth: number;
  innerWidth: number;
  controls: ControlSnapshot[];
}

interface ModalMeta {
  viewport: { width: number; height: number };
  dialogBox: Box | null;
  closeBox: Box | null;
  imgBox: Box | null;
  pinnedRects: Array<{ label: string; box: Box }>;
}

interface SamplePoint {
  label: string;
  x: number;
  y: number;
}

/**
 * 外部フォントの取得をローカルで完結させ、オフライン・CI でも OS によらず決定論的に描画する。
 * トランジションは、視差効果を減らす設定（playwright.config.ts）のときにアプリの CSS が止めるので、操作直後の検査は切り替え後の色を読める
 */
export async function openApp(page: Page): Promise<void> {
  await routeFontsLocally(page);
  await page.goto('./');
  await expect(page.locator('h1').first()).toBeVisible();
  await waitForFonts(page);
}

export function photoExpandButton(page: Page): Locator {
  return page.getByRole('button', { name: /拡大/ });
}

const TAB_LANDMARK_SELECTORS: Record<0 | 1 | 2, string> = {
  0: 'main button.btn-volt',
  1: 'main table',
  2: 'main [role="switch"]',
};

// 並列実行の高負荷では、画像の読み込みが Playwright 既定の 5,000ms を一時的に超える。
// 遅いだけの読み込みで落とさず、読み込めない画像は落とせる上限にする
const IMAGE_LOAD_TIMEOUT_MS = 15_000;

/**
 * 対象画像の読み込み完了（naturalWidth > 0）を待つ。
 * loading="lazy" の画像は画面外にあると読み込みが始まらないので、先に画面内へスクロールする。
 * 時間切れのときは、読み込み失敗（failed）か読み込み途中（loading）かを画像の状態とともに出す
 * （読み込み途中の currentSrc は空なので、どの画像かが分かるよう src も出す）
 */
export async function waitForImageLoaded(
  img: Locator,
  { timeout = IMAGE_LOAD_TIMEOUT_MS }: { timeout?: number } = {},
): Promise<void> {
  await expect(img).toBeVisible();
  await img.scrollIntoViewIfNeeded();
  await expect
    .poll(
      () =>
        img.evaluate((el: HTMLImageElement) => {
          if (el.complete && el.naturalWidth > 0) return 'loaded';
          const status = el.complete ? 'failed' : 'loading';
          return `${status} (complete=${el.complete}, naturalWidth=${el.naturalWidth}, currentSrc=${el.currentSrc}, src=${el.src})`;
        }),
      { timeout },
    )
    .toBe('loaded');
}

/** 表示されているナビゲーション（モバイル下部バーまたは PC サイドバー）からタブを切り替え、遷移先を確認する */
export async function navigateToTab(
  page: Page,
  tabIndex: 0 | 1 | 2,
): Promise<void> {
  const nav = page.locator('nav:visible').first();
  await expect(nav).toBeVisible();
  const tabButton = nav.locator('button').nth(tabIndex);
  await tabButton.click();
  await expect(tabButton).toHaveAttribute('aria-current', 'page');
  await expect(
    page.locator(TAB_LANDMARK_SELECTORS[tabIndex]).first(),
  ).toBeVisible();
}

/** カードデータ（data/cards/）のディレクトリ */
export { BUNDLED_CARDS_DIR as CARDS_DIR } from '../../scripts/paths.mjs';

export const FSRS_STATE_KEY = 'denko2_fsrs_state_v1';
export const STUDY_LOG_KEY = 'denko2_study_logs_v1';
const SYNC_CONFIG_KEY = 'denko2_sync_config_v1';

/** GitHub 同期のトークンを設定済みにする（アプリを開く前に呼ぶ） */
export async function seedSyncConfig(
  page: Page,
  { autoSync = true } = {},
): Promise<void> {
  await page.addInitScript(
    ([key, config]) => window.localStorage.setItem(key, config),
    [SYNC_CONFIG_KEY, JSON.stringify({ token: 'e2e-token', autoSync })],
  );
}

export async function readStoredLogCount(page: Page): Promise<number> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  }, STUDY_LOG_KEY);
}

/**
 * 指定カードだけを復習期限切れにして、学習セッションの先頭に出題させる（アプリを開く前に呼ぶ）。
 * 期限切れカードは新規カードより先に並ぶので、出題キューの上限に関係なく狙ったカードを検査できる
 */
export async function seedDueCard(page: Page, cardId: string): Promise<void> {
  await page.addInitScript(
    ([key, id]) => {
      window.localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          updatedAt: '2026-01-01T00:00:00.000Z',
          cards: {
            [id]: {
              due: '2020-01-01T00:00:00.000Z',
              stability: 1,
              difficulty: 5,
              scheduled_days: 0,
              learning_steps: 0,
              reps: 1,
              lapses: 1,
              state: 2,
            },
          },
        }),
      );
    },
    [FSRS_STATE_KEY, cardId],
  );
}

/** ダッシュボードの主ボタンから学習セッションを開始する */
export async function startStudySession(page: Page): Promise<void> {
  const startButton = page.locator('main button.btn-volt').first();
  await expect(startButton).toBeVisible();
  await startButton.click();
  await expect(page.locator('header button').first()).toBeVisible();
}

async function advanceUntilAnswerHas(
  page: Page,
  target: Locator,
  notFoundMessage: string,
): Promise<void> {
  const nextButtons = page.locator('.sticky button');
  for (let attempt = 0; attempt < 10; attempt++) {
    if ((await nextButtons.count()) === 0) {
      await page.keyboard.press('Space');
    }
    await expect(nextButtons.first()).toBeVisible();
    // 対象要素が DOM に存在するなら読み込み完了を待ち、読み込み中の高さ 0 を理由にカードを飛ばさない
    if ((await target.count()) > 0) {
      await target.first().scrollIntoViewIfNeeded();
      await expect(target.first()).toBeVisible();
      return;
    }
    await nextButtons.last().click();
  }
  throw new Error(notFoundMessage);
}

/** 現在の出題カードで解答解説を開き、拡大可能な実物写真が出るまで進める */
export async function revealAnswerWithPhoto(page: Page): Promise<void> {
  const expandButton = photoExpandButton(page);
  await advanceUntilAnswerHas(
    page,
    expandButton,
    '実物写真付きのカードが見つかりませんでした',
  );
  await waitForImageLoaded(expandButton.locator('img'));
}

/** インタラクティブ図解付きのカードの解答解説まで進める */
export async function advanceToAnimationCard(page: Page): Promise<void> {
  await advanceUntilAnswerHas(
    page,
    page.locator('[data-answer-animation]'),
    'インタラクティブ図解付きのカードが見つかりませんでした',
  );
}

function readLayoutInBrowser(args: SelectorArgs): LayoutSnapshot {
  const modal = document.querySelector<HTMLElement>(args.modalSelector);
  const parents = new Map<HTMLElement, number>();
  const px = Number.parseFloat;
  const visible = Array.from(
    (modal ?? document).querySelectorAll<HTMLElement>(args.controlSelector),
  ).filter((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (
      s.display !== 'none' &&
      s.visibility !== 'hidden' &&
      Number(s.opacity) > 0 &&
      r.width > 0 &&
      r.height > 0
    );
  });

  const controls = visible.map((el, index) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    let pinned = false;
    for (
      let c: HTMLElement | null = el;
      c && c !== modal;
      c = c.parentElement
    ) {
      if (/^(fixed|sticky)$/.test(getComputedStyle(c).position)) pinned = true;
    }
    const p = el.parentElement;
    if (p && !parents.has(p)) parents.set(p, parents.size);
    const rawLabel =
      el.getAttribute('aria-label') || el.textContent || el.id || el.tagName;
    return {
      index,
      tag: el.tagName.toLowerCase(),
      label: rawLabel.trim().replace(/\s+/g, ' ').slice(0, 30),
      rect: r.toJSON() as Box,
      contentLeft: r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft),
      contentRight: r.right - px(cs.borderRightWidth) - px(cs.paddingRight),
      pinned,
      parentIndex: p ? (parents.get(p) ?? -1) : -1,
      inlineLink: el.tagName === 'A' && cs.display === 'inline',
      ancestorIndices: visible.flatMap((o, i) =>
        i !== index && o.contains(el) ? [i] : [],
      ),
    };
  });

  return {
    hasModal: modal !== null,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    controls,
  };
}

function isInputAdornmentPair(a: ControlSnapshot, b: ControlSnapshot): boolean {
  if (a.parentIndex === -1 || a.parentIndex !== b.parentIndex) return false;
  const [input, btn] =
    a.tag === 'input' && b.tag === 'button'
      ? [a, b]
      : b.tag === 'input' && a.tag === 'button'
        ? [b, a]
        : [null, null];
  if (!input || !btn) return false;
  return (
    btn.rect.left >= input.contentRight - 1 ||
    btn.rect.right <= input.contentLeft + 1
  );
}

function findOverlapViolations(snapshot: LayoutSnapshot): string[] {
  const issues: string[] = [];
  if (!snapshot.hasModal && snapshot.scrollWidth > snapshot.innerWidth + 1) {
    issues.push(
      `水平方向の溢れ: scrollWidth=${snapshot.scrollWidth}, innerWidth=${snapshot.innerWidth}`,
    );
  }
  const { controls } = snapshot;
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      const a = controls[i];
      const b = controls[j];
      const nested =
        a.ancestorIndices.includes(b.index) ||
        b.ancestorIndices.includes(a.index);
      if (nested || a.pinned !== b.pinned || isInputAdornmentPair(a, b)) {
        continue;
      }
      const overlapX =
        Math.min(a.rect.right, b.rect.right) -
        Math.max(a.rect.left, b.rect.left);
      const overlapY =
        Math.min(a.rect.bottom, b.rect.bottom) -
        Math.max(a.rect.top, b.rect.top);
      if (overlapX > 1 && overlapY > 1) {
        issues.push(
          `操作要素の重なり (${Math.round(overlapX)}x${Math.round(overlapY)}px): <${a.tag}> "${a.label}" と <${b.tag}> "${b.label}"`,
        );
      }
    }
  }
  return issues;
}

function distPointToBox(px: number, py: number, b: Box): number {
  const dx = Math.max(b.left - px, 0, px - b.right);
  const dy = Math.max(b.top - py, 0, py - b.bottom);
  return Math.hypot(dx, dy);
}

function findTargetSizeViolations(controls: ControlSnapshot[]): string[] {
  const radius = MIN_TARGET_PX / 2;
  const enriched = controls.map((c) => ({
    ...c,
    cx: c.rect.left + c.rect.width / 2,
    cy: c.rect.top + c.rect.height / 2,
    undersized:
      c.rect.width < MIN_TARGET_PX - TARGET_EPSILON ||
      c.rect.height < MIN_TARGET_PX - TARGET_EPSILON,
  }));

  const issues: string[] = [];
  for (const t of enriched) {
    if (!t.undersized || t.inlineLink) continue;
    const blocked = enriched.some((other) => {
      if (
        other.index === t.index ||
        t.ancestorIndices.includes(other.index) ||
        other.ancestorIndices.includes(t.index)
      ) {
        return false;
      }
      const touchesBox =
        distPointToBox(t.cx, t.cy, other.rect) < radius - TARGET_EPSILON;
      const touchesCircle =
        other.undersized &&
        Math.hypot(t.cx - other.cx, t.cy - other.cy) <
          MIN_TARGET_PX - TARGET_EPSILON;
      return touchesBox || touchesCircle;
    });
    if (blocked) {
      issues.push(
        `ターゲットサイズ不足 (${t.rect.width.toFixed(1)}x${t.rect.height.toFixed(1)}px): <${t.tag}> "${t.label}"`,
      );
    }
  }
  return issues;
}

function checkHitTestsInBrowser(args: SelectorArgs): string[] {
  const modal = document.querySelector<HTMLElement>(args.modalSelector);
  const prevScrollY = window.scrollY;
  const issues: string[] = [];
  const controls = Array.from(
    (modal ?? document).querySelectorAll<HTMLElement>(args.controlSelector),
  ).filter((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return (
      !el.hasAttribute('disabled') &&
      s.display !== 'none' &&
      s.visibility !== 'hidden' &&
      Number(s.opacity) > 0 &&
      r.width > 0 &&
      r.height > 0
    );
  });

  for (const el of controls) {
    el.scrollIntoView({
      block: 'center',
      inline: 'center',
      behavior: 'instant',
    });
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    const pl = Number.parseFloat(s.paddingLeft);
    const pr = Number.parseFloat(s.paddingRight);
    const cx =
      el.tagName === 'INPUT'
        ? r.left + pl + Math.min(20, (r.width - pl - pr) / 2)
        : r.left + r.width / 2;
    const hit = document.elementFromPoint(cx, r.top + r.height / 2);
    if (!hit || !el.contains(hit)) {
      const label = (
        el.getAttribute('aria-label') ||
        el.textContent ||
        el.tagName
      )
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 30);
      issues.push(
        `操作要素が他要素に遮蔽されて押下不能: <${el.tagName.toLowerCase()}> "${label}" (hit=${hit?.tagName.toLowerCase() ?? 'null'})`,
      );
    }
  }
  window.scrollTo({ top: prevScrollY, behavior: 'instant' });
  return issues;
}

/** 画面のレイアウト重なり・押下可能性・アイコンの縮小・ターゲットサイズ最小基準・WCAG 2.2 AA をまとめて検証する */
export async function assertScreenUiAndA11y(
  page: Page,
  context: string,
): Promise<void> {
  const args: SelectorArgs = {
    modalSelector: MODAL_SELECTOR,
    controlSelector: CONTROL_SELECTOR,
  };
  await waitForFonts(page);
  const snapshot = await page.evaluate(readLayoutInBrowser, args);
  const overlapIssues = findOverlapViolations(snapshot);
  const hitIssues = await page.evaluate(checkHitTestsInBrowser, args);
  expect(
    [...overlapIssues, ...hitIssues],
    `[${context}] レイアウト・操作可能性の違反`,
  ).toEqual([]);
  await assertFlexIconsNotShrunk(page, MODAL_SELECTOR, context);

  expect(
    findTargetSizeViolations(snapshot.controls),
    `[${context}] ターゲットサイズ最小基準の違反`,
  ).toEqual([]);

  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const formatted = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.map((n) => ({
      target: n.target,
      summary: n.failureSummary,
    })),
  }));
  expect(formatted, `[${context}] WCAG 2.2 AA axe-core 違反`).toEqual([]);
  await assertTextContrastAA(page, MODAL_SELECTOR, context);
  await assertSvgTextLayout(page, MODAL_SELECTOR, context);
}

function sampleRectPoints(label: string, r: Box): SamplePoint[] {
  if (r.width <= 0 || r.height <= 0) return [];
  return [
    {
      label: `${label}:center`,
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
    },
    {
      label: `${label}:top`,
      x: r.left + r.width / 2,
      y: r.top + Math.min(8, r.height / 4),
    },
    {
      label: `${label}:bottom`,
      x: r.left + r.width / 2,
      y: r.bottom - Math.min(8, r.height / 4),
    },
  ];
}

function readModalMetaInBrowser(modalSelector: string): ModalMeta | null {
  const modal = document.querySelector<HTMLElement>(modalSelector);
  if (!modal) return null;
  const readBox = (el: Element | null) =>
    el ? (el.getBoundingClientRect().toJSON() as Box) : null;
  const pinnedRects = Array.from(document.querySelectorAll<HTMLElement>('*'))
    .filter((el) => {
      if (modal.contains(el) || el.contains(modal)) return false;
      return /^(fixed|sticky)$/.test(getComputedStyle(el).position);
    })
    .map((el) => ({
      label: `${getComputedStyle(el).position}(${el.tagName.toLowerCase()})`,
      box: readBox(el),
    }))
    .filter(
      (item): item is { label: string; box: Box } =>
        item.box !== null && item.box.width > 0 && item.box.height > 0,
    );
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight },
    dialogBox: readBox(modal),
    closeBox: readBox(modal.querySelector('button[aria-label="閉じる"]')),
    imgBox: readBox(modal.querySelector('img')),
    pinnedRects,
  };
}

function buildModalSamplePoints(
  meta: ModalMeta,
  dialogBox: Box,
): SamplePoint[] {
  const points = [
    ...sampleRectPoints('dialog', dialogBox),
    ...(meta.closeBox ? sampleRectPoints('close-button', meta.closeBox) : []),
    ...(meta.imgBox ? sampleRectPoints('lightbox-image', meta.imgBox) : []),
  ];
  for (const pinned of meta.pinnedRects) {
    const ix1 = Math.max(dialogBox.left, pinned.box.left);
    const iy1 = Math.max(dialogBox.top, pinned.box.top);
    const ix2 = Math.min(dialogBox.right, pinned.box.right);
    const iy2 = Math.min(dialogBox.bottom, pinned.box.bottom);
    if (ix2 - ix1 > 2 && iy2 - iy1 > 2) {
      points.push({
        label: `overlap-with-${pinned.label}`,
        x: (ix1 + ix2) / 2,
        y: (iy1 + iy2) / 2,
      });
    }
  }
  return points;
}

/** 開いている拡大モーダルが固定ナビやスティッキーな「次へ」バーに遮蔽されないことを検証する */
export async function assertModalNotObscured(
  page: Page,
  context: string,
): Promise<void> {
  const modalMeta = await page.evaluate(readModalMetaInBrowser, MODAL_SELECTOR);
  expect(
    modalMeta?.dialogBox,
    `[${context}] モーダルが開いていません`,
  ).toBeTruthy();
  if (!modalMeta?.dialogBox) return;

  const { viewport, dialogBox } = modalMeta;
  const issues: string[] = [];
  if (
    dialogBox.left < -1 ||
    dialogBox.top < -1 ||
    dialogBox.right > viewport.width + 1 ||
    dialogBox.bottom > viewport.height + 1
  ) {
    issues.push(
      `モーダルがビューポートからはみ出している: ${JSON.stringify(dialogBox)}`,
    );
  }

  const points = buildModalSamplePoints(modalMeta, dialogBox);
  const hitIssues = await page.evaluate(
    ({ modalSelector, samplePoints }) => {
      const modal = document.querySelector<HTMLElement>(modalSelector);
      if (!modal) return ['モーダルが消えています'];
      return samplePoints.flatMap((pt) => {
        if (
          pt.x < 0 ||
          pt.x >= window.innerWidth ||
          pt.y < 0 ||
          pt.y >= window.innerHeight
        ) {
          return [];
        }
        const hit = document.elementFromPoint(pt.x, pt.y);
        return hit && modal.contains(hit)
          ? []
          : [
              `モーダルが遮蔽されている (${pt.label} at ${Math.round(pt.x)},${Math.round(pt.y)}): hit=${hit?.tagName.toLowerCase() ?? 'null'}`,
            ];
      });
    },
    { modalSelector: MODAL_SELECTOR, samplePoints: points },
  );

  expect([...issues, ...hitIssues], `[${context}] モーダル遮蔽の違反`).toEqual(
    [],
  );
}
