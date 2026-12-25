import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  assertFailed,
  CALC,
  createFixture,
  killedMutants,
  NEW_UNIT_TEST,
  setUpTmp,
  testFile,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  // --only の実行が 0 で終えるときの最後の行
  const ONLY_PASSED =
    /(?:^|\n)Tests matching --only fail with [^\n]*not a kill check[^\n]*without --only[^\n]*\n$/;

  /** 新しいテストファイルで、名前が pattern に合うテストだけで patches を確かめる */
  function checkOnly(fx, pattern, ...patches) {
    return fx.runScript(
      ...patches.flatMap((patch) => ['--patch', patch]),
      '--test',
      'scripts/calc_new.test.mjs',
      '--only',
      pattern,
    );
  }

  /** 新しいテストファイルに、実行されると runsLog に 1 行残す「mul は掛ける」のテストを足す */
  function addCountedMulTest(fx) {
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { appendFileSync } from 'node:fs';
it('mul は掛ける', () => {
  appendFileSync(${JSON.stringify(fx.runsLog())}, 'run\\n');
  assert.equal(calc.mul(2, 3), 6);
});
`,
    );
  }

  it('--only では、名前がパターンに合うテストだけを実行し、落ちたテストと、合ったテストのうち落ちた数を出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    addCountedMulTest(fx);
    const res = await checkOnly(fx, 'sub', await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 1 of 1 tests matching --only fail with the mutant applied \(\d+ s\)\n {2}- sub は引く \(\d+:\d+\): /m,
    );
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });

  it('--only では、既存テストが捕まえる変異体でも、既存テストも最後の確認も実行せず、Mutant killed を出さずに --only なしでの実行を最後の行で促して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 既存テスト（scripts/calc.test.mjs）が add を確かめている
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('add も足す', 'add(2, 3)', 5)}
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(fx.runsLog())}, 'run\\n');
`,
    );
    const res = await checkOnly(fx, 'add', await fx.mutant('a + b', 'a - b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, ONLY_PASSED);
    assert.doesNotMatch(res.stdout, /killed/i);
    // 変異体を当てた 1 回だけ
    assert.equal(fx.newTestRuns(), 1);
    assert.equal(existsSync(path.join(fx.repo, 'tmp/check_mutant')), false);
    await fx.assertTreeUnchanged();
  });

  it('--only では、名前がパターンに合うテストが落ちない変異体があると、理由を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await checkOnly(fx, 'sub', await fx.mutant('a * b', 'a / b'));
    assertFailed(
      res,
      /^Error: none of the 1 tests matching --only fail with the mutant applied$/m,
    );
    assert.doesNotMatch(res.stdout, ONLY_PASSED);
    await fx.assertTreeUnchanged();
  });

  it('--only では、名前がパターンに合うテストが 1 つもないと、理由を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await checkOnly(fx, 'mul', await fx.mutant('a - b', 'a + b'));
    assertFailed(
      res,
      /^Error: no test in scripts\/calc_new\.test\.mjs has a name matching --only 'mul' /m,
    );
    assert.doesNotMatch(res.stderr, /none of the/);
    await fx.assertTreeUnchanged();
  });

  it('--only のパターンは、node --test と同じく /<正規表現>/<フラグ> の形でも書ける', async (t) => {
    const fx = await createFixture(t);
    const res = await checkOnly(
      fx,
      '/^SUB /i',
      await fx.mutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
  });

  it('--only のパターンが正規表現として読めないと、変異体を当てる前に、エラーと使い方を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const res = await checkOnly(fx, '(', await fx.mutant('a - b', 'a + b'));
    assertFailed(res, /^Error: '--only' must be [^\n]*'\('[^\n]*\n\nUsage: /);
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });

  it('--only では、変異体が 2 つ以上のとき、変異体ごとの結果の行に変異体の名前を出す', async (t) => {
    const fx = await createFixture(t);
    const [first, second] = await killedMutants(fx, 2);
    const res = await checkOnly(fx, 'sub', first, second);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    for (const patch of [first, second]) {
      assert.ok(
        res.stdout.includes(
          `ok: ${patch}: 1 of 1 tests matching --only fail with the mutant applied`,
        ),
        res.stdout,
      );
    }
    assert.match(res.stdout, ONLY_PASSED);
  });

  it('--only では、web/ のテストを渡されると、変異体を当てずテストも実行せずに、理由を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    const res = await fx.runScript(
      '--patch',
      await fx.webMutant('a - b', 'a + b'),
      '--test',
      fx.writeNewWebTest(NEW_UNIT_TEST),
      '--only',
      'sub',
    );
    assertFailed(
      res,
      /^Error: --only supports only the tests that node --test runs, and web\/src\/calc_new\.test\.ts is [^\n]*no mutant was applied and no test was run$/m,
    );
    assert.throws(() => fx.pnpmCalls(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });

  it('--only では、テストの実行中に SIGTERM が届いて終えるときも、そのあいだも、作業ツリーに変異体が現れず、写しの一時ディレクトリを残さない', async (t) => {
    const fx = await createFixture(t);
    // テストファイルが読み込まれた時点の、もとの作業ツリーの対象の中身を残す（作業ツリーの外に置く）
    const log = path.join(fx.base, 'target.log');
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { copyFileSync } from 'node:fs';
copyFileSync(${JSON.stringify(path.join(fx.repo, 'scripts/calc.mjs'))}, ${JSON.stringify(log)});
process.kill(process.ppid, 'SIGTERM');
`,
    );
    const patch = await fx.mutant('a - b', 'a + b');
    const tmp = setUpTmp(fx);
    const res = await checkOnly(fx, 'sub', patch);
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.equal(readFileSync(log, 'utf8'), CALC);
    assert.deepEqual(readdirSync(tmp), []);
    await fx.assertTreeUnchanged();
  });
});
