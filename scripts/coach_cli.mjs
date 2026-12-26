#!/usr/bin/env node
/**
 * 第二種電気工事士 AIコーチ＆進捗管理 CLI
 *
 * 使い方は `node scripts/coach_cli.mjs --help`（コマンドごとには `<command> --help`）で確かめる。
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { validateChoicePositionRefs } from './card_choice_position.mjs';
import { validateCardEtymology } from './card_etymology.mjs';
import { validateCardFieldTypes } from './card_field_types.mjs';
import {
  formatOptions,
  parseStrictArgs,
  requireOption,
  toInteger,
} from './cli_args.mjs';
import { cardFileOf, readDecks, scanDecks } from './decks.mjs';
import { loadMediaPrompts, validateMediaPrompts } from './media_prompts.mjs';
import {
  CARDS_DIR,
  DATA_DIR,
  DATA_ROOT,
  PROGRESS_DIR,
  WEB_DIR,
  WEB_PUBLIC_DIR,
} from './paths.mjs';

const ANIMATION_IDS_PATH = path.join(DATA_DIR, 'animation_ids.json');
const STATE_PATH = path.join(PROGRESS_DIR, 'fsrs_state.json');
const LOG_PATH = path.join(PROGRESS_DIR, 'study_log.jsonl');
const PROFILE_PATH = path.join(DATA_ROOT, 'profile.yaml');

const requireFromWeb = createRequire(path.join(WEB_DIR, 'package.json'));
let tsFsrs;
let parseYaml;
try {
  tsFsrs = requireFromWeb('ts-fsrs');
  ({ parse: parseYaml } = requireFromWeb('yaml'));
} catch {
  console.error(
    'Error: web dependencies not found. Run `pnpm --dir web install` first.',
  );
  process.exit(1);
}

const { fsrs, Rating, State } = tsFsrs;
// fsrs_state.json と profile.yaml の解釈は PWA と同じ実装を使う。依存の有無を上で確かめてから読み込むため、動的 import にする
const { reviveCard, serializeCard } = await import(
  '../web/src/lib/fsrsCard.ts'
);
const { extractExamTargets } = await import('../web/src/lib/examTargets.ts');
const scheduler = fsrs();

/** デッキのメタ情報と cards に、置き場の情報（file・name）とカードの保存先を引く cardFile を足す */
function toCliDeck(deck) {
  return {
    ...deck.data,
    file: deck.file,
    name: deck.name,
    cardFile: (cardId) => cardFileOf(deck, cardId),
  };
}

function loadDecks() {
  if (!fs.existsSync(CARDS_DIR)) return [];
  return readDecks(CARDS_DIR).map(toCliDeck);
}

