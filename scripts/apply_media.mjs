#!/usr/bin/env node

/**
 * 生成済み実物画像（PNG/JPG/WEBP）を 800px WebP に最適化・検証し、
 * data/cards/*.json の answerMedia へ一括紐付けする CLI。
 *
 * 使い方は `node scripts/apply_media.mjs --help` で確かめる。
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { formatOptions, parseOrExit, parseStrictArgs } from './cli_args.mjs';
import { readDecks } from './decks.mjs';
import { loadMediaPrompts } from './media_prompts.mjs';
import { CARDS_DIR, CARD_MEDIA_DIR as OUT_DIR } from './paths.mjs';

const EXPECTED_WIDTH = 800;
const RIFF_HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

// util.parseArgs の options と --help の表示を兼ねる。description は表示用
const OPTIONS = {
  status: {
    type: 'boolean',
    description:
      '画像があるカードの数と、ないカードの ID を表示する（書き込まない）',
  },
  'dry-run': {
    type: 'boolean',
    description: '画像とカード JSON を書き込まず、反映される内容だけを表示する',
  },
  help: {
    type: 'boolean',
    short: 'h',
    description: 'この使い方を表示して終える（書き込まない）',
  },
};

function usage() {
  return [
    'Usage: node scripts/apply_media.mjs --status',
    '       node scripts/apply_media.mjs <source-dir> [--dry-run]',
    '       node scripts/apply_media.mjs <image-file> [--dry-run]',
    '',
    'sym-001.png や sym_001_12345.jpg などのファイル名からカード ID を見分け、',
    'web/public/media/cards/<id>.webp に変換・検証して、カードの answerMedia に紐付ける。',
    '',
    '<source-dir>   直下の画像のうち、ファイル名がカード ID に当たるものをすべて反映する（当たらない画像は読み飛ばす）',
    '<image-file>   その 1 枚だけを反映する。拡張子が対象外か、ファイル名がカード ID に当たらなければ 1 で終える',
    `画像の拡張子: ${[...IMAGE_EXTS].join(' ')}`,
    '',
    'Options:',
    ...formatOptions(OPTIONS),
  ].join('\n');
}

/** 引数を解釈する。不明な引数、値の空の引数、<source-dir>・<image-file> の欠けや余分な位置引数では例外を投げる */
function parseCommandLine(argv) {
  const { values, positionals } = parseStrictArgs(argv, OPTIONS, {
    allowPositionals: true,
  });
  if (!values.help && !values.status && positionals.length === 0) {
    throw new Error('<source-dir> or <image-file> is required');
  }
  if (positionals.length > 1) {
    throw new Error(
      `Unexpected argument '${positionals[1]}' (only one <source-dir> or <image-file> is accepted)`,
    );
  }
  return {
    help: values.help,
    showStatus: values.status,
    dryRun: Boolean(values['dry-run']),
    srcArg: positionals[0],
  };
}

function parseVp8(buf, offset, chunkSize) {
  if (chunkSize < 10) {
    throw new Error('VP8 チャンクが短すぎます');
  }
  if ((buf[offset] & 1) !== 0) {
    throw new Error('VP8 キーフレームではありません');
  }
  if (
    buf[offset + 3] !== 0x9d ||
    buf[offset + 4] !== 0x01 ||
    buf[offset + 5] !== 0x2a
  ) {
    throw new Error('VP8 スタートコードが不正です');
  }
  const width = buf.readUInt16LE(offset + 6) & 0x3fff;
  const height = buf.readUInt16LE(offset + 8) & 0x3fff;
  if (width < 1 || height < 1) {
    throw new Error(`WebP の寸法が不正です（${width}x${height}）`);
  }
  return { width, height };
}

function parseVp8l(buf, offset, chunkSize) {
  if (chunkSize < 5) {
    throw new Error('VP8L チャンクが短すぎます');
  }
  if (buf[offset] !== 0x2f) {
    throw new Error('VP8L シグネチャが不正です');
  }
  const bits = buf.readUInt32LE(offset + 1);
  if (bits >>> 29 !== 0) {
    throw new Error('VP8L バージョンが不正です');
  }
  return {
    width: (bits & 0x3fff) + 1,
    height: ((bits >>> 14) & 0x3fff) + 1,
  };
}

