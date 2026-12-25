/**
 * scripts/check_mutant.mjs の、web/ の Playwright・vitest のテストの実行と、web/ のビルド。
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 本体から最初に 1 回受け取る値（setUpWebTests）。shared は本体が代入し直す値（headTest と knownFailures）を持つ、本体と共有する状態。
// newTest は --test のファイルの実体のパス、testArg は渡された --test の値、root と realRoot はリポジトリのルートとその実体のパス、
// webDir は web/ の絶対パス、baseName は --base の表示に使う名前、workingTree は作業ツリー（applied は当たっている変異体のパッチ）。
// 残りは本体の同名の関数
let shared;
let newTest;
let testArg;
let root;
let realRoot;
let webDir;
let baseName;
let workingTree;
let startRun;
let finishRun;
let nextEventLoopTurn;
let failureLine;
let frameIn;
let playwrightValues;
let ignoreKnownFailures;
let needsWorkingTree;
let listFailures;

/** 本体の値を受け取る。ほかの関数より先に 1 回呼ぶ */
export function setUpWebTests(values) {
  ({
    shared,
    newTest,
    testArg,
    root,
    realRoot,
    webDir,
    baseName,
    workingTree,
    startRun,
    finishRun,
    nextEventLoopTurn,
    failureLine,
    frameIn,
    playwrightValues,
    ignoreKnownFailures,
    needsWorkingTree,
    listFailures,
  } = values);
}

/** web/package.json の scripts の 1 つを実行する。web/ のテストもビルドも、コマンドの写しを持たないようここから呼ぶ */
function pnpmRun(script, args = [], env = {}) {
  return pnpm(['run', script], args, env);
}

/** web/ で pnpm の command を、args を足して実行する */
function pnpm(command, args, env) {
  const res = spawnSync('pnpm', ['--dir', webDir, ...command, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 2 ** 28,
  });
  if (res.error) {
    throw new Error(`pnpm ${command.join(' ')} failed\n${res.error.message}`);
  }
  return res;
}

export function outputTail({ stdout, stderr }) {
  return `${stdout}\n${stderr}`.trim().split('\n').slice(-20).join('\n');
}

/** Playwright のレポートの suite（titles は外側の describe の名前）にあるテストを、describe の名前を含む名前（name）をつけて順に返す */
function* playwrightTests({ specs, suites = [] }, titles) {
  for (const spec of specs) {
    const name = [...titles, spec.title].join(' › ');
    for (const test of spec.tests) yield { ...test, name };
  }
  for (const child of suites) {
    yield* playwrightTests(child, [...titles, child.title]);
  }
}

/**
 * web/ のテストランナー。args と env は JSON のレポートを file に書かせる指定で、files はレポートから
 * テストファイルごとの結果（file は絶対パス）を、errors はどのテストにも属さない失敗（読み込めないファイルなど）を取り出す
 */
