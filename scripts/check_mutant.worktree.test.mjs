import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addTestToExistingFile,
  assertFailed,
  CALC,
  checkOnlyMutants,
  createFixture,
  killedMutants,
  mutantsFile,
  notRunNotes,
  SCRIPT,
  setUpTmp,
  testFile,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  it('読み手が読まないパイプへの書き込みを待っている間に SIGTERM が届くと、書き込みを待たずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const json = mutantsFile(fx, [
      { file: 'x'.repeat(512 * 1024), old: 'a - b', new: 'a + b' },
    ]);
    await fx.rememberTree();
    // 標準エラーのパイプを読まないので、スクリプトは理由を書ききれずに待つ
    const child = spawn(
      process.execPath,
      [SCRIPT, '--mutants', json, '--test', 'scripts/calc_new.test.mjs'],
      { ...fx.scriptOptions(), stdio: ['ignore', 'ignore', 'pipe'] },
    );
    const exited = once(child, 'exit');
    // 何も書かずに終えるスクリプトでも待てるよう、読み始める前から待つ
    const ended = once(child.stderr, 'end');
    // 終わらないスクリプトでテストを止めない（SIGKILL で終えると、終了コードが 1 にならず落ちる）
    const killer = setTimeout(() => child.kill('SIGKILL'), 10_000);
    try {
      // 理由を書き始めるまで待ち、最初のひとかたまりだけを読んで、続きを読まない
      const chunks = [];
      child.stderr.on('data', (chunk) => {
        chunks.push(chunk);
        child.stderr.pause();
      });
      await Promise.race([once(child.stderr, 'pause'), exited]);
      child.kill('SIGTERM');
      const [code] = await exited;
      assert.equal(code, 1);
      // 書き込みを待っている間に終えたので、理由は途中で切れている（書く前や書ききった後に終えたのではない）
      child.stderr.on('data', () => child.stderr.resume()).resume();
      await ended;
      assert.match(
        Buffer.concat(chunks).toString(),
        /^Error: File not found: x+$/,
      );
    } finally {
      clearTimeout(killer);
      child.kill('SIGKILL');
    }
    await fx.assertTreeUnchanged();
  });

  const treeStatus = (fx) =>
    fx.git('status', '--short', '--untracked-files=all');

  it('web/ の外のテストでは、変異体を当てているあいだも HEAD の版を置いているあいだも、作業ツリーの git status が実行前と変わらない', async (t) => {
    const fx = await createFixture(t);
    // テストファイルが読み込まれるたびに、もとの作業ツリーの git status を残す（作業ツリーの外に置く）
    const log = path.join(fx.base, 'status.log');
    const file = addTestToExistingFile(fx);
    fx.write(
      file,
      `${readFileSync(path.join(fx.repo, file), 'utf8')}
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(log)}, \`\${JSON.stringify(execFileSync('git', ['--no-optional-locks', 'status', '--short', '--untracked-files=all'], { cwd: ${JSON.stringify(fx.repo)}, encoding: 'utf8' }))}\\n\`);
`,
    );
    const status = await treeStatus(fx);
    const res = await fx.checkWith(file, await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    // 変異体を当てた実行と、最後の確認の 2 回
    assert.deepEqual(
      readFileSync(log, 'utf8').split('\n').filter(Boolean).map(JSON.parse),
      [status, status, status],
    );
  });

  /** 新しいテストファイルを、読み込まれるとスクリプトに SIGTERM を送るものにする */
  function killParentFromNewTest(fx) {
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
process.kill(process.ppid, 'SIGTERM');
`,
    );
  }

  for (const [ending, status, prepare] of [
    [
      'すべての変異体が kill されて終える',
      0,
      async (fx) => [await fx.mutant('a - b', 'a + b')],
    ],
    [
      '変異体が kill されずに終える',
      1,
      async (fx) => [await fx.mutant('a * b', 'a / b')],
    ],
    [
      'テストの実行中に SIGTERM が届いて終える',
      1,
      async (fx) => {
        killParentFromNewTest(fx);
        return [await fx.mutant('a - b', 'a + b')];
      },
    ],
    // 変異体が 2 つなら、写しも 2 つ作る
    ['2 つの変異体が並行に kill されて終える', 0, (fx) => killedMutants(fx, 2)],
    [
      '2 つの変異体が並行に確かめられ kill されずに終える',
      1,
      async (fx) => [
        await fx.mutant('a * b', 'a / b', 'first.diff'),
        await fx.mutant('a * b', 'a + b', 'second.diff'),
      ],
    ],
    [
      '2 つの変異体を並行に確かめるテストの実行中に SIGTERM が届いて終える',
      1,
      (fx) => {
        killParentFromNewTest(fx);
        return killedMutants(fx, 2);
      },
    ],
  ]) {
    it(`web/ の外のテストでは、${ending}ときも、作業ツリーの写しの一時ディレクトリと git worktree list の項目を残さない`, async (t) => {
      const fx = await createFixture(t);
      const patches = await prepare(fx);
      const tmp = setUpTmp(fx);
      const res = await fx.check(...patches);
      assert.equal(res.status, status, res.stdout + res.stderr);
      assert.deepEqual(readdirSync(tmp), []);
      assert.deepEqual(
        (await fx.git('worktree', 'list', '--porcelain')).match(
          /^worktree .*$/gm,
        ),
        [`worktree ${realpathSync(fx.repo)}`],
      );
      await fx.assertTreeUnchanged();
    });
  }

  it('web/ の外のテストが、無視対象の web/node_modules の依存を読むものでも、kill を確かめて 0 で終わり、依存を消さない', async (t) => {
    const fx = await createFixture(t);
    fx.write('.gitignore', 'node_modules/\n');
    const dep = 'web/node_modules/dep/index.mjs';
    fx.write(dep, 'export const three = 3;\n');
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 'three')}
import { three } from '../${dep}';
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    assert.equal(
      readFileSync(path.join(fx.repo, dep), 'utf8'),
      'export const three = 3;\n',
    );
    await fx.assertTreeUnchanged();
  });

  it('web/node_modules がシンボリックリンクでも、kill を確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write('.gitignore', 'node_modules/\n');
    mkdirSync(path.join(fx.base, 'modules'));
    mkdirSync(path.join(fx.repo, 'web'));
    symlinkSync(
      path.join(fx.base, 'modules'),
      path.join(fx.repo, 'web/node_modules'),
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  it('GIT_INDEX_FILE が作業ツリーのインデックスを指していても、kill を確かめて 0 で終わり、ステージの状態を変えない', async (t) => {
    const fx = await createFixture(t);
    fx.addScriptEnv({ GIT_INDEX_FILE: path.join(fx.repo, '.git/index') });
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  it('--test のファイルが無視対象でも、kill を確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write('.gitignore', 'calc_new.test.mjs\n');
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    await fx.assertTreeUnchanged();
  });

  // 読み込まれた新しいテストファイルのプロセスの印が置かれるディレクトリ（作業ツリーの外に置く）
  const runningDir = (fx) => path.join(fx.base, 'running');
  // 新しいテストファイルが読み込まれるたびに、同時に読み込まれていたプロセスの数が 1 行足されるファイル
  const togetherLog = (fx) => path.join(fx.base, 'together.log');

  /**
   * 新しいテストファイルを、同時に読み込まれているプロセス（自分を含む）が count になるまで最長 waitMs ミリ秒待ち、
   * その時点の数を togetherLog に残すものにする
   */
  function countRunningTogether(fx, count, waitMs) {
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
const dir = ${JSON.stringify(runningDir(fx))};
mkdirSync(dir, { recursive: true });
writeFileSync(\`\${dir}/\${process.pid}\`, '');
const until = Date.now() + ${waitMs};
let running = readdirSync(dir).length;
while (running < ${count} && Date.now() < until) {
  await sleep(20);
  running = readdirSync(dir).length;
}
// そろわずに終えるときだけ印を消す。そろったときに消すと、先に終えたプロセスの分だけ、ほかのプロセスが少なく数える
if (running < ${count}) rmSync(\`\${dir}/\${process.pid}\`);
appendFileSync(${JSON.stringify(togetherLog(fx))}, \`\${running}\\n\`);
`,
    );
  }

  function runningTogether(fx) {
    return readFileSync(togetherLog(fx), 'utf8').split('\n').filter(Boolean);
  }

  for (const [given, options, count] of [
    ['--jobs を渡さなければ 2 つ', [], 2],
    ['--jobs 3 なら 3 つ', ['--jobs', '3'], 3],
  ]) {
    it(`web/ の外のテストの変異体を ${count} つ渡すと、${given}の変異体を同時に確かめ、作業ツリーを変えずに 0 で終わる`, async (t) => {
      const fx = await createFixture(t);
      // 同時に確かめていなければ、待っても数は 1 のまま
      countRunningTogether(fx, count, 20_000);
      const res = await checkOnlyMutants(
        fx,
        await killedMutants(fx, count),
        ...options,
      );
      assert.equal(res.status, 0, res.stdout + res.stderr);
      assert.deepEqual(runningTogether(fx), Array(count).fill(String(count)));
      await fx.assertTreeUnchanged();
    });
  }

  it('--jobs 1 では、web/ の外のテストの変異体を 2 つ渡しても、同時に確かめず順に確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    countRunningTogether(fx, 2, 1000);
    const res = await checkOnlyMutants(
      fx,
      await killedMutants(fx, 2),
      '--jobs',
      '1',
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.deepEqual(runningTogether(fx), ['1', '1']);
  });

  for (const value of ['0', '1.5', '2x', '-1']) {
    it(`--jobs ${value} では、1 以上の整数が要ることと使い方を出して 1 で終わり、変異体を当てない`, async (t) => {
      const fx = await createFixture(t);
      fx.countNewTestRuns();
      const res = await checkOnlyMutants(
        fx,
        await killedMutants(fx, 2),
        `--jobs=${value}`,
      );
      assertFailed(
        res,
        /^Error: Option '--jobs' must be an integer >= 1\n\nUsage: /,
      );
      assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
      await fx.assertTreeUnchanged();
    });
  }

  /** 新しいテストファイルを、sub が足す変異体（a - b を a + b にしたもの）を当てた実行でだけ、2 秒待ってから確かめるものにする */
  function slowDownAddingMutant(fx) {
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { setTimeout as sleep } from 'node:timers/promises';
if (calc.sub(5, 2) === 7) await sleep(2000);
`,
    );
  }

  it('先に渡した変異体を確かめ終えるのが後の変異体より遅くても、変異体ごとの結果と終了コードは --jobs 1 と同じで、渡した順にまとめて出す', async (t) => {
    const fx = await createFixture(t);
    slowDownAddingMutant(fx);
    fx.setRunSeconds(3);
    const patches = [
      // kill される（確かめ終えるのが最も遅い）、kill されない、既存テストが捕まえる
      await fx.mutant('a - b', 'a + b', 'killed.diff'),
      await fx.mutant('a * b', 'a / b', 'not_killed.diff'),
      await fx.mutant('a + b', 'a - b', 'caught.diff'),
    ];
    const inOrder = await checkOnlyMutants(fx, patches, '--jobs', '1');
    fx.forgetPassedResults();
    const together = await checkOnlyMutants(fx, patches);
    assert.equal(inOrder.status, 1, inOrder.stdout + inOrder.stderr);
    assert.match(
      inOrder.stdout,
      /^ok: .*killed\.diff killed \(6 s\)\n(?:.*\n)*Mutant .*not_killed\.diff:\n(?:.*\n)*Mutant .*caught\.diff:\n/,
    );
    assert.deepEqual(
      [together.status, together.stdout, together.stderr],
      [inOrder.status, inOrder.stdout, inOrder.stderr],
    );
  });

  it('先に渡した変異体を確かめ終えるのが後の変異体より遅くても、実行しなかったテストファイルの一覧は先に渡した変異体で全件を出し、最後の確認ではそれを指す', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/unrelated.test.mjs',
      testFile('関係しないテスト', 'add(1, 1)', 2, './unrelated.mjs'),
    );
    fx.write('scripts/unrelated.mjs', CALC);
    slowDownAddingMutant(fx);
    const first = await fx.mutant('a - b', 'a + b', 'first.diff');
    const res = await fx.check(
      first,
      await fx.mutant('a - b', 'b - a', 'second.diff'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.deepEqual(notRunNotes(res.stdout), [
      'note: not run because they are unrelated to the files the mutant changes: scripts/unrelated.test.mjs',
      `note: skipped the same 1 unrelated test files as ${first}`,
    ]);
  });

  it('HEAD の版のテストが変異体なしでも落ちるなら、並行に確かめるどの変異体の判定にもそのテストを使わず、0 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 作業ツリーで期待値を直して改名したテスト。HEAD の版は変異体がなくても落ち、作業ツリーの版に同じ名前のテストがないので、
    // 変異体の判定に使うと、既存テストが捕まえたことになる
    fx.write('scripts/calc.test.mjs', testFile('mul は掛ける', 'mul(2, 3)', 5));
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'mul',
      '--',
      'scripts/calc.test.mjs',
    );
    fx.write(
      'scripts/calc.test.mjs',
      testFile('mul は積を返す', 'mul(2, 3)', 6),
    );
    const res = await fx.checkWith(
      addTestToExistingFile(fx),
      ...(await killedMutants(fx, 2)),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(
      res.stdout.match(/^ok: .* killed \(/gm)?.length,
      2,
      res.stdout,
    );
    await fx.assertTreeUnchanged();
  });

  it('HEAD の版のテストファイルが変異体なしでも読み込めないなら、並行に確かめるどの変異体の判定にもその失敗を使わず、0 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 作業ツリーで import 先を直したテストファイル。HEAD の版は変異体がなくても読み込みで落ちる
    fx.write(
      'scripts/calc.test.mjs',
      testFile('add は足す', 'add(1, 2)', 3, './missing.mjs'),
    );
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'missing',
      '--',
      'scripts/calc.test.mjs',
    );
    fx.write('scripts/calc.test.mjs', testFile('add は足す', 'add(1, 2)', 3));
    const res = await fx.checkWith(
      addTestToExistingFile(fx),
      ...(await killedMutants(fx, 2)),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(
      res.stdout.match(/^ok: .* killed \(/gm)?.length,
      2,
      res.stdout,
    );
    await fx.assertTreeUnchanged();
  });

  it('並行に確かめる変異体の実行は、残りの見込みに、同時に進む分を 1 回と数える', async (t) => {
    const fx = await createFixture(t);
    // 変異体 2 つで、既存テストと新しいテストが 1 回ずつと、最後の確認の 2 回。最初の回が済むと、
    // 並行なら残りは 1 + 2 回（120 秒）、順に確かめるなら 3 + 2 回（200 秒）
    fx.setRunSeconds(40);
    const patches = await killedMutants(fx, 2);
    assert.match(
      (await fx.check(...patches)).stdout,
      /^note: about 2 min remaining; /,
    );
    fx.forgetPassedResults();
    const inOrder = await fx.runScript(
      ...patches.flatMap((patch) => ['--patch', patch]),
      '--test',
      'scripts/calc_new.test.mjs',
      '--jobs',
      '1',
    );
    assert.match(inOrder.stdout, /^note: about 3 min remaining; /);
  });
});
