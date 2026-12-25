import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  assertFailed,
  CALC,
  createFixture,
  E2E_LIST,
  NEW_E2E_TEST,
  NEW_UNIT_TEST,
  webTestFile,
} from './check_mutant_test_helpers.mjs';

describe('check_mutant.mjs', { concurrency: os.availableParallelism() }, () => {
  it('web/ の Playwright のテストでは、変異体を当てるたびと最後の確認の前に 1 回ずつビルドし、ビルドし終えた後のテストでだけ Playwright の起動時のビルドを省かせ、落ちたテスト名を出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 呼び出し元の環境変数の 1 は、ビルドし終えていない実行（--list）に引き継がない
    fx.addScriptEnv({ PLAYWRIGHT_SKIP_BUILD: '1' });
    await fx.setUpWeb();
    const res = await fx.checkWith(
      fx.writeNewWebTest(NEW_E2E_TEST),
      await fx.webMutant('a - b', 'a + b', 'first.diff'),
      await fx.webMutant('a - b', 'b - a', 'second.diff'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- describe › sub は引く \(\d+:\d+\): /m);
    // --forbid-only: 新しいテストに test.only が残っていると、既存テストが実行されないまま通ってしまう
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

  it('web/ の vitest のテストでは、ビルドせずに落ちたテスト名を出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    const res = await fx.checkWith(
      fx.writeNewWebTest(NEW_UNIT_TEST),
      await fx.webMutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く \(\d+:\d+\): /m);
    // 変異体を当てた実行は、新しいテストを除いた既存テストの実行と、全テストの実行
    assert.deepEqual(fx.pnpmCalls(), [
      E2E_LIST,
      'test --exclude',
      'test',
      'test',
      'test',
    ]);
    await fx.assertTreeUnchanged();
  });

  it('web/ の既存の E2E のテストが落ちる変異体では、落ちた既存テスト名を出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    assertFailed(
      await fx.checkWith(
        fx.writeNewWebTest(NEW_E2E_TEST),
        await fx.webMutant('a + b', 'a - b'),
      ),
      /^Error: existing tests already catch the mutant.*\n {2}- describe › add は足す \(\d+:\d+\): /,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の E2E のテストが落ちない変異体では 1 で終わり、ビルド済みの成果物を変異体なしのソースから作り直す', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    assertFailed(
      await fx.checkWith(
        fx.writeNewWebTest(NEW_E2E_TEST),
        await fx.webMutant('a * b', 'a / b'),
      ),
      /^Error: the mutant is not killed: all 1 tests /,
    );
    assert.equal(
      readFileSync(path.join(fx.repo, 'web/dist/calc.mjs'), 'utf8'),
      CALC,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ のビルドが失敗する変異体では 1 で終わり、作業ツリーを元に戻す', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    assertFailed(
      await fx.checkWith(
        fx.writeNewWebTest(NEW_E2E_TEST),
        await fx.webMutant('a - b', 'a - '),
      ),
      /^Error: the build fails with the mutant applied/,
    );
    // ビルドし終えていない成果物でテストを実行しない。変異体を戻した後にビルドし直す
    assert.deepEqual(fx.pnpmCalls(), [E2E_LIST, 'build', 'build']);
    await fx.assertTreeUnchanged();
  });

  it('web/ の新しい E2E のテストファイルが読み込みで止まるだけの変異体では 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    const test = fx.writeNewWebTest(NEW_E2E_TEST, { namedImport: true });
    assertFailed(
      await fx.checkWith(
        test,
        await fx.webMutant('function sub', 'function subtract'),
      ),
      /^Error: the test run fails outside the tests with the mutant applied/,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の新しい vitest のテストファイルが読み込みで止まるだけの変異体では 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    const test = fx.writeNewWebTest(NEW_UNIT_TEST, { namedImport: true });
    assertFailed(
      await fx.checkWith(
        test,
        await fx.webMutant('function sub', 'function subtract'),
      ),
      /^Error: the mutant is not killed: no test in the new test file fails /,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ のテストの終了コードがレポートの結果と食い違うと 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.addScriptEnv({ FAKE_PNPM_EXIT_ZERO: 'test' });
    assertFailed(
      await fx.checkWith(
        fx.writeNewWebTest(NEW_UNIT_TEST),
        await fx.webMutant('a - b', 'a + b'),
      ),
      /^Error: `pnpm --dir web run test` exited with 0, which does not match /,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ のどのテストランナーも実行しないファイルを --test に渡すと 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.write('web/notes.txt', 'notes\n');
    assertFailed(
      await fx.checkWith('web/notes.txt', await fx.webMutant('a - b', 'a + b')),
      /^Error: `pnpm --dir web run test` does not run web\/notes\.txt/,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の既存の vitest のテストが未処理の例外で落ちる変異体では、その変異体を kill と数えず、残りの変異体を確かめて 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    // 未処理の例外は、1 つ目の変異体（sub が足す）のときだけ起こる
    fx.write(
      'web/src/calc.test.ts',
      `${webTestFile('add は足す', 'add(1, 2)', 3, './calc.mjs')}
export const unhandled = () => calc.sub(5, 2) === 7;
`,
    );
    const first = await fx.webMutant('a - b', 'a + b', 'first.diff');
    const second = await fx.webMutant('a - b', 'b - a', 'second.diff');
    const res = await fx.checkWith(
      fx.writeNewWebTest(NEW_UNIT_TEST),
      first,
      second,
    );
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.ok(
      res.stderr.includes(
        `Error: ${first}: \`pnpm --dir web run test\` exited with 1, which does not match `,
      ),
      res.stderr,
    );
    assert.ok(res.stdout.includes(`ok: ${second} killed (`), res.stdout);
  });

  it('web/ のビルドが何も出力せずに失敗する変異体でも 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.addScriptEnv({ FAKE_PNPM_SILENT: '1' });
    assertFailed(
      await fx.checkWith(
        fx.writeNewWebTest(NEW_E2E_TEST),
        await fx.webMutant('a - b', 'a - '),
      ),
      /^Error: the build fails with the mutant applied/,
    );
  });

  // SIGTERM が届く実行（偽の pnpm が残す行）と、そこで止まったときに呼ばれている実行
  for (const [during, test, calls] of [
    ['test --exclude', NEW_UNIT_TEST, [E2E_LIST, 'test --exclude']],
    ['test', NEW_UNIT_TEST, [E2E_LIST, 'test --exclude', 'test']],
    // ビルドの後は、変異体を戻してからビルドし直す
    ['build', NEW_E2E_TEST, [E2E_LIST, 'build', 'build']],
  ]) {
    it(`web/ の ${during} の実行中に SIGTERM が届くと、その実行の後で変異体を戻し、残りを実行せずに 1 で終わる`, async (t) => {
      const fx = await createFixture(t);
      await fx.setUpWeb();
      fx.addScriptEnv({ FAKE_PNPM_SIGTERM: during });
      const res = await fx.checkWith(
        fx.writeNewWebTest(test),
        await fx.webMutant('a - b', 'a + b', 'first.diff'),
        await fx.webMutant('a - b', 'b - a', 'second.diff'),
      );
      assert.equal(res.status, 1, res.stdout + res.stderr);
      assert.deepEqual(fx.pnpmCalls(), calls);
      assert.equal(
        readFileSync(path.join(fx.repo, 'web/dist/calc.mjs'), 'utf8'),
        CALC,
      );
      await fx.assertTreeUnchanged();
    });
  }

  it('新しい E2E のテストファイルが、テストの一覧を出すときに作業ツリーを書き換えると 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.write(
      NEW_E2E_TEST,
      `${webTestFile('sub は引く', 'sub(5, 2)', 3, '../dist/calc.mjs')}
import { writeFileSync } from 'node:fs';
writeFileSync(new URL('../../untracked.txt', import.meta.url), 'overwritten');
`,
    );
    assertFailed(
      await fx.checkWith(NEW_E2E_TEST, await fx.webMutant('a - b', 'a + b')),
      /^Error: the working tree differs/m,
    );
  });

  it('E2E のテストが読み込めなくても、web/ の vitest のテストは確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.write(
      'web/e2e/broken.spec.ts',
      "import './nope.mjs';\nexport default {};\n",
    );
    const res = await fx.checkWith(
      fx.writeNewWebTest(NEW_UNIT_TEST),
      await fx.webMutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  it('web/ の vitest のテストが新しいテストだけでも、既存テスト 0 件として確かめて 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    rmSync(path.join(fx.repo, 'web/src/calc.test.ts'));
    const res = await fx.checkWith(
      fx.writeNewWebTest(NEW_UNIT_TEST),
      await fx.webMutant('a - b', 'a + b'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    await fx.assertTreeUnchanged();
  });

  it('名前に glob の特殊文字がある web/ の新しいテストでも、同じ glob に当たる既存テストを既存テストとして実行する', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    // [cd].test.ts を glob として読むと c.test.ts にも当たる。c.test.ts は変異体のときだけ未処理の例外で落ちる
    fx.write(
      'web/src/c.test.ts',
      `${webTestFile('add は足す', 'add(1, 2)', 3, './calc.mjs')}
export const unhandled = () => calc.sub(5, 2) === 7;
`,
    );
    assertFailed(
      await fx.checkWith(
        fx.writeNewWebTest('web/src/[cd].test.ts'),
        await fx.webMutant('a - b', 'a + b'),
      ),
      /^Error: `pnpm --dir web run test` exited with 1, which does not match /,
    );
  });

  it('vitest が --exclude の新しいテストを実行してしまうと 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.addScriptEnv({ FAKE_PNPM_IGNORE_EXCLUDE: '1' });
    assertFailed(
      await fx.checkWith(
        fx.writeNewWebTest(NEW_UNIT_TEST),
        await fx.webMutant('a - b', 'a + b'),
      ),
      /^Error: `pnpm --dir web run test` ran web\/src\/calc_new\.test\.ts although it was excluded/,
    );
    await fx.assertTreeUnchanged();
  });

  it('web/ の新しいテストファイルが変異体なしでも読み込めないと、Playwright の読み込みエラーを出して 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    await fx.setUpWeb();
    fx.write(NEW_E2E_TEST, "import './nope.mjs';\nexport default {};\n");
    // 既存の vitest のテストが捕まえる変異体でも、既存テストが捕まえたとは報告しない
    assertFailed(
      await fx.checkWith(NEW_E2E_TEST, await fx.webMutant('a + b', 'a - b')),
      /^Error: `pnpm --dir web run test` does not run web\/e2e\/calc_new\.spec\.ts\n`pnpm --dir web run test:e2e` --list failed\nError: Cannot find module/,
    );
    await fx.assertTreeUnchanged();
  });
});