function walkChunks(buf, startOffset, endOffset, onChunk) {
  let offset = startOffset;
  while (offset < endOffset) {
    if (offset + CHUNK_HEADER_BYTES > endOffset) {
      throw new Error('チャンクヘッダが途中で切れています');
    }
    const fourCC = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const payloadOffset = offset + CHUNK_HEADER_BYTES;
    if (payloadOffset + size > endOffset) {
      throw new Error(`${fourCC} チャンクが途中で切れています`);
    }
    onChunk(fourCC, payloadOffset, size);
    offset = payloadOffset + size + (size & 1);
  }
}

function validateAnmfChunk(buf, payloadOffset, size) {
  if (size < 16) {
    throw new Error('ANMF チャンクが短すぎます');
  }
  let hasImage = false;
  walkChunks(
    buf,
    payloadOffset + 16,
    payloadOffset + size,
    (fourCC, off, len) => {
      if (fourCC === 'VP8 ') {
        parseVp8(buf, off, len);
        hasImage = true;
      } else if (fourCC === 'VP8L') {
        parseVp8l(buf, off, len);
        hasImage = true;
      }
    },
  );
  if (!hasImage) {
    throw new Error('ANMF に画像データチャンクがありません');
  }
}

function parseVp8x(buf, offset, chunkSize, riffEnd) {
  if (chunkSize !== 10) {
    throw new Error(`VP8X チャンクサイズが不正です（${chunkSize} bytes）`);
  }
  const width = buf.readUIntLE(offset + 4, 3) + 1;
  const height = buf.readUIntLE(offset + 7, 3) + 1;
  let hasImage = false;
  walkChunks(buf, offset + chunkSize, riffEnd, (fourCC, off, len) => {
    if (fourCC === 'VP8 ' || fourCC === 'VP8L') {
      const dim =
        fourCC === 'VP8 ' ? parseVp8(buf, off, len) : parseVp8l(buf, off, len);
      if (dim.width !== width || dim.height !== height) {
        throw new Error(
          `VP8X キャンバス寸法（${width}x${height}）と画像寸法（${dim.width}x${dim.height}）が一致しません`,
        );
      }
      hasImage = true;
    } else if (fourCC === 'ANMF') {
      validateAnmfChunk(buf, off, len);
      hasImage = true;
    }
  });
  if (!hasImage) {
    throw new Error('VP8X に画像データチャンクがありません');
  }
  return { width, height };
}

const CHUNK_PARSERS = new Map([
  ['VP8 ', parseVp8],
  ['VP8L', parseVp8l],
  ['VP8X', parseVp8x],
]);

function parseWebpDimensions(buf) {
  if (buf.length < RIFF_HEADER_BYTES + CHUNK_HEADER_BYTES) {
    throw new Error('RIFF/WEBP ヘッダが短すぎます');
  }
  if (
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    throw new Error('RIFF/WEBP ヘッダが不正です');
  }
  const riffSize = buf.readUInt32LE(4);
  const riffEnd = 8 + riffSize;
  if (riffSize < 4 || riffEnd > buf.length) {
    throw new Error('RIFF チャンクサイズがファイルサイズを超えています');
  }
  const fourCC = buf.toString('ascii', 12, 16);
  const chunkSize = buf.readUInt32LE(16);
  const payloadOffset = RIFF_HEADER_BYTES + CHUNK_HEADER_BYTES;
  if (payloadOffset + chunkSize > riffEnd) {
    throw new Error(`${fourCC} チャンクが途中で切れています`);
  }
  const parseChunk = CHUNK_PARSERS.get(fourCC);
  if (!parseChunk) {
    throw new Error(`未対応または不正な WebP チャンクです: ${fourCC}`);
  }
  return parseChunk(buf, payloadOffset, chunkSize, riffEnd);
}

