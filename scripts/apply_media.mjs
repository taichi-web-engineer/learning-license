#!/usr/bin/env node

/**
 * 生成済み実物画像（PNG/JPG/WEBP）を 800px WebP に最適化し、
 * data/cards/*.json の answerMedia へ一括紐付け・検証する CLI。
 *
 * Usage:
 *   node scripts/apply_media.mjs --status
 *   node scripts/apply_media.mjs <source-dir> [--dry-run]
 *
 * 例:
 *   node scripts/apply_media.mjs ./generated_images
 *   （source-dir 内に sym-001.png や sym_001_12345.jpg 等を置くと cardId を自動認識）
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const CARDS_DIR = path.join(ROOT, 'data', 'cards');
const PROMPTS_PATH = path.join(ROOT, 'data', 'media_prompts.json');
const OUT_DIR = path.join(ROOT, 'web', 'public', 'media', 'cards');

const args = process.argv.slice(2);
const showStatus = args.includes('--status');
const dryRun = args.includes('--dry-run');
const srcArg = args.find((a) => !a.startsWith('--'));

const prompts = fs.existsSync(PROMPTS_PATH)
  ? JSON.parse(fs.readFileSync(PROMPTS_PATH, 'utf8'))
  : {};

// Build cardId -> deck file lookup
const deckFiles = fs
  .readdirSync(CARDS_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort();
const knownIds = new Set();
const deckMap = new Map();
for (const file of deckFiles) {
  const full = path.join(CARDS_DIR, file);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  deckMap.set(file, { full, data, dirty: false });
  for (const c of data.cards ?? []) {
    knownIds.add(c.id);
  }
}

if (showStatus) {
  const existingFiles = fs.existsSync(OUT_DIR)
    ? new Set(
        fs
          .readdirSync(OUT_DIR)
          .filter((f) => f.endsWith('.webp'))
          .map((f) => f.replace(/\.webp$/, '')),
      )
    : new Set();
  const missingOwnImage = [];
  for (const id of [...knownIds].sort()) {
    if (!existingFiles.has(id)) {
      missingOwnImage.push(id);
    }
  }
  console.log(
    JSON.stringify(
      {
        totalCards: knownIds.size,
        ownImageCount: existingFiles.size,
        missingOwnImageCount: missingOwnImage.length,
        missingOwnImageIds: missingOwnImage,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

if (!srcArg) {
  console.error(
    'Usage: node scripts/apply_media.mjs [--status | <source-dir> [--dry-run]]',
  );
  process.exit(1);
}

const srcDir = path.resolve(srcArg);
if (!fs.existsSync(srcDir)) {
  console.error(`Source directory not found: ${srcDir}`);
  process.exit(1);
}

// Match files like sym-001.png, sym_001.jpg, sym_001_1797680.jpg, rs-002.webp
const imageExts = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const files = fs
  .readdirSync(srcDir)
  .filter((f) => imageExts.has(path.extname(f).toLowerCase()));

function detectCardId(filename) {
  const stem = path.basename(filename, path.extname(filename)).toLowerCase();
  const normalized = stem.replace(/_/g, '-');
  const m = normalized.match(/^([a-z]+-\d{3})/);
  if (m && knownIds.has(m[1])) return m[1];
  return null;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const matched = new Map();

for (const file of files.sort()) {
  const cardId = detectCardId(file);
  if (!cardId) continue;
  // Later sorted file wins if multiple versions exist (e.g. v2, v3)
  matched.set(cardId, path.join(srcDir, file));
}

if (matched.size === 0) {
  console.log('No matching card images found in', srcDir);
  process.exit(0);
}

let convertedCount = 0;
let updatedCards = 0;

for (const [cardId, srcPath] of matched.entries()) {
  const outPath = path.join(OUT_DIR, `${cardId}.webp`);
  const relImage = `media/cards/${cardId}.webp`;

  if (!dryRun) {
    if (path.extname(srcPath).toLowerCase() === '.webp') {
      fs.copyFileSync(srcPath, outPath);
    } else {
      execFileSync(
        'cwebp',
        ['-q', '82', '-resize', '800', '0', srcPath, '-o', outPath],
        {
          stdio: 'ignore',
        },
      );
    }
  }
  convertedCount++;

  // Update card JSON preserving existing animation/fields
  for (const entry of deckMap.values()) {
    const card = (entry.data.cards ?? []).find((c) => c.id === cardId);
    if (!card) continue;
    const meta = prompts[cardId] ?? {};
    const existing = card.answerMedia ?? {};
    card.answerMedia = {
      ...existing,
      image: relImage,
      alt: existing.alt || meta.alt || `${card.answer}の実物イメージ`,
      caption: existing.caption || meta.caption,
      ...(existing.animation
        ? { animation: existing.animation }
        : meta.animation
          ? { animation: meta.animation }
          : {}),
      ...(existing.callouts && existing.callouts.length > 0
        ? { callouts: existing.callouts }
        : meta.callouts
          ? { callouts: meta.callouts }
          : {}),
    };
    entry.dirty = true;
    updatedCards++;
  }
}

if (!dryRun) {
  for (const entry of deckMap.values()) {
    if (entry.dirty) {
      fs.writeFileSync(
        entry.full,
        `${JSON.stringify(entry.data, null, 2)}\n`,
        'utf8',
      );
    }
  }
  execFileSync(
    process.execPath,
    [path.join(__dirname, 'coach_cli.mjs'), 'validate'],
    {
      stdio: 'inherit',
    },
  );
}

console.log(
  JSON.stringify(
    {
      ok: true,
      dryRun,
      convertedImages: convertedCount,
      updatedCards,
      cardIds: [...matched.keys()],
    },
    null,
    2,
  ),
);
