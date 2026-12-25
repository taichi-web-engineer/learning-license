import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  GIT_TEST_ENV as ENV,
  runGitAsync,
  spawnAsync,
} from './git_test_helpers.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'check_mutant.mjs');
const FAKE_PNPM = path.resolve(
  import.meta.dirname,
  'check_mutant.fake_pnpm.mjs',
);

// Playwright にテストの一覧を出させる実行（偽の pnpm が残す行）。ビルドの前なので、起動時のビルドを省かせない
const E2E_LIST = 'test:e2e --list --forbid-only PLAYWRIGHT_SKIP_BUILD=0';

const CALC = `export function add(a, b) {
  return a + b;
}

export function sub(a, b) {
  return a - b;
}

export function mul(a, b) {
  return a * b;
}
`;

function testFile(name, expression, expected, calcPath = './calc.mjs') {
  return `import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as calc from '${calcPath}';

it('${name}', () => {
  assert.equal(calc.${expression}, ${expected});
});
`;
}

/** web/ のテストファイル（偽の pnpm が実行する形。check_mutant.fake_pnpm.mjs） */
function webTestFile(name, expression, expected, calcPath) {
  return `import * as calc from '${calcPath}';

export default {
  '${name}': () => calc.${expression} === ${expected},
};
`;
}

function assertFailed(res, pattern) {
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stderr, pattern);
}

/**
 * テスト t だけが使う一時リポジトリを作り、その場所（base・repo）と、それを相手にするヘルパーを返す。
 * テストを並列に実行できるよう、テストごとに作る。一時ディレクトリは t の終わりに消す
 */
