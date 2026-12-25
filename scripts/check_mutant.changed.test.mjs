import assert from 'node:assert/strict';
import os from 'node:os';
import { describe, it } from 'node:test';
import {
  addTestToExistingFile,
  assertFailed,
  createFixture,
  NEW_UNIT_TEST,
  testFile,
  webTestFile,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  /** 既存テストが捕まえた理由の最後に続く、files のテストファイルを挙げた note の行（理由の終わりまで） */
  function changedNote(files) {
    return `\nnote: all catching tests are in test files changed in the working tree: ${files}; they may be tests added in this change, so check each of those files with --test too instead of making another mutant\n`;
  }

  const CAUGHT =
    /^Error: existing tests already catch the mutant; make another one\n {2}- /;
  const NOTE = /all catching tests are in test files changed/;

  it('作業ツリーで新しく足したテストファイル（--test のファイルではないもの）のテストだけが変異体を捕まえたら、既存テストが捕まえた理由の落ちたテストの行の後に、そのファイルを挙げた note を足して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_other.test.mjs',
      testFile('別のテスト', 'sub(5, 2)', 3),
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assertFailed(res, CAUGHT);
    assert.match(res.stderr, /^ {2}- 別のテスト \(\d+:\d+\): /m);
    assert.ok(
      res.stderr.endsWith(changedNote('scripts/calc_other.test.mjs')),
      res.stderr,
    );
    await fx.assertTreeUnchanged();
  });

  it('HEAD にあり、作業ツリーの内容が HEAD の版と違うテストファイルのテストだけが変異体を捕まえたら、そのファイルを挙げた note を足す', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc.test.mjs',
      `${testFile('add は足す', 'add(1, 2)', 3)}// 作業ツリーでの変更\n`,
    );
    const res = await fx.check(await fx.mutant('a + b', 'a - b'));
    assertFailed(res, CAUGHT);
    assert.ok(
      res.stderr.endsWith(changedNote('scripts/calc.test.mjs')),
      res.stderr,
    );
  });

  it('変異体を捕まえたテストに、HEAD から変わっていないテストファイルのものが 1 件でもあれば、新しいテストファイルのテストも捕まえていても note を足さない', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_other.test.mjs',
      testFile('別のテスト', 'add(2, 2)', 4),
    );
    const res = await fx.check(await fx.mutant('a + b', 'a - b'));
    assertFailed(res, CAUGHT);
    assert.match(res.stderr, /^ {2}- 別のテスト \(\d+:\d+\): /m);
    assert.match(res.stderr, /^ {2}- add は足す \(\d+:\d+\): /m);
    assert.doesNotMatch(res.stderr, NOTE);
  });

  it('HEAD の版の --test のファイルのテストが変異体を捕まえたら、変わっていないテストとして数え、note を足さない', async (t) => {
    const fx = await createFixture(t);
    const file = addTestToExistingFile(fx);
    const res = await fx.checkWith(file, await fx.mutant('a + b', 'a - b'));
    assertFailed(res, CAUGHT);
    assert.doesNotMatch(res.stderr, NOTE);
  });

  it('変異体を当てると HEAD の版の --test のファイルが読み込めなくなるときも、変わっていないテストとして数え、note を足さない', async (t) => {
    const fx = await createFixture(t);
    const file = 'scripts/calc_load.test.mjs';
    const head = `import { it } from 'node:test';
import * as calc from './calc.mjs';

if (calc.mul(2, 3) !== 6) throw new Error('変異体では読み込めない');
it('読み込めれば通るテスト', () => {});
`;
    fx.write(file, head);
    await fx.git('add', file);
    await fx.git('commit', '--quiet', '-m', 'load', '--', file);
    fx.write(file, `${head}it('足したテスト', () => {});\n`);
    const res = await fx.checkWith(file, await fx.mutant('a * b', 'a / b'));
    assertFailed(res, CAUGHT);
    assert.match(
      res.stderr,
      /^ {2}- scripts\/calc_load\.check-mutant-head-\d+\.test\.mjs: /m,
    );
    assert.doesNotMatch(res.stderr, NOTE);
  });

  it('変異体を当てると読み込めなくなる新しいテストファイルだけが変異体を捕まえたら、落ちたテストファイルを挙げた note を足す', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_load.test.mjs',
      `import { it } from 'node:test';
import * as calc from './calc.mjs';

if (calc.sub(5, 2) !== 3) throw new Error('変異体では読み込めない');
it('読み込めれば通るテスト', () => {});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assertFailed(res, CAUGHT);
    assert.match(res.stderr, /^ {2}- scripts\/calc_load\.test\.mjs: /m);
    assert.ok(
      res.stderr.endsWith(changedNote('scripts/calc_load.test.mjs')),
      res.stderr,
    );
  });

  it('変異体を捕まえたテストが複数の新しいテストファイルにあれば、note にファイルを 1 回ずつ、落ちたテストの行の順に `, ` で区切って挙げる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_b.test.mjs',
      `${testFile('b の 1 つ目', 'sub(5, 2)', 3)}
it('b の 2 つ目', () => {
  assert.equal(calc.sub(9, 4), 5);
});
`,
    );
    fx.write('scripts/calc_a.test.mjs', testFile('a のテスト', 'sub(5, 2)', 3));
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assertFailed(res, CAUGHT);
    assert.match(res.stderr, /^ {2}- b の 2 つ目 \(\d+:\d+\): /m);
    assert.ok(
      res.stderr.endsWith(
        changedNote('scripts/calc_a.test.mjs, scripts/calc_b.test.mjs'),
      ),
      res.stderr,
    );
  });

  it('web/ の新しいテストファイル（--test のファイルではないもの）のテストだけが変異体を捕まえたら、リポジトリのルートからのパスでそのファイルを挙げた note を足す', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.write(
      'web/src/calc_other.test.ts',
      webTestFile('別のテスト', 'sub(5, 2)', 3, './calc.mjs'),
    );
    const res = await fx.checkWith(
      fx.writeNewWebTest(NEW_UNIT_TEST),
      await fx.webMutant('a - b', 'a + b'),
    );
    assertFailed(res, CAUGHT);
    assert.ok(
      res.stderr.endsWith(changedNote('web/src/calc_other.test.ts')),
      res.stderr,
    );
    await fx.assertTreeUnchanged();
  });
});
