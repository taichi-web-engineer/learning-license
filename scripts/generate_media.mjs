#!/usr/bin/env node
/**
 * data/media_prompts/ を使い、Google AI Studio (Gemini API) 経由で
 * 未生成カードの 4:3 実物画像を生成する CLI。
 *
 * 実行すると API の料金がかかる。使い方は `node scripts/generate_media.mjs --help` で確かめる。
 *
 * API Key:
 *   環境変数 GEMINI_API_KEY または リポジトリ直下の .env.local / .env の GEMINI_API_KEY を読み込みます。
 */

import fs from 'node:fs';
import path from 'node:path';
import { formatOptions, parseOrExit, parseStrictArgs } from './cli_args.mjs';
import { loadMediaPrompts } from './media_prompts.mjs';
import {
  DATA_ROOT,
  CARD_MEDIA_DIR as EXISTING_WEBP_DIR,
  ROOT,
} from './paths.mjs';

const DEFAULT_CONCURRENCY = 3;
const ENV_FILES = ['.env.local', '.env'];
const REF_OVERRIDE_PREFIX =
  'Use the attached image ONLY as a composition/lighting reference; strictly apply every geometry and Japanese label text specified below, replacing any outdated text or geometry in the reference image.';

// util.parseArgs の options と --help の表示を兼ねる。valueName と description は表示用
const OPTIONS = {
  out: {
    type: 'string',
    valueName: 'dir',
    default: path.join(DATA_ROOT, 'tmp', 'raw_images'),
    description: '画像の保存先',
  },
  deck: {
    type: 'string',
    valueName: 'prefix',
    description:
      'カード ID が <prefix>- で始まるカードだけを対象にする（例: sym）',
  },
  ids: {
    type: 'string',
    valueName: 'id,...',
    description:
      '対象のカード ID をカンマ区切りで指定する（例: sym-013,sym-019）',
  },
  ref: {
    type: 'string',
    valueName: 'image',
    description: '参照画像（png / jpg / webp）をプロンプトに添える',
  },
  edit: {
    type: 'string',
    valueName: 'text',
    description:
      '参照画像に対する具体的な変更指示をプロンプトに加える（--ref と併用する）',
  },
  model: {
    type: 'string',
    valueName: 'name',
    default: 'gemini-3.1-flash-image',
    description: '使う Gemini のモデル',
  },
  concurrency: {
    type: 'string',
    valueName: 'n',
    default: String(DEFAULT_CONCURRENCY),
    description: '同時に投げるリクエスト数',
  },
  force: {
    type: 'boolean',
    description: '画像がすでにあるカードも作り直す',
  },
  help: {
    type: 'boolean',
    short: 'h',
    description: 'この使い方を表示して終える（API は呼ばない）',
  },
};

function usage() {
  return [
    'Usage: node scripts/generate_media.mjs [options]',
    '',
    '--deck と --ids を付けないと、画像がまだないカードがすべて生成対象になる（API の料金がかかる）。',
    '',
    'Options:',
    ...formatOptions(OPTIONS),
  ].join('\n');
}

