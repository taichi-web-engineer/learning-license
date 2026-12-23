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

    it('プロンプトに不備があれば、その不備を標準エラーに出して 1 で終わる', () => {
      writeData({
        cards: [card('x-001')],
        prompts: { 'x-999': { prompt: 'p' } },
      });
      assertFailed(run(['validate'], { coachRoot: root }), [
        `media_prompts/${DECK_FILE}: cardId "x-999" is not a card of data/cards/${DECK_FILE}`,
      ]);
    });
  });
});
