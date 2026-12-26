import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addTestToExistingFile,
  assertFailed,
  CALC,
  checkMutantsFile,
  checkOnlyMutants,
  checkSkippingFinalCheck,
  createFixture,
  definition,
  mutantsFile,
  NEW_UNIT_TEST,
  newTestWriting,
  notRunNotes,
  SCRIPT,
  SKIPPED_LAST_LINE,
  testFile,
  webTestFile,
  writingWhen,
} from './check_mutant_test_helpers.mjs';

/** 作業ツリーが実行前と違うという理由の、git status の出力に実行中の書き換えの案内が続く標準エラー出力。judged は案内のうち判定の時点を述べる部分 */
function editedDuringRun(judged) {
  return new RegExp(
    `^Error: the working tree differs from before the check\\n(?:.. .+\\n)* M notes\\.txt\\n(?:.. .+\\n)*note: the working tree was edited during the run \\(the list above also shows changes that were there before it\\); ${judged}run again without editing the working tree while this script runs\\n$`,
  );
}

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  it('既存テストが通り新しいテストが落ちる変異体では、落ちたテスト名を出して 0 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    await fx.assertTreeUnchanged();
  });

  it('落ちたテストの行に、テストの定義ではなく落ちたアサーションの行と列、actual と expected の値を添える', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    // testFile のテストの定義は 5 行目、アサーションは 6 行目
    assert.match(
      res.stdout,
      /^ {2}- sub は引く \(6:10\): Expected values to be strictly equal: actual: 7, expected: 3$/m,
    );
  });

  it('スタックにテストファイルのフレームがない失敗では、落ちたテストの行にほかのファイルの位置を添えない', async (t) => {
    const fx = await createFixture(t);
    // 読み込んだ時点で作る例外なので、スタックにあるのはこのファイルのフレームだけ
    fx.write(
      'scripts/calc_failure.mjs',
      `import * as calc from './calc.mjs';

export const failure = calc.sub(5, 2) === 3 ? null : new Error('sub が壊れた');
`,
    );
    fx.write(
      'scripts/calc_new.test.mjs',
      `import { it } from 'node:test';
import { failure } from './calc_failure.mjs';

it('sub は引く', () => {
  if (failure) throw failure;
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く: sub が壊れた$/m);
  });

  it('落ちたテストの行に添える actual と expected は、長い値を一定の長さで切る', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      `import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as calc from './calc.mjs';

it('sub は引く', () => {
  assert.equal(calc.sub(5, 2) + 'x'.repeat(200), 3 + 'x'.repeat(200));
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const cut = `${'x'.repeat(78)}…`;
    assert.ok(
      res.stdout.includes(` actual: '7${cut}, expected: '3${cut}\n`),
      res.stdout,
    );
  });

  it('落ちたテストの行に添える actual と expected は、先頭から切ると食い違う部分が見えない値を、食い違う位置の少し前の同じ位置から切り出す', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      `import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as calc from './calc.mjs';

it('sub は引く', () => {
  assert.equal(
    'x'.repeat(100) + calc.sub(5, 2) + 'y'.repeat(100),
    'x'.repeat(100) + 3 + 'y'.repeat(100),
  );
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const cut = (digit) => `…${'x'.repeat(20)}${digit}${'y'.repeat(59)}…`;
    assert.ok(
      res.stdout.includes(` actual: ${cut(7)}, expected: ${cut(3)}\n`),
      res.stdout,
    );
  });

  it('actual も expected も持たないアサーションの失敗では、落ちたテストの行に値を添えない', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      `import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as calc from './calc.mjs';

it('sub は引く', () => {
  if (calc.sub(5, 2) !== 3) assert.fail('sub が壊れた');
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く \(6:36\): sub が壊れた$/m);
  });

  it('既存テストが落ちる変異体では、落ちた既存テスト名を出して 1 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.check(await fx.mutant('a + b', 'a - b'));
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- add は足す \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  /** add の結果を誤って期待する、変異体なしでも落ちる既存テストを置く。実行された回数を fx.runsLog() に残す */
  function writeBrokenTest(fx) {
    fx.write(
      'scripts/calc_broken.test.mjs',
      `${testFile('いつも落ちるテスト', 'add(1, 2)', 4)}
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(fx.runsLog())}, 'run\\n');
`,
    );
  }

  const BROKEN_EXISTING =
    /^Error: 1 existing tests fail without the mutant; fix them before checking mutants\n {2}- いつも落ちるテスト \(\d+:\d+\): /m;

  it('変異体なしでも落ちる既存テストだけが落ちる変異体では、既存テストが捕まえたとせず、変異体なしで落ちるテスト名を出して 1 で終わり、変異体なしのテストの確認は行わずに作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    writeBrokenTest(fx);
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assertFailed(res, BROKEN_EXISTING);
    assert.doesNotMatch(res.stderr, /existing tests already catch/);
    assert.doesNotMatch(res.stdout, /pass twice without the mutant/);
    assert.match(
      res.stdout,
      /^ok: the working tree is the same as before the check$/m,
    );
    await fx.assertTreeUnchanged();
  });

  it('落ちた既存テストに変異体なしでは通るものがあれば、それだけを既存テストが捕まえた理由に出し、変異体なしでも落ちるテストは note: で別に出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    writeBrokenTest(fx);
    const res = await fx.check(await fx.mutant('a + b', 'a - b'));
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant; make another one\n {2}- add は足す \(\d+:\d+\): /,
    );
    assert.doesNotMatch(res.stderr, /いつも落ちるテスト/);
    assert.match(
      res.stdout,
      /^note: 1 of the failed existing tests fail or cannot run without the mutant too and are not counted as existing tests catching the mutant\n {2}- いつも落ちるテスト \(\d+:\d+\): /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('変異体なしでは読み込めない既存のテストファイルのテストが変異体で落ちても、変異体なしで通ると確かめられないので、既存テストが捕まえたとせず 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_load.test.mjs',
      `import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as calc from './calc.mjs';

if (calc.sub(5, 2) === 3) throw new Error('変異体なしでは読み込めない');
it('変異体でだけ実行されるテスト', () => {
  assert.fail('落ちる');
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assertFailed(
      res,
      /^Error: 1 existing tests fail without the mutant; fix them before checking mutants\n {2}- scripts\/calc_load\.test\.mjs: /,
    );
    assert.doesNotMatch(res.stderr, /existing tests already catch/);
  });

  /** mul の結果を、定義の位置も名前も同じテスト 2 件で確かめる既存テストを HEAD に置く。2 件目は変異体なしでも落ちる */
  async function writeLoopTest(fx, brokenAssertion) {
    const file = 'scripts/calc_loop.test.mjs';
    fx.write(
      file,
      `import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as calc from './calc.mjs';

for (const check of [
  () => assert.equal(calc.mul(2, 3), 6),
  () => ${brokenAssertion},
]) {
  describe('mul', () => {
    it('mul の結果', check);
  });
}
`,
    );
    await fx.commit(file);
  }

  it('定義の位置も名前も同じ既存テストの片方が変異体なしでも同じ表示で落ちるなら、変異体でだけ落ちるほうだけを既存テストが捕まえた理由に出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await writeLoopTest(fx, "assert.fail('いつも落ちる')");
    const res = await fx.check(await fx.mutant('a * b', 'a / b'));
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant; make another one\n {2}- mul の結果 \(\d+:\d+\): .* expected: 6\n/,
    );
    assert.doesNotMatch(res.stderr, /いつも落ちる/);
    assert.match(
      res.stdout,
      /^note: 1 of the failed existing tests fail .*\n {2}- mul の結果 \(\d+:\d+\): いつも落ちる$/m,
    );
  });

  it('定義の位置も名前も同じ既存テストの片方が変異体なしでも落ち、変異体で表示が変わるなら、どちらが変異体なしでも落ちるかを決められないことを添えて両方を理由に出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await writeLoopTest(fx, 'assert.equal(calc.mul(2, 3), 4)');
    const res = await fx.check(await fx.mutant('a * b', 'a / b'));
    const told =
      ' \\[1 of the 2 failed tests of this name and position fail without the mutant too; which of them cannot be told\\]';
    assertFailed(
      res,
      new RegExp(
        `^Error: existing tests already catch the mutant; make another one\\n {2}- mul の結果 .* expected: 6${told}\\n {2}- mul の結果 .* expected: 4${told}\\n`,
      ),
    );
  });

  it('ほかの既存のテストファイルが変異体なしでも読み込めなくても、変異体で落ちる HEAD の版のテストは、既存テストが捕まえた理由に出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const file = addTestToExistingFile(fx);
    fx.write(
      'scripts/calc_load.test.mjs',
      "import './calc.mjs';\n\nthrow new Error('いつも読み込めない');\n",
    );
    const res = await fx.checkWith(file, await fx.mutant('a + b', 'a - b'));
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant; make another one\n {2}- add は足す \(\d+:\d+\): /,
    );
  });

  it('落ちた既存テストがすべて変異体なしでも落ちると分かったら、残りの変異体は当てずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    writeBrokenTest(fx);
    const res = await checkOnlyMutants(
      fx,
      [
        await fx.mutant('a - b', 'a + b', 'first.diff'),
        await fx.mutant('a - b', 'b - a', 'second.diff'),
      ],
      '--jobs',
      '1',
    );
    assertFailed(res, BROKEN_EXISTING);
    // 1 つ目の変異体を当てた実行と、変異体なしの実行。2 つ目の変異体を当てていれば 3 回になる
    assert.equal(fx.newTestRuns(), 2);
  });

  it('既存テストが捕まえる変異体を 2 つ渡しても、既存テストを変異体なしで実行するのは 1 回だけで、どちらの変異体も既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    writeBrokenTest(fx);
    const first = await fx.mutant('a + b', 'a - b', 'first.diff');
    const second = await fx.mutant('a + b', 'a * b', 'second.diff');
    const res = await checkOnlyMutants(fx, [first, second], '--jobs', '1');
    assert.equal(res.status, 1, res.stdout + res.stderr);
    for (const patch of [first, second]) {
      assert.ok(
        res.stderr.includes(
          `Error: ${patch}: existing tests already catch the mutant; make another one\n  - add は足す `,
        ),
        res.stderr,
      );
    }
    // 変異体を当てた実行が 2 回と、変異体なしの実行が 1 回
    assert.equal(fx.newTestRuns(), 3);
  });

  it('新しいテストが落ちない変異体では 1 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    assertFailed(
      await fx.check(await fx.mutant('a * b', 'a / b')),
      /^Error: the mutant is not killed: all 1 tests /,
    );
    await fx.assertTreeUnchanged();
  });

  it('変異体を戻しても落ちる新しいテストでは 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(5, 2)', 4),
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assertFailed(
      res,
      /^Error: tests fail without the mutant.*\n {2}- sub は引く \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  it('新しいテストが作業ツリーの未追跡ファイルの中身を書き換えると 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    // テストは作業ツリーの写しの中で実行されるので、もとの作業ツリーを絶対パスで指す
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(path.join(fx.repo, 'untracked.txt'))}, 'overwritten');
`,
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: the working tree differs/,
    );
  });

  it('新しいテストファイルが読み込みで止まるだけの変異体では 1 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    // 名前つきの import は、変異体が sub を消すとアサーションに届く前に失敗する
    fx.write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(5, 2)', 3)
        .replace('* as calc', '{ sub }')
        .replace('calc.sub', 'sub'),
    );
    assertFailed(
      await fx.check(await fx.mutant('function sub', 'function subtract')),
      /^Error: the mutant is not killed: no test in the new test file fails /,
    );
    await fx.assertTreeUnchanged();
  });

  it('todo のテストだけが落ちる変異体では 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(5, 2)', 3).replace(
        "', () =>",
        "', { todo: true }, () =>",
      ),
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: the mutant is not killed: all 1 tests /,
    );
  });

  it('.claude/worktrees/ 配下の別ブランチのテストは既存テストとして実行しない', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      '.claude/worktrees/other/scripts/dummy.test.mjs',
      testFile(
        '別ブランチのテスト',
        'add(1, 2)',
        0,
        '../../../../scripts/calc.mjs',
      ),
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  it('.claude/skills/ 配下のテストは既存テストとして実行する', async (t) => {
    const fx = await createFixture(t);
    await fx.writeSkillTest();
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- スキルのテスト \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  it('mise.toml の lint:* のタスクが node --test に渡すパターンに入らないテストは、既存テストとして実行しない', async (t) => {
    const fx = await createFixture(t);
    fx.setLintRun([
      'biome ci --error-on-warnings',
      "node --test 'scripts/**/*.test.mjs'",
      { task: 'leaks-git' },
    ]);
    await fx.writeSkillTest();
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  it('mise.toml の lint:* のタスクの node --test の手順が複数あっても、引数の間の空白が複数でも、すべてのパターンのテストを既存テストとして実行する', async (t) => {
    const fx = await createFixture(t);
    fx.setLintRun([
      "node --test 'web/**/*.test.mjs'",
      "node --test 'scripts/**/*.test.mjs'  '.claude/skills/**/*.test.mjs'",
    ]);
    await fx.writeSkillTest();
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- スキルのテスト \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  it('mise.toml の lint:* のタスクの node --test のパターンの前に --test-reporter=<名前> があっても、同じパターンのテストを既存テストとして実行する', async (t) => {
    const fx = await createFixture(t);
    fx.setLintRun([
      "node --test --test-reporter=dot 'scripts/**/*.test.mjs' '.claude/skills/**/*.test.mjs'",
    ]);
    await fx.writeSkillTest();
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- スキルのテスト \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  /** sub が引くことを確かめるテストを HEAD の file に置く。calc は load の式で読み込む（sub の変異体を捕まえる既存テストになる） */
  async function writeLoadingTest(fx, file, name, load) {
    fx.write(
      file,
      `import assert from 'node:assert/strict';
import { it } from 'node:test';

const calc = await ${load};

it('${name}', () => {
  assert.equal(calc.sub(5, 2), 3);
});
`,
    );
    await fx.commit(file);
  }

  it('変異体が変えるファイルの名前を本文に含まず import もしないテストファイルは、既存テストとして実行せず、その名前を出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 名前を組み立てて読み込むので、変異体を捕まえるのに関係するテストファイルに選ばれない
    await writeLoadingTest(
      fx,
      'scripts/unnamed.test.mjs',
      '名前を書かずに読み込むテスト',
      "import(new URL(['./calc', 'mjs'].join('.'), import.meta.url))",
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 1 existing tests in 1 of 2 files pass with the mutant applied \(\d+ s\)\nnote: not run because they are unrelated to the files the mutant changes: scripts\/unnamed\.test\.mjs\n/,
    );
    await fx.assertTreeUnchanged();
  });

  it('変異体が変えるファイルを import せず、その名前を本文に含むだけのテストファイルも、既存テストとして実行する', async (t) => {
    const fx = await createFixture(t);
    await writeLoadingTest(
      fx,
      'scripts/named.test.mjs',
      '名前で読み込むテスト',
      "import(new URL('calc.mjs', import.meta.url))",
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- 名前で読み込むテスト \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  it('変異体が変えるファイルを 2 段の import 越しに読み込むだけのテストファイルも、既存テストとして実行する', async (t) => {
    const fx = await createFixture(t);
    // import する側（facade）が、される側（inner）より先に調べられる名前にする（1 回の走査では facade が関係するとわからない）
    fx.write('scripts/facade.mjs', "export * from './inner.mjs';\n");
    fx.write('scripts/inner.mjs', "export * from './calc.mjs';\n");
    fx.write(
      'scripts/facade.test.mjs',
      testFile('間接に import するテスト', 'sub(5, 2)', 3, './facade.mjs'),
    );
    await fx.commit(
      'scripts/facade.mjs',
      'scripts/inner.mjs',
      'scripts/facade.test.mjs',
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- 間接に import するテスト \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  it('クエリつきの相対パスの import 越しに変異体が変えるファイルを読み込むテストファイルも、既存テストとして実行する', async (t) => {
    const fx = await createFixture(t);
    fx.write('scripts/inner.mjs', "export * from './calc.mjs?v=1';\n");
    fx.write(
      'scripts/inner.test.mjs',
      testFile('クエリつきで import するテスト', 'sub(5, 2)', 3, './inner.mjs'),
    );
    await fx.commit('scripts/inner.mjs', 'scripts/inner.test.mjs');
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- クエリつきで import するテスト \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  it('ファイルを改名する変異体では、改名前の名前で読み込む既存テストを実行し、既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.git('mv', 'scripts/calc.mjs', 'scripts/moved.mjs');
    const patch = path.join(fx.base, 'rename.diff');
    writeFileSync(
      patch,
      await fx.git('diff', '--cached', '-M', '--', 'scripts'),
    );
    await fx.git('mv', 'scripts/moved.mjs', 'scripts/calc.mjs');
    assert.match(
      readFileSync(patch, 'utf8'),
      /^rename from scripts\/calc\.mjs$/m,
    );
    assertFailed(
      await fx.check(patch),
      /^Error: existing tests already catch the mutant/,
    );
    await fx.assertTreeUnchanged();
  });

  it('どの変異体にも関係しないテストファイルは、変異体なしでも落ちるものでも最後の確認で実行せず、その名前を出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/unrelated.test.mjs',
      `import assert from 'node:assert/strict';
import { it } from 'node:test';

it('関係しない落ちるテスト', () => {
  assert.fail('always');
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 1 existing tests in 1 of 2 files pass with the mutant applied \(\d+ s\)\nnote: not run because they are unrelated to the files the mutant changes: scripts\/unrelated\.test\.mjs\n/,
    );
    // 変異体の回に出した一覧と同じなので、最後の確認では全件を繰り返さない
    assert.match(
      res.stdout,
      /^ok: tests in 2 of 3 files pass twice without the mutant \(\d+ s\)\nnote: skipped the same 1 unrelated test files as above\n/m,
    );
    await fx.assertTreeUnchanged();
  });

  it('同じファイルの変異体を 2 つ渡すと、実行しなかったテストファイルの一覧は 1 つ目の変異体でだけ全件を出し、2 つ目の変異体では出さず、最後の確認では 1 つ目を指す 1 行にする', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/unrelated.test.mjs',
      testFile('関係しないテスト', 'add(1, 1)', 2, './unrelated.mjs'),
    );
    fx.write('scripts/unrelated.mjs', CALC);
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
it('mul は掛ける', () => {
  assert.equal(calc.mul(2, 3), 6);
});
`,
    );
    const first = await fx.mutant('a - b', 'a + b', 'first.diff');
    const res = await fx.check(
      first,
      await fx.mutant('a * b', 'a + b', 'second.diff'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.deepEqual(notRunNotes(res.stdout), [
      'note: not run because they are unrelated to the files the mutant changes: scripts/unrelated.test.mjs',
      `note: skipped the same 1 unrelated test files as ${first}`,
    ]);
  });

  it('別のファイルの変異体を 2 つ渡すと、実行しなかったテストファイルの数が同じでも一覧が違うので、変異体ごとに全件を出す', async (t) => {
    const fx = await createFixture(t);
    fx.write('scripts/other.mjs', CALC);
    fx.write(
      'scripts/other.test.mjs',
      testFile('add は足す（other）', 'add(1, 2)', 3, './other.mjs'),
    );
    await fx.git('add', 'scripts/other.mjs', 'scripts/other.test.mjs');
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import * as other from './other.mjs';

it('mul は掛ける', () => {
  assert.equal(other.mul(2, 3), 6);
});
`,
    );
    const res = await fx.check(
      await fx.mutant('a - b', 'a + b', 'first.diff'),
      await fx.mutant('a * b', 'a + b', 'second.diff', 'scripts/other.mjs'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.deepEqual(notRunNotes(res.stdout), [
      'note: not run because they are unrelated to the files the mutant changes: scripts/other.test.mjs',
      'note: not run because they are unrelated to the files the mutant changes: scripts/calc.test.mjs',
    ]);
  });

  it('変異体に関係する既存のテストファイルが変異体なしで落ちるなら、最後の確認の 1 回目で落ちたテスト名を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 変異体を当てたときだけ通るので、既存テストが変異体を捕まえたとは判定されない
    fx.write(
      'scripts/calc_wrong.test.mjs',
      testFile('変異体でだけ通るテスト', 'sub(5, 2)', 7),
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: tests fail without the mutant \(run 1 of 2\)\n {2}- 変異体でだけ通るテスト \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  /** テストファイルの本文に足すと、そのファイルの 3 回目の実行（変異体を 1 つ確かめた後の、最後の確認の 2 回目）で落ちるテストになる */
  function failOnThirdRun(fx) {
    const log = JSON.stringify(fx.runsLog());
    return `
import { appendFileSync, readFileSync } from 'node:fs';
appendFileSync(${log}, 'run\\n');
it('3 回目の実行で落ちるテスト', () => {
  assert.notEqual(readFileSync(${log}, 'utf8'), 'run\\n'.repeat(3));
});
`;
  }

  const FAILS_ON_SECOND_ROUND =
    /^Error: tests fail without the mutant \(run 2 of 2\)\n {2}- 3 回目の実行で落ちるテスト \(\d+:\d+\): /;

  it('変異体に関係する既存のテストファイルが最後の確認の 2 回目でだけ落ちるなら、落ちたテスト名を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_flaky.test.mjs',
      testFile('add は足す（2 つ目）', 'add(2, 2)', 4) + failOnThirdRun(fx),
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      FAILS_ON_SECOND_ROUND,
    );
    await fx.assertTreeUnchanged();
  });

  it('新しいテストファイルが最後の確認の 2 回目でだけ落ちるなら、落ちたテスト名を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(5, 2)', 3) + failOnThirdRun(fx),
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      FAILS_ON_SECOND_ROUND,
    );
    await fx.assertTreeUnchanged();
  });

  it('変異体を 2 つ渡すと、2 つ目の変異体にだけ関係するテストファイルも最後の確認で実行し、変異体なしで落ちるなら 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write('scripts/other.mjs', CALC);
    await fx.git('add', 'scripts/other.mjs');
    // 2 つ目の変異体を当てたときだけ通る
    fx.write(
      'scripts/other.test.mjs',
      testFile('変異体でだけ通るテスト', 'mul(2, 3)', 5, './other.mjs'),
    );
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import * as other from './other.mjs';

it('mul は掛ける', () => {
  assert.equal(other.mul(2, 3), 6);
});
`,
    );
    const res = await fx.check(
      await fx.mutant('a - b', 'a + b', 'first.diff'),
      await fx.mutant('a * b', 'a + b', 'second.diff', 'scripts/other.mjs'),
    );
    assertFailed(
      res,
      /^Error: tests fail without the mutant \(run 1 of 2\)\n {2}- 変異体でだけ通るテスト \(\d+:\d+\): /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('--test がシンボリックリンクを通るパスでも、新しいテストを既存テストに数えない', async (t) => {
    const fx = await createFixture(t);
    symlinkSync(fx.repo, path.join(fx.base, 'link'));
    const res = await fx.runScript(
      '--patch',
      await fx.mutant('a - b', 'a + b'),
      '--test',
      path.join(fx.base, 'link/scripts/calc_new.test.mjs'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  it('describe が落ちるだけでテストが 1 件も落ちない変異体では 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      `import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as calc from './calc.mjs';

describe('sub', () => {
  assert.equal(calc.sub(5, 2), 3);
  it('何も確かめない', () => {});
});
`,
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: the mutant is not killed: no test in the new test file fails /,
    );
  });

  it('フックが落ちるだけでテスト本体が何も確かめない変異体では 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      `import assert from 'node:assert/strict';
import { beforeEach, it } from 'node:test';
import * as calc from './calc.mjs';

beforeEach(() => {
  assert.equal(calc.sub(5, 2), 3);
});
it('何も確かめない', () => {});
`,
    );
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: the mutant is not killed: no test in the new test file fails /,
    );
  });

  it('テスト名がテストファイルのパスと同じでも、落ちたテストとして数える', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      testFile('scripts/calc_new.test.mjs', 'sub(5, 2)', 3),
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
  });

  /** 新しいテストファイルを、読み込まれるたびに作業ツリーのステージの状態だけを変えるテストにする */
  function writeStagingNewTest(fx) {
    // git add -N はインデックスの tree を変えず、git status の表示だけを変える
    fx.write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { execFileSync } from 'node:child_process';
execFileSync('git', ['add', '-N', 'untracked.txt'], { cwd: ${JSON.stringify(fx.repo)} });
`,
    );
  }

  it('新しいテストがステージの状態だけを変えると 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    writeStagingNewTest(fx);
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: the working tree differs/,
    );
  });

  it('kill される変異体を 2 つ渡すと、変異体ごとに killed の行を出して 0 で終わり、変異体なしの全テストは最後に 2 回だけ実行する', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const first = await fx.mutant('a - b', 'a + b', 'first.diff');
    const second = await fx.mutant('a - b', 'b - a', 'second.diff');
    const res = await fx.check(first, second);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    for (const patch of [first, second]) {
      assert.ok(res.stdout.includes(`ok: ${patch} killed (`), res.stdout);
    }
    // 変異体を当てた実行が変異体ごとに 1 回と、変異体なしの実行が 2 回
    assert.equal(fx.newTestRuns(), 4);
    await fx.assertTreeUnchanged();
  });

  it('kill される変異体を 2 つ渡すと、変異体ごとの出力は、その変異体を当てた実行の合計の秒数つきの killed の 1 行と落ちたテストの行だけにする', async (t) => {
    const fx = await createFixture(t);
    fx.setRunSeconds(3);
    const first = await fx.mutant('a - b', 'a + b', 'first.diff');
    const second = await fx.mutant('a - b', 'b - a', 'second.diff');
    const res = await fx.check(first, second);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const lines = res.stdout.split('\n');
    // 最後の確認の行より前が、変異体ごとの出力
    const perMutant = lines.slice(
      0,
      lines.findIndex((line) => line.includes(' pass twice without ')),
    );
    assert.equal(perMutant.length, 4, res.stdout);
    for (const [i, patch] of [first, second].entries()) {
      // 既存テストの実行と新しいテストの実行が 3 秒ずつ
      assert.equal(perMutant[i * 2], `ok: ${patch} killed (6 s)`);
      assert.match(perMutant[i * 2 + 1], /^ {2}- sub は引く \(\d+:\d+\): \S/);
    }
  });

  it('--mutants の変異体を 2 つ渡すと、<mutants.json> のパスは最初の 1 行にだけ出し、変異体は #<番号>/<要素数> <対象> で指す', async (t) => {
    const fx = await createFixture(t);
    const json = mutantsFile(fx, [
      definition('a - b', 'a + b'),
      definition('a - b', 'b - a'),
    ]);
    const res = await checkMutantsFile(fx, json);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.ok(res.stdout.startsWith(`mutants: ${json}\n`), res.stdout);
    assert.equal(res.stdout.split(json).length - 1, 1, res.stdout);
    for (const name of ['#1/2 scripts/calc.mjs', '#2/2 scripts/calc.mjs']) {
      assert.match(
        res.stdout,
        new RegExp(`^ok: ${name} killed \\(\\d+ s\\)$`, 'm'),
      );
    }
  });

  it('--mutants の変異体が 1 つなら、<mutants.json> のパスの行を出さない', async (t) => {
    const fx = await createFixture(t);
    const res = await checkMutantsFile(
      fx,
      mutantsFile(fx, [definition('a - b', 'a + b')]),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.doesNotMatch(res.stdout, /^mutants: /m);
  });

  it('kill されない変異体と kill される変異体を渡すと、kill されない変異体は、その名前の行に続けて既存テストが通ったことの行を出す', async (t) => {
    const fx = await createFixture(t);
    const first = await fx.mutant('a * b', 'a / b', 'first.diff');
    const res = await fx.check(
      first,
      await fx.mutant('a - b', 'a + b', 'second.diff'),
    );
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      new RegExp(
        `^Mutant ${RegExp.escape(first)}:\\nok: 1 existing tests in 1 of 1 files pass with the mutant applied \\(\\d+ s\\)\\n`,
      ),
    );
  });

  it('kill されない変異体の後に kill される変異体を渡すと、両方の結果を出して 1 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const first = await fx.mutant('a * b', 'a / b', 'first.diff');
    const second = await fx.mutant('a - b', 'a + b', 'second.diff');
    const res = await fx.check(first, second);
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.ok(
      res.stderr.includes(`Error: ${first}: the mutant is not killed: `),
      res.stderr,
    );
    assert.ok(res.stdout.includes(`ok: ${second} killed (`), res.stdout);
    // 変異体を当てた実行が変異体ごとに 1 回だけ。失敗した変異体があるので、変異体なしの実行はしない
    assert.equal(fx.newTestRuns(), 2);
    await fx.assertTreeUnchanged();
  });

  it('対象が構文エラーになる変異体と kill される変異体を渡すと、前者は既存テストを 1 回も実行せずに構文エラーの行と文言を理由に出し、後者は kill されて 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 対象を import せず（構文エラーの対象を読み込んで止まらない）、対象の名前 calc.mjs を本文に含む（変異体に関係する）既存テスト
    fx.write(
      'scripts/runs.test.mjs',
      `// calc.mjs
import { appendFileSync } from 'node:fs';
import { it } from 'node:test';

it('実行された回数を残す', () => {
  appendFileSync(${JSON.stringify(fx.runsLog())}, 'run\\n');
});
`,
    );
    const first = await fx.mutant(
      'return a - b;',
      'return a - ;',
      'first.diff',
    );
    const second = await fx.mutant('a - b', 'a + b', 'second.diff');
    const res = await fx.check(first, second);
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(
      res.stderr,
      new RegExp(
        `^Error: ${RegExp.escape(first)}: the mutant is a syntax error; fix the definition\\nscripts/calc\\.mjs:6\\n(?:.*\\n)*?SyntaxError: .*\\nError: 1 of 2 `,
        'm',
      ),
    );
    assert.ok(res.stdout.includes(`ok: ${second} killed (`), res.stdout);
    // 既存テストの実行は、kill される変異体を当てた 1 回だけ。失敗した変異体があるので、変異体なしの実行はしない
    assert.equal(fx.newTestRuns(), 1);
    await fx.assertTreeUnchanged();
  });

  it('構文エラーになった行が at で始まっても、その行と文言を理由に出す', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/at.mjs',
      'let at = 0;\nexport function next() {\n  at = at + 1;\n  return at;\n}\n',
    );
    const res = await checkMutantsFile(
      fx,
      mutantsFile(fx, [
        { file: 'scripts/at.mjs', old: 'at = at + 1;', new: 'at = ;' },
      ]),
    );
    assertFailed(
      res,
      /^Error: the mutant is a syntax error; fix the definition\nscripts\/at\.mjs:3\n {2}at = ;\n.*\n\nSyntaxError: .*\n/,
    );
  });

  it('変異体なしでも構文エラーの対象の変異体は、構文エラーを理由にせず、これまでどおりテストを実行して判定する', async (t) => {
    const fx = await createFixture(t);
    fx.write('scripts/broken.mjs', 'export const broken = (;\n// note\n');
    const res = await checkMutantsFile(
      fx,
      mutantsFile(fx, [
        { file: 'scripts/broken.mjs', old: '// note', new: '// memo' },
      ]),
    );
    assertFailed(res, /^Error: the mutant is not killed: all 1 tests /);
    await fx.assertTreeUnchanged();
  });

  it('kill されない変異体があっても、新しいテストがステージの状態を変えると、両方の理由を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    writeStagingNewTest(fx);
    const first = await fx.mutant('a * b', 'a / b', 'first.diff');
    const res = await fx.check(
      first,
      await fx.mutant('a - b', 'a + b', 'second.diff'),
    );
    assertFailed(res, /^Error: the working tree differs/m);
    assert.ok(
      res.stderr.includes(`Error: ${first}: the mutant is not killed: `),
      res.stderr,
    );
  });

  it('--skip-final-check では、変異体なしの全テストを実行せず、最後の確認を省いたことを最後の行に出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const res = await checkSkippingFinalCheck(
      fx,
      await fx.mutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, SKIPPED_LAST_LINE);
    // 変異体を当てた実行の 1 回だけ
    assert.equal(fx.newTestRuns(), 1);
    await fx.assertTreeUnchanged();
  });

  it('--skip-final-check でも、kill される変異体と kill されない変異体を渡すと 1 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    const first = await fx.mutant('a - b', 'a + b', 'first.diff');
    const second = await fx.mutant('a * b', 'a / b', 'second.diff');
    const res = await checkSkippingFinalCheck(fx, first, second);
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.ok(
      res.stderr.includes(`Error: ${second}: the mutant is not killed: `),
      res.stderr,
    );
    await fx.assertTreeUnchanged();
  });

  it('--skip-final-check なしでは、変異体なしの全テストを 2 回実行し、最後の確認を省いたとは出さずに 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /\nMutant killed\. Confirm by reading [^\n]*\n$/);
    // 変異体を当てた実行が 1 回と、変異体なしの実行が 2 回
    assert.equal(fx.newTestRuns(), 3);
    await fx.assertTreeUnchanged();
  });

  it('落ちたテストの一覧がパイプに一度で書ききれないほど長くても、kill を確かめた結論を標準出力の最後の行に出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    const name = 'x'.repeat(512 * 1024);
    fx.write('scripts/calc_new.test.mjs', testFile(name, 'sub(5, 2)', 3));
    // 最後の確認を省くと、一覧を出した直後に終わる
    const res = await checkSkippingFinalCheck(
      fx,
      await fx.mutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stderr);
    assert.match(
      res.stdout.slice(-200),
      /\nMutants killed, but the final check was skipped; [^\n]*\n$/,
    );
    assert.ok(res.stdout.includes(`  - ${name} (`));
    await fx.assertTreeUnchanged();
  });

  it('テストを実行した回の ok: の行にだけ、かかった秒数を添える', async (t) => {
    const fx = await createFixture(t);
    // 関係する既存テストファイルがないので、既存テストは実行されない
    rmSync(path.join(fx.repo, 'scripts/calc.test.mjs'));
    assert.match(
      await fx.killedOutput(7),
      /^ok: 0 existing tests in 0 of 0 files pass with the mutant applied\nok: the new test file fails with the mutant applied \(7 s\)\n/,
    );
  });

  // 変異体 1 つで、既存テストと新しいテストの 1 回ずつと最後の確認の 2 回。最初の回が済むと残りは 3 回
  it('残りの見込みが 120 秒なら、最初の ok: の行の前に、残りが約 2 分でバックグラウンドで実行するよう出し、続けて実行が終わるまで作業ツリーを書き換えないよう出す', async (t) => {
    const fx = await createFixture(t);
    assert.match(
      await fx.killedOutput(40),
      /^note: about 2 min remaining; run in the background\nnote: do not edit the working tree until this run ends; the final check compares it with the tree at the start\nok: 1 existing tests /,
    );
  });

  // 最後の確認を省くと、最初の回が済んだ残りは 1 回。120 秒かかるものとして、残りの見込みの行を出させる
  it('--skip-final-check では、残りの見込みの行を出しても、作業ツリーを書き換えないようには出さない', async (t) => {
    const fx = await createFixture(t);
    fx.setRunSeconds(120);
    const res = await checkSkippingFinalCheck(
      fx,
      await fx.mutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^note: about 2 min remaining; run in the background\nok: 1 existing tests /,
    );
  });

  it('実行のあいだに作業ツリーが変わって最後の確認が失敗したら、理由と git status の出力に続けて、実行中の書き換えが原因であることとやり直し方を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 新しいテストが、実行のたびにもとの作業ツリーの notes.txt を書き換える
    fx.write(
      'scripts/calc_new.test.mjs',
      newTestWriting('true', path.join(fx.repo, 'notes.txt'), '変更\n'),
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(
      res.stderr,
      editedDuringRun(
        'the mutants were judged against the tree at the start, so ',
      ),
    );
  });

  it('作業ツリーの写しを作らない web/ のテストでは、実行のあいだに作業ツリーが変わって最後の確認が失敗しても、変異体を実行の始めの内容で判定したとは出さない', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.write(
      NEW_UNIT_TEST,
      writingWhen(
        webTestFile('sub は引く', 'sub(5, 2)', 3, './calc.mjs'),
        'true',
        path.join(fx.repo, 'notes.txt'),
        '変更\n',
      ),
    );
    const res = await fx.checkWith(
      NEW_UNIT_TEST,
      await fx.webMutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(res.stderr, editedDuringRun(''));
  });

  it('残りの見込みが 120 秒未満なら、残りの見込みの行を出さない', async (t) => {
    const fx = await createFixture(t);
    assert.doesNotMatch(await fx.killedOutput(39), /^note: about /m);
  });

  it('関係する既存テストファイルがない変異体の既存テストは、残りの見込みに数えない', async (t) => {
    const fx = await createFixture(t);
    rmSync(path.join(fx.repo, 'scripts/calc.test.mjs'));
    // 最初の回（新しいテスト）が済むと、残りは最後の確認の 2 回（118 秒）。既存テストも数えると 3 回（177 秒）
    assert.doesNotMatch(await fx.killedOutput(59), /^note: about /m);
  });

  it('既存テストが捕まえる変異体と、変異体を戻しても落ちる新しいテストで落ちる変異体を渡すと、変異体なしのテストは実行せず、捕まえられた変異体の理由だけを出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(5, 2)', 4),
    );
    const first = await fx.mutant('a + b', 'a - b', 'first.diff');
    const res = await fx.check(
      first,
      await fx.mutant('a - b', 'a + b', 'second.diff'),
    );
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.ok(
      res.stderr.includes(`Error: ${first}: existing tests already catch `),
      res.stderr,
    );
    assert.doesNotMatch(res.stderr, /tests fail without the mutant/);
    assert.match(
      res.stdout,
      /^ok: the working tree is the same as before the check$/m,
    );
    await fx.assertTreeUnchanged();
  });

  it('--mutants の変異体は、定義を作った後に対象の前後の行が変わっていても kill を確かめて 0 で終わり、作ったパッチを残さない', async (t) => {
    const fx = await createFixture(t);
    const json = mutantsFile(fx, [definition('a - b', 'a + b')]);
    fx.write('scripts/calc.mjs', `// 定義を作った後に足した行\n${CALC}`);
    const tmp = path.join(fx.base, 'tmp');
    mkdirSync(tmp);
    fx.addScriptEnv({ TMPDIR: tmp });
    const res = await checkMutantsFile(fx, json);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    assert.deepEqual(readdirSync(tmp), []);
    await fx.assertTreeUnchanged();
  });

  it('--mutants の "new": "" の変異体は、old を消す変異体として kill を確かめて 0 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    const res = await checkMutantsFile(
      fx,
      mutantsFile(fx, [definition(' - b', '')]),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    await fx.assertTreeUnchanged();
  });

  it('--patch と --mutants を併せて渡すと、--patch の変異体、--mutants の変異体の順に確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    const patch = await fx.mutant('a - b', 'a + b');
    const json = mutantsFile(fx, [definition('a - b', 'b - a')]);
    const res = await checkMutantsFile(fx, json, patch);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const killedLines = res.stdout
      .split('\n')
      .filter((line) => / killed \(\d+ s\)$/.test(line))
      .map((line) => line.replace(/ \(\d+ s\)$/, ''));
    assert.deepEqual(killedLines, [
      `ok: ${patch} killed`,
      'ok: #1/1 scripts/calc.mjs killed',
    ]);
    assert.match(res.stdout, /\nAll 2 mutants killed\. /);
    await fx.assertTreeUnchanged();
  });

  // 使い方の表示は何も読み書きしないので、一時リポジトリを作らずに実行する
  function usageOf(option) {
    const res = spawnSync(process.execPath, [SCRIPT, option], {
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stdout + res.stderr);
    return res.stdout;
  }

  // --help の最後の行（--help-full への案内）
  const lastLine = (stdout) => stdout.trimEnd().split('\n').at(-1);

  for (const option of ['--help', '-h']) {
    it(`${option} の使い方は、読むたびにコンテキストを圧迫しないよう 4,000 文字（コードポイント数）以下に収める`, () => {
      const length = [...usageOf(option)].length;
      assert.ok(length <= 4000, `${length} 文字`);
    });
  }

  it('--help は、Usage、変異体の定義の書式、落ちたテストの行の形、--help-full を含むオプションの一覧を出し、最後の行で --help-full を案内する', () => {
    const stdout = usageOf('--help');
    assert.match(stdout, /^Usage: node scripts\/check_mutant\.mjs /);
    assert.match(
      stdout,
      /^ +file は[^\n]*old と new は[^\n]*new だけは空文字列/m,
    );
    assert.match(stdout, /` {2}- <テスト名> \(<行>:<列>\): /);
    assert.match(stdout, /\nOptions:\n {2}--patch <mutant\.diff> /);
    assert.match(stdout, /^ {2}--help-full +\S/m);
    assert.match(lastLine(stdout), /^詳しい規則は `[^`]* --help-full`/);
  });

  it('--help-full は、--help に出さない詳しい規則（最初の検査、--only、既存テストの通過結果の再利用、作業ツリーの写し）を出す', () => {
    const short = usageOf('--help');
    const full = usageOf('--help-full');
    for (const rule of [
      /^最初に、テストもビルドも実行しないうちに、/m,
      /^--only <pattern> を渡すと、/m,
      /^変異体を当てて既存テストを実行し、すべて通ったら、その結果を保存する。/m,
      /^<file> が web\/ の外にあれば、/m,
    ]) {
      assert.match(full, rule);
      assert.doesNotMatch(short, rule);
    }
  });

  it('引数の誤りでは、エラーに続けて使い方の要点だけを出し、詳しい規則は出さずに最後の行で --help-full を案内する', () => {
    const res = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
    assertFailed(res, /^Error: [^\n]*\n\nUsage: /);
    assert.doesNotMatch(
      res.stderr,
      /^最初に、テストもビルドも実行しないうちに、/m,
    );
    assert.match(lastLine(res.stderr), /^詳しい規則は `[^`]* --help-full`/);
  });

  it('--help-full は、--help の最後の案内を除くすべての行を含む', () => {
    const fullLines = new Set(usageOf('--help-full').split('\n'));
    const shortLines = usageOf('--help').trimEnd().split('\n').slice(0, -1);
    assert.deepEqual(
      shortLines.filter((line) => !fullLines.has(line)),
      [],
    );
  });
});