/** 環境変数またはリポジトリ直下の .env.local / .env から GEMINI_API_KEY を読み込む */
export function loadApiKey({ env = process.env, rootDir = ROOT } = {}) {
  const fromEnv = env.GEMINI_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  for (const envFile of ENV_FILES) {
    const p = path.join(rootDir, envFile);
    if (!fs.existsSync(p)) continue;
    const content = fs.readFileSync(p, 'utf8');
    const m = content.match(/^GEMINI_API_KEY\s*=\s*(.+)$/m);
    const value = m?.[1].trim().replace(/^["']|["']$/g, '');
    if (value) return value;
  }
  const sources = new Intl.ListFormat('en', { type: 'disjunction' }).format([
    'environment',
    ...ENV_FILES,
  ]);
  throw new Error(`GEMINI_API_KEY not found in ${sources}`);
}

/** 引数を解釈する。不明な引数や値の欠けた・空の引数では例外を投げる */
export function parseArgs(argv) {
  const { values } = parseStrictArgs(argv, OPTIONS);
  const edit = values.edit?.trim();
  if (values.edit !== undefined && !edit) {
    throw new Error("Option '--edit' has an empty value");
  }
  if (edit && !values.ref && !values.help) {
    throw new Error("Option '--edit' requires '--ref'");
  }
  return {
    ...values,
    out: path.resolve(values.out),
    ids: values.ids
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    ref: values.ref && path.resolve(values.ref),
    edit,
    concurrency: Math.max(1, Number(values.concurrency) || DEFAULT_CONCURRENCY),
  };
}

const MAX_ATTEMPTS = 4;
// undici の fetch と本文の読み取りが、接続の切断や名前解決の一時的な失敗で出すメッセージとコード。
// \b は、壊れた JSON の SyntaxError（Unterminated string ...）を対象から外す
const TRANSIENT_NETWORK_ERROR =
  /fetch failed|\bterminated|other side closed|socket hang up|UND_ERR_SOCKET|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|EAI_AGAIN/i;

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** API が返した応答の内容による失敗。送り直しても結果が変わらないので再試行しない */
class ResponseError extends Error {}

/** err とその cause をたどり、送り直せば成功しうる一時的な接続エラーかを判定する */
function isTransientNetworkError(err) {
  for (let e = err; e; e = e.cause) {
    if (e instanceof ResponseError) return false;
    if (TRANSIENT_NETWORK_ERROR.test(`${e.code ?? ''} ${e.message ?? e}`)) {
      return true;
    }
  }
  return false;
}

function loadRefPart(refPath) {
  if (!refPath) return null;
  const ext = path.extname(refPath).toLowerCase();
  const mimeType =
    ext === '.webp'
      ? 'image/webp'
      : ext === '.png'
        ? 'image/png'
        : 'image/jpeg';
  return {
    inlineData: {
      mimeType,
      data: fs.readFileSync(refPath).toString('base64'),
    },
  };
}

function extractImagePart(data) {
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const imgPart = parts.find((p) => p.inlineData?.data);
  if (!imgPart) {
    const reason = data?.candidates?.[0]?.finishReason || 'NO_IMAGE_PART';
    throw new ResponseError(`No image returned (${reason})`);
  }
  return imgPart;
}

function extensionForMime(mime) {
  if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg';
  if (mime.includes('webp')) return '.webp';
  return '.png';
}

// outDir に置く画像のファイル名から、カード ID に続く任意の版サフィックス（_v02 など）と拡張子を取り出す
const OUT_IMAGE_SUFFIX = /(?:_v(\d+))?\.(?:png|jpe?g|webp)$/i;

/** outDir にある cardId の画像の最大の版番号。サフィックスのない画像は版 1、画像がなければ 0 */
function latestVersion(outDir, cardId) {
  let latest = 0;
  for (const file of fs.readdirSync(outDir)) {
    const m = file.match(OUT_IMAGE_SUFFIX);
    if (!m || file.slice(0, m.index) !== cardId) continue;
    latest = Math.max(latest, m[1] ? Number(m[1]) : 1);
  }
  return latest;
}

/**
 * 画像を outDir に保存する。cardId の画像がすでにあれば、消さずに次の版（_v02, _v03, ...）として保存し、
 * 前の試行と比べたり --ref の元画像にしたりできるようにする。
 * 版付きの名前は apply_media.mjs の collectMatchedFiles がディレクトリから最新版を選ぶ規則に合わせている
 */
function saveImage(outDir, cardId, inlineData) {
  const mime = inlineData.mimeType || 'image/png';
  const version = latestVersion(outDir, cardId) + 1;
  const suffix = version === 1 ? '' : `_v${String(version).padStart(2, '0')}`;
  const outPath = path.join(
    outDir,
    `${cardId}${suffix}${extensionForMime(mime)}`,
  );
  fs.writeFileSync(outPath, Buffer.from(inlineData.data, 'base64'));
  return { outPath, mime };
}

/** Gemini API へ送る generateContent のリクエスト本文を組み立てる */
export function buildRequestBody({ prompt, refPart, edit }) {
  const trimmedEdit = edit?.trim();
  if (trimmedEdit && !refPart) {
    throw new Error("Option '--edit' requires '--ref'");
  }
  const text = refPart
    ? [
        REF_OVERRIDE_PREFIX,
        ...(trimmedEdit
          ? [`Specific edits to apply to the reference image:\n${trimmedEdit}`]
          : []),
        prompt,
      ].join('\n\n')
    : prompt;
  const parts = refPart ? [refPart, { text }] : [{ text }];
  return {
    contents: [{ parts }],
    generationConfig: {
      responseModalities: ['IMAGE'],
      imageConfig: {
        aspectRatio: '4:3',
      },
    },
  };
}

async function generateOne({
  apiKey,
  model,
  cardId,
  prompt,
  outDir,
  refPart,
  edit,
  sleep,
}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = buildRequestBody({ prompt, refPart, edit });

  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
      });

      if (res.status === 429 || res.status >= 500) {
        const text = await res.text();
        lastErr = new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
        const waitMs = Math.min(30000, 2000 * 2 ** (attempt - 1));
        console.error(
          `[retry ${attempt}/${MAX_ATTEMPTS}] ${cardId}: HTTP ${res.status}, waiting ${waitMs}ms`,
        );
        await sleep(waitMs);
        continue;
      }

      if (!res.ok) {
        // 本文の読み取りが切れても、送り直さないと分かっている状態コードを失わない
        const text = await res.text().catch(() => '');
        throw new ResponseError(`HTTP ${res.status}: ${text.slice(0, 400)}`);
      }

      const data = await res.json();
      const { outPath, mime } = saveImage(
        outDir,
        cardId,
        extractImagePart(data).inlineData,
      );
      return { cardId, ok: true, outPath, mime };
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_ATTEMPTS && isTransientNetworkError(err)) {
        const waitMs = 2000 * attempt;
        console.error(
          `[retry ${attempt}/${MAX_ATTEMPTS}] ${cardId}: ${err.message}, waiting ${waitMs}ms`,
        );
        await sleep(waitMs);
        continue;
      }
      break;
    }
  }
  return { cardId, ok: false, error: String(lastErr?.message || lastErr) };
}

