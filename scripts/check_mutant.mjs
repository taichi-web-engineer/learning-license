#!/usr/bin/env node

/**
 * docs/testing.md の手順 2〜4 のうち、実行結果で判定できる部分を確かめる CLI。
 * 変異体のパッチを 1 つずつ当て、既存テストが通り新しいテストが落ちることを確かめてから、パッチを戻す。
 * scripts/ などの node --test のテストと、web/ の Playwright・vitest のテストを扱う。
 *
 * 使い方は `node scripts/check_mutant.mjs --help` で確かめる。
 */

import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  globSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from 'node:test';
import { setImmediate as nextEventLoopTurn } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { formatOptions, parseOrExit, parseStrictArgs } from './cli_args.mjs';

// util.parseArgs の options と --help の表示を兼ねる。description は表示用
const OPTIONS = {
  patch: {
    type: 'string',
    multiple: true,
    valueName: 'mutant.diff',
    description:
      '変異体のパッチ（リポジトリのルートから git apply で当たる差分）。複数回指定できる',
  },
  test: {
    type: 'string',
    valueName: 'file',
    description: '変異体を kill する新しいテストファイル',
  },
  help: {
    type: 'boolean',
    short: 'h',
    description: 'この使い方を表示して終える（何も書き換えない）',
  },
};

function usage() {
  return [
    'Usage: node scripts/check_mutant.mjs --patch <mutant.diff> [--patch <mutant.diff>]... --test <file>',
    '',
    '変異体を指定した順に 1 つずつ当て、<file> を除く既存テストがすべて通り、<file> のテストが落ちることを確かめて戻す。',
    '満たさない変異体があっても残りの変異体は確かめ、変異体ごとに結果を出す。',
    'kill された変異体が 1 つでもあれば、全テストが 2 回続けて通り、作業ツリーが実行前と同じであることを最後に 1 回確かめる。',
    'すべて満たせば 0 で、どれかを満たさなければ理由を出して 1 で終える。変異体はどの場合も戻す。',
    '',
    '既存テストは <file> の場所で決まる。',
    '  web/ の Playwright のテスト: web/package.json の scripts の test:e2e が実行するテスト。',
    '    ビルド済みの成果物を確かめるテストなので、変異体を当てるたびと、最後に変異体を戻した後に scripts の build を実行する。',
    '  web/ のそれ以外のテスト: scripts の test が実行するテスト。',
    '  それ以外: mise.toml の tasks.lint が node --test に渡すパターンのテスト。',
    '',
    'Options:',
    ...formatOptions(OPTIONS),
  ].join('\n');
}

/** 引数を解釈する。不明な引数、値の空の引数、--patch・--test の欠けや存在しないファイルでは例外を投げる */
function parseCommandLine(argv) {
  const { values } = parseStrictArgs(argv, OPTIONS);
  if (values.help) return { help: true };
  const patchArgs = values.patch ?? [];
  if (patchArgs.length === 0) throw new Error("Option '--patch' is required");
  if (!values.test) throw new Error("Option '--test' is required");
  for (const file of [...patchArgs, values.test]) {
    if (!existsSync(file)) throw new Error(`File not found: ${file}`);
  }
  return {
    // arg は結果の表示に、file は作業ディレクトリが変わっても当てて戻せるように使う
    patches: patchArgs.map((arg) => ({ arg, file: path.resolve(arg) })),
    testArg: values.test,
  };
}

const { patches, testArg } = parseOrExit(parseCommandLine, usage);

function git(args, { cwd = root, env } = {}) {
  return spawnSync('git', args, { cwd, env, encoding: 'utf8' });
}

