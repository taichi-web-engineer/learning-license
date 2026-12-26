import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { ROOT } from './paths.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'lint_exam_terms.mjs');

const BASE_FIXTURES = {
  'curriculum/ginou_13_problems.yaml': 'name: 露出形コンセント\n',
  'knowledge/pareto_cheatsheet.md': '# 差込形コネクタと欠陥基準\n',
  'data/cards/numbers_laws/law-012.json':
    '{"id":"law-012","explanation":"露出型コンセントの取替え"}\n',
  'web/src/components/CheatSheetView.tsx':
    'export const C = () => <p>欠陥</p>;\n',
};

function setupRepo(dir, overrides = {}) {
  for (const [rel, content] of Object.entries({
    ...BASE_FIXTURES,
    ...overrides,
  })) {
    if (content === undefined) continue;
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

function execLint(dir) {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
}

function relativeErrors(dir, stderr) {
  const dirPrefix = `${path.relative(ROOT, dir)}/`;
  return stderr
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => line.replace(dirPrefix, ''));
}

// 違反メッセージを [位置, 最初に引用された検出語句] の組にする
function locationsAndTerms(errors) {
  return errors.map((e) => [e.split(' ')[0], e.match(/"([^"]+)"/)?.[1]]);
}

describe('lint_exam_terms.mjs', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), 'lint-exam-terms-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('公式表記のみ・法令カードの露出型コンセント・テストファイル・対象外ディレクトリの禁止表記は終了コード 0 で通す', () => {
    setupRepo(dir, {
      'web/src/lib/sample.test.ts': 'export const bad = "重大欠陥";\n',
      'web/src/components/Sample.test.tsx':
        'export const bad = "差込型コネクタ";\n',
      'docs/memo.md': '重大欠陥と露出型コンセントと差込型コネクタ\n',
      'README.md': '露出型コンセント\n',
      '.claude/skills/dummy/SKILL.md': '重大欠陥\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
  });

  it('4 種の対象ファイルにある禁止表記を <相対パス>:<行番号>・禁止表記・公式表記付きで終了コード 1 で止める', () => {
    setupRepo(dir, {
      'curriculum/defect_checklist.yaml': 'ok: 欠陥\nbad: 重大欠陥と重大欠陥\n',
      'knowledge/pareto_cheatsheet.md': '解説\n接続は差込型コネクタを使う\n',
      'data/cards/symbols.json': '{"q":"露出型コンセント"}\n',
      'web/src/lib/terms.ts': 'export const label = "露出型コンセント";\n',
      'web/src/components/CheatSheetView.tsx':
        'export const view = () => <p>差込型コネクタ</p>;\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    assert.equal(errors.length, 6, res.stderr);
    const expected = [
      ['curriculum/defect_checklist.yaml:2', '重大欠陥', '欠陥'],
      ['curriculum/defect_checklist.yaml:2', '重大欠陥', '欠陥'],
      ['data/cards/symbols.json:1', '露出型コンセント', '露出形コンセント'],
      ['knowledge/pareto_cheatsheet.md:2', '差込型コネクタ', '差込形コネクタ'],
      [
        'web/src/components/CheatSheetView.tsx:1',
        '差込型コネクタ',
        '差込形コネクタ',
      ],
      ['web/src/lib/terms.ts:1', '露出型コンセント', '露出形コンセント'],
    ];
    for (const [i, [loc, prohibited, official]] of expected.entries()) {
      assert.ok(errors[i].startsWith(`${loc} `), `line ${i}: ${errors[i]}`);
      assert.ok(
        errors[i].includes(`"${prohibited}"`),
        `line ${i}: ${errors[i]}`,
      );
      assert.ok(errors[i].includes(`"${official}"`), `line ${i}: ${errors[i]}`);
    }
  });

  it('data/cards/numbers_laws/law-012.json では露出型コンセントのみ許容し、他の禁止表記は検出する', () => {
    setupRepo(dir, {
      'data/cards/numbers_laws/law-012.json': [
        '{"law":"露出型コンセント",',
        ' "note":"重大欠陥と差込型コネクタ"}',
        '',
      ].join('\n'),
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    assert.equal(errors.length, 2, res.stderr);
    assert.ok(
      errors.every((e) =>
        e.startsWith('data/cards/numbers_laws/law-012.json:2 '),
      ),
    );
    assert.ok(
      errors.some((e) => e.includes('"重大欠陥"') && e.includes('"欠陥"')),
    );
    assert.ok(
      errors.some(
        (e) => e.includes('"差込型コネクタ"') && e.includes('"差込形コネクタ"'),
      ),
    );
  });

  it('リングスリーブ刻印「○」に通称「極小」を直結・無説明で括弧書きした 3 表記を、通称明示への誘導付きで終了コード 1 で止める', () => {
    setupRepo(dir, {
      'knowledge/pareto_cheatsheet.md':
        '| 1.6mm × 2本 | 小 | ○（極小） |\n刻印は極小○\n',
      'data/cards/ring_sleeve.json': '{"answer":"小スリーブ・○(極小)"}\n',
      'web/src/components/CheatSheetView.tsx':
        'export const C = () => <p>極小○で圧着</p>;\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    const expected = [
      ['data/cards/ring_sleeve.json:1', '(極小)'],
      ['knowledge/pareto_cheatsheet.md:1', '（極小）'],
      ['knowledge/pareto_cheatsheet.md:2', '極小○'],
      ['web/src/components/CheatSheetView.tsx:1', '極小○'],
    ];
    assert.deepEqual(locationsAndTerms(errors), expected, res.stderr);
    for (const error of errors) {
      assert.ok(error.includes('公式表記 "○"'), error);
      assert.ok(error.includes('通称と明示'), error);
    }
  });

  it('早見表の表セルのように Markdown の太字記号を挟んだ **○**（極小） と、禁止表記の途中に太字記号が入る 極小**○** も終了コード 1 で止める', () => {
    setupRepo(dir, {
      'knowledge/pareto_cheatsheet.md':
        '| 1.6mm × 2本 | **小** | **○**（極小） |\n刻印は極小**○**\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    assert.deepEqual(
      locationsAndTerms(relativeErrors(dir, res.stderr)),
      [
        ['knowledge/pareto_cheatsheet.md:1', '（極小）'],
        ['knowledge/pareto_cheatsheet.md:2', '極小○'],
      ],
      res.stderr,
    );
  });

  it('「○」と隣り合わない括弧書きの「極小」（閉じ括弧を挟む形・早見表データの markNote・「○」を伴わない形）も、全角・半角とも終了コード 1 で止める', () => {
    setupRepo(dir, {
      'knowledge/pareto_cheatsheet.md': [
        '刻印「○」（極小）で圧着',
        '刻印『○』（極小）で圧着',
        '刻印「○」(極小)で圧着',
        '',
      ].join('\n'),
      'data/cheatsheet.json': [
        '{',
        '  "mark": "○",',
        '  "markNote": "（極小）※2 ← これだけ「○」！"',
        '}',
        '',
      ].join('\n'),
      'data/cards/ring_sleeve.json':
        '{"answer":"小スリーブ（極小）","explanation":"小スリーブ(極小)"}\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    const expected = [
      ['data/cards/ring_sleeve.json:1', '（極小）'],
      ['data/cards/ring_sleeve.json:1', '(極小)'],
      ['data/cheatsheet.json:3', '（極小）'],
      ['knowledge/pareto_cheatsheet.md:1', '（極小）'],
      ['knowledge/pareto_cheatsheet.md:2', '（極小）'],
      ['knowledge/pareto_cheatsheet.md:3', '(極小)'],
    ];
    assert.deepEqual(locationsAndTerms(errors), expected, res.stderr);
    for (const error of errors) {
      assert.ok(error.includes('公式表記 "○"'), error);
      assert.ok(error.includes('通称と明示'), error);
    }
  });

  it('正式刻印「○」のみの表記と、通称と明示した「極小」の併記は終了コード 0 で通す', () => {
    setupRepo(dir, {
      'knowledge/pareto_cheatsheet.md': [
        '| 1.6mm × 2本 | 小 | ○ |',
        '| 1.6mm × 2本 | **小** | **○**（暗記用の通称：極小） |',
        '「極小」は暗記用の通称であり、公式の刻印名ではありません。',
        '',
      ].join('\n'),
      'data/cards/ring_sleeve.json': JSON.stringify({
        deckId: 'ring_sleeve',
        cards: [
          {
            id: 'rs-001',
            answer: '小スリーブ・刻印『○』',
            explanation: '正式な刻印は『○』（通称：極小）',
            answerMedia: { caption: '圧着マーク「○」（通称「極小」）' },
          },
        ],
      }),
      'web/src/components/CheatSheetView.tsx':
        'export const C = () => <p>刻印「○」（通称：極小）</p>;\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
  });

  it('対象パターンに一致するファイルが 0 件なら終了コード 2 で止める', () => {
    setupRepo(dir, {
      'curriculum/ginou_13_problems.yaml': undefined,
    });

    const res = execLint(dir);

    assert.equal(res.status, 2, res.stderr);
    assert.match(
      res.stderr,
      /curriculum\/\*\*\/\*\.yaml に当たるファイルがない/,
    );
  });

  it('テストファイルしか一致しないパターンも 0 件として終了コード 2 で止める', () => {
    setupRepo(dir, {
      'web/src/components/CheatSheetView.tsx': undefined,
      'web/src/components/CheatSheetView.test.tsx': 'export const ok = 1;\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 2, res.stderr);
    assert.match(
      res.stderr,
      /web\/src\/\*\*\/\*\.\{ts,tsx\} に当たるファイルがない/,
    );
  });

  it('カード本文の対象 8 フィールドすべてにある禁止 3 語をファイルパス・カード ID・フィールド名・検出語句付きで終了コード 1 で止める', () => {
    setupRepo(dir, {
      'data/cards/symbols.json': JSON.stringify(
        {
          deckId: 'symbols',
          deckTitle: '配線図記号',
          cards: [
            {
              id: 'sym-001',
              question: '超頻出の配線図記号はどれか？',
              choices: ['通常の選択肢', '最頻出のスイッチ'],
              answer: '最もよく出る片切スイッチ',
              explanation: 'ここは超頻出の知識です。',
              analogy: '最頻出の身近な例。',
              answerMedia: {
                caption: '最もよく出る図解キャプション',
                callouts: ['安全なポイント', '超頻出の吹き出し'],
                alt: '最頻出の実物イメージ',
              },
            },
          ],
        },
        null,
        2,
      ),
      'data/cards/sub/extra.json': JSON.stringify(
        {
          deckId: 'extra',
          cards: [
            {
              id: 'ext-001',
              question: 'サブディレクトリの最もよく出る問題',
            },
          ],
        },
        null,
        2,
      ),
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    const expected = [
      ['data/cards/sub/extra.json', 'ext-001', 'question', '最もよく出る'],
      ['data/cards/symbols.json', 'sym-001', 'question', '超頻出'],
      ['data/cards/symbols.json', 'sym-001', 'answer', '最もよく出る'],
      ['data/cards/symbols.json', 'sym-001', 'explanation', '超頻出'],
      ['data/cards/symbols.json', 'sym-001', 'analogy', '最頻出'],
      ['data/cards/symbols.json', 'sym-001', 'choices[1]', '最頻出'],
      [
        'data/cards/symbols.json',
        'sym-001',
        'answerMedia.caption',
        '最もよく出る',
      ],
      ['data/cards/symbols.json', 'sym-001', 'answerMedia.alt', '最頻出'],
      [
        'data/cards/symbols.json',
        'sym-001',
        'answerMedia.callouts[1]',
        '超頻出',
      ],
    ];
    assert.equal(errors.length, expected.length, res.stderr);
    for (const [i, [file, cardId, field, term]] of expected.entries()) {
      assert.ok(
        errors[i].startsWith(`${file} ${cardId}: ${field} `),
        `line ${i}: ${errors[i]}`,
      );
      assert.ok(errors[i].includes(`"${term}"`), `line ${i}: ${errors[i]}`);
    }
  });

  it('1 つのフィールドや 1 つのカードに複数箇所の禁止語句がある場合もすべて報告する', () => {
    setupRepo(dir, {
      'data/cards/symbols.json': JSON.stringify(
        {
          deckId: 'symbols',
          cards: [
            {
              id: 'sym-010',
              explanation:
                '超頻出で、しかも超頻出。最頻出かつ最もよく出る論点。',
              analogy: 'ここも超頻出の例え。',
            },
            {
              id: 'sym-011',
              question: '2 枚目のカードでも最頻出と書いてしまった例',
            },
          ],
        },
        null,
        2,
      ),
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    const expected = [
      ['sym-010', 'explanation', '超頻出'],
      ['sym-010', 'explanation', '超頻出'],
      ['sym-010', 'explanation', '最頻出'],
      ['sym-010', 'explanation', '最もよく出る'],
      ['sym-010', 'analogy', '超頻出'],
      ['sym-011', 'question', '最頻出'],
    ];
    assert.equal(errors.length, expected.length, res.stderr);
    for (const [i, [cardId, field, term]] of expected.entries()) {
      assert.ok(
        errors[i].startsWith(`data/cards/symbols.json ${cardId}: ${field} `),
        `line ${i}: ${errors[i]}`,
      );
      assert.ok(errors[i].includes(`"${term}"`), `line ${i}: ${errors[i]}`);
    }
  });

  it('カード本文の「超定番」を、定番ミス・定番の引っかけのような語の一部でも終了コード 1 で止める', () => {
    setupRepo(dir, {
      'data/cards/ring_sleeve.json': JSON.stringify(
        {
          deckId: 'ring_sleeve',
          cards: [
            {
              id: 'rs-900',
              explanation: '早とちりするのが超定番ミス。',
              answerMedia: { caption: '超定番パターン' },
            },
          ],
        },
        null,
        2,
      ),
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    const expected = ['explanation', 'answerMedia.caption'];
    assert.equal(errors.length, expected.length, res.stderr);
    for (const [i, field] of expected.entries()) {
      assert.ok(
        errors[i].startsWith(`data/cards/ring_sleeve.json rs-900: ${field} `),
        `line ${i}: ${errors[i]}`,
      );
      assert.ok(errors[i].includes('"超定番"'), `line ${i}: ${errors[i]}`);
    }
  });

  it('カードの tags にある禁止 3 語をカード ID・tags の添字・検出語句と priority への誘導付きで終了コード 1 で止める', () => {
    setupRepo(dir, {
      'data/cards/symbols.json': JSON.stringify(
        {
          deckId: 'symbols',
          cards: [
            {
              id: 'sym-020',
              priority: 'S',
              tags: ['スイッチ', '最頻出', 3, '超頻出'],
              question: '押さえておきたい重要な鑑別ポイントはどれか？',
            },
            {
              id: 'sym-021',
              tags: ['最もよく出る'],
            },
            {
              id: 'sym-022',
              tags: '最頻出',
            },
          ],
        },
        null,
        2,
      ),
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    const expected = [
      ['sym-020', 'tags[1]', '最頻出'],
      ['sym-020', 'tags[3]', '超頻出'],
      ['sym-021', 'tags[0]', '最もよく出る'],
    ];
    assert.equal(errors.length, expected.length, res.stderr);
    for (const [i, [cardId, field, term]] of expected.entries()) {
      assert.ok(
        errors[i].startsWith(`data/cards/symbols.json ${cardId}: ${field} `),
        `line ${i}: ${errors[i]}`,
      );
      assert.ok(errors[i].includes(`"${term}"`), `line ${i}: ${errors[i]}`);
      assert.ok(errors[i].includes('priority'), `line ${i}: ${errors[i]}`);
    }
  });

  it('カードの非対象フィールド・カードと knowledge の重要度表現・対象外ファイルの頻度表記は終了コード 0 で通す', () => {
    setupRepo(dir, {
      'curriculum/ginou_13_problems.yaml':
        'note: 超頻出・最頻出・最もよく出る\n',
      'knowledge/pareto_cheatsheet.md':
        '# 重要度の高い定番の注意点まとめ\n頻出の暗記ポイント\n',
      'knowledge/notes.test.mjs': 'export const s = "超頻出";\n',
      'knowledge/notes.txt': '最頻出\n',
      'docs/memo.md': '超頻出・最頻出・最もよく出る・超定番\n',
      'web/src/components/CheatSheetView.tsx':
        'export const C = () => <p>超頻出・最頻出・最もよく出る</p>;\n',
      'web/src/lib/sample.test.ts':
        'export const s = "超頻出・最頻出・最もよく出る";\n',
      'data/cards/symbols.json': JSON.stringify(
        {
          deckId: 'symbols',
          deckTitle: '超頻出デッキ',
          description: '最もよく出る項目の整理',
          cards: [
            {
              id: '最頻出-001',
              priority: '超頻出',
              category: '最もよく出る',
              tags: ['スイッチ', '重要', '技能直結'],
              question: '押さえておきたい重要な鑑別ポイントはどれか？',
              choices: ['要注意ポイントを確認する', '通常の選択肢'],
              answer: '要注意ポイントを確認する',
              explanation: '学習上の重要度が高い定番の鑑別ポイントです。',
              analogy: '家庭の壁スイッチと同じ仕組み。',
              answerMedia: {
                image: 'media/cards/超頻出.webp',
                caption: '押さえておきたい重要な鑑別ポイント',
                callouts: ['要注意ポイント', '安全確認'],
                alt: '配線図記号の実物写真イメージ',
              },
            },
          ],
        },
        null,
        2,
      ),
    });

    const res = execLint(dir);

    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
  });

  it('knowledge の文書にある禁止 4 語を、サブディレクトリや同じ行の複数箇所も含めて <相対パス>:<行番号>・検出語句付きで終了コード 1 で止める', () => {
    setupRepo(dir, {
      'knowledge/pareto_cheatsheet.md': [
        '# まとめ',
        '- 複線図（超頻出）と超頻出の公式',
        '',
        '最頻出の論点。差込型コネクタは最もよく出る',
        '',
      ].join('\n'),
      'knowledge/sub/extra.md': '重要な注意点\n\n早とちりが超定番ミス\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    const expected = [
      ['knowledge/pareto_cheatsheet.md:4', '差込型コネクタ'],
      ['knowledge/pareto_cheatsheet.md:2', '超頻出'],
      ['knowledge/pareto_cheatsheet.md:2', '超頻出'],
      ['knowledge/pareto_cheatsheet.md:4', '最頻出'],
      ['knowledge/pareto_cheatsheet.md:4', '最もよく出る'],
      ['knowledge/sub/extra.md:3', '超定番'],
    ];
    assert.deepEqual(locationsAndTerms(errors), expected, res.stderr);
    for (const error of errors.slice(1)) {
      assert.ok(error.includes('根拠のない出題頻度断定表記'), error);
    }
  });

  it('同じカードファイルに既存 TERM_RULES 違反と出題頻度断定表記が混在するとき両方を検出し、law-012.json の露出型コンセント除外も維持する', () => {
    setupRepo(dir, {
      'data/cards/numbers_laws/law-012.json': JSON.stringify(
        {
          id: 'law-012',
          explanation: '露出型コンセントと差込型コネクタは超頻出',
        },
        null,
        2,
      ),
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    assert.equal(errors.length, 2, res.stderr);
    assert.ok(
      errors.some(
        (e) =>
          e.startsWith('data/cards/numbers_laws/law-012.json:') &&
          e.includes('"差込型コネクタ"') &&
          e.includes('"差込形コネクタ"'),
      ),
      res.stderr,
    );
    assert.ok(
      errors.some(
        (e) =>
          e.startsWith(
            'data/cards/numbers_laws/law-012.json law-012: explanation ',
          ) && e.includes('"超頻出"'),
      ),
      res.stderr,
    );
    assert.ok(
      errors.every((e) => !e.includes('露出型コンセント')),
      res.stderr,
    );
  });

  it('露出型コンセントは、law-012 以外のカード（同じデッキの分割カード・1 ファイルに戻した numbers_laws.json）では終了コード 1 で止める', () => {
    setupRepo(dir, {
      'data/cards/numbers_laws/law-013.json':
        '{"id":"law-013","explanation":"露出型コンセントの取替え"}\n',
      'data/cards/numbers_laws.json':
        '{"cards":[{"id":"law-014","explanation":"露出型コンセント"}]}\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    assert.deepEqual(locationsAndTerms(relativeErrors(dir, res.stderr)), [
      ['data/cards/numbers_laws.json:1', '露出型コンセント'],
      ['data/cards/numbers_laws/law-013.json:1', '露出型コンセント'],
    ]);
  });

  it('分割配置のカード（1 カード 1 ファイル）の出題頻度断定表記を、id のないカードはファイル名で示して終了コード 1 で止め、_deck.json はカードとして検査しない', () => {
    setupRepo(dir, {
      'data/cards/symbols/sym-001.json': JSON.stringify({
        id: 'sym-001',
        question: '超頻出の配線図記号はどれか？',
        tags: ['最頻出'],
      }),
      'data/cards/symbols/sym-002.json': JSON.stringify({
        explanation: '超定番の引っかけ。',
      }),
      'data/cards/symbols/_deck.json': JSON.stringify({
        deckId: 'symbols',
        description: '超頻出の記号を集めたデッキ',
        explanation: '最頻出',
      }),
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    assert.deepEqual(
      relativeErrors(dir, res.stderr).map((e) => [
        e.split(' 根拠のない')[0],
        e.match(/"([^"]+)"/)?.[1],
      ]),
      [
        ['data/cards/symbols/sym-001.json sym-001: question', '超頻出'],
        ['data/cards/symbols/sym-001.json sym-001: tags[0]', '最頻出'],
        ['data/cards/symbols/sym-002.json sym-002: explanation', '超定番'],
      ],
    );
  });

  it('data/cheatsheet.json 内の非公式表記も検出し、カード出題頻度検査は対象外のまま保つ', () => {
    setupRepo(dir, {
      'data/cheatsheet.json': '{"note":"差込型コネクタを使う"}\n',
    });

    const res = execLint(dir);

    assert.equal(res.status, 1, res.stderr);
    const errors = relativeErrors(dir, res.stderr);
    assert.equal(errors.length, 1, res.stderr);
    assert.ok(errors[0].startsWith('data/cheatsheet.json:1 '), res.stderr);
    assert.ok(errors[0].includes('"差込型コネクタ"'), res.stderr);
    assert.ok(errors[0].includes('"差込形コネクタ"'), res.stderr);
  });
});
