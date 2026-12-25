import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addTestToExistingFile,
  assertFailed,
  CALC,
  createFixture,
  E2E_LIST,
  testFile,
  webTestFile,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  /** HEAD にある web/ の file のテストに、sub を確かめる新しいテストを足す */
  function addTestToExistingWebFile(fx, file) {
    const content = readFileSync(path.join(fx.repo, file), 'utf8');
    assert.ok(content.endsWith('};\n'));
    fx.write(
      file,
      `${content.slice(0, -'};\n'.length)}  'sub は引く': () => calc.sub(5, 2) === 3,
};
`,
    );
    return file;
  }

  it('既存のテストファイルに足したテストでは、HEAD の版のテストが捕まえる変異体を、既存テストが捕まえたとして 1 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    assertFailed(
      await fx.checkWith(
        addTestToExistingFile(fx),
        await fx.mutant('a + b', 'a - b'),
      ),
      /^Error: existing tests already catch the mutant.*\n {2}- add は足す \(\d+:\d+\): /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('既存のテストファイルに足したテストでは、HEAD の版のテストを既存テストに数え、足したテストだけが落ちる変異体で 0 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.checkWith(
      addTestToExistingFile(fx),
      await fx.mutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 1 tests in the HEAD version of scripts\/calc\.test\.mjs run as existing tests \(\d+ s\)\nok: 1 existing tests in 1 of 1 files pass with the mutant applied \(\d+ s\)\n/,
    );
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    await fx.assertTreeUnchanged();
  });

  it('HEAD の版のテストが変異体なしでも落ちるなら、そのテストを一覧に出して変異体の判定に使わず、0 で終わる', async (t) => {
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
    const res = await fx.checkWith(
      addTestToExistingFile(fx),
      await fx.mutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^note: 1 of them fail without the mutant.*\n {2}- mul は掛ける \(\d+:\d+\): .*\nok: 0 existing tests in 1 of 1 files pass with the mutant applied \(\d+ s\)\n/m,
    );
    await fx.assertTreeUnchanged();
  });

  /** file のいまの内容をコミットしてから、テストを変えない書き換えを作業ツリーで加える */
  async function commitThenChange(fx, file) {
    await fx.git('add', '--', file);
    await fx.git('commit', '--quiet', '-m', 'テスト', '--', file);
    fx.write(
      file,
      `${readFileSync(path.join(fx.repo, file), 'utf8')}// 直した\n`,
    );
  }

  it('テストをコミットした後に同じファイルを変えると、そのテストが kill する変異体は、--base なしでは既存テストが捕まえたとして 1 で終わり、--base <テストを足す前のコミット> では kill されて最後の確認まで通る', async (t) => {
    const fx = await createFixture(t);
    const base = (await fx.git('rev-parse', 'HEAD')).trim();
    const test = addTestToExistingFile(fx);
    await commitThenChange(fx, test);
    const patch = await fx.mutant('a - b', 'a + b');
    assertFailed(
      await fx.checkWith(test, patch),
      /^Error: existing tests already catch the mutant.*\n {2}- sub は引く \(\d+:\d+\): /m,
    );
    const res = await fx.runScript(
      '--patch',
      patch,
      '--test',
      test,
      '--base',
      base,
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.ok(
      res.stdout.startsWith(
        `ok: 1 tests in the ${base} version of scripts/calc.test.mjs run as existing tests `,
      ),
      res.stdout,
    );
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    assert.match(res.stdout, /^Mutant killed\. /m);
    await fx.assertTreeUnchanged();
  });

  it('--base のコミットに --test のファイルがなければ、HEAD にコミット済みのテストも新しいテストとして扱い、そのテストが kill する変異体で 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    const base = (await fx.git('rev-parse', 'HEAD')).trim();
    const test = 'scripts/calc_new.test.mjs';
    await commitThenChange(fx, test);
    const res = await fx.runScript(
      '--patch',
      await fx.mutant('a - b', 'a + b'),
      '--test',
      test,
      '--base',
      base,
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.doesNotMatch(res.stdout, / run as existing tests/);
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    await fx.assertTreeUnchanged();
  });

  it('--base の値をコミットに解決できなければ（存在しない名前、コミットでないオブジェクト）、新しいテストを 1 回も実行せずに理由を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const patch = await fx.mutant('a - b', 'a + b');
    const tree = (await fx.git('rev-parse', 'HEAD^{tree}')).trim();
    for (const base of ['no-such-commit', tree]) {
      const res = await fx.runScript(
        '--patch',
        patch,
        '--test',
        'scripts/calc_new.test.mjs',
        '--base',
        base,
      );
      assert.equal(res.status, 1, res.stdout + res.stderr);
      assert.equal(
        res.stderr,
        `Error: --base: '${base}' is not a commit; no mutant was applied and no test was run\n`,
      );
      assert.ok(!existsSync(fx.runsLog()));
      await fx.assertTreeUnchanged();
    }
  });

  it('web/ の既存の vitest のテストファイルに足したテストでは、HEAD の版のテストが捕まえる変異体を、既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    assertFailed(
      await fx.checkWith(
        addTestToExistingWebFile(fx, 'web/src/calc.test.ts'),
        await fx.webMutant('a + b', 'a - b'),
      ),
      /^Error: existing tests already catch the mutant.*\n {2}- add は足す \(\d+:\d+\): /m,
    );
    await fx.assertTreeUnchanged();
  });

  /**
   * HEAD の版に変異体なしでも落ちるテスト（作業ツリーで期待値を直したテスト）のある web/ の vitest のテストファイルに、
   * sub を確かめるテストを足し、sub の変異体が kill されることを確かめて、標準出力を返す
   */
  async function killedOutputWithFailingHeadWebTest(fx) {
    await fx.setUpWeb();
    const file = 'web/src/calc.test.ts';
    fx.write(file, webTestFile('mul は掛ける', 'mul(2, 3)', 5, './calc.mjs'));
    await fx.git('commit', '--quiet', '-m', 'mul', '--', file);
    fx.write(file, webTestFile('mul は掛ける', 'mul(2, 3)', 6, './calc.mjs'));
    const res = await fx.checkWith(
      addTestToExistingWebFile(fx, file),
      await fx.webMutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    return res.stdout;
  }

  it('web/ の HEAD の版のテストが変異体なしでも落ちるなら、そのテストを変異体の判定に使わず、0 で終わる', async (t) => {
    const fx = await createFixture(t);
    assert.match(
      await killedOutputWithFailingHeadWebTest(fx),
      /^note: 1 of them fail without the mutant.*\n {2}- mul は掛ける \(\d+:\d+\): /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の HEAD の版のテストが変異体なしでも落ちるなら、変異体ごとに足される HEAD の版も除いた実行を、残りの見込みに数える', async (t) => {
    const fx = await createFixture(t);
    // HEAD の版の実行が済むと、残りは変異体の 3 回（除いた実行が 2 回と全テスト）と最後の確認の 2 回（120 秒）。
    // 足される実行を数えないと 4 回（96 秒）
    fx.setRunSeconds(24);
    assert.match(
      await killedOutputWithFailingHeadWebTest(fx),
      /^note: about 2 min remaining; run in the background\n(?:note: .*\n)?ok: 1 tests in the HEAD version /,
    );
  });

  it('web/ の HEAD の版のテストが変異体なしでも落ちるときも、ほかの既存の vitest のテストが未処理の例外で落ちる変異体を kill と数えない', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    const file = 'web/src/calc.test.ts';
    fx.write(file, webTestFile('mul は掛ける', 'mul(2, 3)', 5, './calc.mjs'));
    // 未処理の例外は、変異体（sub が足す）のときだけ起こる
    fx.write(
      'web/src/other.test.ts',
      `${webTestFile('add は足す', 'add(1, 2)', 3, './calc.mjs')}
export const unhandled = () => calc.sub(5, 2) === 7;
`,
    );
    await fx.git('add', 'web');
    await fx.git('commit', '--quiet', '-m', 'mul', '--', 'web');
    fx.write(file, webTestFile('mul は掛ける', 'mul(2, 3)', 6, './calc.mjs'));
    assertFailed(
      await fx.checkWith(
        addTestToExistingWebFile(fx, file),
        await fx.webMutant('a - b', 'a + b'),
      ),
      /^Error: `pnpm --dir web run test` exited with 1, which does not match /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の HEAD の版の、変異体なしでも落ちるテストが変異体で通るときも、HEAD の版が未処理の例外で落ちる変異体を kill と数えない', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    const file = 'web/src/calc.test.ts';
    // HEAD の版のテストは変異体（sub が足す）のときだけ通り、そのときだけ未処理の例外が起こる
    fx.write(
      file,
      `${webTestFile('sub の古い期待値', 'sub(5, 2)', 7, './calc.mjs')}
export const unhandled = () => calc.sub(5, 2) === 7;
`,
    );
    await fx.git('commit', '--quiet', '-m', 'sub', '--', file);
    fx.write(file, webTestFile('add は足す', 'add(1, 2)', 3, './calc.mjs'));
    assertFailed(
      await fx.checkWith(
        addTestToExistingWebFile(fx, file),
        await fx.webMutant('a - b', 'a + b'),
      ),
      /^Error: `pnpm --dir web run test` exited with 1, which does not match /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の既存の E2E のテストファイルに足したテストでは、変異体を当てる前にビルドして HEAD の版のテストを実行し、既存テストに数えて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    // 前回のビルドの成果物が古い（add が壊れている）。ビルドし直さずに HEAD の版を実行すると、add のテストが変異体なしでも落ちると誤る
    fx.write('web/dist/calc.mjs', CALC.replace('a + b', 'a - b'));
    const res = await fx.checkWith(
      addTestToExistingWebFile(fx, 'web/e2e/calc.spec.ts'),
      await fx.webMutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^ok: 1 tests in the HEAD version of web\/e2e\/calc\.spec\.ts run as existing tests \(\d+ s\)\nok: 1 existing tests pass with the mutant applied \(\d+ s\)\n/,
    );
    const e2e = 'test:e2e --forbid-only PLAYWRIGHT_SKIP_BUILD=1';
    assert.deepEqual(fx.pnpmCalls(), [
      E2E_LIST,
      'build',
      e2e,
      'build',
      e2e,
      'build',
      e2e,
      e2e,
    ]);
    await fx.assertTreeUnchanged();
  });

  // 作業ツリーの版に同じ名前のテストが実行されていない HEAD の版の失敗に添える表示
  const NO_SAME_NAME =
    '[no test of the same name ran in the working tree version of ';

  /** name の名前で、mul を使う古い準備のまま expression が expected になることを確かめるテストの宣言 */
  function itDeclaration(name, expression, expected) {
    return `it('${name}', () => {
  assert.equal(calc.${expression}, ${expected});
});
`;
  }

  /**
   * 共通の準備を作業ツリーで変えた scripts/calc.test.mjs に、mul を確かめるテストを足す。
   * HEAD の版の「add は足す」は mul を使う古い準備のまま動くので、mul の変異体では、作業ツリーの版の同じ名前のテストが通っても落ちる。
   * head は HEAD の版に、workingTree は作業ツリーの版に足す宣言。sameName は作業ツリーの版の「add は足す」を書き換える
   */
  async function addTestAfterChangingSetup(
    fx,
    {
      head = '',
      workingTree = '',
      sameName = (declaration) => declaration,
    } = {},
  ) {
    const file = 'scripts/calc.test.mjs';
    fx.write(
      file,
      `${testFile('add は足す', 'add(calc.mul(1, 1), 2)', 3)}${head}`,
    );
    await fx.git('commit', '--quiet', '-m', 'old setup', '--', file);
    rmSync(path.join(fx.repo, 'scripts/calc_new.test.mjs'));
    fx.write(
      file,
      `${sameName(testFile('add は足す', 'add(1, 2)', 3))}${workingTree}${itDeclaration('mul は掛ける', 'mul(2, 3)', 6)}`,
    );
    return file;
  }

  /** mul が足す変異体。addTestAfterChangingSetup の HEAD の版の「add は足す」と、足した「mul は掛ける」が落ちる */
  const mulMutant = (fx) => fx.mutant('a * b', 'a + b');

  it('HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で通り、足したテストが落ちる変異体では、そのテスト名を note: で出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.checkWith(
      await addTestAfterChangingSetup(fx),
      await mulMutant(fx),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^note: 1 tests in the HEAD version of scripts\/calc\.test\.mjs fail with the mutant applied, but .*\n {2}- add は足す \(\d+:\d+\): .*\nok: 0 existing tests in 1 of 1 files pass with the mutant applied \(\d+ s\)\nok: the new test file fails with the mutant applied \(\d+ s\)\n {2}- mul は掛ける \(\d+:\d+\): /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('テスト名がテストファイルのディレクトリの絶対パスを含んでいても、HEAD の版で落ちたテストを作業ツリーの版の同じ名前のテストと照合し、0 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 作業ツリーの写しの中では、名前に写しのパスが入る
    const pathNamed = (expression) =>
      `it(\`\${import.meta.dirname}/input.json\`, () => {
  assert.equal(calc.${expression}, 3);
});
`;
    const res = await fx.checkWith(
      await addTestAfterChangingSetup(fx, {
        head: pathNamed('add(calc.mul(1, 1), 2)'),
        workingTree: pathNamed('add(1, 2)'),
      }),
      await mulMutant(fx),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^note: 2 tests in the HEAD version of scripts\/calc\.test\.mjs fail with the mutant applied, but .*\n {2}- add は足す \(\d+:\d+\): .*\n {2}- scripts\/input\.json \(\d+:\d+\): /m,
    );
  });

  it('HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版でも落ちる変異体では、実行されていないとは添えずに、既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.checkWith(
      await addTestAfterChangingSetup(fx),
      await fx.mutant('a + b', 'a - b'),
    );
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- add は足す \(\d+:\d+\): /,
    );
    assert.ok(!res.stderr.includes(NO_SAME_NAME), res.stderr);
    // 実行全体の秒数の行（note: total）は、どの実行にも出る
    assert.doesNotMatch(res.stdout, /^note: (?!total )/m);
    await fx.assertTreeUnchanged();
  });

  it('作業ツリーの版の同じ名前のテストが 2 件あり 1 件だけが落ちる変異体では、既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.checkWith(
      await addTestAfterChangingSetup(fx, {
        workingTree: itDeclaration('add は足す', 'add(calc.mul(1, 1), 2)', 3),
      }),
      await mulMutant(fx),
    );
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- add は足す \(\d+:\d+\): /,
    );
    assert.ok(!res.stderr.includes(NO_SAME_NAME), res.stderr);
  });

  for (const [kind, sameName] of [
    ['改名されている', (d) => d.replace('add は足す', 'add は和を返す')],
    ['skip されている', (d) => d.replace("it('", "it.skip('")],
    ['todo になっている', (d) => d.replace("it('", "it.todo('")],
  ]) {
    it(`HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で${kind}変異体では、実行されていないことを添えて、既存テストが捕まえたとして 1 で終わる`, async (t) => {
      const fx = await createFixture(t);
      const res = await fx.checkWith(
        await addTestAfterChangingSetup(fx, { sameName }),
        await mulMutant(fx),
      );
      assertFailed(
        res,
        /^Error: existing tests already catch the mutant.*\n {2}- add は足す \(\d+:\d+\): .* \[no test of the same name ran in the working tree version of scripts\/calc\.test\.mjs\]$/m,
      );
      await fx.assertTreeUnchanged();
    });
  }

  it('HEAD の版で落ちたテストのうち、作業ツリーの版の同じ名前のテストが通ったものは、止める理由の一覧に出さず note: に出す', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.checkWith(
      await addTestAfterChangingSetup(fx, {
        head: itDeclaration('sub は引く', 'sub(calc.mul(5, 1), 2)', 3),
        // 作業ツリーの版では名前を変えた
        workingTree: itDeclaration('sub は差を返す', 'sub(5, 2)', 3),
      }),
      await mulMutant(fx),
    );
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- sub は引く \(\d+:\d+\): .* \[no test of the same name ran /,
    );
    assert.doesNotMatch(res.stderr, /add は足す/);
    assert.match(
      res.stdout,
      /^note: 1 tests in the HEAD version .*\n {2}- add は足す \(\d+:\d+\): /m,
    );
  });

  it('HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で通っても、HEAD の版の describe が落ちる変異体では、既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.checkWith(
      await addTestAfterChangingSetup(fx, {
        head: `import { describe } from 'node:test';
describe('古い準備', () => {
  assert.equal(calc.mul(1, 1), 1);
  it('何も確かめない', () => {});
});
`,
      }),
      await mulMutant(fx),
    );
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- 古い準備 \(\d+:\d+\): /,
    );
    assert.doesNotMatch(res.stderr, /add は足す/);
  });

  it('HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で通っても、ほかのテストファイルの同じ名前のテストが落ちる変異体では、既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.write(
      'scripts/other.test.mjs',
      testFile('add は足す', 'add(calc.mul(1, 1), 2)', 3),
    );
    await fx.git('add', 'scripts/other.test.mjs');
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'other',
      '--',
      'scripts/other.test.mjs',
    );
    const res = await fx.checkWith(
      await addTestAfterChangingSetup(fx),
      await mulMutant(fx),
    );
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- add は足す \(\d+:\d+\): .*\n?$/,
    );
    assert.ok(!res.stderr.includes(NO_SAME_NAME), res.stderr);
    await fx.assertTreeUnchanged();
  });

  /**
   * 共通の準備を作業ツリーで変えた web/ の file のテストに、mul を確かめるテストを足す（addTestAfterChangingSetup の web/ 版）。
   * E2E のテストは dist/ を、vitest のテストは src/ を読む
   */
  async function addWebTestAfterChangingSetup(fx, file) {
    await fx.setUpWeb();
    const calcPath = file.startsWith('web/e2e/')
      ? '../dist/calc.mjs'
      : './calc.mjs';
    fx.write(
      file,
      webTestFile('add は足す', 'add(calc.mul(1, 1), 2)', 3, calcPath),
    );
    await fx.git('commit', '--quiet', '-m', 'old setup', '--', file);
    fx.write(
      file,
      webTestFile('add は足す', 'add(1, 2)', 3, calcPath).replace(
        '};\n',
        "  'mul は掛ける': () => calc.mul(2, 3) === 6,\n};\n",
      ),
    );
    return file;
  }

  it('web/ の vitest の HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で通り、足したテストが落ちる変異体では、HEAD の版も除いた実行を足し、そのテスト名を note: で出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.checkWith(
      await addWebTestAfterChangingSetup(fx, 'web/src/calc.test.ts'),
      await fx.webMutant('a * b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^note: 1 tests in the HEAD version of web\/src\/calc\.test\.ts fail with the mutant applied, but .*\n {2}- add は足す \(\d+:\d+\): .*\nok: 0 existing tests pass with the mutant applied \(\d+ s\)\nok: the new test file fails with the mutant applied \(\d+ s\)\n {2}- mul は掛ける \(\d+:\d+\): /m,
    );
    assert.deepEqual(fx.pnpmCalls(), [
      E2E_LIST,
      // 変異体なしの HEAD の版
      'test',
      // 変異体を当てた実行: 新しいテストを除いた実行、HEAD の版も除いた実行、全テストの実行
      'test --exclude',
      'test --exclude --exclude',
      'test',
      'test',
      'test',
    ]);
    await fx.assertTreeUnchanged();
  });

  it('web/ の vitest の HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で通っても、ほかの既存の vitest のテストが未処理の例外で落ちる変異体を kill と数えない', async (t) => {
    const fx = await createFixture(t);
    const file = await addWebTestAfterChangingSetup(fx, 'web/src/calc.test.ts');
    // 未処理の例外は、変異体（mul が足す）のときだけ起こる
    fx.write(
      'web/src/other.test.ts',
      `${webTestFile('sub は引く', 'sub(5, 2)', 3, './calc.mjs')}
export const unhandled = () => calc.mul(1, 1) === 2;
`,
    );
    await fx.git('add', 'web/src/other.test.ts');
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'other',
      '--',
      'web/src/other.test.ts',
    );
    assertFailed(
      await fx.checkWith(file, await fx.webMutant('a * b', 'a + b')),
      /^Error: `pnpm --dir web run test` exited with 1, which does not match /m,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の vitest の HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で通っても、ほかの既存の vitest のテストが落ちる変異体では、最初の実行でそのテストだけを理由に出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const file = await addWebTestAfterChangingSetup(fx, 'web/src/calc.test.ts');
    fx.write(
      'web/src/other.test.ts',
      webTestFile('mul は積を返す', 'mul(2, 3)', 6, './calc.mjs'),
    );
    await fx.git('add', 'web/src/other.test.ts');
    await fx.git(
      'commit',
      '--quiet',
      '-m',
      'other',
      '--',
      'web/src/other.test.ts',
    );
    const res = await fx.checkWith(file, await fx.webMutant('a * b', 'a + b'));
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- mul は積を返す \(\d+:\d+\): /,
    );
    assert.doesNotMatch(res.stderr, /add は足す/);
    // 変異体を当てた実行は、新しいテストを除いた実行だけ（後の実行で再現するかどうかに任せない）。最後の実行は、変異体を戻した既存テストの実行
    assert.deepEqual(fx.pnpmCalls(), [
      E2E_LIST,
      'test',
      'test --exclude',
      'test --exclude',
    ]);
  });

  it('web/ の vitest の HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で通っても、HEAD の版がファイル単位のエラーでも落ちる変異体では、既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const file = await addWebTestAfterChangingSetup(fx, 'web/src/calc.test.ts');
    const workingTree = readFileSync(path.join(fx.repo, file), 'utf8');
    // ファイル単位のエラー（ファイル直下のフックの失敗など）は、変異体（mul が足す）のときだけ起こる
    fx.write(
      file,
      `${webTestFile('add は足す', 'add(calc.mul(1, 1), 2)', 3, './calc.mjs')}
export const fileError = () => (calc.mul(1, 1) === 2 ? 'afterAll が落ちた' : '');
`,
    );
    await fx.git('commit', '--quiet', '-m', 'hook', '--', file);
    fx.write(file, workingTree);
    const res = await fx.checkWith(file, await fx.webMutant('a * b', 'a + b'));
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- web\/src\/calc\.check-mutant-head-\d+\.test\.ts: afterAll が落ちた$/m,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の vitest の HEAD の版が変異体なしでもファイル単位のエラーで落ちるとき、変異体で別のファイル単位のエラーが起こるなら、既存テストが捕まえたとして 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    const file = 'web/src/calc.test.ts';
    // HEAD の版は、変異体なしでも期待値の古いテストとファイル単位のエラーで落ち、変異体（sub が足す）では別のエラーで落ちる
    fx.write(
      file,
      `${webTestFile('mul は掛ける', 'mul(2, 3)', 5, './calc.mjs')}
export const fileError = () =>
  calc.sub(5, 2) === 7 ? 'sub が壊れた' : 'afterAll が落ちた';
`,
    );
    await fx.git('commit', '--quiet', '-m', 'hook', '--', file);
    fx.write(file, webTestFile('mul は掛ける', 'mul(2, 3)', 6, './calc.mjs'));
    assertFailed(
      await fx.checkWith(
        addTestToExistingWebFile(fx, file),
        await fx.webMutant('a - b', 'a + b'),
      ),
      /^Error: existing tests already catch the mutant.*\n {2}- web\/src\/calc\.check-mutant-head-\d+\.test\.ts: sub が壊れた$/m,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の E2E の HEAD の版で落ちたテストと同じ名前のテストが作業ツリーの版で通り、足したテストが落ちる変異体では、そのテスト名を note: で出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    const res = await fx.checkWith(
      await addWebTestAfterChangingSetup(fx, 'web/e2e/calc.spec.ts'),
      await fx.webMutant('a * b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(
      res.stdout,
      /^note: 1 tests in the HEAD version of web\/e2e\/calc\.spec\.ts fail with the mutant applied, but .*\n {2}- describe › add は足す \(\d+:\d+\): .*\nok: 0 existing tests pass with the mutant applied \(\d+ s\)\nok: the new test file fails with the mutant applied\n {2}- describe › mul は掛ける \(\d+:\d+\): /m,
    );
    await fx.assertTreeUnchanged();
  });
});
