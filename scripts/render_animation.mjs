#!/usr/bin/env node

/**
 * web/src/components/animations/ の図解を、PWA の解答画面で開いたときの見た目のまま PNG に書き出す CLI。
 * 初期表示を 1 枚、図解内の操作ボタンを 1 つだけ押した状態（直後と、タイマーで進んだ先）をボタンごとに書き出す。
 * --clicks を指定すると、その操作列（複数回・複数ボタン）を初期表示から順に押した状態も書き出す。
 *
 * 図解を開いて撮るのは web/e2e/render-animation.capture.ts（設定は web/playwright.render.config.ts）。E2E と同じ配信（vite preview）・フォント・
 * 代表カードで描くよう、ここからは Playwright のテストランナーを起動するだけにする。
 *
 * 使い方は `node scripts/render_animation.mjs --help` で確かめる。
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pickRepresentativeCards } from './animation_cards.mjs';
import {
  formatOptions,
  parseOrExit,
  parseStrictArgs,
  requireOption,
  toInteger,
} from './cli_args.mjs';
import { BUNDLED_CARDS_DIR, WEB_DIR } from './paths.mjs';

/** web/e2e/render-animation.capture.ts へ指定を渡す環境変数 */
export const RENDER_ENV = {
  id: 'RENDER_ANIMATION_ID',
  out: 'RENDER_ANIMATION_OUT',
  width: 'RENDER_ANIMATION_WIDTH',
  /** 操作列（parseClicks の結果）の配列の JSON */
  clicks: 'RENDER_ANIMATION_CLICKS',
  /** 図だけを書き出すなら '1' */
  diagramOnly: 'RENDER_ANIMATION_DIAGRAM_ONLY',
};

const OPTIONS = {
  id: {
    type: 'string',
    valueName: 'animationId',
    description:
      '書き出す図解の ID（カードの answerMedia.animation。例: single-phase-2vs3）',
  },
  out: {
    type: 'string',
    valueName: 'dir',
    default: 'tmp/anim-preview',
    description:
      '出力先のディレクトリ（自動作成する。同じ図解の前回の PNG は消してから書き出す。--diagram-only では、ほかの図解の diagram-<連番>.png も消す）',
  },
  width: {
    type: 'string',
    valueName: 'px',
    default: '375',
    description:
      '画面の幅（320〜1920）。1024 以上は PC 配置、未満はモバイル配置になる',
  },
  clicks: {
    type: 'string',
    multiple: true,
    valueName: '操作列',
    description:
      '初期表示から順に押す操作列。<ボタン名の一部>:<回数> をカンマ区切りで並べる（回数の既定は 1。例: "1.6mm:3,2.0mm:1"）。複数回指定できる',
  },
  'diagram-only': {
    type: 'boolean',
    description:
      '見出し・ボタン・説明文を除いた図だけを、<dir>/diagram-<連番>.png に書き出す（図だけで答えが読めるかを確かめるとき用。手がかりになる図解の ID とボタンの名前を、ファイル名に入れない）',
  },
  'skip-build': {
    type: 'boolean',
    description:
      'PWA のビルドを省き、web/dist をそのまま配信する（同じソースを直前にビルドし終えたときだけ）',
  },
  help: {
    type: 'boolean',
    short: 'h',
    description: 'この使い方を表示して終える（何も書き出さない）',
  },
};

/**
 * --clicks の値 1 つを、押す順の { name: ボタン名の一部, count: 押す回数 } の配列にする。
 * 空の要素、空のボタン名、1 未満や整数でない回数では例外を投げる。
 * 最後の `:` より後ろを回数として読むので、`:` を含むボタン名は回数を省かずに書く
 */
export function parseClicks(spec) {
  return spec.split(',').map((raw) => {
    const element = raw.trim();
    const colon = element.lastIndexOf(':');
    const name = (colon === -1 ? element : element.slice(0, colon)).trim();
    if (!name) {
      throw new Error(
        `Option '--clicks' has an element without a button name: "${spec}"`,
      );
    }
    const count =
      colon === -1
        ? 1
        : toInteger('clicks', element.slice(colon + 1).trim(), { min: 1 });
    return { name, count };
  });
}

/** 引数を解釈する。不明な引数、--id の欠如、空白だけの値、範囲外の幅、不正な操作列では例外を投げる */
export function parseArgs(argv) {
  const { values } = parseStrictArgs(argv, OPTIONS);
  if (values.help) return { help: true };
  requireOption(values, 'id');
  for (const name of ['id', 'out']) {
    if (!values[name].trim()) {
      throw new Error(`Option '--${name}' has an empty value`);
    }
  }
  return {
    help: false,
    id: values.id.trim(),
    out: path.resolve(values.out.trim()),
    width: toInteger('width', values.width, { min: 320, max: 1920 }),
    clicks: (values.clicks ?? []).map(parseClicks),
    diagramOnly: Boolean(values['diagram-only']),
    skipBuild: Boolean(values['skip-build']),
  };
}

