import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  assertFailed,
  checkMutantsFile,
  checkSkippingFinalCheck,
  createFixture,
  definition,
  mutantsFile,
  SCRIPT,
  SKIPPED_LAST_LINE,
  setUpTmp,
  testFile,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  // 上限を過ぎても結果を返さずに待ち続けるテストの本体。スクリプトが終了させそこねてもプロセスを残さないよう、1 分で終わるタイマーで待つ
  const HANG = 'await new Promise(() => setTimeout(() => {}, 60_000));';

  // テストファイルのプロセスと、そこから起動した子プロセスの pid が 1 行ずつ残るファイル（作業ツリーの外に置く）
  const pidsLog = (fx) => path.join(fx.base, 'pids.log');

  /** pid のプロセスが終了するまで待つ。終了しなければテストを落とす */
  async function assertExited(pid) {
    for (let i = 0; i < 50; i += 1) {
      try {
        process.kill(pid, 0);
      } catch {
        return;
      }
      await sleep(100);
    }
    assert.fail(`プロセス ${pid} が終了していない`);
  }

  it('結果を返さず止まったテストがあると、上限の時間で、テストのプロセスを子孫ごと終了させ、止まったテストファイルと変異体を出して 1 で終わり、写しを残さない', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
it('終了しない', async () => {
  const child = spawn('sleep', ['60'], { stdio: 'inherit' });
  appendFileSync(${JSON.stringify(pidsLog(fx))}, \`\${process.pid}\\n\${child.pid}\\n\`);
  ${HANG}
});
`,
    );
    fx.setStallSeconds(3);
    const tmp = setUpTmp(fx);
    const patch = await fx.mutant('a * b', 'a / b');
    const res = await fx.check(patch);
    assertFailed(
      res,
      /^Error: no test result from scripts\/calc_new\.test\.mjs for 3 s with the mutant \S*mutant\.diff applied\n$/,
    );
    assert.doesNotMatch(res.stdout, /killed/i);
    const pids = readFileSync(pidsLog(fx), 'utf8').trim().split('\n');
    assert.equal(pids.length, 2);
    for (const pid of pids) await assertExited(Number(pid));
    assert.deepEqual(readdirSync(tmp), []);
    assert.deepEqual(
      (await fx.git('worktree', 'list', '--porcelain')).match(
        /^worktree .*$/gm,
      ),
      [`worktree ${realpathSync(fx.repo)}`],
    );
    await fx.assertTreeUnchanged();
  });

  it('変異体を当てたときだけ止まるテストでは、その変異体を kill と表示せず、変異体の番号を添えて 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
it('mul は掛ける', async () => {
  if (calc.mul(2, 3) !== 6) ${HANG}
});
`,
    );
    fx.setStallSeconds(3);
    const res = await checkMutantsFile(
      fx,
      mutantsFile(fx, [
        definition('a - b', 'a + b'),
        definition('a * b', 'a + b'),
      ]),
    );
    assertFailed(
      res,
      /^Error: no test result from scripts\/calc_new\.test\.mjs for 3 s with the mutant #2\/2 scripts\/calc\.mjs applied\n$/,
    );
    assert.doesNotMatch(res.stdout, /#2\/2[^\n]* killed|mutants killed/);
    await fx.assertTreeUnchanged();
  });

  // スクリプトがテストファイルを並行に実行するのは、node:test の同時実行数（availableParallelism() - 1）が 2 以上のときだけ
  const skipUnlessParallel =
    os.availableParallelism() < 3 && 'テストファイルを並行に実行できない';

  it('止まったテストファイルが複数あればすべて挙げ、結果を返し終えたテストファイルは挙げない', {
    skip: skipUnlessParallel,
  }, async (t) => {
    const fx = await createFixture(t);
    // add の変異体で、HEAD にある scripts/calc.test.mjs は落ちて終わり、次の 2 つは止まる
    for (const name of ['a', 'b']) {
      fx.write(
        `scripts/${name}.test.mjs`,
        `import { it } from 'node:test';
import * as calc from './calc.mjs';

it('add は足す', async () => {
  if (calc.add(1, 2) !== 3) ${HANG}
});
`,
      );
    }
    fx.setStallSeconds(3);
    const res = await fx.check(await fx.mutant('a + b', 'a - b'));
    assertFailed(
      res,
      /^Error: no test result from scripts\/a\.test\.mjs, scripts\/b\.test\.mjs for 3 s with the mutant \S*mutant\.diff applied\n$/,
    );
    await fx.assertTreeUnchanged();
  });

  it('結果が上限より短い間隔で届き続けるテストは、全体で上限を超えても止めず、kill を確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { setTimeout as sleep } from 'node:timers/promises';
for (const i of [1, 2]) {
  it(\`時間のかかるテスト \${i}\`, () => sleep(2500));
}
`,
    );
    fx.setStallSeconds(4);
    const res = await checkSkippingFinalCheck(
      fx,
      await fx.mutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, SKIPPED_LAST_LINE);
    await fx.assertTreeUnchanged();
  });

  it('先のテストファイルのテストが上限より長くかかっても、並行に実行したほかのファイルの結果が届き続けるあいだは止めない', {
    skip: skipUnlessParallel,
  }, async (t) => {
    const fx = await createFixture(t);
    const slowTest = (tests) => `import { it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import './calc.mjs';

${tests}
`;
    fx.write(
      'scripts/a.test.mjs',
      slowTest("it('上限より長くかかるテスト', () => sleep(6000));"),
    );
    fx.write(
      'scripts/b.test.mjs',
      slowTest(
        [1, 2]
          .map((i) => `it('時間のかかるテスト ${i}', () => sleep(2500));`)
          .join('\n'),
      ),
    );
    fx.setStallSeconds(4);
    const res = await checkSkippingFinalCheck(
      fx,
      await fx.mutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, SKIPPED_LAST_LINE);
    await fx.assertTreeUnchanged();
  });

  it('--help は、結果を返さず止まったテストを時間の上限で終えることと、そのときに出す行の形を出す', () => {
    const res = spawnSync(process.execPath, [SCRIPT, '--help'], {
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^node --test のテストの実行で、[^\n]* 300 秒のあいだ 1 件も届かなければ、/m,
    );
    assert.match(
      res.stdout,
      /`Error: no test result from <実行中のテストファイル> for 300 s`/,
    );
  });
});
