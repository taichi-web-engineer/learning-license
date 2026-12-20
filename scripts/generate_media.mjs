#!/usr/bin/env node
/**
 * data/media_prompts.json を使い、Google AI Studio (Gemini API) 経由で
 * 未生成カードの 4:3 実物画像を生成する CLI。
 *
 * Usage:
 *   node scripts/generate_media.mjs --out ./raw_images [--deck sym | --ids sym-013,sym-019] [--model gemini-3.1-flash-image] [--concurrency 3] [--force]
 *
 * API Key:
 *   環境変数 GEMINI_API_KEY または リポジトリ直下の .env.local の GEMINI_API_KEY を読み込みます。
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  CARD_MEDIA_DIR as EXISTING_WEBP_DIR,
  MEDIA_PROMPTS_PATH as PROMPTS_PATH,
  ROOT,
} from './paths.mjs';

function loadApiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  for (const envFile of ['.env.local', '.env']) {
    const p = path.join(ROOT, envFile);
    if (!fs.existsSync(p)) continue;
    const content = fs.readFileSync(p, 'utf8');
    const m = content.match(/^GEMINI_API_KEY\s*=\s*(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  }
  return null;
}

function parseArgs(argv) {
  const opts = {
    model: 'gemini-3.1-flash-image',
    out: path.join(ROOT, 'raw_images'),
    deck: null,
    ids: null,
    ref: null,
    concurrency: 3,
    force: false,
  };
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case '--model':
        opts.model = argv[++i];
        break;
      case '--out':
        opts.out = path.resolve(argv[++i]);
        break;
      case '--deck':
        opts.deck = argv[++i];
        break;
      case '--ids':
        opts.ids = argv[++i]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        break;
      case '--ref':
        opts.ref = path.resolve(argv[++i]);
        break;
      case '--concurrency':
        opts.concurrency = Math.max(1, Number(argv[++i]) || 3);
        break;
      case '--force':
        opts.force = true;
        break;
    }
  }
  return opts;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    throw new Error(`No image returned (${reason})`);
  }
  return imgPart;
}

function extensionForMime(mime) {
  if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg';
  if (mime.includes('webp')) return '.webp';
  return '.png';
}

function saveImage(outDir, cardId, inlineData) {
  const mime = inlineData.mimeType || 'image/png';
  const outPath = path.join(outDir, `${cardId}${extensionForMime(mime)}`);
  // Remove stale extensions for same cardId if regenerating
  for (const oldExt of ['.png', '.jpg', '.jpeg', '.webp']) {
    const p = path.join(outDir, `${cardId}${oldExt}`);
    if (p !== outPath && fs.existsSync(p)) fs.unlinkSync(p);
  }
  fs.writeFileSync(outPath, Buffer.from(inlineData.data, 'base64'));
  return { outPath, mime };
}

async function generateOne({ apiKey, model, cardId, prompt, outDir, refPart }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const parts = refPart ? [refPart, { text: prompt }] : [{ text: prompt }];
  const body = {
    contents: [{ parts }],
    generationConfig: {
      responseModalities: ['IMAGE'],
      imageConfig: {
        aspectRatio: '4:3',
      },
    },
  };

  let lastErr = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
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
          `[retry ${attempt}/4] ${cardId}: HTTP ${res.status}, waiting ${waitMs}ms`,
        );
        await sleep(waitMs);
        continue;
      }

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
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
      if (
        attempt < 4 &&
        /fetch failed|ECONNRESET|ETIMEDOUT/i.test(String(err))
      ) {
        await sleep(2000 * attempt);
        continue;
      }
      break;
    }
  }
  return { cardId, ok: false, error: String(lastErr?.message || lastErr) };
}

/** dir 直下で pattern に合う画像ファイルの、拡張子を除いた名前（＝カード ID） */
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
function selectTargetIds(opts, prompts) {
  const existingWebp = listImageIds(EXISTING_WEBP_DIR, /\.webp$/);
  const existingOut = listImageIds(opts.out, /\.(png|jpe?g|webp)$/i);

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

/** targetIds を concurrency 本の並行ワーカーで生成し、終わった順に結果を返す */
async function generateAll({ apiKey, opts, prompts, targetIds }) {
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
  const apiKey = loadApiKey();
  if (!apiKey) {
    console.error(
      'Error: GEMINI_API_KEY not found in environment or .env.local',
    );
    process.exit(1);
  }

  const opts = parseArgs(process.argv.slice(2));
  const prompts = JSON.parse(fs.readFileSync(PROMPTS_PATH, 'utf8'));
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

await main();
