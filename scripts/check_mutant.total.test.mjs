import assert from 'node:assert/strict';
import os from 'node:os';
import { describe, it } from 'node:test';
import {
  assertFailed,
  checkMutantsFile,
  createFixture,
  definition,
  mutantsFile,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  /** 標準出力の行のうち、実行全体の秒数の行と、その前後の行を見るための行の一覧（末尾の空行は除く） */
  function outputLines(stdout) {
    return stdout.trimEnd().split('\n');
  }

  /** 標準出力にある、実行全体の秒数の行 */
  function totalLines(stdout) {
    return outputLines(stdout).filter((line) => line.startsWith('note: total'));
  }

  it('変異体が kill されて 0 で終えるとき、実行全体の秒数の行を、結論の行の直前に 1 回だけ出す', async (t) => {
    const fx = await createFixture(t);
    fx.setRunSeconds(3);
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    // 変異体を当てた既存テストと新しいテストの実行が 1 回ずつと、変異体なしの実行が 2 回で、3 秒ずつ
    assert.deepEqual(totalLines(res.stdout), ['note: total 12 s']);
    const lines = outputLines(res.stdout);
    assert.equal(lines.at(-2), 'note: total 12 s');
    assert.match(lines.at(-1), /^Mutant killed\./);
  });

  it('既存テストが変異体を捕まえて 1 で終えるとき、実行全体の秒数の行を、標準出力の最後に 1 回だけ出す', async (t) => {
    const fx = await createFixture(t);
    fx.setRunSeconds(3);
    const res = await fx.check(await fx.mutant('a + b', 'a - b'));
    assertFailed(res, /^Error: existing tests already catch the mutant/);
    assert.equal(totalLines(res.stdout).length, 1, res.stdout);
    assert.match(outputLines(res.stdout).at(-1), /^note: total \d+ s$/);
  });

  it('--only の実行では、実行全体の秒数の行を、最後の行の直前に 1 回だけ出す', async (t) => {
    const fx = await createFixture(t);
    fx.setRunSeconds(3);
    const res = await fx.runScript(
      '--patch',
      await fx.mutant('a - b', 'a + b'),
      '--test',
      'scripts/calc_new.test.mjs',
      '--only',
      'sub',
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    // 変異体を当てた新しいテストの実行が 1 回
    assert.deepEqual(totalLines(res.stdout), ['note: total 3 s']);
    const lines = outputLines(res.stdout);
    assert.equal(lines.at(-2), 'note: total 3 s');
    assert.match(lines.at(-1), /^Tests matching --only fail with the mutant/);
  });

  it('--precheck-only の実行では、テストを実行しないので、実行全体の秒数の行を出さない', async (t) => {
    const fx = await createFixture(t);
    fx.setRunSeconds(3);
    const res = await fx.runScript(
      '--patch',
      await fx.mutant('a - b', 'a + b'),
      '--test',
      'scripts/calc_new.test.mjs',
      '--precheck-only',
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^Precheck passed;/);
    assert.deepEqual(totalLines(res.stdout), []);
  });

  it('誤りのある変異体で止まる実行では、テストを実行しないので、実行全体の秒数の行を出さない', async (t) => {
    const fx = await createFixture(t);
    fx.setRunSeconds(3);
    const res = await checkMutantsFile(
      fx,
      mutantsFile(fx, [definition('a ^ b', 'a + b')]),
    );
    assertFailed(res, /^Error: 1 of 1 mutants cannot be checked;/m);
    assert.deepEqual(totalLines(res.stdout), []);
  });
});
