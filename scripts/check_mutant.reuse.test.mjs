import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addTestToExistingFile,
  assertFailed,
  CALC,
  checkOnlyMutants,
  checkSkippingFinalCheck,
  createFixture,
  killedMutants,
  NEW_E2E_TEST,
  NEW_UNIT_TEST,
  newTestWriting,
  SKIPPED_LAST_LINE,
  testFile,
  writingWhen,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  // 既存テストのファイルが実行されるたびに 1 行足されるファイル（作業ツリーの外に置く）
  const existingRunsLog = (fx) => path.join(fx.base, 'existing_runs.log');

  /** 既存テストのファイルを、実行された回数を existingRunsLog に残すものにしてコミットする */
  async function countExistingTestRuns(fx) {
    fx.write(
      'scripts/calc.test.mjs',
      `${testFile('add は足す', 'add(1, 2)', 3)}
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(existingRunsLog(fx))}, 'run\\n');
`,
    );
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'count',
      '--',
      'scripts/calc.test.mjs',
    );
  }

  function existingTestRuns(fx) {
    return readFileSync(existingRunsLog(fx), 'utf8').split('\n').filter(Boolean)
      .length;
  }

  const REUSED_LINE =
    /^note: reused: 1 existing tests in 1 of 1 files passed with the mutant applied in an earlier run /m;
  const EXISTING_PASS_LINE = /^ok: 1 existing tests in 1 of 1 files pass /m;

  const KILL_REUSED_LINE =
    /^note: reused: 1 existing tests in 1 of 1 files passed and the new test file failed with the mutant applied in an earlier run under the same conditions; neither was run again$/m;
  const KILL_REUSED_LINE_ALL = new RegExp(KILL_REUSED_LINE, 'gm');
  const FAILED_NEW_TEST_LINE = /^ {2}- sub は引く \(\d+:\d+\): /m;

  /** --test のファイルの内容を、テストの結果を変えずに変える */
  function editNewTest(fx, file = 'scripts/calc_new.test.mjs') {
    fx.write(
      file,
      `${readFileSync(path.join(fx.repo, file), 'utf8')}// 直した\n`,
    );
  }

  /** sub の変異体を kill しない新しいテストを置く */
  function writeNotKillingNewTest(fx) {
    fx.write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(2, 0)', 2),
    );
  }

  it('--test のファイルだけを直した 2 回目からは、既存テストを実行せずに note: reused を出し、新しいテストの判定と終了コードは変わらない', async (t) => {
    const fx = await createFixture(t);
    await countExistingTestRuns(fx);
    writeNotKillingNewTest(fx);
    const patch = await fx.mutant('a - b', 'a + b');
    const notKilled = /^Error: the mutant is not killed: all 1 tests /;
    const first = await checkSkippingFinalCheck(fx, patch);
    assertFailed(first, notKilled);
    assert.match(first.stdout, EXISTING_PASS_LINE);
    await fx.assertTreeUnchanged();
    assert.equal(existingTestRuns(fx), 1);

    // kill しないテストのままなら、再利用しても kill されないと判定する
    const second = await checkSkippingFinalCheck(fx, patch);
    assertFailed(second, notKilled);
    assert.match(second.stdout, REUSED_LINE);
    assert.doesNotMatch(second.stdout, EXISTING_PASS_LINE);

    fx.write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(5, 2)', 3),
    );
    const third = await checkSkippingFinalCheck(fx, patch);
    assert.equal(third.status, 0, third.stdout + third.stderr);
    assert.match(third.stdout, REUSED_LINE);
    assert.match(third.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    assert.match(third.stdout, SKIPPED_LAST_LINE);
    assert.equal(existingTestRuns(fx), 1);
    await fx.assertTreeUnchanged();
  });

  /**
   * 2 回目の実行の前に変えるものごとの、1 回目の前の準備（setUp）と、変える操作（change）。change は 2 回目に渡す変異体を返す。
   * caught が真なら、2 回目は既存テスト（HEAD の版のテスト）が変異体を捕まえる
   */
  const CHANGES_BEFORE_SECOND_RUN = {
    変異体: {
      change: (fx) => fx.mutant('a - b', 'b - a'),
    },
    既存テスト: {
      change(fx) {
        fx.write('scripts/calc.test.mjs', testFile('add は和', 'add(1, 2)', 3));
      },
    },
    対象でも既存テストでもない未追跡のファイル: {
      change(fx) {
        fx.write('scripts/helper.mjs', 'export const one = 1;\n');
      },
    },
    'HEAD の版の --test のファイル': {
      async change(fx) {
        await fx.git('add', 'scripts/calc_new.test.mjs');
        await fx.git(
          'commit',
          '--quiet',
          '-m',
          'new',
          'scripts/calc_new.test.mjs',
        );
      },
    },
    '作業ツリーの --test のファイルが HEAD の版と違うかどうか': {
      async setUp(fx) {
        await fx.git('add', 'scripts/calc_new.test.mjs');
        await fx.git(
          'commit',
          '--quiet',
          '-m',
          'new',
          'scripts/calc_new.test.mjs',
        );
      },
      change(fx) {
        fx.write(
          'scripts/calc_new.test.mjs',
          `${testFile('sub は引く', 'sub(5, 2)', 3)}// 直した\n`,
        );
      },
      // 1 回目は既存テストに入らなかった HEAD の版のテストが、2 回目は既存テストとして変異体を捕まえる
      caught: true,
    },
  };

  for (const [what, { setUp, change, caught }] of Object.entries(
    CHANGES_BEFORE_SECOND_RUN,
  )) {
    it(`${what}を変えた 2 回目は、既存テストの通過結果を再利用せず、既存テストを実行する`, async (t) => {
      const fx = await createFixture(t);
      await setUp?.(fx);
      const patch = await fx.mutant('a - b', 'a + b');
      const first = await checkSkippingFinalCheck(fx, patch);
      assert.equal(first.status, 0, first.stdout + first.stderr);
      const second = await checkSkippingFinalCheck(
        fx,
        (await change(fx)) ?? patch,
      );
      assert.doesNotMatch(second.stdout, /^note: reused/m);
      if (caught) {
        assertFailed(second, /^Error: existing tests already catch the mutant/);
        return;
      }
      assert.equal(second.status, 0, second.stdout + second.stderr);
      assert.match(second.stdout, EXISTING_PASS_LINE);
    });
  }

  it('対象コードの、変異体のパッチに現れない行を変えた 2 回目は、既存テストの通過結果を再利用せず、既存テストを実行する', async (t) => {
    const fx = await createFixture(t);
    const patch = await fx.mutant('a - b', 'a + b');
    // 対象の中身で変わる index の行を除き、対象を変えてもパッチの内容が同じになるようにする
    writeFileSync(
      patch,
      readFileSync(patch, 'utf8').replace(/^index .*\n/m, ''),
    );
    const first = await checkSkippingFinalCheck(fx, patch);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    fx.write('scripts/calc.mjs', CALC.replace('a * b', 'b * a'));
    const second = await checkSkippingFinalCheck(fx, patch);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, EXISTING_PASS_LINE);
    assert.doesNotMatch(second.stdout, /^note: reused/m);
  });

  /** stdout の、再利用を伝える行（reused）と kill を伝える行（変異体のパッチの名前）の並び */
  function reusedAndKilled(stdout) {
    return stdout
      .split('\n')
      .filter((line) => /^(?:note: reused|ok: .* killed)/.test(line))
      .map((line) =>
        line.startsWith('note: reused')
          ? 'reused'
          : line.replace(/^ok: .*(mutant\d)\.diff.*/, '$1'),
      );
  }

  it('--test のファイルの変更で変異体に関係する既存のテストファイルが増えた 2 回目は、通過結果を再利用せず、増えたテストファイルも実行する', async (t) => {
    const fx = await createFixture(t);
    // 新しいテストファイルの名前を本文に含む既存テスト。新しいテストが対象を import しているあいだだけ、変異体に関係する
    fx.write(
      'scripts/other.test.mjs',
      `${testFile('関係しないテスト', 'add(1, 1)', 2, './other.mjs')}// calc_new.test.mjs\n`,
    );
    fx.write('scripts/other.mjs', CALC);
    const newTest = testFile('sub は引く', 'sub(5, 2)', 3);
    // 対象を、import の文として読まれない形で読み込む
    fx.write(
      'scripts/calc_new.test.mjs',
      newTest.replace(
        "import * as calc from './calc.mjs';",
        "const calc = await import(['.', 'calc.mjs'].join('/'));",
      ),
    );
    const patch = await fx.mutant('a - b', 'a + b');
    const first = await checkSkippingFinalCheck(fx, patch);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.match(first.stdout, /^ok: 1 existing tests in 1 of 2 files pass /m);
    fx.write('scripts/calc_new.test.mjs', newTest);
    const second = await checkSkippingFinalCheck(fx, patch);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, /^ok: 2 existing tests in 2 of 2 files pass /m);
    assert.doesNotMatch(second.stdout, /^note: reused/m);
  });

  it('確かめる前に実行のあいだにパッチの内容が変わった変異体の通過結果は保存せず、もとのパッチの次の実行ではその変異体の既存テストを実行する', async (t) => {
    const fx = await createFixture(t);
    const [first, second] = await killedMutants(fx, 2);
    const original = readFileSync(second, 'utf8');
    const third = readFileSync(
      await fx.mutant('a - b', 'a * b', 'third.diff'),
      'utf8',
    );
    const newTest = testFile('sub は引く', 'sub(5, 2)', 3);
    // 1 つ目の変異体（a + b）を当てた実行で、まだ確かめていない 2 つ目のパッチを別の変異体のものに書き換える新しいテスト
    fx.write(
      'scripts/calc_new.test.mjs',
      `${newTest}
import { writeFileSync } from 'node:fs';
if (calc.sub(5, 2) === 7) writeFileSync(${JSON.stringify(second)}, ${JSON.stringify(third)});
`,
    );
    const run = () => checkOnlyMutants(fx, [first, second], '--jobs', '1');
    const before = await run();
    assert.equal(before.status, 0, before.stdout + before.stderr);
    fx.write('scripts/calc_new.test.mjs', newTest);
    writeFileSync(second, original);
    const after = await run();
    assert.equal(after.status, 0, after.stdout + after.stderr);
    // 再利用するのは、パッチの変わらなかった 1 つ目だけ
    assert.deepEqual(reusedAndKilled(after.stdout), [
      'reused',
      'mutant1',
      'mutant2',
    ]);
  });

  it('確かめ終えた後で実行のあいだにパッチの内容が変わった変異体の通過結果を、変わった後のパッチのものとして保存しない', async (t) => {
    const fx = await createFixture(t);
    const [first, second] = await killedMutants(fx, 2);
    const third = readFileSync(
      await fx.mutant('a - b', 'a * b', 'third.diff'),
      'utf8',
    );
    const newTest = testFile('sub は引く', 'sub(5, 2)', 3);
    // 2 つ目の変異体（b - a）を当てた実行で、確かめ終えた 1 つ目のパッチを別の変異体のものに書き換える新しいテスト
    fx.write(
      'scripts/calc_new.test.mjs',
      `${newTest}
import { writeFileSync } from 'node:fs';
if (calc.sub(5, 2) === -3) writeFileSync(${JSON.stringify(first)}, ${JSON.stringify(third)});
`,
    );
    const run = () => checkOnlyMutants(fx, [first, second], '--jobs', '1');
    const before = await run();
    assert.equal(before.status, 0, before.stdout + before.stderr);
    fx.write('scripts/calc_new.test.mjs', newTest);
    const after = await run();
    assert.equal(after.status, 0, after.stdout + after.stderr);
    // 再利用するのは、パッチの変わらなかった 2 つ目だけ
    assert.deepEqual(reusedAndKilled(after.stdout), [
      'mutant1',
      'reused',
      'mutant2',
    ]);
  });

  it('既存テストが捕まえた変異体の結果は再利用せず、2 回目も既存テストを実行して止める', async (t) => {
    const fx = await createFixture(t);
    await countExistingTestRuns(fx);
    const patch = await fx.mutant('a + b', 'a - b');
    const caught = /^Error: existing tests already catch the mutant/;
    assertFailed(await checkSkippingFinalCheck(fx, patch), caught);
    const second = await checkSkippingFinalCheck(fx, patch);
    assertFailed(second, caught);
    assert.doesNotMatch(second.stdout, /^note: reused/m);
    // どちらの実行も、変異体を当てた実行と、落ちた既存テストを確かめる変異体なしの実行
    assert.equal(existingTestRuns(fx), 4);
  });

  it('ほかのファイルが --test のファイルを import していれば、2 回目も既存テストを実行する', async (t) => {
    const fx = await createFixture(t);
    // 拡張子を省いた import も数える
    fx.write('scripts/suite.mjs', "import './calc_new.test';\n");
    const patch = await fx.mutant('a - b', 'a + b');
    const first = await checkSkippingFinalCheck(fx, patch);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const second = await checkSkippingFinalCheck(fx, patch);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, EXISTING_PASS_LINE);
    assert.doesNotMatch(second.stdout, /^note: reused/m);
  });

  it('実行のあいだに作業ツリーが変わったら、その実行の通過結果を保存せず、作業ツリーを戻した次の実行でも既存テストを実行する', async (t) => {
    const fx = await createFixture(t);
    // 実行されるたびに、もとの作業ツリーの notes.txt を書き換える新しいテスト
    const notes = path.join(fx.repo, 'notes.txt');
    const original = readFileSync(notes, 'utf8');
    const newTest = testFile('sub は引く', 'sub(5, 2)', 3);
    fx.write(
      'scripts/calc_new.test.mjs',
      `${newTest}
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(notes)}, '実行のあいだの変更\\n');
`,
    );
    const patch = await fx.mutant('a - b', 'a + b');
    const first = await checkSkippingFinalCheck(fx, patch);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    writeFileSync(notes, original);
    fx.write('scripts/calc_new.test.mjs', newTest);
    const second = await checkSkippingFinalCheck(fx, patch);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, EXISTING_PASS_LINE);
    assert.doesNotMatch(second.stdout, /^note: reused/m);
  });

  const TREE_NOT_SAVED_LINE =
    'note: the results of the existing tests were not saved for reuse because the working tree (other than scripts/calc_new.test.mjs) changed during the run';
  const patchNotSavedLine = (name) =>
    `note: the result of the existing tests for ${name} was not saved for reuse because its patch changed during the run`;
  const NOT_SAVED_LINE =
    /^note: the results? of the existing tests .* not saved/m;

  /** stdout の行のうち、line と同じものの数 */
  function countLines(stdout, line) {
    return stdout.split('\n').filter((shown) => shown === line).length;
  }

  /** 既存テストを、add の変異体（a - b）を当てた実行で file に content を書くものにしてコミットする */
  async function commitExistingTestWriting(fx, file, content) {
    fx.write(
      'scripts/calc.test.mjs',
      writingWhen(
        testFile('add は足す', 'add(1, 2)', 3),
        'calc.add(1, 2) === -1',
        file,
        content,
      ),
    );
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'write',
      '--',
      'scripts/calc.test.mjs',
    );
  }

  it('実行のあいだに作業ツリーが変わって通過結果の保存を見送ったら、理由を 1 回だけ出し、変異体ごとの判定と終了コードは変えない', async (t) => {
    const fx = await createFixture(t);
    const patches = await killedMutants(fx, 2);
    const run = () => checkOnlyMutants(fx, patches, '--jobs', '1');
    fx.write(
      'scripts/calc_new.test.mjs',
      newTestWriting('true', path.join(fx.repo, 'notes.txt'), '変更\n'),
    );
    const changed = await run();
    assert.equal(changed.status, 0, changed.stdout + changed.stderr);
    assert.equal(countLines(changed.stdout, TREE_NOT_SAVED_LINE), 1);
    assert.deepEqual(reusedAndKilled(changed.stdout), ['mutant1', 'mutant2']);
    assert.match(changed.stdout, SKIPPED_LAST_LINE);

    // 作業ツリーが変わらない実行では出さない（notes.txt は、もう書き換えた後の内容と同じ）
    const unchanged = await run();
    assert.equal(unchanged.status, 0, unchanged.stdout + unchanged.stderr);
    assert.doesNotMatch(unchanged.stdout, NOT_SAVED_LINE);
    assert.deepEqual(reusedAndKilled(unchanged.stdout), ['mutant1', 'mutant2']);
  });

  it('実行のあいだにパッチの内容が変わって通過結果の保存を見送ったら、その変異体についてだけ理由を出す', async (t) => {
    const fx = await createFixture(t);
    const [first, second] = await killedMutants(fx, 2);
    const third = readFileSync(
      await fx.mutant('a - b', 'a * b', 'third.diff'),
      'utf8',
    );
    // 1 つ目の変異体（a + b）を当てた実行で、まだ確かめていない 2 つ目のパッチを別の変異体のものに書き換える
    fx.write(
      'scripts/calc_new.test.mjs',
      newTestWriting('calc.sub(5, 2) === 7', second, third),
    );
    const res = await checkOnlyMutants(fx, [first, second], '--jobs', '1');
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(countLines(res.stdout, patchNotSavedLine(second)), 1);
    assert.equal(countLines(res.stdout, patchNotSavedLine(first)), 0);
    assert.doesNotMatch(res.stdout, /working tree \(other than/);
  });

  // 既存テストが変異体を捕まえると新しいテストは実行されないので、既存テストに書き換えさせる
  it('保存する結果のない実行では、実行のあいだに作業ツリーが変わっても、保存を見送った理由を出さない', async (t) => {
    const fx = await createFixture(t);
    await commitExistingTestWriting(
      fx,
      path.join(fx.repo, 'notes.txt'),
      '変更\n',
    );
    const res = await checkSkippingFinalCheck(
      fx,
      await fx.mutant('a + b', 'a - b'),
    );
    assertFailed(res, /^Error: existing tests already catch the mutant/);
    assert.equal(
      readFileSync(path.join(fx.repo, 'notes.txt'), 'utf8'),
      '変更\n',
    );
    assert.doesNotMatch(res.stdout, NOT_SAVED_LINE);
  });

  it('既存テストが捕まえて保存する結果のない変異体では、実行のあいだにパッチの内容が変わっても、保存を見送った理由を出さない', async (t) => {
    const fx = await createFixture(t);
    // 1 つ目は保存する結果があり、2 つ目は既存テストが捕まえる
    const passing = await fx.mutant('a - b', 'a + b', 'mutant1.diff');
    const caught = await fx.mutant('a + b', 'a - b', 'mutant2.diff');
    const changed = `${readFileSync(caught, 'utf8')}\n`;
    await commitExistingTestWriting(fx, caught, changed);
    const res = await checkOnlyMutants(fx, [passing, caught], '--jobs', '1');
    assertFailed(res, /: existing tests already catch the mutant/);
    assert.equal(readFileSync(caught, 'utf8'), changed);
    assert.match(res.stdout, /^ok: .*mutant1\.diff killed/m);
    assert.doesNotMatch(res.stdout, NOT_SAVED_LINE);
  });

  it('どの変異体でも通過結果を再利用するなら、HEAD の版のテストを変異体なしでも実行しない', async (t) => {
    const fx = await createFixture(t);
    const test = addTestToExistingFile(fx);
    const patch = await fx.mutant('a - b', 'a + b');
    const headLine = /^ok: 1 tests in the HEAD version of /m;
    const first = await fx.runScript('--patch', patch, '--test', test);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.match(first.stdout, headLine);
    fx.write(
      test,
      `${readFileSync(path.join(fx.repo, test), 'utf8')}// 直した\n`,
    );
    const second = await fx.runScript('--patch', patch, '--test', test);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.match(second.stdout, /^note: reused: 1 existing tests /m);
    assert.doesNotMatch(second.stdout, headLine);
    await fx.assertTreeUnchanged();
  });

  it('残りの見込みは、通過結果を再利用して省く既存テストの実行を数えない', async (t) => {
    const fx = await createFixture(t);
    // 変異体 2 つを順に確かめる。最初の回が済むと、残りは再利用なしなら 3 + 2 回（200 秒）、再利用するなら 1 + 2 回（120 秒）
    fx.setRunSeconds(40);
    const patches = await killedMutants(fx, 2);
    const run = () =>
      fx.runScript(
        ...patches.flatMap((patch) => ['--patch', patch]),
        '--test',
        'scripts/calc_new.test.mjs',
        '--jobs',
        '1',
      );
    assert.match((await run()).stdout, /^note: about 3 min remaining; /);
    editNewTest(fx);
    const second = await run();
    assert.match(second.stdout, /^note: about 2 min remaining; /);
    // 変異体が 2 つ以上のときも、再利用したことを変異体ごとに出す
    assert.equal(second.stdout.match(/^note: reused: /gm)?.length, 2);
  });

  it('残りの見込みは、kill の結果も再利用して省く --test のファイルの実行を数えない', async (t) => {
    const fx = await createFixture(t);
    // 変異体 2 つを順に確かめる。kill の結果も再利用するなら、最初の回（最後の確認の 1 回目）が済むと残りは 1 回（40 秒）で、見込みを出さない
    fx.setRunSeconds(40);
    const patches = await killedMutants(fx, 2);
    const run = () =>
      fx.runScript(
        ...patches.flatMap((patch) => ['--patch', patch]),
        '--test',
        'scripts/calc_new.test.mjs',
        '--jobs',
        '1',
      );
    assert.match((await run()).stdout, /^note: about 3 min remaining; /);
    const second = await run();
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.equal(second.stdout.match(KILL_REUSED_LINE_ALL)?.length, 2);
    assert.doesNotMatch(second.stdout, /^note: about /m);
  });

  for (const [runner, test, onlyRun, fullRun] of [
    [
      'Playwright',
      NEW_E2E_TEST,
      'test:e2e only=e2e/calc_new\\.spec\\.ts --forbid-only PLAYWRIGHT_SKIP_BUILD=1',
      'test:e2e --forbid-only PLAYWRIGHT_SKIP_BUILD=1',
    ],
    ['vitest', NEW_UNIT_TEST, 'exec-vitest only=src/calc_new.test.ts', 'test'],
  ]) {
    it(`web/ の ${runner} のテストで通過結果を再利用するときは、変異体を当てて --test のファイルだけを実行する`, async (t) => {
      const fx = await createFixture(t);
      await fx.setUpWeb();
      fx.writeNewWebTest(test);
      const patch = await fx.webMutant('a - b', 'a + b');
      const run = () =>
        fx.runScript('--patch', patch, '--test', test, '--skip-final-check');
      const first = await run();
      assert.equal(first.status, 0, first.stdout + first.stderr);
      assert.ok(fx.pnpmCalls().includes(fullRun), fx.pnpmCalls().join('\n'));
      rmSync(fx.pnpmLog());
      editNewTest(fx, test);
      const second = await run();
      assert.equal(second.status, 0, second.stdout + second.stderr);
      assert.match(
        second.stdout,
        /^note: reused: 1 existing tests passed with the mutant applied /m,
      );
      assert.match(
        second.stdout,
        /^ {2}- (?:describe › )?sub は引く \(\d+:\d+\): /m,
      );
      // 変異体を当てたテストの実行は、--test のファイルに絞った 1 回だけ
      assert.deepEqual(
        fx
          .pnpmCalls()
          .filter(
            (call) =>
              /^(?:test|exec-vitest)(?: |:|$)/.test(call) &&
              !call.includes('--list'),
          ),
        [onlyRun],
      );
      await fx.assertTreeUnchanged();
    });

    it(`web/ の ${runner} のテストで kill の結果も再利用するときは、変異体を当てたビルドもテストも実行せず、保存した落ちたテストの行を出す`, async (t) => {
      const fx = await createFixture(t);
      await fx.setUpWeb();
      fx.writeNewWebTest(test);
      const patch = await fx.webMutant('a - b', 'a + b');
      const run = () =>
        fx.runScript('--patch', patch, '--test', test, '--skip-final-check');
      const first = await run();
      assert.equal(first.status, 0, first.stdout + first.stderr);
      const failed = /^ {2}- (?:describe › )?sub は引く \(\d+:\d+\): .*$/m;
      const [failedLine] = first.stdout.match(failed);
      rmSync(fx.pnpmLog());
      const second = await run();
      assert.equal(second.status, 0, second.stdout + second.stderr);
      assert.match(
        second.stdout,
        /^note: reused: 1 existing tests passed and the new test file failed with the mutant applied /m,
      );
      assert.equal(second.stdout.match(failed)?.[0], failedLine);
      // テストの一覧を出す実行のほかは、ビルドもテストも実行しない
      assert.deepEqual(
        fx.pnpmCalls().filter((call) => !call.includes('--list')),
        [],
      );
      await fx.assertTreeUnchanged();
    });
  }

  /** 新しいテストファイルを、実行された回数を数えるものにして、kill される変異体 count 個を返す */
  async function countedKilledMutants(fx, count) {
    fx.countNewTestRuns();
    return await killedMutants(fx, count);
  }

  it('変異体の 1 つだけを差し替えた 2 回目は、変えていない変異体を当てずに kill の結果を再利用し、保存した落ちたテストの行を出す', async (t) => {
    const fx = await createFixture(t);
    await countExistingTestRuns(fx);
    const [first, second] = await countedKilledMutants(fx, 2);
    const run = (...patches) => checkOnlyMutants(fx, patches, '--jobs', '1');
    const before = await run(first, second);
    assert.equal(before.status, 0, before.stdout + before.stderr);
    assert.doesNotMatch(before.stdout, /^note: reused/m);
    assert.deepEqual([existingTestRuns(fx), fx.newTestRuns()], [2, 2]);
    const failedLines = (stdout) =>
      stdout.split('\n').filter((line) => FAILED_NEW_TEST_LINE.test(line));
    const third = await fx.mutant('a - b', 'a * b', 'mutant3.diff');
    const after = await run(first, third);
    assert.equal(after.status, 0, after.stdout + after.stderr);
    // 実行するのは、差し替えた変異体の既存テストと新しいテストだけ
    assert.deepEqual([existingTestRuns(fx), fx.newTestRuns()], [3, 3]);
    assert.equal(after.stdout.match(KILL_REUSED_LINE_ALL)?.length, 1);
    assert.match(after.stdout, /^ok: .*mutant1\.diff killed$/m);
    assert.match(after.stdout, /^ok: .*mutant3\.diff killed \(\d+ s\)$/m);
    // 再利用した変異体でも、落ちたテストの行は実行したときと同じ
    assert.equal(failedLines(after.stdout).length, 2);
    assert.equal(failedLines(after.stdout)[0], failedLines(before.stdout)[0]);
    assert.match(after.stdout, SKIPPED_LAST_LINE);
    await fx.assertTreeUnchanged();
  });

  it('変異体が 1 つの実行で kill の結果を再利用するときも、落ちたテストの行を出し、最後の確認は実行する', async (t) => {
    const fx = await createFixture(t);
    const [patch] = await countedKilledMutants(fx, 1);
    const run = () =>
      fx.runScript('--patch', patch, '--test', 'scripts/calc_new.test.mjs');
    const first = await run();
    assert.equal(first.status, 0, first.stdout + first.stderr);
    // 変異体を当てた 1 回と、最後の確認の 2 回
    assert.equal(fx.newTestRuns(), 3);
    const second = await run();
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.equal(fx.newTestRuns(), 5);
    assert.match(second.stdout, KILL_REUSED_LINE);
    assert.match(
      second.stdout,
      /^ok: the new test file fails with the mutant applied\n {2}- sub は引く \(\d+:\d+\): /m,
    );
    assert.match(second.stdout, /^ok: tests .*pass twice without the mutant/m);
    assert.match(second.stdout, /^Mutant killed\. /m);
    await fx.assertTreeUnchanged();
  });

  it('--test のファイルを直した 2 回目は、kill の結果を再利用せず、既存テストの通過結果だけを再利用して --test のファイルを実行する', async (t) => {
    const fx = await createFixture(t);
    const [patch] = await countedKilledMutants(fx, 1);
    const first = await checkSkippingFinalCheck(fx, patch);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    editNewTest(fx);
    const second = await checkSkippingFinalCheck(fx, patch);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.equal(fx.newTestRuns(), 2);
    assert.match(second.stdout, REUSED_LINE);
    assert.doesNotMatch(second.stdout, KILL_REUSED_LINE);
    // 直した後の内容での kill の結果は保存してあり、次の実行で再利用する
    const third = await checkSkippingFinalCheck(fx, patch);
    assert.equal(third.status, 0, third.stdout + third.stderr);
    assert.equal(fx.newTestRuns(), 2);
    assert.match(third.stdout, KILL_REUSED_LINE);
  });

  it('実行のあいだに --test のファイルが変わったら、kill の結果の保存を見送って理由を出し、--test のファイルを戻した次の実行では --test のファイルを実行する', async (t) => {
    const fx = await createFixture(t);
    const patch = await fx.mutant('a - b', 'a + b');
    const file = path.join(fx.repo, 'scripts/calc_new.test.mjs');
    // 実行されると、もとの作業ツリーの自分自身を、kill する別の内容に書き換える新しいテスト
    const rewriting = newTestWriting(
      'true',
      file,
      testFile('sub は引く', 'sub(7, 2)', 5),
    );
    fx.write('scripts/calc_new.test.mjs', rewriting);
    const first = await checkSkippingFinalCheck(fx, patch);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.equal(
      first.stdout
        .split('\n')
        .filter(
          (line) =>
            line ===
            'note: the kill results were not saved for reuse because scripts/calc_new.test.mjs changed during the run',
        ).length,
      1,
    );
    fx.write('scripts/calc_new.test.mjs', rewriting);
    const second = await checkSkippingFinalCheck(fx, patch);
    assert.equal(second.status, 0, second.stdout + second.stderr);
    // 既存テストの通過結果は保存してある
    assert.match(second.stdout, REUSED_LINE);
    assert.doesNotMatch(second.stdout, KILL_REUSED_LINE);
    assert.match(
      second.stdout,
      /^ok: the new test file fails with the mutant applied \(\d+ s\)$/m,
    );
  });

  it('リポジトリの外の --test のファイルでは、kill の結果を再利用せず、2 回目も --test のファイルを実行する', async (t) => {
    const fx = await createFixture(t);
    // createFixture が置いた新しいテストファイルが、既存テストとして変異体を捕まえないようにする
    rmSync(path.join(fx.repo, 'scripts/calc_new.test.mjs'));
    const runs = path.join(fx.base, 'outside_runs.log');
    const test = path.join(fx.base, 'outside.test.mjs');
    writeFileSync(
      test,
      `${testFile('sub は引く', 'sub(5, 2)', 3, path.join(fx.repo, 'scripts/calc.mjs'))}
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(runs)}, 'run\\n');
`,
    );
    const patch = await fx.mutant('a - b', 'a + b');
    const run = () =>
      fx.runScript('--patch', patch, '--test', test, '--skip-final-check');
    const first = await run();
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const second = await run();
    assert.equal(second.status, 0, second.stdout + second.stderr);
    assert.equal(readFileSync(runs, 'utf8'), 'run\nrun\n');
    assert.match(second.stdout, REUSED_LINE);
    assert.doesNotMatch(second.stdout, NOT_SAVED_LINE);
  });

  it('--only の実行は、保存してある kill の結果を再利用せず、変異体を当てて名前の合うテストを実行する', async (t) => {
    const fx = await createFixture(t);
    const [patch] = await countedKilledMutants(fx, 1);
    const first = await checkSkippingFinalCheck(fx, patch);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const only = await fx.runScript(
      '--patch',
      patch,
      '--test',
      'scripts/calc_new.test.mjs',
      '--only',
      'sub',
    );
    assert.equal(only.status, 0, only.stdout + only.stderr);
    assert.equal(fx.newTestRuns(), 2);
    assert.match(
      only.stdout,
      /^ok: 1 of 1 tests matching --only fail with the mutant applied /m,
    );
    assert.doesNotMatch(only.stdout, /^note: reused/m);
  });
});
