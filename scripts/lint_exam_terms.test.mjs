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
  'data/cards/numbers_laws.json':
    '{"explanation":"露出型コンセントの取替え"}\n',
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

  it('data/cards/numbers_laws.json では露出型コンセントのみ許容し、他の禁止表記は検出する', () => {
    setupRepo(dir, {
      'data/cards/numbers_laws.json': [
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
      errors.every((e) => e.startsWith('data/cards/numbers_laws.json:2 ')),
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
});
