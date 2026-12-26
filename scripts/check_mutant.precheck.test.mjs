import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  assertFailed,
  CALC,
  checkMutantsFile,
  checkSkippingFinalCheck,
  createFixture,
  definition,
  mutantsFile,
  NEW_E2E_TEST,
  NEW_UNIT_TEST,
  WEB_TSC_STEP,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  it('当たらないパッチでは 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const patch = await fx.mutant('a - b', 'a + b');
    fx.write('scripts/calc.mjs', CALC.replace('a - b', 'b - a'));
    assertFailed(await fx.check(patch), /^Error: the mutant does not apply/);
    await fx.assertTreeUnchanged();
  });

  it('mise.toml の lint:* のタスクに node --test の手順がなければ 1 で終わり、変異体を当てない', async (t) => {
    const fx = await createFixture(t);
    fx.setLintRun(['biome ci --error-on-warnings', { task: 'leaks-git' }]);
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: mise\.toml's lint:\* tasks have no `node --test` step/,
    );
    await fx.assertTreeUnchanged();
  });

  for (const [kind, args] of [
    [
      '引用符なしの --test-reporter 以外のオプション',
      `--test-name-pattern=add 'scripts/**/*.test.mjs'`,
    ],
    [
      'パターンの後ろの --test-reporter',
      `'scripts/**/*.test.mjs' --test-reporter=dot`,
    ],
    [
      '二重引用符のパターン',
      `'scripts/**/*.test.mjs' ".claude/skills/**/*.test.mjs"`,
    ],
    [
      '単一引用符で囲んだオプション',
      `'--test-name-pattern=add' 'scripts/**/*.test.mjs'`,
    ],
  ]) {
    it(`mise.toml の lint:* のタスクの node --test に${kind}があれば 1 で終わり、変異体を当てない`, async (t) => {
      const fx = await createFixture(t);
      fx.setLintRun([`node --test ${args}`]);
      assertFailed(
        await fx.check(await fx.mutant('a - b', 'a + b')),
        /^Error: cannot read the test patterns from mise\.toml's lint:\* step/,
      );
      await fx.assertTreeUnchanged();
    });
  }

  /** file の末尾に、偽の biome が誤りとして扱う行を足す */
  function addLintError(fx, file) {
    fx.write(
      file,
      `${readFileSync(path.join(fx.repo, file), 'utf8')}debugger;\n`,
    );
  }

  // 止まることを確かめるテストが lint:* のタスクに置く Biome の手順（本物の mise.toml の手順の写しを持たない）
  const BIOME_STEP = 'biome ci --fake-option';

  /** lint:* のタスクを、BIOME_STEP と scripts/ のテストの手順にする */
  function setBiomeLintRun(fx) {
    fx.setLintRun([BIOME_STEP, "node --test 'scripts/**/*.test.mjs'"]);
  }

  /** res が、検査の出力 output に続けて理由 reason を最後の行に出し、新しいテストを 1 回も実行せずに 1 で終わっている */
  async function assertStoppedBeforeTests(fx, res, reason, output) {
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.equal(
      res.stderr,
      `${output}\nError: ${reason}; no mutant was applied and no test was run\n`,
    );
    // 変異体を当てていれば、新しいテストが実行されている
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  }

  /** res が、files が Biome の手順に通らないことを、端末の制御文字を除いた偽の biome の出力（found）とともに出して止まっている */
  async function assertLintFailed(fx, res, files, found) {
    await assertStoppedBeforeTests(
      fx,
      res,
      `${files} do not pass \`${BIOME_STEP}\``,
      `fake biome --fake-option: debugger in ${found}`,
    );
  }

  it('変異体の対象ファイルが mise.toml の lint:* のタスクの Biome の手順に通らないと、Biome の出力を端末の制御文字を除いて出し、新しいテストを 1 回も実行せずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    setBiomeLintRun(fx);
    fx.countNewTestRuns();
    const patch = await fx.mutant('a - b', 'a + b');
    addLintError(fx, 'scripts/calc.mjs');
    await assertLintFailed(
      fx,
      await fx.check(patch),
      'scripts/calc.mjs, scripts/calc_new.test.mjs',
      'scripts/calc.mjs',
    );
  });

  it('--test のファイルが mise.toml の lint:* のタスクの Biome の手順に通らないと、Biome の出力を出し、新しいテストを 1 回も実行せずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    setBiomeLintRun(fx);
    fx.countNewTestRuns();
    addLintError(fx, 'scripts/calc_new.test.mjs');
    await assertLintFailed(
      fx,
      await fx.check(await fx.mutant('a - b', 'a + b')),
      'scripts/calc.mjs, scripts/calc_new.test.mjs',
      'scripts/calc_new.test.mjs',
    );
  });

  it('--skip-final-check でも、--mutants の変異体の対象ファイルが Biome の手順に通らないと、新しいテストを 1 回も実行せずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    setBiomeLintRun(fx);
    fx.countNewTestRuns();
    addLintError(fx, 'scripts/calc.mjs');
    const res = await fx.runScript(
      '--mutants',
      mutantsFile(fx, [definition('a - b', 'a + b')]),
      '--test',
      'scripts/calc_new.test.mjs',
      '--skip-final-check',
    );
    await assertLintFailed(
      fx,
      res,
      'scripts/calc.mjs, scripts/calc_new.test.mjs',
      'scripts/calc.mjs',
    );
  });

  it('Biome の出力がパイプに一度で書ききれないほど長くても、理由を最後の行に出す', async (t) => {
    const fx = await createFixture(t);
    setBiomeLintRun(fx);
    fx.countNewTestRuns();
    const output = 'x'.repeat(512 * 1024);
    writeFileSync(
      path.join(fx.bin(), 'biome'),
      `#!/bin/sh\nhead -c ${output.length} /dev/zero | tr '\\0' x\nexit 1\n`,
      { mode: 0o755 },
    );
    await assertStoppedBeforeTests(
      fx,
      await fx.check(await fx.mutant('a - b', 'a + b')),
      `scripts/calc.mjs, scripts/calc_new.test.mjs do not pass \`${BIOME_STEP}\``,
      output,
    );
  });

  it('変異体の対象でも --test でもないファイルが Biome の検査に通らなくても、変異体の kill を確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write('scripts/other.mjs', 'debugger;\n');
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  /** 変異体の対象でも --test でもない 2 つのファイルに、偽の jscpd が見つける重複を作る */
  function addDuplicate(fx) {
    fx.write('scripts/dup_a.mjs', '// duplicated\n');
    fx.write('scripts/dup_b.mjs', '// duplicated\n');
  }

  for (const [suffix, checkPatch] of [
    ['', (fx, patch) => fx.check(patch)],
    ['（--skip-final-check でも同じ）', checkSkippingFinalCheck],
    ['（--precheck-only でも同じ）', checkOnlyPrecheck],
  ]) {
    it(`作業ツリーに mise.toml の lint:* のタスクの jscpd の手順に通らない重複があると、jscpd の出力を出し、新しいテストを 1 回も実行せずに 1 で終わる${suffix}`, async (t) => {
      const fx = await createFixture(t);
      const step = 'pnpm --dir web exec jscpd --fake-option';
      fx.setLintRun([BIOME_STEP, step, "node --test 'scripts/**/*.test.mjs'"]);
      fx.countNewTestRuns();
      addDuplicate(fx);
      await assertStoppedBeforeTests(
        fx,
        await checkPatch(fx, await fx.mutant('a - b', 'a + b')),
        `the working tree does not pass \`${step}\``,
        'fake jscpd --fake-option: clone found in scripts/dup_a.mjs scripts/dup_b.mjs',
      );
    });
  }

  it('mise.toml の lint:* のタスクに jscpd の手順がなければ、作業ツリーに重複があっても、変異体の kill を確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    setBiomeLintRun(fx);
    addDuplicate(fx);
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  it('mise.toml の lint:* のタスクの Biome と jscpd 以外の手順が失敗しても、変異体の kill を確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.setLintRun([
      'false',
      'biome ci --error-on-warnings',
      "node --test 'scripts/**/*.test.mjs'",
    ]);
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  /** 新しいテストファイルで、patches の事前検査だけを行う */
  async function checkOnlyPrecheck(fx, ...patches) {
    return await fx.runScript(
      ...patches.flatMap((patch) => ['--patch', patch]),
      '--test',
      'scripts/calc_new.test.mjs',
      '--precheck-only',
    );
  }

  // lint:* のタスクに置く、E2E の型検査の手順（本物の mise.toml の手順の写しを持たない）
  const TSC_E2E_STEP =
    'pnpm --dir web exec tsc --fake-option -p tsconfig.e2e.json';
  // 偽の tsc が、web/src と web/e2e の型エラーを見つけたときの出力
  const SRC_TYPE_ERROR =
    'fake tsc -b --fake-option: type error in src/broken.ts';
  const E2E_TYPE_ERROR =
    'fake tsc --fake-option -p tsconfig.e2e.json: type error in e2e/helpers.ts';

  /** web/ を置き、lint:* のタスクを、BIOME_STEP・TSC_E2E_STEP・scripts/ のテストの手順にする */
  async function setUpWebWithTsc(fx) {
    await fx.setUpWeb();
    fx.setLintRun([
      BIOME_STEP,
      TSC_E2E_STEP,
      "node --test 'scripts/**/*.test.mjs'",
    ]);
  }

  /** 変異体の対象でも --test でもない file に、偽の tsc が型エラーとして扱う行を置く */
  function addTypeError(fx, file) {
    fx.write(file, '// type error\nexport {};\n');
  }

  /** CALC の中身の file をコミットし、その sub を足し算にする変異体のパッチを返す */
  async function committedMutant(fx, file) {
    fx.write(file, CALC);
    await fx.git('add', file);
    await fx.git('commit', '--quiet', '-m', 'target', '--', file);
    return await fx.mutant('a - b', 'a + b', 'mutant.diff', file);
  }

  /** res が、web/ が型検査の step に通らないことを、偽の tsc の出力 output とともに出し、テストもビルドも実行せずに止まっている */
  async function assertTypeCheckFailed(fx, res, step, output) {
    await assertStoppedBeforeTests(
      fx,
      res,
      `web/ does not pass \`${step}\``,
      output,
    );
    // 偽の pnpm は、テストとビルドの実行だけを残す
    assert.throws(() => fx.pnpmCalls(), { code: 'ENOENT' });
  }

  for (const [suffix, options] of [
    ['', []],
    ['（--precheck-only でも同じ）', ['--precheck-only']],
  ]) {
    it(`--test が web/src の .ts で、web/src に型エラーがあると、web/package.json の scripts の build の tsc の手順の出力を出し、テストもビルドも実行せずに 1 で終わる${suffix}`, async (t) => {
      const fx = await createFixture(t);
      await setUpWebWithTsc(fx);
      addTypeError(fx, 'web/src/broken.ts');
      const res = await fx.runScript(
        '--patch',
        await fx.webMutant('a - b', 'a + b'),
        '--test',
        fx.writeNewWebTest(NEW_UNIT_TEST),
        ...options,
      );
      await assertTypeCheckFailed(fx, res, WEB_TSC_STEP, SRC_TYPE_ERROR);
    });
  }

  it('変異体の対象が web/src の .ts で、web/src に型エラーがあると、--test が web/ の外でも、tsc の出力を出し、新しいテストを 1 回も実行せずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await setUpWebWithTsc(fx);
    fx.countNewTestRuns();
    addTypeError(fx, 'web/src/broken.ts');
    const patch = await committedMutant(fx, 'web/src/types.ts');
    await assertTypeCheckFailed(
      fx,
      await fx.check(patch),
      WEB_TSC_STEP,
      SRC_TYPE_ERROR,
    );
  });

  it('--test が web/e2e の .ts で、web/e2e に型エラーがあると、mise.toml の lint:* のタスクの tsc の手順の出力を出し、テストもビルドも実行せずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await setUpWebWithTsc(fx);
    addTypeError(fx, 'web/e2e/helpers.ts');
    const res = await fx.checkWith(
      fx.writeNewWebTest(NEW_E2E_TEST),
      await fx.webMutant('a - b', 'a + b'),
    );
    await assertTypeCheckFailed(fx, res, TSC_E2E_STEP, E2E_TYPE_ERROR);
  });

  it('変異体の対象が web/ 直下の Playwright の設定で、web/e2e に型エラーがあると、lint:* のタスクの tsc の手順の出力を出し、新しいテストを 1 回も実行せずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await setUpWebWithTsc(fx);
    fx.countNewTestRuns();
    addTypeError(fx, 'web/e2e/helpers.ts');
    const patch = await committedMutant(fx, 'web/playwright.render.config.ts');
    await assertTypeCheckFailed(
      fx,
      await fx.check(patch),
      TSC_E2E_STEP,
      E2E_TYPE_ERROR,
    );
  });

  /** res が、事前検査に通ったことを最後の行に出して 0 で終わっている */
  function assertPrecheckPassed(res) {
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /(?:^|\n)Precheck passed; [^\n]*\n$/);
  }

  it('変異体の対象にも --test にも web/src の .ts がなければ、--test が web/e2e の .ts でも、web/src の型エラーでは止めずに事前検査に通る', async (t) => {
    const fx = await createFixture(t);
    await setUpWebWithTsc(fx);
    addTypeError(fx, 'web/src/broken.ts');
    const res = await fx.runScript(
      '--patch',
      await fx.webMutant('a - b', 'a + b'),
      '--test',
      fx.writeNewWebTest(NEW_E2E_TEST),
      '--precheck-only',
    );
    assertPrecheckPassed(res);
  });

  it('変異体の対象が web/src の .ts で --test が web/e2e の .ts なら、E2E の型検査に通っても、web/src の型エラーで 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await setUpWebWithTsc(fx);
    addTypeError(fx, 'web/src/broken.ts');
    const res = await fx.runScript(
      '--patch',
      await committedMutant(fx, 'web/src/types.ts'),
      '--test',
      fx.writeNewWebTest(NEW_E2E_TEST),
      '--precheck-only',
    );
    await assertTypeCheckFailed(fx, res, WEB_TSC_STEP, SRC_TYPE_ERROR);
  });

  it('変異体の対象にも --test にも web/ の .ts・.tsx がなければ、対象が web/ の .mjs でも、web/src と web/e2e の型エラーでは止めずに事前検査に通る', async (t) => {
    const fx = await createFixture(t);
    await setUpWebWithTsc(fx);
    addTypeError(fx, 'web/src/broken.ts');
    addTypeError(fx, 'web/e2e/helpers.ts');
    assertPrecheckPassed(
      await checkOnlyPrecheck(fx, await fx.webMutant('a - b', 'a + b')),
    );
  });

  it('--precheck-only では、事前検査に通ると、変異体を当てずテストも実行せず、既存テストの通過結果も保存せずに、事前検査に通ったことを最後の行に出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const res = await checkOnlyPrecheck(fx, await fx.mutant('a - b', 'a + b'));
    assertPrecheckPassed(res);
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    assert.equal(existsSync(path.join(fx.repo, 'tmp/check_mutant')), false);
    await fx.assertTreeUnchanged();
  });

  /** ブランチの分岐点（origin/HEAD との merge-base）を、いまの HEAD にする */
  async function setForkPoint(fx) {
    await fx.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    await fx.git(
      'symbolic-ref',
      'refs/remotes/origin/HEAD',
      'refs/remotes/origin/main',
    );
  }

  /** 新しいテストファイルを、いまの中身でコミットする */
  async function commitNewTest(fx) {
    const file = 'scripts/calc_new.test.mjs';
    await fx.git('add', file);
    await fx.git('commit', '--quiet', '-m', 'test', '--', file);
  }

  /** 分岐点の後でコミットした新しいテストファイルを、作業ツリーで書き足す */
  async function changeTestCommittedOnBranch(fx) {
    await setForkPoint(fx);
    await commitNewTest(fx);
    fx.countNewTestRuns();
  }

  it('ブランチでコミットした --test のファイルを作業ツリーで変えて --base を渡さないと、--base のつけ方を出し、変異体を当てずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await changeTestCommittedOnBranch(fx);
    const res = await checkOnlyPrecheck(fx, await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(
      res.stderr,
      /^Error: scripts\/calc_new\.test\.mjs has uncommitted changes, [^\n]*; run again with --base \$\(git merge-base HEAD origin\/HEAD\) [^\n]*; no mutant was applied and no test was run\n$/,
    );
    assert.equal(res.stdout, '');
    await fx.assertTreeUnchanged();
  });

  // --base のつけ忘れとして止めない状態。準備は、--precheck-only に足して渡す引数を返す
  for (const [state, setUp] of [
    [
      '--base を渡していれば（コミット済みのテストを既存テストのままにする --base HEAD）',
      async (fx) => {
        await changeTestCommittedOnBranch(fx);
        return ['--base', 'HEAD'];
      },
    ],
    [
      '--only を渡していれば',
      async (fx) => {
        await changeTestCommittedOnBranch(fx);
        return ['--only', 'sub'];
      },
    ],
    [
      '--test のファイルが HEAD になければ',
      async (fx) => {
        await setForkPoint(fx);
        return [];
      },
    ],
    [
      '作業ツリーの版が HEAD の版と同じなら',
      async (fx) => {
        await setForkPoint(fx);
        await commitNewTest(fx);
        return [];
      },
    ],
    [
      'HEAD の版が分岐点の版と同じなら',
      async (fx) => {
        await commitNewTest(fx);
        await setForkPoint(fx);
        fx.countNewTestRuns();
        return [];
      },
    ],
    [
      // 分岐点の代わりにインデックスの版と比べても止めないことまで見るよう、書き足しをステージする
      'origin/HEAD がなく分岐点を解決できなければ（書き足しをステージしていても）',
      async (fx) => {
        await commitNewTest(fx);
        fx.countNewTestRuns();
        await fx.git('add', 'scripts/calc_new.test.mjs');
        return [];
      },
    ],
  ]) {
    it(`コミット済みの --test のファイルを書き足した形でも、${state}、--base のつけ忘れとして止めずに事前検査に通る`, async (t) => {
      const fx = await createFixture(t);
      const options = await setUp(fx);
      const res = await fx.runScript(
        '--patch',
        await fx.mutant('a - b', 'a + b'),
        '--test',
        'scripts/calc_new.test.mjs',
        '--precheck-only',
        ...options,
      );
      assertPrecheckPassed(res);
    });
  }

  it('--mutants に誤りのある要素が 2 つあると、正しい要素があっても、2 つの理由を両方出し、新しいテストを 1 回も実行せずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const json = mutantsFile(fx, [
      { file: 'scripts/calc.mjs', old: 'a % b', new: 'a + b' },
      definition('a - b', 'a + b'),
      { file: 'scripts/calc.mjs', old: 'a - b' },
    ]);
    const res = await checkMutantsFile(fx, json);
    assert.equal(res.status, 1, res.stdout + res.stderr);
    for (const failure of [
      "#1/3 scripts/calc.mjs: '--old' does not occur in scripts/calc.mjs\n",
      '#3/3: the mutant is not an object with non-empty strings ',
    ]) {
      assert.ok(res.stderr.includes(`Error: ${failure}`), res.stderr);
    }
    // 変異体を当てていれば、新しいテストが実行されている
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });

  for (const [kind, definitions] of [
    [
      'new が文字列でない',
      [null, 0, false, [], {}].map((value) => definition('a - b', value)),
    ],
    ['old が空文字列の', [definition('', 'a + b')]],
    ['file が空文字列の', [{ ...definition('a - b', 'a + b'), file: '' }]],
  ]) {
    it(`--mutants に${kind}要素があると、要素ごとに定義の形の誤りを出し、新しいテストを 1 回も実行せずに 1 で終わる`, async (t) => {
      const fx = await createFixture(t);
      fx.countNewTestRuns();
      // 誤りの表示に変異体の番号がつくよう、正しい要素を足して 2 つ以上にする
      const json = mutantsFile(fx, [
        ...definitions,
        definition('a - b', 'a + b'),
      ]);
      const res = await checkMutantsFile(fx, json);
      assert.equal(res.status, 1, res.stdout + res.stderr);
      for (const i of definitions.keys()) {
        assert.ok(
          res.stderr.includes(
            `Error: #${i + 1}/${definitions.length + 1}: the mutant is not an object with non-empty strings `,
          ),
          res.stderr,
        );
      }
      assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
      await fx.assertTreeUnchanged();
    });
  }

  it('当たらない --patch があると、正しい --mutants の変異体があっても、理由を出し、新しいテストを 1 回も実行せずに 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const patch = await fx.mutant('a * b', 'a / b');
    fx.write('scripts/calc.mjs', CALC.replace('a * b', 'b * a'));
    const res = await checkMutantsFile(
      fx,
      mutantsFile(fx, [definition('a - b', 'a + b')]),
      patch,
    );
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.ok(
      res.stderr.includes(`Error: ${patch}: the mutant does not apply\n`),
      res.stderr,
    );
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });

  it('誤りのある変異体の理由がパイプに一度で書ききれないほど長くても、確かめられない変異体の数を標準エラーの最後の行に出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const missing = 'x'.repeat(512 * 1024);
    const res = await checkMutantsFile(
      fx,
      mutantsFile(fx, [{ file: missing, old: 'a - b', new: 'a + b' }]),
    );
    assert.equal(res.status, 1, res.stdout);
    assert.equal(
      res.stderr,
      `Error: File not found: ${missing}\nError: 1 of 1 mutants cannot be checked; no mutant was applied and no test was run\n`,
    );
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    await fx.assertTreeUnchanged();
  });

  for (const [kind, content, pattern] of [
    ['JSON として読めない', '[{', /^Error: cannot read the mutants from /],
    ['配列でない', '{}', /^Error: .* is not a JSON array of one or more /],
    [
      '要素のない配列の',
      '[]',
      /^Error: .* is not a JSON array of one or more /,
    ],
  ]) {
    it(`--mutants のファイルが${kind}ものなら、--patch の変異体も当てずに 1 で終わる`, async (t) => {
      const fx = await createFixture(t);
      fx.countNewTestRuns();
      const res = await checkMutantsFile(
        fx,
        mutantsFile(fx, content),
        await fx.mutant('a - b', 'a + b'),
      );
      assertFailed(res, pattern);
      // 変異体を当てていれば、新しいテストが実行されている
      assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
      await fx.assertTreeUnchanged();
    });
  }

  for (const [option, run] of [
    [
      '--patch',
      async (fx, missing) =>
        fx.check(await fx.mutant('a - b', 'a + b'), missing),
    ],
    ['--mutants', checkMutantsFile],
    [
      '--test',
      async (fx, missing) =>
        fx.checkWith(missing, await fx.mutant('a - b', 'a + b')),
    ],
  ]) {
    it(`${option} のファイルが存在しないと、使い方を出さずに理由と --help の案内の 2 行だけを出して 1 で終わる`, async (t) => {
      const fx = await createFixture(t);
      const missing = path.join(fx.base, 'missing_file');
      const res = await run(fx, missing);
      assert.equal(res.status, 1, res.stdout + res.stderr);
      assert.equal(
        res.stderr,
        `Error: File not found: ${missing}\n詳しくは node scripts/check_mutant.mjs --help\n`,
      );
      assert.equal(res.stdout, '');
      await fx.assertTreeUnchanged();
    });
  }

  it('--patch も --mutants もないと、どちらかが要ることと使い方を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.runScript('--test', 'scripts/calc_new.test.mjs');
    assertFailed(
      res,
      /^Error: One of '--patch' and '--mutants' is required\n\nUsage: /,
    );
    await fx.assertTreeUnchanged();
  });

  it('--test が欠けているとエラーと使い方を出して 1 で終わり、変異体を当てない', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.runScript(
      '--patch',
      await fx.mutant('a - b', 'a + b'),
    );
    assertFailed(res, /^Error: .*--test.*\n\nUsage: /);
    await fx.assertTreeUnchanged();
  });
});