/** コマンドを実行して標準出力を返す。失敗したら、欠けた出力で判定を進めないよう例外を投げる */
function mustRun(command, args, options) {
  const res = spawnSync(command, args, { ...options, encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed\n${res.error?.message ?? res.stderr.trimEnd()}`,
    );
  }
  return res.stdout.trimEnd();
}

function mustGit(args, options) {
  return mustRun('git', args, { cwd: root, ...options });
}

/**
 * mise.toml の tasks.lint が `node --test` に渡すテストのパターン。lint と同じテストを既存テストとして実行するため、
 * 写しを持たずに mise から読む。このスクリプトと同じリポジトリの mise.toml を読むよう、スクリプトの場所で実行する
 */
function lintTestPatterns() {
  const { run } = JSON.parse(
    mustRun('mise', ['tasks', 'info', 'lint', '--json'], {
      cwd: import.meta.dirname,
    }),
  );
  const commands = run.filter(
    (step) => typeof step === 'string' && step.startsWith('node --test '),
  );
  if (commands.length === 0) {
    throw new Error("mise.toml's tasks.lint has no `node --test` step");
  }
  // パターンは、シェルではなく node が展開するよう単一引用符で囲まれている。
  // それ以外の引数（オプションを含む）があれば、lint と同じテストを選べないので読まずに止める
  return commands.flatMap((command) => {
    const args = command.slice('node --test '.length);
    if (!/^[ \t]*'[^'-][^']*'(?:[ \t]+'[^'-][^']*')*[ \t]*$/.test(args)) {
      throw new Error(
        `cannot read the test patterns from mise.toml's tasks.lint step \`${command}\`; write each argument as a single-quoted pattern and no options`,
      );
    }
    return [...args.matchAll(/'([^']+)'/g)].map(([, pattern]) => pattern);
  });
}

const root = mustGitOrExit(['rev-parse', '--show-toplevel']);
// 既存テストから取り除くときに git やテストランナーが返すパスと一致するよう、シンボリックリンクを解決しておく
const newTest = realpathSync(testArg);
const webDir = path.join(realpathSync(root), 'web');