function loadAllCards() {
  const deckOrder = [
    'custom',
    'symbols',
    'ring_sleeve',
    'numbers_laws',
    'wiring_tools',
    'calculations',
  ];
  const decks = loadDecks().sort((a, b) => {
    const ai = deckOrder.indexOf(a.deckId);
    const bi = deckOrder.indexOf(b.deckId);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const cards = [];
  for (const deck of decks) {
    for (const card of deck.cards ?? []) {
      cards.push({
        ...card,
        deckId: deck.deckId,
        deckTitle: deck.deckTitle,
        deckPriority: deck.priority ?? 'B',
      });
    }
  }
  return { decks, cards };
}

function loadState() {
  if (!fs.existsSync(STATE_PATH)) {
    return { version: 1, updatedAt: new Date().toISOString(), cards: {} };
  }
  return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
}

function saveState(state) {
  state.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

function loadLogs() {
  if (!fs.existsSync(LOG_PATH)) return [];
  const raw = fs.readFileSync(LOG_PATH, 'utf8').trim();
  if (!raw) return [];
  return raw
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function appendLog(entry) {
  fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
  fs.appendFileSync(LOG_PATH, `${JSON.stringify(entry)}\n`, 'utf8');
}

function readTargetDates() {
  if (!fs.existsSync(PROFILE_PATH)) return {};
  const profile = parseYaml(fs.readFileSync(PROFILE_PATH, 'utf8'));
  const targets = extractExamTargets(profile);
  const phase = profile?.study_plan?.current_phase;
  return {
    gakkaDate: targets.gakka,
    ginouDate: targets.ginou,
    phase: typeof phase === 'string' ? phase : null,
  };
}

function getLocalDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const now = new Date();
  const target = new Date(`${dateStr}T00:00:00+09:00`);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function countDeckProgress(cards, state, now) {
  const counts = { due: 0, new: 0, mastered: 0 };
  for (const c of cards) {
    const st = state.cards[c.id];
    if (!st) {
      counts.new++;
      continue;
    }
    if (new Date(st.due) <= now) counts.due++;
    if (st.state === State.Review && st.stability >= 7) counts.mastered++;
  }
  return counts;
}

function collectDeckStats(decks, state, now) {
  const totals = { due: 0, new: 0, mastered: 0 };
  const deckStats = [];

  for (const deck of decks) {
    const deckCards = deck.cards ?? [];
    const counts = countDeckProgress(deckCards, state, now);
    totals.due += counts.due;
    totals.new += counts.new;
    totals.mastered += counts.mastered;
    deckStats.push({
      deckId: deck.deckId,
      title: deck.deckTitle,
      priority: deck.priority,
      total: deckCards.length,
      due: counts.due,
      new: counts.new,
      mastered: counts.mastered,
    });
  }
  return { totals, deckStats };
}

function summarizeActivity(logs, now) {
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const recentLogs = logs.filter((l) => new Date(l.ts) >= sevenDaysAgo);
  const todayKey = getLocalDateKey(now);
  const todayLogs = logs.filter((l) => {
    if (!l.ts) return false;
    const parsed = new Date(l.ts);
    return (
      !Number.isNaN(parsed.getTime()) && getLocalDateKey(parsed) === todayKey
    );
  });
  const recentCorrect = recentLogs.filter((l) => l.correct).length;
  const accuracy7d = recentLogs.length
    ? Math.round((recentCorrect / recentLogs.length) * 100)
    : null;
  return {
    todayReviews: todayLogs.length,
    last7DaysReviews: recentLogs.length,
    last7DaysAccuracyPct: accuracy7d,
  };
}

function cmdSummary() {
  const { decks, cards } = loadAllCards();
  const state = loadState();
  const now = new Date();
  const dates = readTargetDates();
  const { totals, deckStats } = collectDeckStats(decks, state, now);

  const output = {
    generatedAt: now.toISOString(),
    phase: dates.phase,
    countdown: {
      gakkaCbtTarget: dates.gakkaDate,
      daysToGakka: daysUntil(dates.gakkaDate),
      ginouExamDate: dates.ginouDate,
      daysToGinou: daysUntil(dates.ginouDate),
    },
    cards: {
      total: cards.length,
      dueNow: totals.due,
      unseen: totals.new,
      mastered: totals.mastered,
    },
    activity: summarizeActivity(loadLogs(), now),
    decks: deckStats,
  };

  console.log(JSON.stringify(output, null, 2));
}

function cmdNext({ limit, deck: deckFilter }) {
  const { cards } = loadAllCards();
  const state = loadState();
  const now = new Date();
  const priorityOrder = { S: 0, A: 1, B: 2, C: 3 };

  const filtered = deckFilter
    ? cards.filter((c) => c.deckId === deckFilter)
    : cards;
  const due = [];
  const unseen = [];

  for (const card of filtered) {
    const st = state.cards[card.id];
    if (!st) {
      const deckRank = priorityOrder[card.deckPriority] ?? 9;
      const cardRank = priorityOrder[card.priority] ?? 9;
      unseen.push({ card, sortKey: deckRank * 10 + cardRank });
    } else if (new Date(st.due) <= now) {
      due.push({
        card,
        dueMs: new Date(st.due).getTime(),
        lapses: st.lapses ?? 0,
      });
    }
  }

  // Due cards first (most lapsed / oldest due first), then unseen by priority S -> A -> B
  due.sort((a, b) => b.lapses - a.lapses || a.dueMs - b.dueMs);
  unseen.sort((a, b) => a.sortKey - b.sortKey);

  const selected = [
    ...due.map((x) => ({ ...x.card, queueType: 'due' })),
    ...unseen.map((x) => ({ ...x.card, queueType: 'new' })),
  ].slice(0, limit);

  console.log(
    JSON.stringify({ count: selected.length, cards: selected }, null, 2),
  );
}

function cmdShow({ ids }) {
  const decks = loadDecks();
  const byId = new Map();
  for (const deck of decks) {
    for (const card of deck.cards ?? []) {
      byId.set(card.id, {
        cardFile: `data/cards/${deck.cardFile(card.id)}`,
        deckId: deck.deckId,
        deckTitle: deck.deckTitle,
        card,
      });
    }
  }

  const missing = [...new Set(ids.filter((id) => !byId.has(id)))];
  if (missing.length > 0) {
    console.error(`Card not found: ${missing.join(', ')}`);
    process.exit(1);
  }

  const prompts = loadMediaPrompts({ allowMissing: true });
  const cards = ids.map((id) => ({
    ...byId.get(id),
    mediaPrompt: Object.hasOwn(prompts, id) ? prompts[id] : null,
  }));

  console.log(JSON.stringify({ count: cards.length, cards }, null, 2));
}

const RATING_MAP = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
};

function cmdReview({
  card: cardId,
  rating: ratingNum,
  source,
  elapsed: elapsedMs,
}) {
  const { cards } = loadAllCards();
  const cardMeta = cards.find((c) => c.id === cardId);
  if (!cardMeta) {
    console.error(`Card not found: ${cardId}`);
    process.exit(1);
  }

  const state = loadState();
  const now = new Date();
  const currentCard = reviveCard(state.cards[cardId], now);
  const result = scheduler.repeat(currentCard, now)[RATING_MAP[ratingNum]];

  const saved = serializeCard(result.card);
  state.cards[cardId] = saved;
  saveState(state);

  appendLog({
    id: `${now.getTime()}-${cardId}`,
    ts: now.toISOString(),
    cardId,
    deckId: cardMeta.deckId,
    rating: ratingNum,
    // PWA の自動評価と同じく、思い出せなかった（もう一度）だけを不正解とする
    correct: ratingNum >= 2,
    elapsedMs,
    source,
  });

  const output = {
    ok: true,
    cardId,
    rating: ratingNum,
    nextDue: saved.due,
    scheduledDays: saved.scheduled_days,
    reps: saved.reps,
    lapses: saved.lapses,
  };
  console.log(JSON.stringify(output, null, 2));
}

function validateChoiceCard(card, errors) {
  if (!Array.isArray(card.choices) || card.choices.length < 2) {
    errors.push(`${card.id}: choice card must have at least 2 choices`);
  } else if (
    typeof card.answerIndex !== 'number' ||
    card.answerIndex < 0 ||
    card.answerIndex >= card.choices.length
  ) {
    errors.push(`${card.id}: invalid answerIndex ${card.answerIndex}`);
  }
}

function validateAnswerMedia(card, validAnimations, errors) {
  const result = { hasImage: false, hasAnimation: false };
  const media = card.answerMedia;
  if (typeof media !== 'object' || Array.isArray(media)) {
    errors.push(`${card.id}: answerMedia must be an object`);
    return result;
  }
  if (media.image) {
    result.hasImage = validateMediaImage(card.id, media.image, errors);
  }
  if (media.animation) {
    if (validAnimations.has(media.animation)) {
      result.hasAnimation = true;
    } else {
      errors.push(
        `${card.id}: unknown answerMedia.animation "${media.animation}"`,
      );
    }
  }
  return result;
}

function validateMediaImage(cardId, image, errors) {
  if (
    typeof image !== 'string' ||
    image.includes('..') ||
    image.startsWith('/')
  ) {
    errors.push(
      `${cardId}: answerMedia.image must be a relative path under web/public/`,
    );
    return false;
  }
  if (!fs.existsSync(path.join(WEB_PUBLIC_DIR, image))) {
    errors.push(
      `${cardId}: answerMedia.image file not found: web/public/${image}`,
    );
    return false;
  }
  return true;
}

/** カード1枚を検査して不備を errors に積み、参照先が存在するメディアの有無を返す */
export function validateCard(card, { file, seenIds, validAnimations, errors }) {
  const noMedia = { hasImage: false, hasAnimation: false };
  if (!card.id) {
    errors.push(`${file}: card missing id`);
    return noMedia;
  }
  if (seenIds.has(card.id)) {
    errors.push(`${file}: duplicate card id "${card.id}"`);
  }
  seenIds.add(card.id);

  if (!card.question || !card.answer || !card.explanation) {
    errors.push(`${card.id}: missing question, answer, or explanation`);
  }
  validateCardFieldTypes(card, errors);
  if (card.type === 'choice') validateChoiceCard(card, errors);
  validateCardEtymology(card, errors);
  validateChoicePositionRefs(card, errors);
  return card.answerMedia
    ? validateAnswerMedia(card, validAnimations, errors)
    : noMedia;
}

/** 配置・JSON・文字数上限の不備も 1 回の実行でまとめて報告するよう、例外を投げる readDecks ではなく scanDecks で読む */
function scanDecksForValidate() {
  if (!fs.existsSync(CARDS_DIR)) return { decks: [], errors: [] };
  const { decks, errors } = scanDecks(CARDS_DIR, { checkChars: true });
  return { decks: decks.map(toCliDeck), errors };
}

function cmdValidate() {
  const { decks, errors } = scanDecksForValidate();
  const seenIds = new Set();
  const cardIdsByFile = new Map();
  let totalCards = 0;
  let cardsWithImage = 0;
  let cardsWithAnimation = 0;

  const validAnimations = fs.existsSync(ANIMATION_IDS_PATH)
    ? new Set(JSON.parse(fs.readFileSync(ANIMATION_IDS_PATH, 'utf8')))
    : new Set();

  for (const deck of decks) {
    const deckCardIds = new Set();
    // data/media_prompts/ は、カードの置き方によらず <deck>.json の名前でデッキを引く
    cardIdsByFile.set(`${deck.name}.json`, deckCardIds);
    if (!deck.deckId || !deck.deckTitle || !Array.isArray(deck.cards)) {
      errors.push(`${deck.file}: missing deckId, deckTitle, or cards array`);
      continue;
    }
    for (const card of deck.cards) {
      totalCards++;
      deckCardIds.add(card.id);
      const media = validateCard(card, {
        file: card.id ? deck.cardFile(card.id) : deck.file,
        seenIds,
        validAnimations,
        errors,
      });
      cardsWithImage += Number(media.hasImage);
      cardsWithAnimation += Number(media.hasAnimation);
    }
  }

  const mediaPrompts = validateMediaPrompts({ cardIdsByFile });
  errors.push(...mediaPrompts.errors);

  if (errors.length > 0) {
    console.error('Validation FAILED:');
    for (const err of errors) console.error('  -', err);
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        decks: decks.length,
        totalCards,
        cardsWithImage,
        cardsWithAnimation,
        mediaPrompts: mediaPrompts.promptCount,
      },
      null,
      2,
    ),
  );
}

const HELP_OPTION = {
  help: {
    type: 'boolean',
    short: 'h',
    description: 'この使い方を表示して終える（ファイルは書かない）',
  },
};

function parseCardIds(value) {
  const ids = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) {
    throw new Error("Option '--ids' must contain at least one card ID");
  }
  return ids;
}