export const PLAYWRIGHT = {
  script: 'test:e2e',
  // Playwright の webServer の起動時のビルドに任せると、変異体によるビルドの失敗が「テストの外の失敗」として
  // しか出ないので、先にビルドして「ビルドが壊れる変異体」と分けて伝える
  needsBuild: true,
  // --forbid-only: 新しいテストに test.only が残っていると、既存テストが実行されないまま通ってしまう
  args: () => ['--forbid-only', '--reporter=json'],
  // PLAYWRIGHT_SKIP_BUILD: いまのソースをビルドし終えているときだけ、起動時のビルド（web/playwright.config.ts）を省かせる。
  // そうでないときは、呼び出し元の環境変数の 1 を引き継がないよう 0 を渡す
  env: (file) => ({
    PLAYWRIGHT_JSON_OUTPUT_FILE: file,
    PLAYWRIGHT_SKIP_BUILD: isBuildCurrent() ? '1' : '0',
  }),
  // file だけを実行させる pnpm の command と、それに足す引数。
  // Playwright は絞り込みの引数を正規表現として絶対パスに当てるので、web/ からの相対パスの特殊文字をエスケープして渡す
  only: (file) => ({
    command: ['run', 'test:e2e'],
    args: [
      path
        .relative(webDir, file)
        .split(path.sep)
        .join('/')
        .replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'),
    ],
  }),
  files: ({ config, suites }) =>
    suites.map((suite) => {
      const file = path.resolve(config.rootDir, suite.file);
      const result = { total: 0, passed: [], failures: [], crashed: [] };
      for (const { name, status, results } of playwrightTests(suite, [])) {
        result.total += 1;
        // flaky（再試行で通った）は、失敗に数えないのと同じく通ったものとする。skipped は実行されていない
        if (status === 'expected' || status === 'flaky') {
          result.passed.push(name);
        }
        if (status !== 'unexpected') continue;
        // 再試行があれば、最後の実行の失敗を出す
        const error = results.at(-1)?.error;
        result.failures.push(
          failureLine(
            name,
            error?.message,
            // 同じ名前のテストを取り違えないよう、ファイルの中での順番も合わせる
            `${result.total}:${name}`,
            {
              at: frameIn(error?.stack, file),
              values: playwrightValues(error?.message),
            },
          ),
        );
      }
      return { file, ...result };
    }),
  errors: ({ errors }) => errors.map(({ message }) => message),
};

export const VITEST = {
  script: 'test',
  needsBuild: false,
  args: (file) => ['--reporter=json', `--outputFile=${file}`],
  env: () => ({}),
  // scripts の test は絞り込みを足しても全テストを実行する（絞り込みは、どれかに当たるファイルを選ぶ）ので、vitest を直に呼ぶ。
  // 絞り込みは、パスにその文字列を含むファイルを選ぶ
  only: (file) => ({
    command: ['exec', 'vitest', 'run'],
    args: [path.relative(webDir, file)],
  }),
  // files を除いて実行させる引数。vitest はテストに属さない失敗（未処理の例外）をレポートに載せず終了コードだけで伝えるので、
  // 既存テストがそれで落ちたのかを、新しいテストを除いた実行の終了コードで確かめるのに使う
  // --exclude は web/ からの相対パスの glob なので、files だけに当たるよう特殊文字をエスケープする。
  // --passWithNoTests: 新しいテストのほかにテストがなくても、既存テストが 0 件で通ったものとして進める
  exclude: (files) => [
    ...files.flatMap((file) => [
      '--exclude',
      path.relative(webDir, file).replace(/[\\*?[\]{}()!+@|]/g, '\\$&'),
    ]),
    '--passWithNoTests',
  ],
  files: ({ testResults }) =>
    testResults.map(({ name, status, message, assertionResults }) => {
      // 同じ名前のテストを取り違えないよう、id にはファイルの中での順番も合わせる
      const failed = assertionResults
        .map((a, index) => ({ ...a, index }))
        .filter((a) => a.status === 'failed');
      return {
        file: name,
        total: assertionResults.length,
        passed: assertionResults
          .filter((a) => a.status === 'passed')
          .map((a) => a.fullName),
        failures: failed.map((a) =>
          failureLine(
            a.fullName,
            a.failureMessages[0],
            `${a.index}:${a.fullName}`,
            // failureMessages は、文言にスタックが続く
            { at: frameIn(a.failureMessages[0], name) },
          ),
        ),
        // テストが 1 件も落ちていないのに失敗したファイルは、読み込みなどテストの外で落ちている。
        // message はファイル単位のエラー（ファイル直下のフックなど）で、テストの失敗と同時にも起こる
        crashed:
          status === 'failed' && (failed.length === 0 || message)
            ? [
                failureLine(
                  path.relative(root, name),
                  message,
                  // 変異体なしでも起きるエラーと、変異体で起きる別のエラーを取り違えないよう、文言も合わせる
                  `crashed:${message}`,
                ),
              ]
            : [],
      };
    }),
  errors: () => [],
};