async function createFixture(t) {
  const base = mkdtempSync(path.join(os.tmpdir(), 'check-mutant-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = path.join(base, 'repo');
  // runScript がスクリプトを実行する直前の snapshotTree
  let before;
  // runScript がスクリプトに足して渡す環境変数
  let scriptEnv = {};

  const git = async (...args) => (await runGitAsync(repo, args)).stdout;

  function write(file, content) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), content);
  }

  // 作業ツリーとインデックスの中身と、未追跡ファイルの一覧
  async function snapshotTree() {
    return [
      await git('diff'),
      await git('diff', '--cached'),
      await git('status', '--short', '--untracked-files=all'),
    ];
  }

  /** いまの作業ツリーを、assertTreeUnchanged が比べる相手として控える */
  async function rememberTree() {
    before = await snapshotTree();
  }

  /** target（既定は scripts/calc.mjs）の from を to に置き換える変異体のパッチを name の名前で作り、そのパスを返す */
  async function mutant(
    from,
    to,
    name = 'mutant.diff',
    target = 'scripts/calc.mjs',
  ) {
    assert.ok(CALC.includes(from));
    write(target, CALC.replace(from, to));
    const file = path.join(base, name);
    writeFileSync(file, await git('diff', target));
    write(target, CALC);
    return file;
  }

  /** web/src/calc.mjs の変異体のパッチを作る */
  function webMutant(from, to, name) {
    return mutant(from, to, name, 'web/src/calc.mjs');
  }

  // runScript が PATH の先頭に置く。偽の biome（setUpFakeBiome）と偽の pnpm（setUpFakePnpm）がある。setLintRun が偽の mise を置くまでは、本物の mise が使われる
  const bin = () => path.join(base, 'bin');

  /**
   * 偽の biome を bin に置く。一時リポジトリには Biome の設定も mise.toml もない（mise の shim の biome は動かない）ため。
   * 渡されたパス（なければ作業ディレクトリの全体）に debugger を含むファイルがあるか、読めないパスがあれば、
   * 渡されたオプションと見つけたファイルを出して 1 で終わる。本物の Biome が出力先が端末でなくてもそうするように、
   * 出力を端末の色指定とハイパーリンクの制御文字で区切る
   */
  function setUpFakeBiome() {
    mkdirSync(bin(), { recursive: true });
    writeFileSync(
      path.join(bin(), 'biome'),
      `#!/bin/sh
shift
options=
for arg; do
  shift
  case $arg in -*) options="$options $arg" ;; *) set -- "$@" "$arg" ;; esac
done
[ $# -gt 0 ] || set -- .
found=$(grep -rl --exclude-dir=.git debugger -- "$@")
[ $? -eq 1 ] && exit 0
printf '\\033[1m\\033[31mfake\\033[0m \\033]8;;https://biomejs.dev/linter\\033\\\\biome\\033]8;;\\033\\\\'
echo "$options: debugger in" $found
exit 1
`,
      { mode: 0o755 },
    );
  }

  /** 偽の pnpm（check_mutant.fake_pnpm.mjs）を bin に置く。一時リポジトリには jscpd も web/ の依存もないため */
  function setUpFakePnpm() {
    mkdirSync(bin(), { recursive: true });
    writeFileSync(
      path.join(bin(), 'pnpm'),
      `#!/bin/sh\nexec '${process.execPath}' '${FAKE_PNPM}' "$@"\n`,
      { mode: 0o755 },
    );
  }

  /** スクリプトが読む mise.toml の lint:* のタスクの手順を steps にする（steps を返す偽の mise を bin に置く） */
  function setLintRun(steps) {
    mkdirSync(bin(), { recursive: true });
    const json = path.join(bin(), 'lint.json');
    // mise tasks ls --json の形。lint:* でないタスクの手順は読まれない
    writeFileSync(
      json,
      JSON.stringify([
        { name: 'lint', run: ["mise run 'lint:*'"] },
        ...steps.map((step, i) => ({ name: `lint:step-${i}`, run: [step] })),
      ]),
    );
    writeFileSync(path.join(bin(), 'mise'), `#!/bin/sh\nexec cat '${json}'\n`, {
      mode: 0o755,
    });
  }

  /** sub が引くことを確かめる .claude/skills/ 配下のテスト（sub の変異体を捕まえる既存テストになる）を置く */
  function writeSkillTest() {
    write(
      '.claude/skills/finish/scripts/finish.test.mjs',
      testFile(
        'スキルのテスト',
        'sub(5, 2)',
        3,
        '../../../../scripts/calc.mjs',
      ),
    );
  }

  // 偽の pnpm が、呼ばれた script を呼ばれた順に残すファイル
  const pnpmLog = () => path.join(base, 'pnpm.log');

  /**
   * add を確かめる既存テストが E2E と vitest に 1 つずつある web/ をコミットする。
   * E2E のテストはビルド済みの dist/ を、vitest のテストは src/ を読む
   */
  async function setUpWeb() {
    write('.gitignore', 'web/dist/\n');
    write('web/package.json', '{ "type": "module" }\n');
    write('web/src/calc.mjs', CALC);
    write(
      'web/src/calc.test.ts',
      webTestFile('add は足す', 'add(1, 2)', 3, './calc.mjs'),
    );
    write(
      'web/e2e/calc.spec.ts',
      webTestFile('add は足す', 'add(1, 2)', 3, '../dist/calc.mjs'),
    );
    await git('add', '.gitignore', 'web');
    await git('commit', '--quiet', '-m', 'web', '--', '.gitignore', 'web');
    // 前回のビルドの成果物（git の管理外）
    write('web/dist/calc.mjs', CALC);
  }

  /**
   * sub を確かめる新しいテストを置き、そのパスを返す。E2E のテストは dist/ を、vitest のテストは src/ を読む。
   * namedImport が真なら sub を名前つきで import する（変異体が sub を消すと、テストに届く前に読み込みで失敗する）
   */
  function writeNewWebTest(file, { namedImport = false } = {}) {
    const calcPath = file.startsWith('web/e2e/')
      ? '../dist/calc.mjs'
      : './calc.mjs';
    const content = webTestFile('sub は引く', 'sub(5, 2)', 3, calcPath);
    write(
      file,
      namedImport
        ? content.replace('* as calc', '{ sub }').replace('calc.sub', 'sub')
        : content,
    );
    return file;
  }

  function pnpmCalls() {
    return readFileSync(pnpmLog(), 'utf8').split('\n').filter(Boolean);
  }

  const scriptOptions = () => ({
    cwd: repo,
    env: {
      ...ENV,
      PATH: `${bin()}${path.delimiter}${ENV.PATH}`,
      FAKE_PNPM_LOG: pnpmLog(),
      ...scriptEnv,
    },
  });

  async function runScript(...args) {
    await rememberTree();
    return spawnAsync(process.execPath, [SCRIPT, ...args], scriptOptions());
  }

  /** runScript がスクリプトに渡す環境変数に env を足す */
  function addScriptEnv(env) {
    scriptEnv = { ...scriptEnv, ...env };
  }

  /** スクリプトが、テストの実行にかかった秒数を、計った値の代わりに毎回 seconds とするようにする */
  function setRunSeconds(seconds) {
    addScriptEnv({ CHECK_MUTANT_TEST_SECONDS: String(seconds) });
  }

  /** テストの実行が毎回 seconds 秒かかるものとして、sub の変異体が kill されることを確かめ、標準出力を返す */
  async function killedOutput(seconds) {
    setRunSeconds(seconds);
    const res = await check(await mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    return res.stdout;
  }

  function checkWith(test, ...patches) {
    return runScript(
      ...patches.flatMap((patch) => ['--patch', patch]),
      '--test',
      test,
    );
  }

  function check(...patches) {
    return checkWith('scripts/calc_new.test.mjs', ...patches);
  }

  // テストファイルが実行されるたびに 1 行足されるファイル（作業ツリーの外に置く）
  const runsLog = () => path.join(base, 'runs.log');

  /** 新しいテストファイルを、実行された回数を runsLog に残すものにする */
  function countNewTestRuns() {
    write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(runsLog())}, 'run\\n');
