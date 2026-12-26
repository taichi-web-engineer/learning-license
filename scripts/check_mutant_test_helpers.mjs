import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GIT_TEST_ENV as ENV,
  runGitAsync,
  spawnAsync,
} from './git_test_helpers.mjs';

export const SCRIPT = path.resolve(import.meta.dirname, 'check_mutant.mjs');
const FAKE_PNPM = path.resolve(
  import.meta.dirname,
  'check_mutant.fake_pnpm.mjs',
);

// Playwright にテストの一覧を出させる実行（偽の pnpm が残す行）。ビルドの前なので、起動時のビルドを省かせない
export const E2E_LIST = 'test:e2e --list --forbid-only PLAYWRIGHT_SKIP_BUILD=0';

// 一時リポジトリの web/package.json の scripts の build と、スクリプトがそこから読んで実行する型検査の手順
const WEB_BUILD = 'tsc -b --fake-option && vite build';
export const WEB_TSC_STEP = 'pnpm --dir web exec tsc -b --fake-option';

export const CALC = `export function add(a, b) {
  return a + b;
}

export function sub(a, b) {
  return a - b;
}

export function mul(a, b) {
  return a * b;
}
`;

export function testFile(name, expression, expected, calcPath = './calc.mjs') {
  return `import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as calc from '${calcPath}';

it('${name}', () => {
  assert.equal(calc.${expression}, ${expected});
});
`;
}

/** web/ のテストファイル（偽の pnpm が実行する形。check_mutant.fake_pnpm.mjs） */
export function webTestFile(name, expression, expected, calcPath) {
  return `import * as calc from '${calcPath}';

export default {
  '${name}': () => calc.${expression} === ${expected},
};
`;
}

/** test（テストファイルの中身）に、condition（calc を使う式）が真になる実行で file に content を書く文を足したもの */
export function writingWhen(test, condition, file, content) {
  return `${test}
import { writeFileSync } from 'node:fs';
if (${condition}) writeFileSync(${JSON.stringify(file)}, ${JSON.stringify(content)});
`;
}

/** 新しいテストファイルの中身に、condition が真になる実行で file に content を書く文を足したもの */
export function newTestWriting(condition, file, content) {
  return writingWhen(
    testFile('sub は引く', 'sub(5, 2)', 3),
    condition,
    file,
    content,
  );
}

export function assertFailed(res, pattern) {
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stderr, pattern);
}

/**
 * テスト t だけが使う一時リポジトリを作り、その場所（base・repo）と、それを相手にするヘルパーを返す。
 * テストを並列に実行できるよう、テストごとに作る。一時ディレクトリは t の終わりに消す
 */
export async function createFixture(t) {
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

  /** 偽の pnpm（check_mutant.fake_pnpm.mjs）を bin に置く。一時リポジトリには jscpd も tsc も web/ の依存もないため */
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

  /**
   * files のいまの中身をコミットする（ほかの未コミットの変更は残す）。
   * 作業ツリーで足したテストは、変異体を捕まえても既存テストが捕まえたことにならないので、HEAD にある既存テストを置くのに使う
   */
  async function commit(...files) {
    await git('add', '--', ...files);
    await git('commit', '--quiet', '-m', 'existing', '--', ...files);
  }

  /** sub が引くことを確かめる .claude/skills/ 配下のテスト（sub の変異体を捕まえる既存テストになる）を HEAD に置く */
  async function writeSkillTest() {
    const file = '.claude/skills/finish/scripts/finish.test.mjs';
    write(
      file,
      testFile(
        'スキルのテスト',
        'sub(5, 2)',
        3,
        '../../../../scripts/calc.mjs',
      ),
    );
    await commit(file);
  }

  // 偽の pnpm が、呼ばれた script を呼ばれた順に残すファイル
  const pnpmLog = () => path.join(base, 'pnpm.log');

  /**
   * add を確かめる既存テストが E2E と vitest に 1 つずつある web/ をコミットする。
   * E2E のテストはビルド済みの dist/ を、vitest のテストは src/ を読む
   */
  async function setUpWeb() {
    write('.gitignore', 'web/dist/\n');
    // build は、スクリプトが tsc の手順を読む（型検査）。ビルドそのものは偽の pnpm がまねる
    write(
      'web/package.json',
      `${JSON.stringify({ type: 'module', scripts: { build: WEB_BUILD } })}\n`,
    );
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

  /** スクリプトが、テストの結果が届かないまま待つ秒数の上限を seconds にする（既定の上限を待たずに、止まったテストの扱いを確かめる） */
  function setStallSeconds(seconds) {
    addScriptEnv({ CHECK_MUTANT_STALL_SECONDS: String(seconds) });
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
    commit,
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
    setStallSeconds,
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

export const NEW_E2E_TEST = 'web/e2e/calc_new.spec.ts';
export const NEW_UNIT_TEST = 'web/src/calc_new.test.ts';

/** 出力のうち、実行しなかったテストファイルについての note: の行を、出た順に返す */
export function notRunNotes(stdout) {
  return stdout
    .split('\n')
    .filter((line) => /^note: (not run|skipped the same) /.test(line));
}

/** patches の変異体を、最後の確認を省き、options を足して確かめる */
export async function checkOnlyMutants(fx, patches, ...options) {
  return await fx.runScript(
    ...patches.flatMap((patch) => ['--patch', patch]),
    '--test',
    'scripts/calc_new.test.mjs',
    '--skip-final-check',
    ...options,
  );
}

/** 新しいテストファイルで、最後の確認を省いて patches を確かめる */
export async function checkSkippingFinalCheck(fx, ...patches) {
  return await checkOnlyMutants(fx, patches);
}

/** sub の変異体のうち、新しいテストが kill するもの count 個 */
export async function killedMutants(fx, count) {
  const patches = [];
  // 変異体は対象を書き換えて作るので、1 つずつ順に作る
  for (const [i, to] of ['a + b', 'b - a', 'a * b'].slice(0, count).entries()) {
    patches.push(await fx.mutant('a - b', to, `mutant${i + 1}.diff`));
  }
  return patches;
}

export const SKIPPED_LAST_LINE =
  /\nMutants killed, but the final check was skipped; run again without --skip-final-check before finishing\n$/;

/**
 * HEAD にある scripts/calc.test.mjs のいまの中身に、sub を確かめる新しいテストを足す。
 * sub を確かめるテストがほかの既存テストにならないよう、createFixture が置いた新しいテストファイルは消す
 */
export function addTestToExistingFile(fx) {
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

/** 変異体の定義（JSON にする値。文字列ならそのままの中身）を mutants.json に書き、そのパスを返す */
export function mutantsFile(fx, definitions) {
  const file = path.join(fx.base, 'mutants.json');
  writeFileSync(
    file,
    typeof definitions === 'string' ? definitions : JSON.stringify(definitions),
  );
  return file;
}

/** scripts/calc.mjs の from を to に置き換える変異体の定義 */
export function definition(from, to) {
  return { file: 'scripts/calc.mjs', old: from, new: to };
}

/** 新しいテストファイルで、patches に続けて json の変異体を確かめる */
export async function checkMutantsFile(fx, json, ...patches) {
  return await fx.runScript(
    ...patches.flatMap((patch) => ['--patch', patch]),
    '--mutants',
    json,
    '--test',
    'scripts/calc_new.test.mjs',
  );
}

/** スクリプトの一時ディレクトリを空の tmp にし、そのパスを返す */
export function setUpTmp(fx) {
  const tmp = path.join(fx.base, 'tmp');
  mkdirSync(tmp);
  fx.addScriptEnv({ TMPDIR: tmp });
  return tmp;
}