/** runner の script（command があれば、代わりにその pnpm の command）を extraArgs を足して実行し、終了コード・出力・レポートを返す。レポートは作業ツリーの外に書かせる */
export function runForReport(
  runner,
  extraArgs = [],
  command = scriptCommand(runner),
) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'check-mutant-'));
  const file = path.join(dir, 'report.json');
  try {
    const res = pnpm(
      command,
      [...extraArgs, ...runner.args(file)],
      runner.env(file),
    );
    if (!existsSync(file)) {
      throw new Error(
        `\`pnpm ${command.join(' ')}\` wrote no report\n${outputTail(res)}`,
      );
    }
    return { res, report: JSON.parse(readFileSync(file, 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function isSameFile(file, other) {
  return existsSync(file) && realpathSync(file) === other;
}

export function isNewTest(file) {
  return isSameFile(file, newTest);
}

/**
 * runner のテストを extraArgs を足して（command があれば、その pnpm の command で）1 回実行し、新しいテストファイルの結果（added）とそれ以外の結果（existing）に分けて返す。
 * existing には headTest の結果を knownFailures を除いて含める。head は headTest の除く前の結果で、実行されなければ null。
 * seconds は実行にかかった秒数で、existing にも同じ値を入れる（added は null）。
 * errors はどのテストにも属さない失敗。終了コードがレポートの合否と食い違う実行は、どのテストが落ちたのかを読めないので例外を投げる
 */
async function runWebTests(
  runner,
  extraArgs = [],
  command = scriptCommand(runner),
) {
  const start = startRun();
  const { res, report } = runForReport(runner, extraArgs, command);
  const seconds = finishRun(start);
  // spawnSync の間はシグナルのハンドラーが動かないので、実行のたびに、届いていたシグナルで変異体を戻して終われるようにする
  await nextEventLoopTurn();
  // 1 回の実行で両方の結果が出るので、秒数は existing にだけ持たせる
  const existing = { total: 0, passed: [], failures: [], crashed: [], seconds };
  const added = {
    total: 0,
    passed: [],
    failures: [],
    crashed: [],
    seconds: null,
  };
  // 別のファイルの同じ名前のテストを取り違えないよう、id にファイルを含める
  const inFile = (file) => (f) => ({
    ...f,
    id: `${file}:${f.id}`,
    head: isSameFile(file, shared.headTest),
    file: path.relative(realRoot, file),
  });
  const files = runner.files(report).map((result) => ({
    ...result,
    failures: result.failures.map(inFile(result.file)),
    crashed: result.crashed.map(inFile(result.file)),
  }));
  const errors = runner.errors(report).map((m) => failureLine('error', m));
  // 終了コードと比べるのは、knownFailures を除く前のレポートの合否
  const reportSuccess =
    errors.length === 0 &&
    files.every((f) => f.failures.length + f.crashed.length === 0);
  if ((res.status === 0) !== reportSuccess) {
    throw new Error(
      `${webCommand(runner, command)} exited with ${res.status}, which does not match the test results in its report\n${outputTail(res)}`,
    );
  }
  for (const result of files) {
    const side = isNewTest(result.file) ? added : existing;
    // knownFailures の id はファイルを含むので、headTest の失敗だけが除かれる
    const { total, failures, crashed } = ignoreKnownFailures(result);
    side.total += total;
    side.passed.push(...result.passed);
    side.failures.push(...failures);
    side.crashed.push(...crashed);
  }
  for (const side of [existing, added]) {
    side.success = side.failures.length + side.crashed.length === 0;
  }
  const success = existing.success && added.success && errors.length === 0;
  const ranNewTest = files.some(({ file }) => isNewTest(file));
  const head =
    files.find(({ file }) => isSameFile(file, shared.headTest)) ?? null;
  return { success, existing, added, head, errors, ranNewTest, seconds };
}

/** runner の script を実行する pnpm の command */
function scriptCommand(runner) {
  return ['run', runner.script];
}

export function webCommand(runner, command = scriptCommand(runner)) {
  return `\`pnpm --dir web ${command.join(' ')}\``;
}

// Playwright がテストの一覧を出せなかったときの診断。一覧にない新しいテストは vitest のテストとして扱うので、
// vitest も実行しなかったときに、Playwright のテストが読み込めなかった可能性を伝えるのに使う
let listFailure = [];

/** Playwright がテストの一覧を出せなかったときの診断 lines を、runAllWebTests の例外に添えるよう覚える */
export function setListFailure(lines) {
  listFailure = lines;
}

/** runner の全テストを実行する。新しいテストファイルが実行されなければ例外を投げる */
export async function runAllWebTests(runner) {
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

/** files（新しいテストを含む）を除いて runner のテストを実行し、既存テストの結果を返す */
async function runWebTestsExcluding(runner, files) {
  const { existing, ranNewTest } = await runWebTests(
    runner,
    runner.exclude(files),
  );
  // 新しいテストの失敗が混ざると、既存テストがテストの外で落ちたのかを終了コードから読めない
  if (ranNewTest) {
    throw new Error(
      `${webCommand(runner)} ran ${testArg} although it was excluded`,
    );
  }
  return existing;
}

/**
 * 新しいテストを除いた実行の結果 first だけで既存テストが変異体を捕まえたと決まるなら、止める理由にする結果を返す。
 * 通ったか、落ちたのが headTest のテストだけなら（作業ツリーの版の同じ名前のテストと照合するために続ける）null を返す。
 * headTest のテストのほかの失敗は、後の実行で再現しなくても既存テストが捕まえたものとし、それだけを理由にする
 */
function caughtWithoutWorkingTree(first) {
  const certain = first.failures.filter(({ head }) => !head);
  const headTestsOnly =
    needsWorkingTree(first) && certain.length + first.crashed.length === 0;
  return first.success || headTestsOnly
    ? null
    : { ...first, failures: certain };
}

/** runner の新しいテストファイルだけを実行し、その結果（added）と、どのテストにも属さない失敗（errors）を返す。実行されなければ例外を投げる */
async function runOnlyNewWebTest(runner) {
  const { command, args } = runner.only(newTest);
  const { added, errors, ranNewTest, seconds } = await runWebTests(
    runner,
    args,
    command,
  );
  if (errors.length === 0 && !ranNewTest) {
    throw new Error(
      `${webCommand(runner, command)} ${args.join(' ')} does not run ${testArg}`,
    );
  }
  return { added: { ...added, seconds }, errors };
}

/** 変異体なしの実行の前に、要れば web/ をビルドする。失敗すれば例外を投げる */
async function buildWithoutMutant(runner) {
  const failure = await buildIfNeeded(runner);
  if (failure) {
    throw new Error(`the build fails without the mutant\n${failure}`);
  }
}

/** 変異体なしの実行に、どのテストにも属さない失敗 errors があれば例外を投げる */
function throwIfErrorsWithoutMutant(errors) {
  if (errors.length > 0) {
    throw new Error(
      `the test run fails outside the tests without the mutant\n${listFailures({ failures: [], crashed: errors })}`,
    );
  }
}

/** headTest のテストに、変異体なしでも落ちるもの（shared.knownFailures）があれば真 */
function hasKnownFailures() {
  return shared.knownFailures.size > 0;
}

export function webSuite(runner) {
  const stop = (existing) => ({ existing, added: null, errors: [] });
  return {
    needsBuild: runner.needsBuild,
    // 新しいテストを除いた実行（exclude があれば）と全テストの実行。knownFailures の失敗があれば、headTest も除いた実行が足される
    runs: () => (runner.exclude ? (hasKnownFailures() ? 2 : 1) : 0) + 1,
    async split() {
      if (!runner.exclude) return runAllWebTests(runner);
      const first = await runWebTestsExcluding(runner, [newTest]);
      const caught = caughtWithoutWorkingTree(first);
      if (caught) return stop(caught);
      let excludedSeconds = first.seconds;
      // headTest のテストが落ちると（knownFailures の失敗か、変異体による失敗）、その失敗で終了コードが決まり、
      // ほかの既存テストがテストの外で落ちたのかを読めない。そのときは headTest も除いた実行を足す
      if (hasKnownFailures() || !first.success) {
        const excluded = [newTest, shared.headTest];
        const others = await runWebTestsExcluding(runner, excluded);
        if (!others.success) return stop(others);
        excludedSeconds += others.seconds;
      }
      const all = await runAllWebTests(runner);
      // 既存テストは除いた実行で、新しいテストは全テストの実行で判定したものとして秒数を分ける
      return {
        ...all,
        existing: { ...all.existing, seconds: excludedSeconds },
        added: { ...all.added, seconds: all.seconds },
      };
    },
    selection: () => null,
    addedOnly: () => runOnlyNewWebTest(runner),
    final: () => ({
      async run() {
        const { success, existing, added, errors, seconds } =
          await runAllWebTests(runner);
        return {
          success,
          seconds,
          failures: [...existing.failures, ...added.failures],
          crashed: [...existing.crashed, ...added.crashed, ...errors],
        };
      },
    }),
    async withoutMutant() {
      await buildWithoutMutant(runner);
      if (runner.exclude) return runWebTestsExcluding(runner, [newTest]);
      const { existing, errors } = await runWebTests(runner);
      throwIfErrorsWithoutMutant(errors);
      return existing;
    },
    async head() {
      await buildWithoutMutant(runner);
      const { head, errors, seconds } = await runWebTests(runner);
      throwIfErrorsWithoutMutant(errors);
      if (!head) {
        throw new Error(
          `${webCommand(runner)} does not run ${path.relative(root, shared.headTest)}, the copy of the ${baseName} version of ${testArg}`,
        );
      }
      return { ...head, seconds };
    },
  };
}

// web/ のビルド済みの成果物が、変異体を当てたソースから作られていれば真
let builtFromMutant = false;

// web/ の成果物を最後に作り終えたビルドのソースに当たっていた変異体のパッチ（なければ null）。
// この実行でビルドしていないか、最後のビルドが失敗していれば NOT_BUILT
const NOT_BUILT = Symbol('not built');
let builtWith = NOT_BUILT;

/** web/ の成果物が、いまのソース（当たっている変異体を含む）をこの実行でビルドし終えたものなら真。web/ のテストは作業ツリーの中で確かめる */
function isBuildCurrent() {
  return builtWith === workingTree.applied;
}

/** web/ をビルドする。成功すれば null を、失敗すれば出力の末尾（出力がなければ終了コード）を返す */
function build() {
  builtFromMutant = workingTree.applied !== null;
  builtWith = NOT_BUILT;
  const res = pnpmRun('build');
  if (res.status === 0) {
    builtWith = workingTree.applied;
    return null;
  }
  return (
    outputTail(res) || `\`pnpm --dir web run build\` exited with ${res.status}`
  );
}

/** needsBuild が真なら web/ をビルドする。失敗すれば build と同じく失敗の内容を、そうでなければ null を返す */
export async function buildIfNeeded({ needsBuild }) {
  if (!needsBuild) return null;
  const failure = build();
  // spawnSync の間に届いていたシグナルのハンドラーを動かす
  await nextEventLoopTurn();
  return failure;
}

/** 変異体を当てたソースから作った成果物が残っていれば、いまのソースでビルドし直す。変異体を戻してから呼ぶ */
export function rebuildWithoutMutant() {
  if (!builtFromMutant) return;
  const failure = build();
  if (failure) {
    builtFromMutant = true;
    throw new Error(
      `failed to rebuild web/ without the mutant. Its build output is STILL BUILT FROM THE MUTANT; rebuild it with \`pnpm --dir web run build\`\n${failure}`,
    );
  }
}