function inspectWebpFile(filePath) {
  let buf;
  try {
    buf = fs.readFileSync(filePath);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new Error('出力ファイルが存在しません');
    }
    throw err;
  }
  if (buf.length === 0) {
    throw new Error('出力ファイルが空です（0 bytes）');
  }
  const { width, height } = parseWebpDimensions(buf);
  if (width !== EXPECTED_WIDTH) {
    throw new Error(
      `出力画像の幅が ${EXPECTED_WIDTH}px ではありません（実際: ${width}x${height}）`,
    );
  }
  return { width, height, bytes: buf.length };
}

function loadDecks() {
  const knownIds = new Set();
  const deckMap = new Map();
  for (const { file, data } of readDecks(CARDS_DIR)) {
    const full = path.join(CARDS_DIR, file);
    deckMap.set(file, { full, data, dirty: false });
    for (const c of data.cards ?? []) {
      knownIds.add(c.id);
    }
  }
  return { knownIds, deckMap };
}

function printMediaStatus(knownIds) {
  const existingFiles = fs.existsSync(OUT_DIR)
    ? new Set(
        fs
          .readdirSync(OUT_DIR)
          .filter((f) => f.endsWith('.webp'))
          .map((f) => f.replace(/\.webp$/, '')),
      )
    : new Set();
  const missingOwnImage = [...knownIds]
    .sort()
    .filter((id) => !existingFiles.has(id));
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
}

// Match files like sym-001.png, sym_001.jpg, sym_001_1797680.jpg, rs-002.webp
function detectCardId(filename, knownIds) {
  const stem = path.basename(filename, path.extname(filename)).toLowerCase();
  const normalized = stem.replace(/_/g, '-');
  const m = normalized.match(/^([a-z]+-\d{3})/);
  return m && knownIds.has(m[1]) ? m[1] : null;
}

/** generate_media.mjs が再生成のたびに付ける版サフィックス（_v02 など）の番号。なければ 0 */
function versionOf(filename) {
  return Number(filename.match(/_v(\d+)\.[^.]+$/i)?.[1] ?? 0);
}

function collectMatchedFiles(srcDir, knownIds) {
  const files = fs
    .readdirSync(srcDir)
    .filter((f) => IMAGE_EXTS.has(path.extname(f).toLowerCase()))
    .sort();
  const matched = new Map();
  for (const file of files) {
    const cardId = detectCardId(file, knownIds);
    if (!cardId) continue;
    // Later sorted file wins if multiple versions exist (e.g. v2, v3).
    // generate_media.mjs の版（_v99 → _v100）は辞書順と逆転するので、版番号の大きいほうを残す
    const prev = matched.get(cardId);
    if (prev && versionOf(prev) > versionOf(file)) continue;
    matched.set(cardId, path.join(srcDir, file));
  }
  return matched;
}

// 1 枚を名指しされたときは、反映できない理由を伝える（黙って 0 件の成功にしない）
function matchSingleFile(srcFile, knownIds) {
  if (!IMAGE_EXTS.has(path.extname(srcFile).toLowerCase())) {
    throw new Error(
      `Unsupported image extension (expected ${[...IMAGE_EXTS].join(', ')}): ${srcFile}`,
    );
  }
  const cardId = detectCardId(srcFile, knownIds);
  if (!cardId) {
    throw new Error(`File name does not match any card ID: ${srcFile}`);
  }
  return new Map([[cardId, srcFile]]);
}

/** ディレクトリなら配下の画像を、通常ファイルならその 1 枚を、カード ID → 画像のパスの Map にする */
function collectMatched(srcPath, knownIds) {
  const stat = fs.statSync(srcPath, { throwIfNoEntry: false });
  if (!stat) {
    throw new Error(`Source not found: ${srcPath}`);
  }
  if (stat.isDirectory()) return collectMatchedFiles(srcPath, knownIds);
  if (stat.isFile()) return matchSingleFile(srcPath, knownIds);
  throw new Error(
    `Source is neither a directory nor a regular file: ${srcPath}`,
  );
}

