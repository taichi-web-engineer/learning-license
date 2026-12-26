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
  const ADDED_NOTE = /^note: \d+ tests added in this change /m;

  /** 今回足したテストを既存テストが捕まえた理由から除いたことを伝える note の 1 行目（count は除いたテストの件数） */
  function addedNote(count, test = 'scripts/calc_new.test.mjs') {
    return `note: ${count} tests added in this change (in test files changed in the working tree, with no test of the same name in the HEAD version of the file) fail with the mutant applied and are not counted as existing tests catching the mutant; the mutant is judged by the tests in ${test}\n`;
  }

  /** file を content の中身で HEAD に置く */
  async function commit(fx, file, content) {
    fx.write(file, content);
    await fx.commit(file);
  }

  it('作業ツリーで新しく足したテストファイル（--test のファイルではないもの）のテストだけが変異体を捕まえたら、既存テストが捕まえたとはせず、除いたテストとそのファイルを note で出し、--test のファイルのテストで kill を判定して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_other.test.mjs',
      testFile('別のテスト', 'sub(5, 2)', 3),
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.ok(res.stdout.includes(addedNote(1)), res.stdout);
    assert.match(
      res.stdout,
      /^ {2}- scripts\/calc_other\.test\.mjs: 別のテスト \(\d+:\d+\): /m,
    );
    assert.match(
      res.stdout,
      /^ok: the new test file fails with the mutant applied.*\n {2}- sub は引く /m,
    );
    assert.doesNotMatch(res.stdout + res.stderr, NOTE);
    await fx.assertTreeUnchanged();
  });

  it('HEAD にあるテストファイルに作業ツリーで足した、HEAD の版に同じ名前のないテストだけが変異体を捕まえたら、既存テストが捕まえたとはせず 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc.test.mjs',
      `${testFile('add は足す', 'add(1, 2)', 3)}
it('足した別のテスト', () => {
  assert.equal(calc.sub(9, 4), 5);
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.ok(res.stdout.includes(addedNote(1)), res.stdout);
    assert.match(
      res.stdout,
      /^ {2}- scripts\/calc\.test\.mjs: 足した別のテスト \(\d+:\d+\): /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('今回足したテストだけが変異体を捕まえ、--test のファイルのテストが変異体で落ちなければ、除いたテストの note を出したうえで kill できていないエラーで 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_other.test.mjs',
      testFile('別のテスト', 'mul(2, 3)', 6),
    );
    const res = await fx.check(await fx.mutant('a * b', 'a / b'));
    assertFailed(res, /^Error: the mutant is not killed: all 1 tests /);
    assert.ok(res.stdout.includes(addedNote(1)), res.stdout);
    assert.doesNotMatch(res.stderr, /existing tests already catch/);
  });

  it('変異体を捕まえたテストに、作業ツリーで変わったテストファイルにあるが HEAD の版にも同じ名前のあるテストが 1 件でもあれば、今回足したテストも捕まえていても、既存テストが捕まえたエラーで終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc.test.mjs',
      `${testFile('add は足す', 'add(1, 2) + calc.sub(5, 2)', 6)}
it('足した別のテスト', () => {
  assert.equal(calc.sub(9, 4), 5);
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assertFailed(res, CAUGHT);
    assert.match(res.stderr, /^ {2}- 足した別のテスト \(\d+:\d+\): /m);
    assert.ok(
      res.stderr.endsWith(changedNote('scripts/calc.test.mjs')),
      res.stderr,
    );
    assert.doesNotMatch(res.stdout, ADDED_NOTE);
    await fx.assertTreeUnchanged();
  });

  it('変異体を捕まえたテストのテストファイルの HEAD の版が読み込めず、同じ名前のテストがないと確かめられなければ、既存テストが捕まえたエラーで終わる', async (t) => {
    const fx = await createFixture(t);
    const file = 'scripts/calc_other.test.mjs';
    await commit(fx, file, "throw new Error('HEAD の版は読み込めない');\n");
    fx.write(file, testFile('別のテスト', 'sub(5, 2)', 3));
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assertFailed(res, CAUGHT);
    assert.ok(res.stderr.endsWith(changedNote(file)), res.stderr);
    assert.doesNotMatch(res.stdout, ADDED_NOTE);
    await fx.assertTreeUnchanged();
  });

  it('--base のコミットより後にコミットしたテストファイルのテストだけが変異体を捕まえたら、--base を渡した実行では今回足したテストとして除き、note に --base の値を出す', async (t) => {
    const fx = await createFixture(t);
    const base = (await fx.git('rev-parse', 'HEAD')).trim();
    await commit(
      fx,
      'scripts/calc_other.test.mjs',
      testFile('別のテスト', 'sub(5, 2)', 3),
    );
    const patch = await fx.mutant('a - b', 'a + b');
    assertFailed(await fx.check(patch), CAUGHT);
    const res = await fx.runScript(
      '--patch',
      patch,
      '--test',
      'scripts/calc_new.test.mjs',
      '--base',
      base,
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      new RegExp(
        `^note: 1 tests added in this change .* in the ${base} version of the file\\) `,
        'm',
      ),
    );
  });

  it('変異体を 2 つ渡し、どちらも今回足したテストだけが捕まえたら、変異体ごとのまとめた行に除いたテストの note を出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc.test.mjs',
      `${testFile('add は足す', 'add(1, 2)', 3)}
it('足した別のテスト', () => {
  assert.equal(calc.sub(9, 4), 5);
});
`,
    );
    const res = await fx.check(
      await fx.mutant('a - b', 'a + b', 'mutant1.diff'),
      await fx.mutant('a - b', 'b - a', 'mutant2.diff'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(res.stdout.split(addedNote(1)).length - 1, 2, res.stdout);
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

  it('変異体を捕まえたテストが、作業ツリーで変わった複数のテストファイルにあれば、note にファイルを 1 回ずつ、落ちたテストの行の順に `, ` で区切って挙げる', async (t) => {
    const fx = await createFixture(t);
    const b = `${testFile('b の 1 つ目', 'sub(5, 2)', 3)}
it('b の 2 つ目', () => {
  assert.equal(calc.sub(9, 4), 5);
});
`;
    const a = testFile('a のテスト', 'sub(5, 2)', 3);
    await commit(fx, 'scripts/calc_b.test.mjs', b);
    await commit(fx, 'scripts/calc_a.test.mjs', a);
    fx.write('scripts/calc_b.test.mjs', `${b}// 作業ツリーでの変更\n`);
    fx.write('scripts/calc_a.test.mjs', `${a}// 作業ツリーでの変更\n`);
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

  it('今回足したテストが複数のテストファイルにあれば、除いたテストを 1 件ずつ、テストファイルを添えて note に挙げる', async (t) => {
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
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.ok(res.stdout.includes(addedNote(3)), res.stdout);
    for (const line of [
      /^ {2}- scripts\/calc_a\.test\.mjs: a のテスト \(/m,
      /^ {2}- scripts\/calc_b\.test\.mjs: b の 1 つ目 \(/m,
      /^ {2}- scripts\/calc_b\.test\.mjs: b の 2 つ目 \(/m,
    ]) {
      assert.match(res.stdout, line);
    }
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
