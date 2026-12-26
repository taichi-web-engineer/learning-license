import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { validateCard } from './coach_cli.mjs';
import { MAX_FILE_CHARS } from './file_char_limit.mjs';
import { ROOT } from './paths.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'coach_cli.mjs');
const PROGRESS_FILES = ['fsrs_state.json', 'study_log.jsonl'].map((f) =>
  path.join(ROOT, 'progress', f),
);

// 引数の検査をすり抜けても進捗を書き込まないよう、review には存在しないカード ID を渡す
const NO_SUCH_CARD = 'no-such-card-000';

// 親の環境の COACH_ROOT は引き継がず、coachRoot を渡したときだけデータの置き場を差し替える
function run(args, { coachRoot } = {}) {
  const { COACH_ROOT: _inherited, ...env } = process.env;
  if (coachRoot) env.COACH_ROOT = coachRoot;
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env,
  });
}

function snapshotProgress() {
  return PROGRESS_FILES.map((f) =>
    existsSync(f) ? readFileSync(f, 'utf8') : null,
  );
}

function assertRejected(res, option) {
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, new RegExp(`^Error: .*${option}`));
  assert.match(res.stderr, /Usage: /);
  assert.equal(res.stdout, '');
}

describe('coach_cli.mjs の引数', () => {
  let before;
  beforeEach(() => {
    before = snapshotProgress();
  });
  afterEach(() => assert.deepEqual(snapshotProgress(), before));

  const review = ['review', '--card', NO_SUCH_CARD, '--rating', '3'];
  const rejected = [
    ['不明な引数', [...review, '--sorce', 'app'], '--sorce'],
    ['値が数でない --elapsed', [...review, '--elapsed', 'abc'], '--elapsed'],
    [
      '範囲外の --rating',
      ['review', '--card', NO_SUCH_CARD, '--rating', '5'],
      '--rating',
    ],
    // 後の正しい値で上書きされ、先の不正な値が検査をすり抜けないこと
    [
      '重複した引数',
      ['review', '--card', NO_SUCH_CARD, '--rating', '9', '--rating=3'],
      '--rating',
    ],
    ['値が空の引数', [...review, '--source', ''], '--source'],
    ['値の欠けた引数', [...review, '--source'], '--source'],
    ['不明な引数（next）', ['next', '--dek', 'symbols'], '--dek'],
    ['値が数でない --limit', ['next', '--limit', 'abc'], '--limit'],
    ['必須引数欠落（show）', ['show'], '--ids'],
    ['値が空の --ids（show）', ['show', '--ids', ''], '--ids'],
    ['カンマと空白だけの --ids（show）', ['show', '--ids', ' , '], '--ids'],
    ['不明な引数（show）', ['show', '--id', NO_SUCH_CARD], '--id'],
  ];
  for (const [label, args, option] of rejected) {
    it(`${label}はエラーと使い方を出して 1 で終わり、進捗を書き換えない`, () => {
      assertRejected(run(args), option);
    });
  }

  const accepted = {
    summary: ['--help'],
    next: ['--limit', '--deck', '--help'],
    review: ['--card', '--rating', '--source', '--elapsed', '--help'],
    validate: ['--help'],
    show: ['--ids', '--help'],
  };
  for (const [cmd, options] of Object.entries(accepted)) {
    it(`${cmd} --help は受け付ける引数をすべて載せた使い方を出して 0 で終わる`, () => {
      const res = run([cmd, '--help']);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, new RegExp(`^Usage: .* ${cmd} `));
      for (const option of options) assert.ok(res.stdout.includes(option));
    });
  }

  it('シンボリックリンク経由で起動しても CLI が実行される', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'coach-cli-link-'));
    try {
      const link = path.join(dir, 'coach_cli_link.mjs');
      symlinkSync(SCRIPT, link);
      const res = spawnSync(process.execPath, [link, '--help'], {
        encoding: 'utf8',
      });
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /^Usage: /);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('coach_cli.mjs validate', () => {
  it('リポジトリのカードと data/media_prompts/ を突き合わせて成功し、プロンプトの総数を出す', () => {
    const res = run(['validate']);
    assert.equal(res.status, 0, res.stderr);
    assert.ok(JSON.parse(res.stdout).mediaPrompts >= 90);
  });

  it('validateCard は未確認の英語語源をエラーで止め、許可リスト済みと日本語表記は通す', () => {
    const errors = [];
    validateCard(
      {
        id: 'sym-test',
        type: 'choice',
        question: '図記号 E の意味は？',
        choices: ['接地極付', '防雨形'],
        answerIndex: 0,
        answer: '接地極付',
        explanation: 'E＝Earth（接地極付）',
      },
      {
        file: 'symbols.json',
        seenIds: new Set(),
        validAnimations: new Set(),
        errors,
      },
    );

    assert.equal(errors.length, 1);
    assert.match(errors[0], /sym-test: explanation .*"E＝Earth"/);

    const okErrors = [];
    validateCard(
      {
        id: 'wt-test',
        type: 'choice',
        question: 'CD管の説明は？',
        choices: ['自己消火性なし', '自己消火性あり'],
        answerIndex: 0,
        answer: '自己消火性なし',
        explanation: 'CD＝Combined Duct。E＝接地極付。',
      },
      {
        file: 'wiring_tools.json',
        seenIds: new Set(),
        validAnimations: new Set(),
        errors: okErrors,
      },
    );

    assert.deepEqual(okErrors, []);
  });

  describe('COACH_ROOT で差し替えたデータ', () => {
    const DECK_FILE = 'deck.json';
    const card = (id) => ({
      id,
      question: 'q',
      answer: 'a',
      explanation: 'e',
    });
    let root;
    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), 'coach-root-'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    /** root の data/cards/ と data/media_prompts/ に、同じファイル名のデッキとプロンプトを 1 つずつ置く */
    function writeData({ cards, prompts }) {
      const files = {
        cards: { deckId: 'deck', deckTitle: 'Deck', cards },
        media_prompts: prompts,
      };
      for (const [dir, data] of Object.entries(files)) {
        mkdirSync(path.join(root, 'data', dir), { recursive: true });
        writeFileSync(
          path.join(root, 'data', dir, DECK_FILE),
          JSON.stringify(data),
        );
      }
    }

    function assertFailed(res, errors) {
      assert.equal(res.status, 1, res.stdout);
      assert.equal(
        res.stderr,
        ['Validation FAILED:', ...errors.map((e) => `  - ${e}`), ''].join('\n'),
      );
      assert.equal(res.stdout, '');
    }

    it('カードに不備があれば、その不備を標準エラーに出して 1 で終わる', () => {
      writeData({
        cards: [{ ...card('x-001'), explanation: '' }],
        prompts: {},
      });
      assertFailed(run(['validate'], { coachRoot: root }), [
        'x-001: missing question, answer, or explanation',
      ]);
    });

    it('選択式カードが選択肢を番号で指していれば、その箇所を標準エラーに出して 1 で終わる', () => {
      writeData({
        cards: [
          {
            ...card('x-001'),
            type: 'choice',
            choices: ['a', 'b'],
            answerIndex: 0,
            explanation: '選択肢1は誤り。',
          },
        ],
        prompts: {},
      });
      assertFailed(run(['validate'], { coachRoot: root }), [
        'x-001: explanation contains choice position reference "選択肢1" (選択肢は出題時にシャッフルされるため、番号ではなく内容で指すこと)',
      ]);
    });

    it('カードのフィールドの型が PWA の型と食い違えば、そのフィールドを標準エラーに出して 1 で終わる', () => {
      writeData({
        cards: [
          {
            ...card('x-001'),
            analogy: 1,
            tags: 'tag',
            choices: ['a', 2],
            answerMedia: { caption: ['c'], callouts: '吹き出し' },
          },
          {
            ...card('x-002'),
            analogy: 'a',
            tags: ['tag'],
            choices: ['a', 'b'],
            answerMedia: { caption: 'c', callouts: ['吹き出し'] },
          },
          // 選択式でないカードでも、PWA は choices と answerIndex があれば選択肢を並べ替える
          { ...card('x-003'), choices: ['a', 'b'], answerIndex: '0' },
          { ...card('x-004'), id: 4 },
        ],
        prompts: {},
      });
      assertFailed(run(['validate'], { coachRoot: root }), [
        'x-001: analogy must be a string',
        'x-001: choices must be an array of strings',
        'x-001: tags must be an array of strings',
        'x-001: answerMedia.caption must be a string',
        'x-001: answerMedia.callouts must be an array of strings',
        'x-003: answerIndex must be an integer',
        '4: id must be a string',
      ]);
    });

    it('プロンプトに不備があれば、その不備を標準エラーに出して 1 で終わる', () => {
      writeData({
        cards: [card('x-001')],
        prompts: { 'x-999': { prompt: 'p' } },
      });
      assertFailed(run(['validate'], { coachRoot: root }), [
        `media_prompts/${DECK_FILE}: cardId "x-999" is not a card of data/cards/${DECK_FILE}`,
      ]);
    });

    /** root の data/ からのパス → 中身（文字列はそのまま、ほかは JSON にする）を書く */
    function writeFiles(files) {
      for (const [rel, content] of Object.entries(files)) {
        const full = path.join(root, 'data', rel);
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(
          full,
          typeof content === 'string' ? content : JSON.stringify(content),
        );
      }
    }
    const DECK_META = { deckId: 'deck', deckTitle: 'Deck' };

    it('data/cards/ の上限を超えたファイルと分割配置の不備を、カードの不備と合わせて標準エラーに出して 1 で終わる', () => {
      const over = MAX_FILE_CHARS + 1;
      writeFiles({
        'cards/big.json': JSON.stringify({
          deckId: 'big',
          deckTitle: 'Big',
          cards: [],
        }).padEnd(over, ' '),
        'cards/deck/_deck.json': DECK_META,
        'cards/deck/x-001.json': { ...card('x-002'), explanation: '' },
        'cards/nometa/y-001.json': card('y-001'),
        'media_prompts/deck.json': {},
      });

      assertFailed(run(['validate'], { coachRoot: root }), [
        `big.json: exceeds ${MAX_FILE_CHARS} characters (${over} chars)`,
        'deck/x-001.json: card id "x-002" does not match the file name',
        'nometa/: missing _deck.json',
        'x-002: missing question, answer, or explanation',
      ]);
    });
  });
});