function convertOrCopyImage(srcPath, destPath) {
  if (path.extname(srcPath).toLowerCase() === '.webp') {
    fs.copyFileSync(srcPath, destPath);
    return;
  }
  execFileSync(
    'cwebp',
    [
      '-q',
      '82',
      '-resize',
      String(EXPECTED_WIDTH),
      '0',
      srcPath,
      '-o',
      destPath,
    ],
    { stdio: 'ignore' },
  );
}

function writeAndVerifyImages(matched) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const staged = [];
  const tmpPaths = [];
  try {
    for (const [cardId, srcPath] of matched.entries()) {
      const relPath = `web/public/media/cards/${cardId}.webp`;
      const outPath = path.join(OUT_DIR, `${cardId}.webp`);
      const tmpPath = path.join(OUT_DIR, `.${cardId}.${process.pid}.tmp.webp`);
      tmpPaths.push(tmpPath);
      convertOrCopyImage(srcPath, tmpPath);
      let info;
      try {
        info = inspectWebpFile(tmpPath);
      } catch (err) {
        throw new Error(`${cardId} (${relPath}): ${err.message}`);
      }
      staged.push({
        tmpPath,
        outPath,
        image: { cardId, path: relPath, ...info },
      });
    }
    for (const item of staged) {
      fs.renameSync(item.tmpPath, item.outPath);
    }
    return staged.map((item) => item.image);
  } finally {
    for (const tmpPath of tmpPaths) {
      fs.rmSync(tmpPath, { force: true });
    }
  }
}

function updateCardAnswerMedia(card, relImage, meta) {
  const existing = card.answerMedia ?? {};
  const animation = existing.animation || meta.animation;
  const callouts =
    existing.callouts?.length > 0 ? existing.callouts : meta.callouts;
  card.answerMedia = {
    ...existing,
    image: relImage,
    alt: existing.alt || meta.alt || `${card.answer}の実物イメージ`,
    caption: existing.caption || meta.caption,
    ...(animation ? { animation } : {}),
    ...(callouts ? { callouts } : {}),
  };
}

function applyCardMetadata(deckMap, prompts, matched) {
  let updatedCards = 0;
  for (const cardId of matched.keys()) {
    const relImage = `media/cards/${cardId}.webp`;
    const meta = prompts[cardId] ?? {};
    for (const entry of deckMap.values()) {
      const card = (entry.data.cards ?? []).find((c) => c.id === cardId);
      if (!card) continue;
      updateCardAnswerMedia(card, relImage, meta);
      entry.dirty = true;
      updatedCards++;
    }
  }
  return updatedCards;
}

function writeDecksAndValidate(deckMap) {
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
    [path.join(import.meta.dirname, 'coach_cli.mjs'), 'validate'],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
}

function main() {
  // ファイルに触れる前に引数を確かめ、打ち間違いで画像やカード JSON を書き換えないようにする
  const { showStatus, dryRun, srcArg } = parseOrExit(parseCommandLine, usage);
  const prompts = loadMediaPrompts({ allowMissing: true });
  const { knownIds, deckMap } = loadDecks();

  if (showStatus) {
    printMediaStatus(knownIds);
    return;
  }

  const srcPath = path.resolve(srcArg);
  let matched;
  let images;
  try {
    matched = collectMatched(srcPath, knownIds);
    if (matched.size === 0) {
      console.log('No matching card images found in', srcPath);
      return;
    }
    if (!dryRun) {
      images = writeAndVerifyImages(matched);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  const updatedCards = applyCardMetadata(deckMap, prompts, matched);
  if (!dryRun) {
    writeDecksAndValidate(deckMap);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        dryRun,
        convertedImages: matched.size,
        updatedCards,
        cardIds: [...matched.keys()],
        ...(dryRun ? {} : { images }),
      },
      null,
      2,
    ),
  );
}

if (import.meta.main) {
  main();
}