function usage() {
  return [
    'Usage: node scripts/render_animation.mjs --id <animationId> [--out <dir>] [--width <px>] [--clicks <操作列>]... [--diagram-only] [--skip-build]',
    '',
    '図解を PWA の解答画面で開き、図解のブロックを <dir>/<animationId>-<連番>-<状態>.png に書き出す。',
    '  00 は初期表示。01 以降は、初期表示から図解内の操作ボタンを 1 つだけ押した状態（ボタンの並び順。押せないボタンは飛ばす）。',
    '  押した直後から 5 秒後までに表示が変わる図解（タイマーで進むもの）は、5 秒後の状態も続く連番で書き出す。',
    '  ボタンを複数回・複数組み合わせて押した状態は、--clicks で操作列を指定すると、指定した順に続く連番で書き出す（タイマーで進む図解は 5 秒後も）。',
    '  操作列のボタン名は、図解内のボタンの名前の一部（大文字・小文字は区別しない）。ちょうど 1 つの押せるボタンに合わなければ失敗する。',
    '  動きを減らす設定（prefers-reduced-motion）で描くので、CSS アニメーションは止まった状態で写る。',
    '',
    'Options:',
    ...formatOptions(OPTIONS),
  ].join('\n');
}

/** 図解 animationId の代表カードを返す。その図解を使うカードがなければ、使える ID を添えて例外を投げる */
export function resolveRepresentativeCard(
  animationId,
  cardsDir = BUNDLED_CARDS_DIR,
) {
  const representatives = pickRepresentativeCards(cardsDir);
  const card = representatives.get(animationId);
  if (!card) {
    throw new Error(
      `Unknown animation ID: ${animationId} (available: ${[...representatives.keys()].sort().join(', ')})`,
    );
  }
  return card;
}

/** stateFileName が label から残す文字数の上限。3 バイトの文字だけでも、ファイル名がファイルシステムの上限（255 バイト）に収まる長さ */
const MAX_LABEL_LENGTH = 60;

/**
 * 図解の状態 1 つ分の PNG のファイル名。label（操作ボタンの名前、--clicks の操作列など）は、ファイル名に使える文字だけを残し、
 * 長い操作列でも書き出せるよう先頭の MAX_LABEL_LENGTH 文字で切る
 */
export function stateFileName(animationId, index, label) {
  const slug =
    label
      .replaceAll(/[^\p{L}\p{N}]+/gu, '-')
      .slice(0, MAX_LABEL_LENGTH)
      .replaceAll(/^-|-$/g, '') || 'state';
  return `${animationId}-${String(index).padStart(2, '0')}-${slug}.png`;
}

/** --diagram-only で書き出す、図解の状態 1 つ分の PNG のファイル名。前回の PNG を消すときに、連番だけの名前の無関係な画像まで消さないよう diagram- を付ける */
export function diagramFileName(index) {
  return `diagram-${String(index).padStart(2, '0')}.png`;
}

/** opts.out にある、opts の指定で書き出す PNG（diagramFileName か stateFileName の名前）を名前順に返す */
function listStateFiles({ id, out, diagramOnly }) {
  const pattern = diagramOnly
    ? 'diagram-[0-9][0-9].png'
    : `${id}-[0-9][0-9]-*.png`;
  return fs.globSync(pattern, { cwd: out }).sort();
}

function runCapture(env) {
  const res = spawnSync(
    'pnpm',
    [
      '--dir',
      WEB_DIR,
      'exec',
      'playwright',
      'test',
      '--config',
      'playwright.render.config.ts',
    ],
    { env: { ...process.env, ...env }, stdio: 'inherit' },
  );
  if (res.error) {
    throw new Error(`pnpm exec playwright test failed\n${res.error.message}`);
  }
  return res.status;
}

/**
 * 図解の各状態を opts.out へ書き出し、書き出した PNG のパスを返す。
 * 前回の PNG を残すと、なくなった状態の画像までファクトチェックに添付してしまうので、先に消す
 */
export function renderAnimation(opts, { capture = runCapture } = {}) {
  fs.mkdirSync(opts.out, { recursive: true });
  for (const stale of listStateFiles(opts)) {
    fs.rmSync(path.join(opts.out, stale));
  }
  const status = capture({
    [RENDER_ENV.id]: opts.id,
    [RENDER_ENV.out]: opts.out,
    [RENDER_ENV.width]: String(opts.width),
    [RENDER_ENV.clicks]: JSON.stringify(opts.clicks),
    [RENDER_ENV.diagramOnly]: opts.diagramOnly ? '1' : '0',
    // 省かないときは、呼び出し元の環境変数の 1 を引き継いで古い web/dist を撮らないよう 0 を渡す
    PLAYWRIGHT_SKIP_BUILD: opts.skipBuild ? '1' : '0',
  });
  if (status !== 0) {
    throw new Error(`Capture failed (playwright exited with ${status})`);
  }
  const files = listStateFiles(opts);
  if (files.length === 0) {
    throw new Error(`No PNG was written to ${opts.out}`);
  }
  return files.map((name) => path.join(opts.out, name));
}

function main() {
  const opts = parseOrExit(parseArgs, usage);
  try {
    const card = resolveRepresentativeCard(opts.id);
    console.log(`Rendering ${opts.id} with card ${card.id} ...`);
    const files = renderAnimation(opts);
    console.log(`Rendered ${files.length} state(s):`);
    for (const file of files) console.log(file);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

if (import.meta.main) {
  main();
}