/** dir 直下で pattern に合う画像ファイルの、pattern に合う末尾を除いた名前（＝カード ID） */
function listImageIds(dir, pattern) {
  if (!fs.existsSync(dir)) return new Set();
  return new Set(
    fs
      .readdirSync(dir)
      .filter((f) => pattern.test(f))
      .map((f) => f.replace(pattern, '')),
  );
}

/** 指定とプロンプト・生成済み画像から、今回生成するカード ID を決める */
export function selectTargetIds(opts, prompts) {
  const existingWebp = listImageIds(EXISTING_WEBP_DIR, /\.webp$/);
  const existingOut = listImageIds(opts.out, OUT_IMAGE_SUFFIX);

  let targetIds = opts.ids ? opts.ids : Object.keys(prompts).sort();
  if (opts.deck) {
    const prefix = `${opts.deck}-`;
    targetIds = targetIds.filter((id) => id.startsWith(prefix));
  }
  if (!opts.force) {
    targetIds = targetIds.filter(
      (id) => !existingWebp.has(id) && !existingOut.has(id),
    );
  }

  return targetIds.filter((id) => {
    if (!prompts[id]?.prompt) {
      console.error(`Warning: no prompt defined for ${id}`);
      return false;
    }
    return true;
  });
}

/**
 * targetIds を concurrency 本の並行ワーカーで生成し、終わった順に結果を返す。
 * sleep は再試行の前の待機で、テストが待たずに済むよう差し替えられる
 */
export async function generateAll({
  apiKey,
  opts,
  prompts,
  targetIds,
  sleep = defaultSleep,
}) {
  const refPart = loadRefPart(opts.ref);
  const results = [];
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= targetIds.length) return;
      const cardId = targetIds[idx];
      const res = await generateOne({
        apiKey,
        model: opts.model,
        cardId,
        prompt: prompts[cardId].prompt,
        outDir: opts.out,
        refPart,
        edit: opts.edit,
        sleep,
      });
      results.push(res);
      if (res.ok) {
        console.log(
          `[${results.length}/${targetIds.length}] OK ${cardId} -> ${path.basename(res.outPath)}`,
        );
      } else {
        console.error(
          `[${results.length}/${targetIds.length}] FAIL ${cardId}: ${res.error}`,
        );
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(opts.concurrency, targetIds.length) }, () =>
      worker(),
    ),
  );
  return results;
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

async function main() {
  // API キーやファイルに触れる前に引数を確かめ、使い方の確認や打ち間違いで生成が始まらないようにする
  const opts = parseOrExit(parseArgs, usage);

  let apiKey;
  try {
    apiKey = loadApiKey();
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  const prompts = loadMediaPrompts();
  fs.mkdirSync(opts.out, { recursive: true });
  const targetIds = selectTargetIds(opts, prompts);

  console.log(
    `Generating ${targetIds.length} images with model=${opts.model} concurrency=${opts.concurrency} -> ${opts.out}`,
  );
  if (targetIds.length === 0) {
    printJson({ ok: true, generated: 0, failed: 0, results: [] });
    return;
  }

  const results = await generateAll({ apiKey, opts, prompts, targetIds });
  const succeeded = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok);
  printJson({
    ok: failed.length === 0,
    model: opts.model,
    generated: succeeded.length,
    failed: failed.length,
    failedIds: failed.map((f) => ({ cardId: f.cardId, error: f.error })),
  });
  if (failed.length > 0) process.exit(1);
}

if (import.meta.main) {
  await main();
}
