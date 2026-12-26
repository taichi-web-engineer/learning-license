import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addTestToExistingFile,
  assertFailed,
  createFixture,
  NEW_UNIT_TEST,
  setUpTmp,
  testFile,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  /** patch の変異体と test のテストファイルで、--precheck-only --with-existing-tests の実行をする */
  async function checkExistingTests(fx, patch, test) {
    return await fx.runScript(
      '--patch',
      patch,
      '--test',
      test,
      '--precheck-only',
      '--with-existing-tests',
    );
  }

  // 既存テストが実行されるたびに 1 行足されるファイル（作業ツリーの外に置く）
  const existingLog = (fx) => path.join(fx.base, 'existing.log');

  /**
   * add が expected を返すことを確かめる既存テストの中身。実行されるたびに、
   * そのときの sub(5, 2) の値（変異体なしなら 3）と、実行されたディレクトリを existingLog に残す
   */
  function loggingTest(fx, expected) {
    return `${testFile('add は足す', 'add(1, 2)', expected)}
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(existingLog(fx))}, \`\${calc.sub(5, 2)} \${import.meta.dirname}\\n\`);
`;
  }

  /** 既存テストが実行された回ごとの、sub(5, 2) の値と実行されたディレクトリ */
  function existingRuns(fx) {
    return readFileSync(existingLog(fx), 'utf8')
      .trimEnd()
      .split('\n')
      .map((line) => line.split(' '));
  }

  it('--precheck-only --with-existing-tests では、変異体なしでも落ちる既存テストがあると、変異体を当てず新しいテストも実行せずに、落ちたテストを出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    // 変異体（sub）とは関係なく落ちる既存テスト
    fx.write('scripts/calc.test.mjs', loggingTest(fx, 4));
    const res = await checkExistingTests(
      fx,
      await fx.mutant('a - b', 'a + b'),
      'scripts/calc_new.test.mjs',
    );
    assertFailed(
      res,
      /^Error: 1 existing tests fail without the mutant; fix them before checking mutants\n {2}- add は足す \(\d+:\d+\): /,
    );
    assert.doesNotMatch(res.stdout, /Precheck passed/);
    // 変異体を当てていれば、sub(5, 2) は 7 になる
    assert.deepEqual(
      existingRuns(fx).map(([sub]) => sub),
      ['3'],
    );
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });

  it('--precheck-only --with-existing-tests では、既存テストがすべて通ると、実行したテストの数と秒数、実行全体の秒数、事前検査に通ったことをこの順に出し、既存テストの通過結果を保存せずに 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    fx.setRunSeconds(3);
    const res = await checkExistingTests(
      fx,
      await fx.mutant('a - b', 'a + b'),
      'scripts/calc_new.test.mjs',
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 1 existing tests in 1 of 1 files pass without the mutant \(3 s\)\nnote: total 3 s\nPrecheck passed; no mutant was applied, and the existing tests pass without the mutant\. [^\n]*\n$/,
    );
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    assert.equal(existsSync(path.join(fx.repo, 'tmp/check_mutant')), false);
    await fx.assertTreeUnchanged();
  });

  it('--precheck-only --with-existing-tests では、既存のテストファイルに足したテストなら、HEAD の版のテストだけを作業ツリーの写しの中で 1 回実行し、写しも HEAD の版の一時ファイルも残さない', async (t) => {
    const fx = await createFixture(t);
    fx.write('scripts/calc.test.mjs', loggingTest(fx, 3));
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'log',
      '--',
      'scripts/calc.test.mjs',
    );
    const tmp = setUpTmp(fx);
    const res = await checkExistingTests(
      fx,
      await fx.mutant('a - b', 'a + b'),
      addTestToExistingFile(fx),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 1 existing tests in 1 of 1 files pass without the mutant \(\d+ s\)\n/,
    );
    // 作業ツリーの版（足したテストのあるファイル）も実行していれば、2 行になる
    const runs = existingRuns(fx);
    assert.equal(runs.length, 1, JSON.stringify(runs));
    const [[sub, dir]] = runs;
    assert.equal(sub, '3');
    assert.notEqual(dir, path.join(realpathSync(fx.repo), 'scripts'));
    assert.deepEqual(readdirSync(tmp), []);
    await fx.assertTreeUnchanged();
  });

  it('--precheck-only --with-existing-tests では、HEAD の版のテストが変異体なしで落ちても、既存テストの失敗に数えず、そのテストを一覧に出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 作業ツリーで期待値を直したテスト。HEAD の版は変異体がなくても落ちる
    fx.write('scripts/calc.test.mjs', testFile('mul は掛ける', 'mul(2, 3)', 5));
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'mul',
      '--',
      'scripts/calc.test.mjs',
    );
    fx.write('scripts/calc.test.mjs', testFile('mul は掛ける', 'mul(2, 3)', 6));
    const res = await checkExistingTests(
      fx,
      await fx.mutant('a - b', 'a + b'),
      addTestToExistingFile(fx),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 0 existing tests in 1 of 1 files pass without the mutant \(\d+ s\)\nnote: 1 tests in the HEAD version of scripts\/calc\.test\.mjs fail without the mutant [^\n]*\n {2}- mul は掛ける \(\d+:\d+\): [^\n]*\nnote: total \d+ s\nPrecheck passed; /,
    );
    await fx.assertTreeUnchanged();
  });

  it('--precheck-only --with-existing-tests では、HEAD の版のテストとほかの既存テストがどちらも変異体なしで落ちると、ほかの既存テストだけを失敗に数えて 1 で終わり、HEAD の版の落ちたテストも一覧に出す', async (t) => {
    const fx = await createFixture(t);
    fx.write('scripts/calc.test.mjs', testFile('mul は掛ける', 'mul(2, 3)', 5));
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'mul',
      '--',
      'scripts/calc.test.mjs',
    );
    fx.write('scripts/calc.test.mjs', testFile('mul は掛ける', 'mul(2, 3)', 6));
    fx.write(
      'scripts/calc_add.test.mjs',
      testFile('add は足す', 'add(1, 2)', 4),
    );
    const res = await checkExistingTests(
      fx,
      await fx.mutant('a - b', 'a + b'),
      addTestToExistingFile(fx),
    );
    assertFailed(
      res,
      /^Error: 1 existing tests fail without the mutant; fix them before checking mutants\n {2}- add は足す \(\d+:\d+\): [^\n]*\n$/,
    );
    assert.match(
      res.stdout,
      /^note: 1 tests in the HEAD version of scripts\/calc\.test\.mjs fail without the mutant [^\n]*\n {2}- mul は掛ける \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  it('--precheck-only --with-existing-tests では、skip した既存テストを、通ったテストの数に数えない', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc.test.mjs',
      `${testFile('add は足す', 'add(1, 2)', 3)}
it.skip('mul は掛ける', () => {
  assert.equal(calc.mul(2, 3), 6);
});
`,
    );
    const res = await checkExistingTests(
      fx,
      await fx.mutant('a - b', 'a + b'),
      'scripts/calc_new.test.mjs',
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 1 existing tests in 1 of 1 files pass without the mutant \(\d+ s\)\n/,
    );
  });

  it('--precheck-only なしの --with-existing-tests では、変異体を当てずテストも実行せずに、エラーと使い方を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    fx.write('scripts/calc.test.mjs', loggingTest(fx, 3));
    const res = await fx.runScript(
      '--patch',
      await fx.mutant('a - b', 'a + b'),
      '--test',
      'scripts/calc_new.test.mjs',
      '--with-existing-tests',
    );
    assertFailed(
      res,
      /^Error: Option '--with-existing-tests' can be given only with '--precheck-only'\n\nUsage: /,
    );
    assert.equal(existsSync(existingLog(fx)), false);
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });

  it('--precheck-only --with-existing-tests では、web/ のテストを渡されると、テストもビルドも実行せずに、理由を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.write('scripts/calc.test.mjs', loggingTest(fx, 3));
    const res = await checkExistingTests(
      fx,
      await fx.webMutant('a - b', 'a + b'),
      fx.writeNewWebTest(NEW_UNIT_TEST),
    );
    assertFailed(
      res,
      /^Error: --with-existing-tests supports only the tests that node --test runs, and web\/src\/calc_new\.test\.ts is [^\n]*no mutant was applied and no test was run$/m,
    );
    assert.equal(existsSync(existingLog(fx)), false);
    assert.throws(() => fx.pnpmCalls(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });
});