`,
    );
  }

  function newTestRuns() {
    return readFileSync(runsLog(), 'utf8').split('\n').filter(Boolean).length;
  }

  /** 保存してある既存テストの通過結果を消し、次の実行に再利用させない */
  function forgetPassedResults() {
    rmSync(path.join(repo, 'tmp/check_mutant'), { recursive: true });
  }

  async function assertTreeUnchanged() {
    assert.deepEqual(await snapshotTree(), before);
  }

  setUpFakeBiome();
  setUpFakePnpm();
  mkdirSync(path.join(repo, 'scripts'), { recursive: true });
  await git('init', '--quiet');
  write('scripts/calc.mjs', CALC);
  write('scripts/calc.test.mjs', testFile('add は足す', 'add(1, 2)', 3));
  write('notes.txt', 'notes\n');
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'init');
  // 変異体を戻すときに巻き込まれうる、未コミット・ステージ済み・未追跡の作業を置く
  write('notes.txt', '未コミットの作業\n');
  write('staged.txt', 'staged\n');
  write('untracked.txt', 'untracked\n');
  await git('add', 'staged.txt');
  write('scripts/calc_new.test.mjs', testFile('sub は引く', 'sub(5, 2)', 3));

  return {
    base,
    repo,
    git,
    write,
    rememberTree,
    mutant,
    webMutant,
    bin,
    setLintRun,
    writeSkillTest,
    pnpmLog,
    setUpWeb,
    writeNewWebTest,
    pnpmCalls,
    scriptOptions,
    runScript,
    addScriptEnv,
    setRunSeconds,
    killedOutput,
    checkWith,
    check,
    runsLog,
    countNewTestRuns,
    newTestRuns,
    forgetPassedResults,
    assertTreeUnchanged,
  };
}

const NEW_E2E_TEST = 'web/e2e/calc_new.spec.ts';
const NEW_UNIT_TEST = 'web/src/calc_new.test.ts';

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
  assert.equal('x'.repeat(calc.sub(205, 5)), 'x'.repeat(200));
});
`,
    );
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    const cut = `'${'x'.repeat(79)}…`;
    assert.ok(
      res.stdout.includes(` actual: ${cut}, expected: ${cut}\n`),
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

  it('当たらないパッチでは 1 で終わる', async (t) => {
    const fx = await createFixture(t);
    const patch = await fx.mutant('a - b', 'a + b');
    fx.write('scripts/calc.mjs', CALC.replace('a - b', 'b - a'));
    assertFailed(await fx.check(patch), /^Error: the mutant does not apply/);
    await fx.assertTreeUnchanged();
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
    fx.writeSkillTest();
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
    fx.writeSkillTest();
    const res = await fx.check(await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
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

  it('mise.toml の lint:* のタスクの node --test の手順が複数あっても、引数の間の空白が複数でも、すべてのパターンのテストを既存テストとして実行する', async (t) => {
    const fx = await createFixture(t);
    fx.setLintRun([
      "node --test 'web/**/*.test.mjs'",
      "node --test 'scripts/**/*.test.mjs'  '.claude/skills/**/*.test.mjs'",
    ]);
    fx.writeSkillTest();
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
    fx.writeSkillTest();
    assertFailed(
      await fx.check(await fx.mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- スキルのテスト \(\d+:\d+\): /,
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

  /** sub が引くことを確かめるテストを file に置く。calc は load の式で読み込む（sub の変異体を捕まえる既存テストになる） */
  function writeLoadingTest(fx, file, name, load) {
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
  }

  it('変異体が変えるファイルの名前を本文に含まず import もしないテストファイルは、既存テストとして実行せず、その名前を出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    // 名前を組み立てて読み込むので、変異体を捕まえるのに関係するテストファイルに選ばれない
    writeLoadingTest(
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
    writeLoadingTest(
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

  /** 出力のうち、実行しなかったテストファイルについての note: の行を、出た順に返す */
  function notRunNotes(stdout) {
    return stdout
      .split('\n')
      .filter((line) => /^note: (not run|skipped the same) /.test(line));
  }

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

  /** patches の変異体を、最後の確認を省き、options を足して確かめる */
  async function checkOnlyMutants(fx, patches, ...options) {
    return await fx.runScript(
      ...patches.flatMap((patch) => ['--patch', patch]),
      '--test',
      'scripts/calc_new.test.mjs',
      '--skip-final-check',
      ...options,
    );
  }

  /** 新しいテストファイルで、最後の確認を省いて patches を確かめる */
  async function checkSkippingFinalCheck(fx, ...patches) {
    return await checkOnlyMutants(fx, patches);
  }

  /** 新しいテストファイルで、patches の事前検査だけを行う */
  async function checkOnlyPrecheck(fx, ...patches) {
    return await fx.runScript(
      ...patches.flatMap((patch) => ['--patch', patch]),
      '--test',
      'scripts/calc_new.test.mjs',
      '--precheck-only',
    );
  }

  it('--precheck-only では、事前検査に通ると、変異体を当てずテストも実行せず、既存テストの通過結果も保存せずに、事前検査に通ったことを最後の行に出して 0 で終わる', async (t) => {
    const fx = await createFixture(t);
    fx.countNewTestRuns();
    const res = await checkOnlyPrecheck(fx, await fx.mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /(?:^|\n)Precheck passed; [^\n]*\n$/);
    assert.throws(() => fx.newTestRuns(), { code: 'ENOENT' });
    assert.equal(existsSync(path.join(fx.repo, 'tmp/check_mutant')), false);
    await fx.assertTreeUnchanged();
  });

  /** sub の変異体のうち、新しいテストが kill するもの count 個 */
  async function killedMutants(fx, count) {
    const patches = [];
    // 変異体は対象を書き換えて作るので、1 つずつ順に作る
    for (const [i, to] of ['a + b', 'b - a', 'a * b']
      .slice(0, count)
      .entries()) {
      patches.push(await fx.mutant('a - b', to, `mutant${i + 1}.diff`));
    }
    return patches;
  }

  const SKIPPED_LAST_LINE =
    /\nMutants killed, but the final check was skipped; run again without --skip-final-check before finishing\n$/;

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
  it('残りの見込みが 120 秒なら、最初の ok: の行の前に、残りが約 2 分でバックグラウンドで実行するよう出す', async (t) => {
    const fx = await createFixture(t);
    assert.match(
      await fx.killedOutput(40),
      /^note: about 2 min remaining; run in the background\nok: 1 existing tests /,
    );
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

  /**
   * HEAD にある scripts/calc.test.mjs のいまの中身に、sub を確かめる新しいテストを足す。
   * sub を確かめるテストがほかの既存テストにならないよう、createFixture が置いた新しいテストファイルは消す
   */
  function addTestToExistingFile(fx) {
    const file = 'scripts/calc.test.mjs';
    rmSync(path.join(fx.repo, 'scripts/calc_new.test.mjs'));
    fx.write(
      file,
      `${readFileSync(path.join(fx.repo, file), 'utf8')}
it('sub は引く', () => {
  assert.equal(calc.sub(5, 2), 3);
});
`,
    );
    return file;
  }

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
      /^note: about 2 min remaining; run in the background\nok: 1 tests in the HEAD version /,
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
    assert.doesNotMatch(res.stdout, /^note: /m);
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
    // 変異体を当てた実行は、新しいテストを除いた実行だけ（後の実行で再現するかどうかに任せない）
    assert.deepEqual(fx.pnpmCalls(), [E2E_LIST, 'test', 'test --exclude']);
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

  /** 変異体の定義（JSON にする値。文字列ならそのままの中身）を mutants.json に書き、そのパスを返す */
  function mutantsFile(fx, definitions) {
    const file = path.join(fx.base, 'mutants.json');
    writeFileSync(
      file,
      typeof definitions === 'string'
        ? definitions
        : JSON.stringify(definitions),
    );
    return file;
  }

  /** scripts/calc.mjs の from を to に置き換える変異体の定義 */
  function definition(from, to) {
    return { file: 'scripts/calc.mjs', old: from, new: to };
  }

  /** 新しいテストファイルで、patches に続けて json の変異体を確かめる */
  async function checkMutantsFile(fx, json, ...patches) {
    return await fx.runScript(
      ...patches.flatMap((patch) => ['--patch', patch]),
      '--mutants',
      json,
      '--test',
      'scripts/calc_new.test.mjs',
    );
  }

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

  /** スクリプトの一時ディレクトリを空の tmp にし、そのパスを返す */
  function setUpTmp(fx) {
    const tmp = path.join(fx.base, 'tmp');
    mkdirSync(tmp);
    fx.addScriptEnv({ TMPDIR: tmp });
    return tmp;
  }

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
    assert.equal(existingTestRuns(fx), 2);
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

  /** test（テストファイルの中身）に、condition（calc を使う式）が真になる実行で file に content を書く文を足したもの */
  function writingWhen(test, condition, file, content) {
    return `${test}
import { writeFileSync } from 'node:fs';
if (${condition}) writeFileSync(${JSON.stringify(file)}, ${JSON.stringify(content)});
`;
  }

  function newTestWriting(condition, file, content) {
    return writingWhen(
      testFile('sub は引く', 'sub(5, 2)', 3),
      condition,
      file,
      content,
    );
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
    const second = await run();
    assert.match(second.stdout, /^note: about 2 min remaining; /);
    // 変異体が 2 つ以上のときも、再利用したことを変異体ごとに出す
    assert.equal(second.stdout.match(/^note: reused: /gm)?.length, 2);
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
      const second = await run();
      assert.equal(second.status, 0, second.stdout + second.stderr);
      assert.match(second.stdout, /^note: reused: 1 existing tests passed /m);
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
  }
});
