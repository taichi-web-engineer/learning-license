#!/usr/bin/env node

/**
 * data/cards/*.json のインライン SVG と設問文を、StudyView.tsx と同じ見た目で
 * 1 枚の PNG プレビューへ描画する CLI。
 *
 * 使い方は `node scripts/render_card_svg.mjs --help` で確かめる。
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { formatOptions, parseOrExit, parseStrictArgs } from './cli_args.mjs';
import { CARDS_DIR, WEB_DIR } from './paths.mjs';

const SVG_HEIGHT_PX = 128;
const TEXT_COLOR = '#0f172a';
const DEVICE_SCALE_FACTOR = 2;

const OPTIONS = {
  cards: {
    type: 'string',
    valueName: 'id,...',
    description:
      '描画するカード ID をカンマ区切りで指定する（例: sym-010,sym-011）',
  },
  out: {
    type: 'string',
    valueName: 'file',
    description: '出力する PNG ファイルのパス（親ディレクトリは自動作成する）',
  },
  help: {
    type: 'boolean',
    short: 'h',
    description: 'この使い方を表示して終える（何も書き出さない）',
  },
};

function usage() {
  return [
    'Usage: node scripts/render_card_svg.mjs --cards <id1,id2,...> --out <file>',
    '',
    'data/cards/*.json のインライン SVG と設問文を、StudyView.tsx と同じ見た目で 1 枚の PNG に描画する。',
    '',
    'Options:',
    ...formatOptions(OPTIONS),
  ].join('\n');
}

/** 引数を解釈する。不明な引数、必須オプションの欠如、空のカード ID や出力パスでは例外を投げる */
export function parseArgs(argv) {
  const { values } = parseStrictArgs(argv, OPTIONS);
  if (values.help) return { help: true };
  if (values.cards === undefined) {
    throw new Error("Option '--cards' is required");
  }
  if (values.out === undefined) {
    throw new Error("Option '--out' is required");
  }
  const cards = values.cards.split(',').map((id) => id.trim());
  if (cards.some((id) => id === '')) {
    throw new Error("Option '--cards' contains an empty card ID");
  }
  const out = values.out.trim();
  if (!out) {
    throw new Error("Option '--out' has an empty value");
  }
  return {
    help: false,
    cards,
    out: path.resolve(out),
  };
}

function loadCardIndex(cardsDir) {
  if (!fs.existsSync(cardsDir)) {
    throw new Error(`Cards directory not found: ${cardsDir}`);
  }
  const byId = new Map();
  for (const name of fs.readdirSync(cardsDir).sort()) {
    if (!name.endsWith('.json')) continue;
    const deck = JSON.parse(fs.readFileSync(path.join(cardsDir, name), 'utf8'));
    for (const card of deck.cards ?? []) {
      byId.set(card.id, card);
    }
  }
  return byId;
}

/** 指定されたカード ID の id・question・svg を読み取る。未知 ID や svg 欠如では例外を投げる */
export function extractSvgCards(cardIds, cardsDir = CARDS_DIR) {
  const byId = loadCardIndex(cardsDir);
  const missingIds = [];
  const noSvgIds = [];
  const extracted = [];

  for (const id of cardIds) {
    const card = byId.get(id);
    if (!card) {
      missingIds.push(id);
      continue;
    }
    if (typeof card.svg !== 'string' || card.svg.trim() === '') {
      noSvgIds.push(id);
      continue;
    }
    extracted.push({
      id: card.id,
      question: card.question,
      svg: card.svg,
    });
  }

  const errors = [];
  if (missingIds.length > 0) {
    errors.push(`Unknown card ID(s): ${missingIds.join(', ')}`);
  }
  if (noSvgIds.length > 0) {
    errors.push(`Card(s) have no inline SVG: ${noSvgIds.join(', ')}`);
  }
  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }
  return extracted;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const BASE_CSS = `
* { box-sizing: border-box; }
body {
  margin: 0;
  background: #f5f7fa;
  color: ${TEXT_COLOR};
  font-family: "Noto Sans JP", -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", sans-serif;
}
#preview-root {
  padding: 24px;
  background: #f5f7fa;
  display: grid;
  gap: 20px;
}
.card {
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 16px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.card-id {
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  font-weight: 700;
  color: #475569;
}
.card-question {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  line-height: 1.5;
  color: ${TEXT_COLOR};
}
.svg-stage {
  margin-top: auto;
  background: #f0f7ff;
  border: 1px solid rgba(3, 105, 161, 0.45);
  border-radius: 12px;
  padding: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: ${TEXT_COLOR};
}
.svg-stage > svg {
  height: ${SVG_HEIGHT_PX}px;
  width: auto;
  display: block;
}
`.trim();

/** StudyView.tsx と同じ文字色・SVG 高さ（128px）でカード一覧を描画する HTML を組み立てる */
export function buildPreviewHtml(cards) {
  const columns = cards.length === 1 ? 1 : 2;
  const widthPx = columns === 1 ? 480 : 960;
  const items = cards
    .map(
      (card) => `      <article class="card">
        <div class="card-id">${escapeHtml(card.id)}</div>
        <p class="card-question">${escapeHtml(card.question)}</p>
        <div class="svg-stage">${card.svg}</div>
      </article>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <style>
${BASE_CSS}
#preview-root {
  width: ${widthPx}px;
  grid-template-columns: repeat(${columns}, minmax(0, 1fr));
}
    </style>
  </head>
  <body>
    <main id="preview-root">
${items}
    </main>
  </body>
</html>`;
}

function loadChromium() {
  const requireFromWeb = createRequire(path.join(WEB_DIR, 'package.json'));
  try {
    return requireFromWeb('@playwright/test').chromium;
  } catch {
    throw new Error(
      'web dependencies not found. Run `pnpm --dir web install` first.',
    );
  }
}

/** 抽出したカードを Chromium でレンダリングし、1 枚の PNG として outPath へ保存する */
export async function renderCardsToPng(cards, outPath, { chromium } = {}) {
  const html = buildPreviewHtml(cards);
  const browserType = chromium ?? loadChromium();
  const browser = await browserType.launch();
  try {
    const context = await browser.newContext({
      viewport: { width: 1024, height: 800 },
      deviceScaleFactor: DEVICE_SCALE_FACTOR,
    });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.locator('#preview-root').screenshot({
      path: outPath,
      type: 'png',
    });
  } finally {
    await browser.close();
  }
}

async function main() {
  const opts = parseOrExit(parseArgs, usage);
  try {
    const cards = extractSvgCards(opts.cards);
    await renderCardsToPng(cards, opts.out);
    console.log(`Rendered ${cards.length} card(s) to ${opts.out}`);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