function mustGitOrExit(args) {
  try {
    return mustRun('git', args, { cwd: process.cwd() });
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

/**
 * 実行の前後で比べる状態: HEAD、ステージの状態、インデックスの内容、作業ツリーの内容（未追跡ファイルの中身を含む）。
 * 作業ツリーの内容は .claude/skills/finish/scripts/finish.sh の snapshot と同じく、インデックスの複写に全ファイルを足した tree で表す
 */
function snapshotTree() {
  // 複写は git の管理領域に置き、作業ツリーの内容として数えられないようにする
  const index = (name) =>
    path.resolve(root, mustGit(['rev-parse', '--git-path', name]));
  const env = {
    ...process.env,
    GIT_INDEX_FILE: index(`check-mutant-index-${process.pid}`),
  };
  try {
    // 更新時刻を保つ（同じ時刻に書かれたファイルを git が読み直す判定に使う）
    cpSync(index('index'), env.GIT_INDEX_FILE, { preserveTimestamps: true });
    mustGit(['add', '--all'], { env });
    return [
      mustGit(['rev-parse', 'HEAD']),
      mustGit(['status', '--short', '--untracked-files=all']),
      mustGit(['write-tree']),
      mustGit(['write-tree'], { env }),
    ].join('\n');
  } finally {
    rmSync(env.GIT_INDEX_FILE, { force: true });
  }
}

/**
 * files のテストを実行する。success は `node --test` の合否と同じ。
 * failures は落ちたテスト、crashed は実行できなかったファイルと、落ちた describe・フック
 */
async function runTests(files) {
  const result = { success: true, total: 0, failures: [], crashed: [] };
  if (files.length === 0) return result;
  for await (const { type, data } of run({
    files,
    cwd: root,
    concurrency: true,
  })) {
    // file のない summary が全ファイルの集計
    if (type === 'test:summary' && !data.file) {
      result.success = data.success;
      result.total = data.counts.tests;
    }
    if (type !== 'test:fail') continue;
    const error = data.details.error;
    // todo の失敗は node --test が合格として扱う。subtestsFailed は中のテストの失敗を繰り返すだけ
    if (data.todo || error?.failureType === 'subtestsFailed') continue;
    const line = failureLine(
      data.name,
      error?.cause?.message ?? error?.message,
    );
    // テスト自体の失敗ではないもの: ファイルが実行できなかった（entryFile のない失敗が 1 件届く）、
    // describe やフックが落ちた、フックが落ちて取り消された
    const notRun =
      !data.entryFile ||
      data.details.type !== 'test' ||
      ['hookFailed', 'cancelledByParent'].includes(error?.failureType);
    (notRun ? result.crashed : result.failures).push(line);
  }
  return result;
}

/** 落ちたテストの表示。文言は 1 行目だけを、端末の色指定を除いて載せる */
function failureLine(name, message) {
  return `${name}: ${stripVTControlCharacters(String(message ?? '')).split('\n')[0]}`;
}

function listFailures({ failures, crashed }) {
  return [...failures, ...crashed].map((f) => `  - ${f}`).join('\n');
}

/** web/package.json の scripts の 1 つを実行する。web/ のテストもビルドも、コマンドの写しを持たないようここから呼ぶ */
function pnpmRun(script, args = [], env = {}) {
  const res = spawnSync('pnpm', ['--dir', webDir, 'run', script, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 2 ** 28,
  });
  if (res.error) {
    throw new Error(`pnpm run ${script} failed\n${res.error.message}`);
  }
  return res;
}

function outputTail({ stdout, stderr }) {
  return `${stdout}\n${stderr}`.trim().split('\n').slice(-20).join('\n');
}

/**
 * web/ のテストランナー。args と env は JSON のレポートを file に書かせる指定で、files はレポートから
 * テストファイルごとの結果（file は絶対パス）を、errors はどのテストにも属さない失敗（読み込めないファイルなど）を取り出す
 */
const PLAYWRIGHT = {
  script: 'test:e2e',
  // vite preview がビルド済みの成果物を配信するので、ソースを変えたらビルドし直すまでテストに反映されない
  needsBuild: true,
  // --forbid-only: 新しいテストに test.only が残っていると、既存テストが実行されないまま通ってしまう
  args: () => ['--forbid-only', '--reporter=json'],
  env: (file) => ({ PLAYWRIGHT_JSON_OUTPUT_FILE: file }),
  files: ({ config, suites }) =>
    suites.map((suite) => {
      const result = { total: 0, failures: [], crashed: [] };
      const visit = ({ specs, suites: children = [] }, titles) => {
        for (const spec of specs) {
          for (const { status, results } of spec.tests) {
            result.total += 1;
            if (status !== 'unexpected') continue;
            result.failures.push(
              failureLine(
                [...titles, spec.title].join(' › '),
                results.at(-1)?.error?.message,
              ),
            );
          }
        }
        for (const child of children) visit(child, [...titles, child.title]);
      };
      visit(suite, []);
      return { file: path.resolve(config.rootDir, suite.file), ...result };
    }),
  errors: ({ errors }) => errors.map(({ message }) => message),
};

const VITEST = {
  script: 'test',
  needsBuild: false,
  args: (file) => ['--reporter=json', `--outputFile=${file}`],
  env: () => ({}),
  // file を除いて実行させる引数。vitest はテストに属さない失敗（未処理の例外）をレポートに載せず終了コードだけで伝えるので、
  // 既存テストがそれで落ちたのかを、新しいテストを除いた実行の終了コードで確かめるのに使う
  // --exclude は web/ からの相対パスの glob なので、file だけに当たるよう特殊文字をエスケープする。
  // --passWithNoTests: 新しいテストのほかにテストがなくても、既存テストが 0 件で通ったものとして進める
  exclude: (file) => [
    '--exclude',
    path.relative(webDir, file).replace(/[\\*?[\]{}()!+@|]/g, '\\$&'),
    '--passWithNoTests',
  ],
  files: ({ testResults }) =>
    testResults.map(({ name, status, message, assertionResults }) => {
      const failed = assertionResults.filter((a) => a.status === 'failed');
      return {
        file: name,
        total: assertionResults.length,
        failures: failed.map((a) =>
          failureLine(a.fullName, a.failureMessages[0]),
        ),
        // テストが 1 件も落ちていないのに失敗したファイルは、読み込みなどテストの外で落ちている
        crashed:
          status === 'failed' && failed.length === 0
            ? [failureLine(path.relative(root, name), message)]
            : [],
      };
    }),
  errors: () => [],
};

/** runner の script を extraArgs を足して実行し、終了コード・出力・レポートを返す。レポートは作業ツリーの外に書かせる */
function runForReport(runner, extraArgs = []) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'check-mutant-'));
  const file = path.join(dir, 'report.json');
  try {
    const res = pnpmRun(
      runner.script,
      [...extraArgs, ...runner.args(file)],
      runner.env(file),
    );
    if (!existsSync(file)) {
      throw new Error(
        `\`pnpm run ${runner.script}\` wrote no report\n${outputTail(res)}`,
      );
    }
    return { res, report: JSON.parse(readFileSync(file, 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function isNewTest(file) {
  return existsSync(file) && realpathSync(file) === newTest;
}

/**
 * runner のテストを extraArgs を足して 1 回実行し、新しいテストファイルの結果（added）とそれ以外の結果（existing）に分けて返す。
 * errors はどのテストにも属さない失敗。終了コードがレポートの合否と食い違う実行は、どのテストが落ちたのかを読めないので例外を投げる
 */
async function runWebTests(runner, extraArgs = []) {
  const { res, report } = runForReport(runner, extraArgs);
  // spawnSync の間はシグナルのハンドラーが動かないので、実行のたびに、届いていたシグナルで変異体を戻して終われるようにする
  await nextEventLoopTurn();
  const existing = { total: 0, failures: [], crashed: [] };
  const added = { total: 0, failures: [], crashed: [] };
  const files = runner.files(report);
  for (const { file, total, failures, crashed } of files) {
    const side = isNewTest(file) ? added : existing;
    side.total += total;
    side.failures.push(...failures);
    side.crashed.push(...crashed);
  }
  for (const side of [existing, added]) {
    side.success = side.failures.length + side.crashed.length === 0;
  }
  const errors = runner.errors(report).map((m) => failureLine('error', m));
  const success = existing.success && added.success && errors.length === 0;
  if ((res.status === 0) !== success) {
    throw new Error(
      `${webCommand(runner)} exited with ${res.status}, which does not match the test results in its report\n${outputTail(res)}`,
    );
  }
  const ranNewTest = files.some(({ file }) => isNewTest(file));
  return { success, existing, added, errors, ranNewTest };
}

function webCommand(runner) {
  return `\`pnpm --dir web run ${runner.script}\``;
}

// Playwright がテストの一覧を出せなかったときの診断。一覧にない新しいテストは vitest のテストとして扱うので、
// vitest も実行しなかったときに、Playwright のテストが読み込めなかった可能性を伝えるのに使う
let listFailure = [];

/** runner の全テストを実行する。新しいテストファイルが実行されなければ例外を投げる */
async function runAllWebTests(runner) {
  const all = await runWebTests(runner);
  if (all.errors.length === 0 && !all.ranNewTest) {
    throw new Error(
      [`${webCommand(runner)} does not run ${testArg}`, ...listFailure].join(
        '\n',
      ),
    );
  }
  return all;
}

/**
 * 既存テストと新しいテストの実行のしかた。
 * split は既存テスト（existing）と新しいテスト（added）を分けて実行する。added は、実行しなかったときは null。
 * all は全テストを実行する。結果は runTests と同じ形で、errors はどのテストにも属さない失敗
 */
function nodeSuite(existingTests) {
  return {
    needsBuild: false,
    async split() {
      const existing = await runTests(existingTests);
      return {
        existing,
        added: existing.success ? await runTests([newTest]) : null,
        errors: [],
      };
    },
    all: () => runTests([...existingTests, newTest]),
  };
}

function webSuite(runner) {
  return {
    needsBuild: runner.needsBuild,
    async split() {
      if (runner.exclude) {
        const { existing, ranNewTest } = await runWebTests(
          runner,
          runner.exclude(newTest),
        );
        // 新しいテストの失敗が混ざると、既存テストがテストの外で落ちたのかを終了コードから読めない
        if (ranNewTest) {
          throw new Error(
            `${webCommand(runner)} ran ${testArg} although it was excluded`,
          );
        }
        if (!existing.success) return { existing, added: null, errors: [] };
      }
      return runAllWebTests(runner);
    },
    async all() {
      const { success, existing, added, errors } = await runAllWebTests(runner);
      return {
        success,
        failures: [...existing.failures, ...added.failures],
        crashed: [...existing.crashed, ...added.crashed, ...errors],
      };
    },
  };
}

/** 新しいテストファイルの場所から、既存テストと新しいテストの実行のしかたを選ぶ（規則は --help） */
async function selectSuite() {
  const lintTests = globSync(lintTestPatterns(), { cwd: root }).map((f) =>
    realpathSync(path.resolve(root, f)),
  );
  if (
    lintTests.includes(newTest) ||
    !newTest.startsWith(`${webDir}${path.sep}`)
  ) {
    return nodeSuite(lintTests.filter((f) => f !== newTest));
  }
  // Playwright のテストかどうかは、テストの場所の規則の写しを持たないよう Playwright に一覧を出させて決める
  const { res, report } = runForReport(PLAYWRIGHT, ['--list']);
  const errors = PLAYWRIGHT.errors(report);
  if (res.status !== 0 || errors.length > 0) {
    listFailure = [
      `${webCommand(PLAYWRIGHT)} --list failed`,
      errors.join('\n') || outputTail(res),
    ];
  }
  if (PLAYWRIGHT.files(report).some(({ file }) => isNewTest(file))) {
    return webSuite(PLAYWRIGHT);
  }
  // 一覧を出せなかったときは、読み込めない Playwright のテストを vitest の既存テストで判定しないよう、
  // vitest が新しいテストを実行することを先に確かめる
  if (listFailure.length > 0) await runAllWebTests(VITEST);
  return webSuite(VITEST);
}

// 当たっている変異体のパッチ。当たっていなければ null
let applied = null;

/** 変異体を戻す。戻せなければ、当たったままであることを伝えて 1 で終える */
function revertMutant() {
  if (!applied) return;
  const res = git(['apply', '-R', applied]);
  if (res.status !== 0) {
    console.error(
      `Error: failed to revert the mutant. It is STILL APPLIED; revert it with \`git apply -R ${applied}\`\n${res.stderr}`,
    );
    process.exit(1);
  }
  applied = null;
}

// web/ のビルド済みの成果物が、変異体を当てたソースから作られていれば真
let builtFromMutant = false;

/** web/ をビルドする。成功すれば null を、失敗すれば出力の末尾（出力がなければ終了コード）を返す */
function build() {
  builtFromMutant = applied !== null;
  const res = pnpmRun('build');
  if (res.status === 0) return null;
  return (
    outputTail(res) || `\`pnpm --dir web run build\` exited with ${res.status}`
  );
}

/** 変異体を当てたソースから作った成果物が残っていれば、いまのソースでビルドし直す。変異体を戻してから呼ぶ */
function rebuildWithoutMutant() {
  if (!builtFromMutant) return;
  const failure = build();
  if (failure) {
    builtFromMutant = true;
    throw new Error(
      `failed to rebuild web/ without the mutant. Its build output is STILL BUILT FROM THE MUTANT; rebuild it with \`pnpm --dir web run build\`\n${failure}`,
    );
  }
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    revertMutant();
    try {
      rebuildWithoutMutant();
    } catch (err) {
      console.error(`Error: ${err.message}`);
    }
    process.exit(1);
  });
}

/** 変異体を 1 つ当てて確かめ、戻す。満たさないものがあればその理由を、kill されれば null を返す */
async function checkMutant(patch, suite) {
  const apply = git(['apply', patch]);
  if (apply.status !== 0) {
    return `the mutant does not apply\n${apply.stderr.trimEnd()}`;
  }
  applied = patch;

  try {
    if (suite.needsBuild) {
      const failure = build();
      await nextEventLoopTurn();
      if (failure) return `the build fails with the mutant applied\n${failure}`;
    }
    const { existing, added: killed, errors } = await suite.split();
    if (errors.length > 0) {
      return `the test run fails outside the tests with the mutant applied\n${listFailures({ failures: [], crashed: errors })}`;
    }
    if (!existing.success) {
      return `existing tests already catch the mutant; make another one\n${listFailures(existing)}`;
    }
    console.log(
      `ok: ${existing.total} existing tests pass with the mutant applied`,
    );

    if (killed.success) {
      return `the mutant is not killed: all ${killed.total} tests in the new test file pass with it applied`;
    }
    if (killed.failures.length === 0) {
      return `the mutant is not killed: no test in the new test file fails with it applied; only the file, a describe block or a hook fails\n${listFailures(killed)}`;
    }
    console.log(
      `ok: the new test file fails with the mutant applied\n${listFailures(killed)}`,
    );
    return null;
  } finally {
    revertMutant();
  }
}

/** 変異体なしで全テストが 2 回続けて通り、作業ツリーが before と同じなら null を、そうでなければ理由を返す */
async function checkWithoutMutants(suite, before) {
  for (const round of [1, 2]) {
    const all = await suite.all();
    if (!all.success) {
      return `tests fail without the mutant (run ${round} of 2)\n${listFailures(all)}`;
    }
  }
  console.log('ok: all tests pass twice without the mutant');

  if (snapshotTree() !== before) {
    return `the working tree differs from before the check\n${mustGit(['status', '--short'])}`;
  }
  console.log('ok: the working tree is the same as before the check');
  return null;
}

/**
 * すべての変異体を指定の順に確かめ、満たさないものがあればその理由を出す。満たさなかった変異体の引数を返す。
 * 変異体が 1 つのときの出力は、複数指定できるようになる前と同じにする（どの変異体の結果かの表示は複数のときだけ出す）
 */
async function checkMutants(suite) {
  const many = patches.length > 1;
  const notKilled = [];
  try {
    for (const [i, { arg, file }] of patches.entries()) {
      if (many) console.log(`Mutant ${i + 1} of ${patches.length}: ${arg}`);
      // 例外（レポートを判定に使えない実行など）もその変異体の結果とし、残りの変異体を確かめる
      const failure = await checkMutant(file, suite).catch(
        (err) => err.message,
      );
      if (failure) {
        notKilled.push(arg);
        console.error(`Error: ${many ? `${arg}: ` : ''}${failure}`);
      } else if (many) {
        console.log(`Mutant killed: ${arg}`);
      }
    }
  } finally {
    // kill された変異体がなく最後の確認をしないときも、変異体入りの成果物を残さない
    rebuildWithoutMutant();
  }
  if (many && notKilled.length > 0) {
    console.error(
      `Error: ${notKilled.length} of ${patches.length} mutants did not pass the check: ${notKilled.join(', ')}`,
    );
  }
  return notKilled;
}

/**
 * すべての変異体が kill され、最後の確認も通れば真を返す。
 * 最後の確認は kill された変異体の裏づけなので、1 つも kill されなければ行わない
 */
async function check() {
  // テストランナーにテストの一覧を出させるだけでテストファイルが読み込まれるので、その前の状態と比べる
  const before = snapshotTree();
  const suite = await selectSuite();
  const notKilled = await checkMutants(suite);
  if (notKilled.length === patches.length) return false;

  const failure = await checkWithoutMutants(suite, before);
  if (failure) console.error(`Error: ${failure}`);
  return notKilled.length === 0 && !failure;
}

// git の失敗などの例外も、理由を出して 1 で終える
const ok = await check().catch((err) => {
  console.error(`Error: ${err.message}`);
  return false;
});
if (!ok) process.exit(1);
console.log(
  `${patches.length > 1 ? `All ${patches.length} mutants killed` : 'Mutant killed'}. Confirm by reading the failures above that each test fails on the intended assertion.`,
);
process.exit(0);