// コマンドごとの説明・受け付ける引数（util.parseArgs の options と --help の表示を兼ねる）・実行内容。
// toOpts（省略時はそのまま渡す）は解釈した値を検査して実行関数に渡す形にし、不正なら例外を投げる（ファイルを読み書きする前に止める）
const COMMANDS = {
  summary: {
    description:
      '試験日までの残日数・デッキ別の進み具合・直近の成績を JSON で出す',
    options: HELP_OPTION,
    run: cmdSummary,
  },
  next: {
    description:
      '次に出題するカードを、復習期限切れ → 未学習（優先度 S → A → B）の順に JSON で出す',
    options: {
      limit: {
        type: 'string',
        valueName: 'n',
        default: '5',
        description: '出すカードの最大枚数（1 以上の整数）',
      },
      deck: {
        type: 'string',
        valueName: 'deckId',
        description: 'このデッキのカードだけにする（例: symbols）',
      },
      ...HELP_OPTION,
    },
    toOpts: (v) => ({ ...v, limit: toInteger('limit', v.limit, { min: 1 }) }),
    run: cmdNext,
  },
  review: {
    description:
      '1 枚の回答結果を FSRS の状態と学習ログ（progress/）に書き込む',
    options: {
      card: {
        type: 'string',
        valueName: 'cardId',
        description: '答えたカードの ID（必須）',
      },
      rating: {
        type: 'string',
        valueName: '1|2|3|4',
        description: '自己評価（必須。1=Again 2=Hard 3=Good 4=Easy）',
      },
      source: {
        type: 'string',
        valueName: 'name',
        default: 'ai-chat',
        description: '学習ログに記録する出題元',
      },
      elapsed: {
        type: 'string',
        valueName: 'ms',
        default: '0',
        description: '回答にかかった時間（ミリ秒。0 以上の整数）',
      },
      ...HELP_OPTION,
    },
    toOpts: (v) => ({
      ...v,
      card: requireOption(v, 'card'),
      rating: toInteger('rating', requireOption(v, 'rating'), {
        min: 1,
        max: 4,
      }),
      elapsed: toInteger('elapsed', v.elapsed, { min: 0 }),
    }),
    run: cmdReview,
  },
  validate: {
    description:
      'data/cards/ のカードの形式・配置・1 ファイルの文字数上限とメディアの参照先、data/media_prompts/ とカードの整合を検査する',
    options: HELP_OPTION,
    run: cmdValidate,
  },
  show: {
    description:
      '指定した ID のカード定義と対応メディアプロンプトを JSON で出す',
    options: {
      ids: {
        type: 'string',
        valueName: 'id,...',
        description:
          '表示するカードの ID をカンマ区切りで指定する（必須。例: wt-010,sym-024）',
      },
      ...HELP_OPTION,
    },
    toOpts: (v) => ({ ...v, ids: parseCardIds(requireOption(v, 'ids')) }),
    run: cmdShow,
  },
};