describe('coach_cli.mjs show', () => {
  it('リポジトリの指定カードと対応メディアプロンプトを指定順に JSON 出力する', () => {
    const res = run(['show', '--ids', 'wt-010,sym-024']);
    assert.equal(res.status, 0, res.stderr);
    const body = JSON.parse(res.stdout);
    assert.equal(body.count, 2);
    assert.deepEqual(
      body.cards.map((entry) => ({
        id: entry.card.id,
        cardFile: entry.cardFile,
        deckId: entry.deckId,
      })),
      [
        {
          id: 'wt-010',
          cardFile: 'data/cards/wiring_tools.json',
          deckId: 'wiring_tools',
        },
        {
          id: 'sym-024',
          cardFile: 'data/cards/symbols/sym-024.json',
          deckId: 'symbols',
        },
      ],
    );
    assert.equal(typeof body.cards[0].mediaPrompt?.prompt, 'string');
    assert.equal(typeof body.cards[1].mediaPrompt?.prompt, 'string');
  });

  describe('COACH_ROOT で差し替えたデータ', () => {
    const makeCard = (id) => ({
      id,
      question: `q-${id}`,
      answer: `a-${id}`,
      explanation: `e-${id}`,
    });
    let root;
    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), 'coach-show-'));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    function writeJson(subDir, file, data) {
      const dir = path.join(root, 'data', subDir);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, file), JSON.stringify(data));
    }

    const writeDeck = (name, cards) =>
      writeJson('cards', `${name}.json`, {
        deckId: name,
        deckTitle: `${name} Deck`,
        cards,
      });

    it('単一 ID でカード定義・メタ情報・プロンプトを返し、プロンプト未定義カードは mediaPrompt を null にする', () => {
      const withPrompt = makeCard('a-001');
      const withoutPrompt = makeCard('a-002');
      writeDeck('alpha', [withPrompt, withoutPrompt]);
      writeJson('media_prompts', 'alpha.json', {
        'a-001': { prompt: 'prompt-a1' },
      });

      const res1 = run(['show', '--ids', 'a-001'], { coachRoot: root });
      assert.equal(res1.status, 0, res1.stderr);
      assert.deepEqual(JSON.parse(res1.stdout), {
        count: 1,
        cards: [
          {
            cardFile: 'data/cards/alpha.json',
            deckId: 'alpha',
            deckTitle: 'alpha Deck',
            card: withPrompt,
            mediaPrompt: { prompt: 'prompt-a1' },
          },
        ],
      });

      const res2 = run(['show', '--ids', 'a-002'], { coachRoot: root });
      assert.equal(res2.status, 0, res2.stderr);
      const body2 = JSON.parse(res2.stdout);
      assert.equal(body2.count, 1);
      assert.ok(Object.hasOwn(body2.cards[0], 'mediaPrompt'));
      assert.equal(body2.cards[0].mediaPrompt, null);
    });

    it('分割配置のデッキのカードは、cardFile にそのカードのファイルを返す', () => {
      const cardB = makeCard('b-002');
      writeJson('cards/beta', '_deck.json', {
        deckId: 'beta',
        deckTitle: 'beta Deck',
      });
      writeJson('cards/beta', 'b-001.json', makeCard('b-001'));
      writeJson('cards/beta', 'b-002.json', cardB);

      const res = run(['show', '--ids', 'b-002'], { coachRoot: root });

      assert.equal(res.status, 0, res.stderr);
      assert.deepEqual(JSON.parse(res.stdout).cards, [
        {
          cardFile: 'data/cards/beta/b-002.json',
          deckId: 'beta',
          deckTitle: 'beta Deck',
          card: cardB,
          mediaPrompt: null,
        },
      ]);
    });

    it('複数デッキの ID を空白混じりで指定しても、トリムして指定順に返す', () => {
      const cardA = makeCard('a-001');
      const cardB = makeCard('b-001');
      writeDeck('alpha', [cardA]);
      writeDeck('beta', [cardB]);
      writeJson('media_prompts', 'beta.json', {
        'b-001': { prompt: 'prompt-b1' },
      });

      const res = run(['show', '--ids', ' b-001 , a-001 '], {
        coachRoot: root,
      });
      assert.equal(res.status, 0, res.stderr);
      assert.deepEqual(JSON.parse(res.stdout), {
        count: 2,
        cards: [
          {
            cardFile: 'data/cards/beta.json',
            deckId: 'beta',
            deckTitle: 'beta Deck',
            card: cardB,
            mediaPrompt: { prompt: 'prompt-b1' },
          },
          {
            cardFile: 'data/cards/alpha.json',
            deckId: 'alpha',
            deckTitle: 'alpha Deck',
            card: cardA,
            mediaPrompt: null,
          },
        ],
      });
    });

    it('data/media_prompts/ が存在しなくても mediaPrompt: null で成功する', () => {
      const cardA = makeCard('a-001');
      writeDeck('alpha', [cardA]);

      const res = run(['show', '--ids', 'a-001'], { coachRoot: root });
      assert.equal(res.status, 0, res.stderr);
      assert.deepEqual(JSON.parse(res.stdout), {
        count: 1,
        cards: [
          {
            cardFile: 'data/cards/alpha.json',
            deckId: 'alpha',
            deckTitle: 'alpha Deck',
            card: cardA,
            mediaPrompt: null,
          },
        ],
      });
    });

    it('未知の ID が 1 つでも含まれると標準エラーに理由を出して 1 で終わり、標準出力は空にする', () => {
      writeDeck('alpha', [makeCard('a-001')]);

      const res = run(
        ['show', '--ids', 'a-001,no-such-1,no-such-2,no-such-1'],
        { coachRoot: root },
      );
      assert.equal(res.status, 1, res.stdout);
      assert.equal(res.stdout, '');
      assert.equal(res.stderr, 'Card not found: no-such-1, no-such-2\n');
    });
  });
});

describe('coach_cli.mjs summary', () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'coach-summary-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('YAML として profile.yaml を読み、コメント内の日付に惑わされずクォートなし・単一引用符の目標日も取り出す', () => {
    writeFileSync(
      path.join(root, 'profile.yaml'),
      [
        'target_exam:',
        '  milestones:',
        '    # 旧値: ginou_exam_date: "2027-07-18"',
        '    gakka_cbt_target_date: 2027-04-25',
        "    ginou_exam_date: '2027-07-17'",
        'study_plan:',
        "  current_phase: 'phase_2_cbt_sprint'",
        '',
      ].join('\n'),
    );

    const res = run(['summary'], { coachRoot: root });
    assert.equal(res.status, 0, res.stderr);
    const body = JSON.parse(res.stdout);
    assert.equal(body.phase, 'phase_2_cbt_sprint');
    assert.equal(body.countdown.gakkaCbtTarget, '2027-04-25');
    assert.equal(body.countdown.ginouExamDate, '2027-07-17');
  });
});