const PROG = 'node scripts/coach_cli.mjs';

function usage(cmd) {
  if (cmd) {
    const { description, options } = COMMANDS[cmd];
    return [
      `Usage: ${PROG} ${cmd} [options]`,
      '',
      description,
      '',
      'Options:',
      ...formatOptions(options),
    ].join('\n');
  }
  return [
    `Usage: ${PROG} <command> [options]`,
    '',
    'Commands:',
    ...Object.entries(COMMANDS).map(
      ([name, c]) => `  ${name.padEnd(12)}${c.description}`,
    ),
    '',
    `各コマンドの引数は \`${PROG} <command> --help\` で確かめる。`,
    '',
    'Options:',
    ...formatOptions(HELP_OPTION),
  ].join('\n');
}

/**
 * コマンドと引数を解釈する。help なら使い方を出す対象を、そうでなければ実行するコマンドと検査済みの値を返す。
 * 不明なコマンド・引数や不正な値では、使い方を出す対象（command）を添えた例外を投げる
 */
function parseCommandLine(argv) {
  const [first, ...rest] = argv;
  if (!Object.hasOwn(COMMANDS, first)) {
    // コマンドなしでは --help だけを受け付け、引数がなくても全体の使い方を出す
    const { positionals } = parseStrictArgs(argv, HELP_OPTION, {
      allowPositionals: true,
    });
    if (positionals.length > 0) {
      throw new Error(`Unknown command '${positionals[0]}'`);
    }
    return { help: true, cmd: null };
  }
  const { options, toOpts = (v) => v } = COMMANDS[first];
  try {
    const { values } = parseStrictArgs(rest, options);
    if (values.help) return { help: true, cmd: first };
    return { cmd: first, opts: toOpts(values) };
  } catch (err) {
    err.command = first;
    throw err;
  }
}

if (import.meta.main) {
  let parsed;
  try {
    parsed = parseCommandLine(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}\n\n${usage(err.command)}`);
    process.exit(1);
  }
  if (parsed.help) {
    console.log(usage(parsed.cmd));
  } else {
    COMMANDS[parsed.cmd].run(parsed.opts);
  }
}
