#!/usr/bin/env node

/**
 * docs/testing.md の手順 2〜4 のうち、実行結果で判定できる部分を確かめる CLI。
 * 変異体のパッチを 1 つずつ当て、既存テストが通り新しいテストが落ちることを確かめてから、パッチを戻す。
 * scripts/ などの node --test のテストと、web/ の Playwright・vitest のテストを扱う。
 * node --test のテストは作業ツリーの写しの中で確かめ、作業ツリーを書き換えない（web/ のテストは作業ツリーの中で確かめる）。
 * 写しの中で確かめる変異体が 2 つ以上あれば、--jobs の数までの写しで並行に確かめる。
 * 既存テストがすべて通った結果は保存し、条件の変わらない次の実行では既存テストを実行しない。
 * --only を渡すと、kill の確認の代わりに、変異体ごとに名前がパターンに合うテストだけを実行して落ちるかどうかを出す。
 * --precheck-only に --with-existing-tests を足すと、変異体を当てる前の検査に続けて、関係する既存テストを変異体なしで 1 回だけ実行する。
 *
 * 使い方は `node scripts/check_mutant.mjs --help`（要点）と `--help-full`（規則の全文）で確かめる。
 *
 * 分けたモジュール:
 * - check_mutant_usage.mjs: 使い方の文面（--help・--help-full）、引数の定義、文面と本体の両方が使う定数。
 * - check_mutant_reuse.mjs: 既存テストの通過結果の保存と再利用。
 * - check_mutant_web.mjs: web/ の Playwright・vitest のテストの実行と、web/ のビルド。
 */

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  globSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from 'node:test';
import { setImmediate as immediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { inspect, stripVTControlCharacters } from 'node:util';
import {
  dropReusableWithOtherTests,
  keepKill,
  loadPassed,
  passed,
  reusableKill,
  savePassed,
  setUpPassedResults,
} from './check_mutant_reuse.mjs';
import {
  BASE_AT_FORK,
  DEFAULT_JOBS,
  editedNote,
  NO_EDIT_NOTE,
  OPTIONS,
  SHOWN_VALUE_CONTEXT,
  SHOWN_VALUE_LENGTH,
  STALL_SECONDS,
  usage,
} from './check_mutant_usage.mjs';
import {
  buildIfNeeded,
  isNewTest,
  outputTail,
  PLAYWRIGHT,
  rebuildWithoutMutant,
  runAllWebTests,
  runForReport,
  setListFailure,
  setUpWebTests,
  VITEST,
  webCommand,
  webSuite,
} from './check_mutant_web.mjs';
import {
  parseOrExit,
  parseStrictArgs,
  requireOption,
  toInteger,
} from './cli_args.mjs';
import { createMutantPatch } from './mutant_patch.mjs';

/**
 * --only の値を、node --test の --test-name-pattern と同じ規則で正規表現にする（/<正規表現>/<フラグ> の形ならその中身とフラグ）。
 * 変異体を当てる前に誤りを伝えるよう、正規表現として読めなければ例外を投げる
 */
function toNamePattern(value) {
  const [, source = value, flags = ''] = /^\/(.*)\/([a-z]*)$/.exec(value) ?? [];
  try {
    return new RegExp(source, flags);
  } catch (err) {
    throw new Error(
      `'--only' must be a regular expression, got '${value}': ${err.message}`,
    );
  }
}

/** 引数を解釈する。不明な引数、値の空の引数、--patch と --mutants の両方の欠け、--test の欠け、--jobs の範囲外、正規表現でない --only、--precheck-only のない --with-existing-tests では例外を投げる */
function parseCommandLine(argv) {
  const { values } = parseStrictArgs(argv, OPTIONS);
  if (values.help || values['help-full']) {
    return { help: true, helpFull: values['help-full'] ?? false };
  }
  const patchArgs = values.patch ?? [];
  const mutantsArg = values.mutants;
  if (patchArgs.length === 0 && !mutantsArg) {
    throw new Error("One of '--patch' and '--mutants' is required");
  }
  // 変異体の確認に足されたものとして読み飛ばすと、既存テストを確かめたつもりの実行になる
  if (values['with-existing-tests'] && !values['precheck-only']) {
    throw new Error(
      "Option '--with-existing-tests' can be given only with '--precheck-only'",
    );
  }
  return {
    patchArgs,
    mutantsArg,
    testArg: requireOption(values, 'test'),
    baseArg: values.base,
    jobs: toInteger('jobs', values.jobs ?? String(DEFAULT_JOBS), { min: 1 }),
    skipFinalCheck: values['skip-final-check'] ?? false,
    onlyArg: values.only,
    onlyPattern: values.only === undefined ? null : toNamePattern(values.only),
    precheckOnly: values['precheck-only'] ?? false,
    withExistingTests: values['with-existing-tests'] ?? false,
  };
}

const {
  patchArgs,
  mutantsArg,
  testArg,
  baseArg,
  jobs,
  skipFinalCheck,
  onlyArg,
  onlyPattern,
  precheckOnly,
  withExistingTests,
} = parseOrExit(parseCommandLine, usage);

// exit を呼んだ後は、その返した Promise。呼ぶまでは null
let exiting = null;

// 始めたテストの実行の回数と、実行全体の秒数の行（noteTotal）を出したかどうか
let runsStarted = 0;
let totalNoted = false;

/** テストの実行を 1 回始めたことを数え、始めた時刻（performance.now() の値）を返す */
function startRun() {
  runsStarted += 1;
  return performance.now();
}

/**
 * テストを 1 回以上実行していれば、実行全体の秒数を 1 行出す（規則は SECONDS_USAGE）。1 回の実行で 1 行だけ出す。
 * performance.now() は起動からのミリ秒
 */
function noteTotal() {
  if (runsStarted === 0 || totalNoted) return;
  totalNoted = true;
  const fixed = process.env.CHECK_MUTANT_TEST_SECONDS;
  const seconds = fixed
    ? Number(fixed) * runsStarted
    : performance.now() / 1000;
  console.log(`note: total ${Math.round(seconds)} s`);
}

/**
 * 標準出力と標準エラーへの書き込みを終えてから code で終える。実行全体の秒数の行をまだ出していなければ、先に出す（noteTotal）。
 * 出力先がパイプだと書き込みは非同期で、書き終える前に process.exit を呼ぶと、長い出力の末尾（結論の行）が切れる。
 * 返す Promise は解決しないので、await した呼び出し元は先へ進まない。2 回目からの呼び出しは、最初の code のまま待つ。
 * 読み手が読むのをやめたパイプへの書き込みは終わらないので、待っている間に届いたシグナルでは、ハンドラーが待たずに終える
 */
function exit(code) {
  if (exiting === null) noteTotal();
  exiting ??= new Promise(() =>
    process.stdout.write('', () =>
      process.stderr.write('', () => process.exit(code)),
    ),
  );
  return exiting;
}

/**
 * spawnSync の間に届いていたシグナルのハンドラーが動けるよう、イベントループに制御を返す。
 * ハンドラーが変異体を戻して exit を呼んだら、書き込みを待って終えるまでの間に、呼び出し元を先へ進めない
 */
async function nextEventLoopTurn() {
  await immediate();
  await exiting;
}

// 存在しないファイルは引数の書き方の誤りではなく、使い方を読んでも直せない。
// 出力の末尾だけを読んでも理由が見えるよう、使い方の全文は出さない
const missingFile = [...patchArgs, mutantsArg ?? [], testArg]
  .flat()
  .find((file) => !existsSync(file));
if (missingFile) {
  console.error(
    `Error: File not found: ${missingFile}\n詳しくは node scripts/check_mutant.mjs --help`,
  );
  await exit(1);
}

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

// lintSteps が読んだ手順。まだ読んでいなければ null
let lintStepsRead = null;

/**
 * mise.toml の lint:* のタスクの手順のうち、コマンドで書かれたもの。lint と同じコマンドを使うため、写しを持たずに mise から読む。
 * このスクリプトと同じリポジトリの mise.toml を読むよう、スクリプトの場所で実行する
 */
function lintSteps() {
  lintStepsRead ??= JSON.parse(
    mustRun('mise', ['tasks', 'ls', '--no-global', '--hidden', '--json'], {
      cwd: import.meta.dirname,
    }),
  )
    .filter(({ name }) => name.startsWith('lint:'))
    .flatMap(({ run }) => run)
    .filter((step) => typeof step === 'string');
  return lintStepsRead;
}

/** mise.toml の lint:* のタスクが `node --test` に渡すテストのパターン。lint と同じテストを既存テストとして実行するのに使う */
function lintTestPatterns() {
  const commands = lintSteps().filter((step) =>
    step.startsWith('node --test '),
  );
  if (commands.length === 0) {
    throw new Error("mise.toml's lint:* tasks have no `node --test` step");
  }
  // パターンは、シェルではなく node が展開するよう単一引用符で囲まれている。
  // パターンの前の --test-reporter=<名前> は、表示の形式だけを決め、選ばれるテストを変えないので読み飛ばす。
  // それ以外の引数（ほかのオプションを含む）があれば、lint と同じテストを選べないので読まずに止める
  return commands.flatMap((command) => {
    const args = command.slice('node --test '.length);
    if (
      !/^[ \t]*(?:--test-reporter=[\w./@-]+[ \t]+)?'[^'-][^']*'(?:[ \t]+'[^'-][^']*')*[ \t]*$/.test(
        args,
      )
    ) {
      throw new Error(
        `cannot read the test patterns from mise.toml's lint:* step \`${command}\`; write single-quoted patterns, optionally preceded by one \`--test-reporter=<name>\`, and no other options`,
      );
    }
    return [...args.matchAll(/'([^']+)'/g)].map(([, pattern]) => pattern);
  });
}

const root = await mustGitOrExit(['rev-parse', '--show-toplevel']);
// 既存テストから取り除くときに git やテストランナーが返すパスと一致するよう、シンボリックリンクを解決しておく
const newTest = realpathSync(testArg);
const realRoot = realpathSync(root);
const webDir = path.join(realRoot, 'web');
// 既存テストとして実行する --test のファイルの版を読むコミット（--base がなければ HEAD）と、その表示
const baseCommit = await resolveBaseOrExit();
const baseName = baseArg ?? 'HEAD';

/** --base の値をコミットに解決する。解決できなければ、変異体を当てる前に理由を出して 1 で終える */
async function resolveBaseOrExit() {
  if (baseArg === undefined) return 'HEAD';
  // ^{commit}: コミットでないもの（tree、blob）を通さない
  const res = git([
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${baseArg}^{commit}`,
  ]);
  if (res.status === 0) return res.stdout.trim();
  console.error(
    `Error: --base: '${baseArg}' is not a commit; no mutant was applied and no test was run`,
  );
  return exit(1);
}

async function mustGitOrExit(args) {
  try {
    return mustRun('git', args, { cwd: process.cwd() });
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return exit(1);
  }
}

// 変異体を当ててテストを実行する場所。dir はそのディレクトリ、applied は当たっている変異体のパッチ（なければ null）
const workingTree = { dir: realRoot, applied: null };

// 作業ツリーの写し（規則は --help-full）。上に加えて、parent は写しを置く一時ディレクトリ、env は写しの中の git に渡す環境変数。
// 空なら、作業ツリーの中で行う
const workCopies = [];

/** 変異体を当ててテストを実行する場所のすべて。写しがあれば写し、なければ作業ツリー */
function places() {
  return workCopies.length > 0 ? workCopies : [workingTree];
}

/** 作業ツリーの file（絶対パス）の、place でのパス */
function inPlace(place, file) {
  return path.join(place.dir, path.relative(realRoot, file));
}

/** file が place の中のパスなら place からの相対パスを、そうでなければ file をそのまま返す */
function fromPlace(place, file) {
  return file?.startsWith(`${place.dir}${path.sep}`)
    ? path.relative(place.dir, file)
    : file;
}

/** place で git を実行する */
function gitIn(place, args) {
  return git(args, { cwd: place.dir, env: place.env });
}

/** 作業ツリーの写しをすべて消す。git worktree list の項目も残さない */
function removeWorkCopies() {
  for (const { parent, dir } of workCopies.splice(0)) {
    git(['worktree', 'remove', '--force', dir]);
    // rmSync はシンボリックリンクをたどらないので、web/node_modules のリンク先は消えない
    rmSync(parent, { recursive: true, force: true });
  }
}
// 例外やシグナルで終えるときも残さない
process.on('exit', removeWorkCopies);

/**
 * 作業ツリーの写しを 1 つ作り、workCopies に足す。内容は、いまの作業ツリーの追跡しているファイルと
 * 無視対象でない未追跡のファイル。インデックスは HEAD の内容にする（ステージの状態は写さない）。
 * git の操作（HEAD を読むテストなど）が作業ツリーと同じに動くよう、同じリポジトリの worktree にする
 */
function createWorkCopy() {
  // テストランナーが返すパスと一致するよう、シンボリックリンクを解決しておく
  const parent = realpathSync(
    mkdtempSync(path.join(os.tmpdir(), 'check-mutant-tree-')),
  );
  const dir = path.join(parent, 'tree');
  // 呼び出し元がもとの作業ツリーのインデックスなどを環境変数で指していても（git のフックの中など）、写しを操作させる
  const local = mustGit(['rev-parse', '--local-env-vars']).split('\n');
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !local.includes(key)),
  );
  // 作っている途中で終えるときも消されるよう、先に入れる
  const copy = { parent, dir, env, applied: null };
  workCopies.push(copy);
  // --no-checkout: ファイルは作業ツリーから写す。post-checkout フックも動かさない
  mustGit(['worktree', 'add', '--quiet', '--detach', '--no-checkout', dir]);
  mustGit(['read-tree', 'HEAD'], { cwd: dir, env });
  const modules = path.join(webDir, 'node_modules');
  const files = mustGit([
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
  ])
    .split('\0')
    .filter(Boolean)
    .map((file) => path.join(realRoot, file))
    // リンクの web/node_modules は無視対象にならず、ここに出る。下でリンクにする
    .filter((file) => file !== modules);
  // --test のファイルは、無視対象でも写す。重複は、マージの途中のファイルと合わせて除く
  for (const file of new Set([...files, newTest])) {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    const copied = inPlace(copy, file);
    // 作業ツリーで消したファイルと、ディレクトリ（サブモジュール、入れ子のリポジトリ）は写さない
    if (stat?.isSymbolicLink()) {
      mkdirSync(path.dirname(copied), { recursive: true });
      symlinkSync(readlinkSync(file), copied);
    } else if (stat?.isFile()) {
      mkdirSync(path.dirname(copied), { recursive: true });
      // 実行権限も写る
      copyFileSync(file, copied);
    }
  }
  // scripts/ の CLI とテストが読む依存。無視対象なので写しにはなく、入れ直すと時間がかかるのでリンクにする
  if (existsSync(modules)) {
    mkdirSync(inPlace(copy, webDir), { recursive: true });
    symlinkSync(modules, inPlace(copy, modules));
  }
}

// --mutants の変異体のパッチを置く一時ディレクトリ（作業ツリーの外）。作っていなければ null
let mutantsDir = null;
// 変異体を戻せなかったら真。利用者が戻すのに使うパッチを消さない
let keepMutantsDir = false;
// 例外やシグナルで終えるときも残さない
process.on('exit', () => {
  if (mutantsDir && !keepMutantsDir) {
    rmSync(mutantsDir, { recursive: true, force: true });
  }
});

/**
 * --mutants の JSON を読み、要素ごとにパッチを mutantsDir に作って、patch の要素と同じ形で返す。
 * パッチを作れない要素は、file の代わりにその理由を error に入れる（exitIfInvalidMutants がまとめて出して終える）。
 * JSON として読めない、または 1 つ以上の要素のある配列でなければ、理由を出して 1 で終える
 */
async function mutantsFromJson() {
  let definitions;
  try {
    definitions = JSON.parse(readFileSync(mutantsArg, 'utf8'));
  } catch (err) {
    console.error(
      `Error: cannot read the mutants from ${mutantsArg}
${err.message}`,
    );
    await exit(1);
  }
  if (!Array.isArray(definitions) || definitions.length === 0) {
    console.error(
      `Error: ${mutantsArg} is not a JSON array of one or more { "file", "old", "new" }`,
    );
    await exit(1);
  }
  mutantsDir = mkdtempSync(path.join(os.tmpdir(), 'check-mutant-mutants-'));
  /** definitions の i 番目の要素の変異体 */
  const fromDefinition = (definition, i) => {
    const { file, old: oldText, new: newText } = definition ?? {};
    const isText = (value) => typeof value === 'string' && value !== '';
    // new は空文字列でもよい（old を消す変異体）
    if (!isText(file) || !isText(oldText) || typeof newText !== 'string') {
      return {
        arg: `#${i + 1}/${definitions.length}`,
        error:
          'the mutant is not an object with non-empty strings "file" and "old" and a string "new" ("new" may be "")',
      };
    }
    const arg = `#${i + 1}/${definitions.length} ${file}`;
    try {
      const { patch } = createMutantPatch({
        root: realRoot,
        file: path.resolve(realRoot, file),
        label: file,
        oldText,
        newText,
      });
      const patchFile = path.join(mutantsDir, `${i + 1}.diff`);
      writeFileSync(patchFile, patch);
      return { arg, file: patchFile };
    } catch (err) {
      return { arg, error: err.message };
    }
  };
  const made = [];
  for (const [i, definition] of definitions.entries()) {
    made.push(fromDefinition(definition, i));
    // パッチを作る spawnSync の間はシグナルのハンドラーが動かないので、要素ごとに、届いていたシグナルで終われるようにする
    await nextEventLoopTurn();
  }
  return made;
}

/**
 * 実行の前後で比べる状態: HEAD、ステージの状態、インデックスの内容、作業ツリーの内容（未追跡ファイルの中身を含む）。
 * 作業ツリーの内容は .claude/skills/finish/scripts/finish.sh の snapshot と同じく、インデックスの複写に全ファイルを足した tree で表す
 */
function snapshotTree() {
  return withWorkingTreeIndex((env) =>
    [
      mustGit(['rev-parse', 'HEAD']),
      mustGit(['status', '--short', '--untracked-files=all']),
      mustGit(['write-tree']),
      mustGit(['write-tree'], { env }),
    ].join('\n'),
  );
}

/**
 * インデックスの複写に作業ツリーの全ファイル（無視対象を除く）を足し、それを指す環境変数を use に渡して、その戻り値を返す。
 * 複写は終えるときに消す
 */
function withWorkingTreeIndex(use) {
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
    return use(env);
  } finally {
    rmSync(env.GIT_INDEX_FILE, { force: true });
  }
}

// 既存テストの通過結果の保存と再利用（check_mutant_reuse.mjs）に、本体の値を渡す
setUpPassedResults({
  realRoot,
  newTest,
  testArg,
  mustGit,
  withWorkingTreeIndex,
  importedPaths,
});

// 残りの見込みがこの秒数以上なら、バックグラウンドで実行するよう伝える
const NOTE_SECONDS = 120;

// 残りの見込みを出すための数え上げ。total は行うテストの実行の回数を返す関数、
// first は最初の回にかかった秒数（まだなら null）、hold は真なら最初の回が済んでも見込みを出さずに待つ。
// 回数を数えられる（planRemaining）までは null で、見込みを出さない
let remaining = null;

/**
 * start（performance.now() の値）からの秒数。CHECK_MUTANT_TEST_SECONDS があれば、代わりにその値を返す
 * （check_mutant_test_helpers.mjs の setRunSeconds が、マシンの負荷によらず同じ秒数と見込みを確かめるのに使う）
 */
function secondsSince(start) {
  const fixed = process.env.CHECK_MUTANT_TEST_SECONDS;
  return fixed ? Number(fixed) : (performance.now() - start) / 1000;
}

/** ok: の行に添える、テストの実行にかかった秒数の表示。実行しなかった（seconds が null）なら空文字列 */
function took(seconds) {
  return seconds === null ? '' : ` (${Math.round(seconds)} s)`;
}

/**
 * 残りの見込み（残りの実行の回数 × 最初の回の秒数。回数の数え方は planRemaining）が NOTE_SECONDS 以上なら 1 行出す。
 * 最初の回が済んだ時点で 1 回だけ呼ぶので、残りは全体から 1 回を引いた数
 */
function noteRemaining() {
  const estimate = (remaining.total() - 1) * remaining.first;
  if (estimate < NOTE_SECONDS) return;
  console.log(
    `note: about ${Math.round(estimate / 60)} min remaining; run in the background`,
  );
  // 最後の確認を行わない実行は、作業ツリーを比べない
  if (!skipFinalCheck) console.log(NO_EDIT_NOTE);
}

/**
 * start に始めたテストの実行が終わったことを数え、かかった秒数を返す。
 * テストを実際に実行した最初の回なら、残りの見込みを出す（hold が真なら、呼び出し元が後で出す）
 */
function finishRun(start) {
  const seconds = secondsSince(start);
  if (!remaining) return seconds;
  if (remaining.first === null) {
    remaining.first = seconds;
    if (!remaining.hold) noteRemaining();
  }
  return seconds;
}

/** node:test の実行のイベントが、実行されて通ったテスト（describe ではなく、skip でも todo でもない）なら真 */
function isPassedTest(type, data) {
  return (
    type === 'test:pass' &&
    data.details.type === 'test' &&
    // 理由のない skip・todo は true、理由があればその文字列（空文字列もある）
    data.skip === undefined &&
    data.todo === undefined
  );
}

/** node:test の実行のイベントが、テスト（describe ではなく、ファイルそのものでもない）1 件の結果なら真。skip と todo も数える */
function isTestResult(type, data) {
  return (
    (type === 'test:pass' || type === 'test:fail') &&
    data.details.type === 'test' &&
    // ファイルそのものの結果には entryFile がない
    Boolean(data.entryFile)
  );
}

/**
 * node:test の test:fail のイベントが、テスト自体の失敗ではないものなら真: ファイルが実行できなかった
 * （entryFile のない失敗が 1 件届く）、describe やフックが落ちた、フックが落ちて取り消された
 */
function isCrash(data) {
  return (
    !data.entryFile ||
    data.details.type !== 'test' ||
    ['hookFailed', 'cancelledByParent'].includes(
      data.details.error?.failureType,
    )
  );
}

/** このプロセスの子孫のプロセスを、いまあるものすべて終了させる。node:test の run() は、テストファイルごとの子プロセスを呼び出し元に渡さないので、プロセスの一覧からたどる */
function killDescendants() {
  const { stdout } = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], {
    encoding: 'utf8',
  });
  const children = Map.groupBy(
    (stdout ?? '').split('\n').map((line) => line.trim().split(/\s+/)),
    ([, ppid]) => Number(ppid),
  );
  const pids = [process.pid];
  for (const parent of pids) {
    for (const [pid] of children.get(parent) ?? []) {
      pids.push(Number(pid));
      try {
        process.kill(Number(pid), 'SIGKILL');
      } catch {
        // 一覧を取った後に終了したプロセス（ps そのものなど）
      }
    }
  }
}

/**
 * place でのテストの実行が、結果を返さず止まったときの後始末（規則は STALLED_USAGE）。running は実行中のテストファイル（place からの相対パス）。
 * テストのプロセスを終了させ、理由を出し、変異体を戻して 1 で終える。並行に確かめているほかの写しのテストも終了させる
 */
function stopStalledRun(running, place) {
  killDescendants();
  const mutant = mutants.find(({ file }) => file === place.applied);
  console.error(
    `Error: no test result from ${running.join(', ')} for ${STALL_SECONDS} s${mutant ? ` with the mutant ${mutant.arg} applied` : ''}`,
  );
  revertAndExit();
}

/**
 * place でのテストの実行を、結果が STALL_SECONDS 秒のあいだ 1 件も届かなければ stopStalledRun で終えるよう見張る。
 * 呼び出し元は、node:test の実行のイベントを see に渡し、実行が終わったら stop を呼ぶ
 */
function watchForStall(place) {
  // 実行中のテストファイル。ファイルそのものの test:dequeue で始まり、test:complete で終わる（どちらにも entryFile がない）
  const running = new Set();
  let timer;
  const waitForResult = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => stopStalledRun([...running], place),
      STALL_SECONDS * 1000,
    );
  };
  waitForResult();
  return {
    see(type, data) {
      // test:pass と test:fail は、並行に実行したファイルのうち先のファイルが終わるまで届かないので、テストが終わった時点で届く test:complete で計り直す
      if (type === 'test:complete') waitForResult();
      if (data.entryFile || data.nesting !== 0) return;
      const file = fromPlace(place, data.file);
      if (type === 'test:dequeue') running.add(file);
      if (type === 'test:complete') running.delete(file);
    },
    stop: () => clearTimeout(timer),
  };
}

/** place での node:test の実行の test:fail のイベント data から、落ちたテスト（failureLine の値）を作る */
function nodeFailureLine(place, data) {
  const local = (file) => fromPlace(place, file);
  const error = data.details.error;
  const name = local(data.name);
  const line = failureLine(
    name,
    error?.cause?.message ?? error?.message,
    // 同じ名前のテストを取り違えないよう、場所も合わせる。file は共通のヘルパーの中のこともあるので、実行したファイルも合わせる
    `${local(data.entryFile)}:${local(data.file)}:${data.line}:${data.column}:${name}`,
    {
      // data.line はテストの定義の行なので、落ちたアサーションの行はスタックから読む
      at: frameIn(error?.cause?.stack, data.entryFile),
      values: shownValues(error?.cause),
    },
  );
  line.head = isHeadTest(place, data.entryFile);
  // 読み込めないファイルの失敗には entryFile がなく、file がそのテストファイルを指す
  line.file = local(data.entryFile ?? data.file) ?? null;
  return line;
}

/** node:test の実行のイベントがテスト 1 件の結果なら、その名前 name を runTests の結果 result の passed・names と matched に数える */
function recordTest(result, type, data, name) {
  if (isPassedTest(type, data)) result.passed.push(name);
  if (!isTestResult(type, data)) return;
  result.matched += 1;
  result.names.push(name);
}

/**
 * files のテストを実行する。success は `node --test` の合否と同じ。
 * failures は落ちたテスト、crashed は実行できなかったファイルと、落ちた describe・フック。
 * passed は実行されて通ったテストの名前（skip と todo は実行されていないものとして含めない）。
 * names は結果の届いたテストすべての名前（落ちたテスト、skip、todo を含む）。
 * seconds は実行にかかった秒数で、files が空で実行しなかったときは null。
 * namePattern を渡すと、名前がそれに合うテストだけを実行する。matched は、結果の届いたテストの件数
 * （合うテストのないファイルは、ファイルそのものが通ったテストとして届き total に数えられるので、それを除いて数える）。
 * テストの結果が STALL_SECONDS 秒のあいだ 1 件も届かなければ、stopStalledRun で終える
 */
async function runTests(files, place, namePattern = undefined) {
  // 前の実行の間にシグナルが届いていたら、次の実行を始めない
  await exiting;
  const result = {
    success: true,
    total: 0,
    matched: 0,
    passed: [],
    names: [],
    failures: [],
    crashed: [],
    seconds: null,
  };
  if (files.length === 0) return result;
  const start = startRun();
  // ある写しで決めた knownFailures を、ほかの写しの同じテストと照合できるよう、id と名前にある place の中のパスは相対パスにする。
  // 実行できなかったファイルの失敗は、run に渡したパスが名前になる。通ったテストの名前も、落ちたテストの名前と照合できるよう同じにする
  const local = (file) => fromPlace(place, file);
  const stall = watchForStall(place);
  for await (const { type, data } of run({
    files: files.map((file) => inPlace(place, file)),
    cwd: place.dir,
    concurrency: true,
    testNamePatterns: namePattern,
  })) {
    stall.see(type, data);
    // file のない summary が全ファイルの集計
    if (type === 'test:summary' && !data.file) {
      result.success = data.success;
      result.total = data.counts.tests;
    }
    recordTest(result, type, data, local(data.name));
    if (type !== 'test:fail') continue;
    // todo の失敗は node --test が合格として扱う。subtestsFailed は中のテストの失敗を繰り返すだけ
    if (data.todo || data.details.error?.failureType === 'subtestsFailed') {
      continue;
    }
    const line = nodeFailureLine(place, data);
    (isCrash(data) ? result.crashed : result.failures).push(line);
  }
  stall.stop();
  // 止まったテストのプロセスを終了させた後に届く結果で、判定を進めない
  await exiting;
  result.seconds = finishRun(start);
  return result;
}

/**
 * stack のうち、file（テストファイルの絶対パス）を指す最初のフレームの `<行>:<列>`。落ちたアサーションの位置にあたる。
 * そのフレームがなければ（テストに属さない失敗、スタックのない例外など）null
 */
function frameIn(stack, file) {
  if (typeof stack !== 'string' || !file) return null;
  // ES モジュールのフレームは file: の URL、それ以外（vitest、Playwright）はパスで載る
  const targets = [file, pathToFileURL(file).href];
  for (const line of stripVTControlCharacters(stack).split('\n')) {
    const frame = /^\s+at (.*):(\d+):(\d+)\)?$/.exec(line);
    if (!frame) continue;
    const [, where, row, column] = frame;
    // フレームは `at <関数名> (<場所>)` か `at <場所>`（async などの語が前につくことがある）
    const isAt = (t) =>
      where === t || where.endsWith(`(${t}`) || where.endsWith(` ${t}`);
    if (targets.some(isAt)) {
      return `${row}:${column}`;
    }
  }
  return null;
}

/** value を 1 行に収めた表示 */
function oneLine(value) {
  // breakLength: Infinity でも、複数行の文言を持つ値（Error など）は改行を含む
  return inspect(value, { breakLength: Infinity }).replace(/\s*\n\s*/g, ' ');
}

/** text の start 文字目から SHOWN_VALUE_LENGTH 文字を切り出す。前後を省いたら、その側に … を添える */
function clip(text, start = 0) {
  const end = start + SHOWN_VALUE_LENGTH;
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${text.length > end ? '…' : ''}`;
}

/** a と b が最初に食い違う位置。一方がもう一方の先頭と同じなら短いほうの長さ */
function firstDifference(a, b) {
  const length = Math.min(a.length, b.length);
  let at = 0;
  while (at < length && a[at] === b[at]) at += 1;
  return at;
}

/**
 * 失敗の原因 cause（node:test の details.error.cause）に actual と expected があれば、その表示を返す。なければ空文字列。
 * どちらも undefined の失敗（assert.fail、assert.rejects など、比べる値のないアサーション）にも添えない。
 * 先頭から切ると食い違う部分が両方とも切り捨てられる 2 つの値は、並べて読めるよう、食い違う位置の少し前の同じ位置から切り出す
 */
function shownValues(cause) {
  if (
    cause === null ||
    typeof cause !== 'object' ||
    !('actual' in cause && 'expected' in cause) ||
    (cause.actual === undefined && cause.expected === undefined)
  ) {
    return '';
  }
  const actual = oneLine(cause.actual);
  const expected = oneLine(cause.expected);
  const difference = firstDifference(actual, expected);
  const start =
    actual !== expected && difference >= SHOWN_VALUE_LENGTH
      ? difference - SHOWN_VALUE_CONTEXT
      : 0;
  return `actual: ${clip(actual, start)}, expected: ${clip(expected, start)}`;
}

/**
 * Playwright の失敗の文言 message の 2 行目以降にある、比べた値の行（`Expected: `、`Received string: `、`Expected asymmetric matcher: ` など）と
 * 原因の行（`Error: element(s) not found` など）を、文言での順に 1 行にまとめた表示。どの行もなければ空文字列。
 * Playwright の JSON のレポートは値を文言の中にしか載せず、1 行目はマッチャーの名前だけなので、値の不一致と要素の未検出を見分けるのに要る
 */
function playwrightValues(message) {
  return stripVTControlCharacters(String(message ?? ''))
    .split('\n')
    .slice(1)
    .map((line) =>
      /^((?:Expected|Received)(?: \w+)*|Error): +(.*)$/.exec(line.trim()),
    )
    .filter(Boolean)
    .map(([, label, value]) => `${label}: ${clip(value)}`)
    .join(', ');
}

/**
 * 落ちたテスト。text は表示で、文言は 1 行目だけを、端末の色指定を除いて載せる。
 * at（落ちたアサーションの位置。frameIn の値）と values（shownValues か playwrightValues の値）は、あれば表示に添える。
 * id は同じテストファイルの別の実行で同じテストを見分ける値（knownFailures との照合に使う）。
 * name は作業ツリーの版の同じ名前のテストとの照合に使う（uncaughtByWorkingTree）。
 * head は headTest のテストなら真で、テストを実行した側が入れる。
 * file は落ちたテストファイル（リポジトリのルートからのパス。headTest なら、その写しのパス）で、これもテストを実行した側が入れる。特定できなければ null
 */
function failureLine(
  name,
  message,
  id = name,
  { at = null, values = '' } = {},
) {
  const first = stripVTControlCharacters(String(message ?? '')).split('\n')[0];
  return {
    id,
    name,
    head: false,
    file: null,
    text: `${name}${at ? ` (${at})` : ''}: ${first}${values && ` ${values}`}`,
  };
}

function listFailures({ failures, crashed }) {
  return [...failures, ...crashed].map((f) => `  - ${f.text}`).join('\n');
}

// 本体が代入し直し、web/ のテストの実行（check_mutant_web.mjs）も読む値
const shared = {
  // --test のファイルの HEAD の版の写しの、作業ツリーでのパス（置くのは、places のそれぞれの中の同じパス）。
  // テストを足す前からあるテストを既存テストとして実行するために置く。置いていなければ null
  headTest: null,
  // headTest のテストのうち、変異体なしでも落ちるもの（作業ツリーで書き換えた・消したテストなど）の id。変異体の判定に使わない
  knownFailures: new Set(),
};

// web/ のテストの実行とビルド（check_mutant_web.mjs）に、本体の値を渡す
setUpWebTests({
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
});

/**
 * file（作業ツリーでの絶対パス。既定は --test のファイル）の HEAD の版（--base を渡されていれば、そのコミットの版。以下のコメントと名前の「HEAD の版」も同じ）。
 * content はその中身、changed は作業ツリーの版がそれと違えば真。そのコミットにないファイル（新しいテストファイル）なら null
 */
function readHeadVersion(file = newTest) {
  const content = readVersion(baseCommit, file);
  if (content === null) return null;
  return { content, changed: !content.equals(readFileSync(file)) };
}

/** file（作業ツリーでの絶対パス）の commit の版の中身。commit にないファイルなら null */
function readVersion(commit, file) {
  // git show は glob の特殊文字のあるパスを commit になくても成功として扱うので、cat-file で読む。
  // 末尾の改行まで比べられるよう、出力は Buffer のまま受ける
  const relative = path.relative(realRoot, file).split(path.sep).join('/');
  const res = spawnSync('git', ['cat-file', 'blob', `${commit}:${relative}`], {
    cwd: root,
    maxBuffer: 2 ** 28,
  });
  return res.status === 0 ? res.stdout : null;
}

/**
 * テストファイル file（作業ツリーでの絶対パス）の HEAD の版の写しを置く、作業ツリーでのパス。
 * テストが import.meta.dirname などからの相対パスで読むものを同じに保つよう、同じディレクトリに置く。
 * テストランナーのパターンが名前の前後どちらを見ていても当たるよう、名前と拡張子の間に印を挟む。
 * 印の形は .claude/skills/finish/scripts/finish.sh も見ている（写しがあるあいだ scope と review を止める）。変えるときは合わせる
 */
function headCopyPath(file) {
  const name = path.basename(file);
  const dot = name.indexOf('.', 1);
  const stemEnd = dot === -1 ? name.length : dot;
  return path.join(
    path.dirname(file),
    `${name.slice(0, stemEnd)}.check-mutant-head-${process.pid}${name.slice(stemEnd)}`,
  );
}

/** head（readHeadVersion の値）が作業ツリーで変わっていれば、HEAD の版を places のそれぞれに書き出し、headTest を決める */
function writeHeadTest(head) {
  if (!head?.changed) return;
  const file = headCopyPath(newTest);
  for (const place of places()) {
    // wx: 同じ名前のファイルがあれば上書きせずに止める
    writeFileSync(inPlace(place, file), head.content, { flag: 'wx' });
  }
  shared.headTest = file;
}

/** file（place でのパス）が、place に置いた headTest なら真 */
function isHeadTest(place, file) {
  return shared.headTest !== null && file === inPlace(place, shared.headTest);
}

function removeHeadTest() {
  if (!shared.headTest) return;
  for (const place of places()) {
    rmSync(inPlace(place, shared.headTest), { force: true });
  }
  shared.headTest = null;
}
// 例外やシグナルで終えるときも写しを残さない
process.on('exit', removeHeadTest);

// テストファイル（リポジトリのルートからのパス）から、その HEAD の版にあるテストの名前（headTestNames の値）の Promise を引く
const namesInHeadVersion = new Map();
// headTestNames が置いていて、まだ消していない写し（place でのパス）
const headCopies = new Set();
process.on('exit', () => {
  for (const copy of headCopies) rmSync(copy, { force: true });
});

/**
 * テストファイル file（リポジトリのルートからのパス）の HEAD の版にあるテストの名前の Set。HEAD の版にないファイルなら空。
 * 名前は、HEAD の版の写しを place（変異体は戻してあること）に置いて実行し、結果の届いたテストから集める（skip と todo を含む）。
 * テストの外で落ちた実行（読み込めないファイル、describe、フック）があれば、名前を集めきれないので null。
 * HEAD の版にあるかどうかを確かめられないとき（git の読み取りの失敗）も、ないものとは扱わず null。
 * ファイルごとに 1 回だけ実行し、残りの変異体の判定にも使う
 */
function headTestNames(file, place) {
  if (!namesInHeadVersion.has(file)) {
    namesInHeadVersion.set(file, readHeadTestNames(file, place));
  }
  return namesInHeadVersion.get(file);
}

/** file（リポジトリのルートからのパス）が HEAD の版にあれば真、なければ偽。git が失敗して確かめられなければ null */
function isInHeadVersion(file) {
  const res = git([
    'ls-tree',
    '-z',
    '--name-only',
    baseCommit,
    '--',
    file.split(path.sep).join('/'),
  ]);
  return res.status === 0 ? res.stdout !== '' : null;
}

async function readHeadTestNames(file, place) {
  const test = path.resolve(realRoot, file);
  const content = readVersion(baseCommit, test);
  if (content === null)
    return isInHeadVersion(file) === false ? new Set() : null;
  const copy = inPlace(place, headCopyPath(test));
  // wx: 同じ名前のファイルがあれば上書きせずに止める
  writeFileSync(copy, content, { flag: 'wx' });
  headCopies.add(copy);
  try {
    const { names, crashed } = await runTests([headCopyPath(test)], place);
    return crashed.length > 0 ? null : new Set(names);
  } finally {
    rmSync(copy, { force: true });
    headCopies.delete(copy);
  }
}

function isUnknownFailure({ id }) {
  return !shared.knownFailures.has(id);
}

/** result から knownFailures の失敗を除く。除いたテストは total にも数えない。残る失敗がなければ通ったものとする */
function ignoreKnownFailures(result) {
  const failures = result.failures.filter(isUnknownFailure);
  const crashed = result.crashed.filter(isUnknownFailure);
  const left = failures.length + crashed.length;
  const ignored = result.failures.length + result.crashed.length - left;
  return {
    ...result,
    // failures はテスト 1 件ずつの失敗。crashed はテストの件数に入らない
    total: result.total - (result.failures.length - failures.length),
    failures,
    crashed,
    success: result.success || (ignored > 0 && left === 0),
  };
}

/** 既存テストの結果 existing に headTest のテストの失敗があれば真。その失敗は、作業ツリーの版の同じ名前のテストの結果と合わせて判定する */
function needsWorkingTree(existing) {
  return existing.failures.some(({ head }) => head);
}

/**
 * 既存テストの失敗 failures を、変異体を捕まえた理由にするもの（caught）としないもの（uncaught）に分ける。
 * 理由にしないのは headTest のテストの失敗のうち、同じ変異体を当てた作業ツリーの版（結果は added）の同じ名前のテストが
 * 実行され、どれも通ったもの（共通の準備を作業ツリーで変えたために、HEAD の版でだけ落ちるテスト）。
 * 同じ名前のテストが実行されていない失敗は、いまも守られているかを判定できないので理由にし、表示にその旨を添える
 */
function uncaughtByWorkingTree(failures, added) {
  const failed = new Set(added?.failures.map(({ name }) => name));
  const passed = new Set(added?.passed);
  const caught = [];
  const uncaught = [];
  for (const failure of failures) {
    if (!failure.head || !added || failed.has(failure.name)) {
      caught.push(failure);
    } else if (passed.has(failure.name)) {
      uncaught.push(failure);
    } else {
      caught.push({
        ...failure,
        text: `${failure.text} [no test of the same name ran in the working tree version of ${testArg}]`,
      });
    }
  }
  return { caught, uncaught };
}

// 相対パスの import・export … from。文字列やコメントの中の同じ形と、パスを直に書いた import() にも当たる
// （余分に当たっても、関係するファイルが増えて実行するテストが増えるだけ）
const RELATIVE_IMPORT =
  /\b(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]+)\1/g;

/** file（本文は text）が相対パスの import で指すパス（あるかどうかは確かめない） */
function importedPaths(file, text) {
  return (
    [...text.matchAll(RELATIVE_IMPORT)]
      // ?v=1 などのクエリとフラグメントは、読み込むファイルを変えない
      .map(([, , specifier]) =>
        path.resolve(path.dirname(file), specifier.replace(/[?#].*$/, '')),
      )
  );
}

/** entries と、そこから相対パスの import でたどれるファイルの、本文（text）と import するファイル（imports） */
function readSources(entries) {
  const sources = new Map();
  const queue = [...entries];
  // queue に足した分も、この for がたどる
  for (const file of queue) {
    if (sources.has(file)) continue;
    const text = readFileSync(file, 'utf8');
    const imports = importedPaths(file, text)
      .filter((f) => statSync(f, { throwIfNoEntry: false })?.isFile())
      .map((f) => realpathSync(f));
    sources.set(file, { text, imports });
    queue.push(...imports);
  }
  return sources;
}

/** 変異体のパッチが変えるファイル（改名は前後の両方） */
function patchedFiles(patch) {
  // numstat は改名後のパスだけを出すので、逆向きに読んだパッチからも集めて改名前のパスを得る
  return [[], ['-R']].flatMap((direction) =>
    mustGit(['apply', ...direction, '--numstat', '-z', patch])
      .split('\0')
      // 行数（バイナリは -）の後にパスが続く
      .map((entry) => entry.replace(/^(?:\d+|-)\t(?:\d+|-)\t/, ''))
      .filter(Boolean)
      .map((file) => path.resolve(realRoot, file)),
  );
}

/** tests のうち、patch の変異体に関係するテストファイル（規則は --help-full） */
function relatedTests(tests, sources, patch) {
  const related = new Set(patchedFiles(patch));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [file, { imports }] of sources) {
      if (related.has(file) || !imports.some((f) => related.has(f))) continue;
      related.add(file);
      grew = true;
    }
  }
  const names = [...related].map((file) => path.basename(file));
  return tests.filter(
    (test) =>
      related.has(test) ||
      names.some((name) => sources.get(test).text.includes(name)),
  );
}

/**
 * 既存テストと新しいテストの実行のしかた。
 * split は、patch の変異体を当てた place で、既存テスト（existing）と新しいテスト（added）を分けて実行する。added は、実行しなかったときは null。
 * 既存テストが落ちても、headTest のテストが落ちていれば（needsWorkingTree）、作業ツリーの版の同じ名前のテストと照合できるよう新しいテストも実行する。
 * existing には、headTest があればそのテストを knownFailures を除いて含める。
 * 既存テストを patch の変異体に関係するテストファイルに絞ったときは、scope に実行したファイルの数（ran）と
 * 実行しなかったファイル（skipped）を入れる。
 * selection は、patch の変異体の既存テストとして実行するテストファイル（headTest を除く。リポジトリのルートからのパス）を返す。全テストを実行するなら null。
 * addedOnly は、既存テストの通過結果を再利用するときに、patch の変異体を当てた place で新しいテストだけを実行する（added、errors、scope は split と同じ）。
 * runs は、patch の変異体 1 つを確かめるのに行うテストの実行の回数を返す（残りの見込みに使う。再利用する変異体は数えない）。
 * final は最後の確認のテストを決める。run はそれを変異体なしで 1 回実行する。結果は runTests と同じ形で、
 * errors はどのテストにも属さない失敗。patchFiles の変異体のどれかに関係するテストファイルに絞ったときは、split と同じ形の scope を入れる。
 * head は変異体なしで headTest を実行し、その結果を返す。
 * node --test のテストの final は、新しいテストの代わりに実行するテストファイル extra を受け取る（--with-existing-tests の実行が、あれば headTest を渡す）。
 * withoutMutant は、変異体を戻した place で、既存テスト（patchFiles の変異体のどれかに関係するテストファイルに絞ることがある）を
 * 変異体なしで 1 回実行し、その結果を返す（failures と crashed の id は、split の existing のものと照合できる）。
 * headTestNames は、既存テストのテストファイルの HEAD の版にあるテストの名前を返す（同名の関数）。
 * 今回足したテストを既存テストから除く規則（--help-full）を適用する suite だけが持つ（node --test のテストの suite に selectSuite が足す）
 */
/** existingTests のうち relatedSet のテストファイルと extra を実行するときの、実行するファイル（files）と scope */
function selectTests(existingTests, relatedSet, extra) {
  const tests = existingTests.filter((test) => relatedSet.has(test));
  return {
    files: [...tests, ...extra],
    scope: {
      ran: tests.length + extra.length,
      skipped: existingTests.filter((test) => !relatedSet.has(test)),
    },
  };
}

function nodeSuite(existingTests) {
  const fromRoot = (file) => path.relative(realRoot, file);
  // 変異体を当てる前の中身で関係を調べる
  const sources = readSources([
    ...existingTests,
    ...globSync(['scripts/**/*.mjs', '.claude/skills/**/*.mjs'], {
      cwd: root,
    }).map((f) => realpathSync(path.resolve(root, f))),
  ]);
  // 変異体のパッチごとの、関係する既存テストファイル。最後の確認が、変異体の判定に使ったものを読み直さずに使う
  const relatedByPatch = new Map();
  const related = (patch) => {
    if (!relatedByPatch.has(patch)) {
      relatedByPatch.set(patch, relatedTests(existingTests, sources, patch));
    }
    return relatedByPatch.get(patch);
  };
  const select = (relatedSet, extra) =>
    selectTests(existingTests, relatedSet, extra);
  // patchFiles の変異体のどれかに関係するテストファイルと extra
  const selectForAny = (patchFiles, extra) =>
    select(new Set(patchFiles.flatMap((patch) => related(patch))), extra);
  return {
    needsBuild: false,
    // 関係する既存テストファイルも headTest もなければ、既存テストは実行しない
    runs: (patch) => (related(patch).length > 0 || shared.headTest ? 1 : 0) + 1,
    async split(patch, place) {
      const { files, scope } = select(
        new Set(related(patch)),
        shared.headTest ? [shared.headTest] : [],
      );
      // knownFailures の id はファイルを含むので、headTest の失敗だけが除かれる
      const existing = ignoreKnownFailures(await runTests(files, place));
      return {
        existing,
        added:
          existing.success || needsWorkingTree(existing)
            ? await runTests([newTest], place)
            : null,
        errors: [],
        scope,
      };
    },
    selection: (patch) => related(patch).map(fromRoot),
    addedOnly: async (patch, place) => ({
      scope: select(new Set(related(patch)), []).scope,
      added: await runTests([newTest], place),
      errors: [],
    }),
    final(patchFiles, extra = [newTest]) {
      const { files, scope } = selectForAny(patchFiles, extra);
      return { scope, run: () => runTests(files, places()[0]) };
    },
    // どの写しも変異体なしでは同じ内容なので、1 つで実行した結果をすべての写しの変異体の判定に使う
    head: () => runTests([shared.headTest], places()[0]),
    // 残りの変異体の判定にも使えるよう、どの変異体の既存テストになるテストファイルも実行する
    withoutMutant: (patchFiles, place) =>
      runTests(selectForAny(patchFiles, []).files, place),
  };
}

/** mise.toml の lint:* のタスクが `node --test` で実行するテストファイル */
function lintTestFiles() {
  return globSync(lintTestPatterns(), { cwd: root }).map((f) =>
    realpathSync(path.resolve(root, f)),
  );
}

/** 新しいテストファイルが、web/ のテストランナーではなく node --test で実行するものなら真。lintTests は lintTestFiles の値 */
function isNodeTest(lintTests) {
  return (
    lintTests.includes(newTest) || !newTest.startsWith(`${webDir}${path.sep}`)
  );
}

/**
 * node --test のテストを確かめる作業ツリーの写しを count 個（既定は、同時に確かめる変異体の数）作る。
 * リポジトリの外のテストは、写しの中のファイルを読まないので、写しを作らず作業ツリーの中で確かめる
 */
async function createWorkCopies(count = Math.min(jobs, mutants.length)) {
  if (path.relative(realRoot, newTest).startsWith('..')) return;
  // 同時に確かめる数だけ作り、変異体を確かめ終えるたびに次の変異体に使い回す
  for (let i = 0; i < count; i += 1) {
    createWorkCopy();
    // 写しを作る spawnSync の間に届いていたシグナルのハンドラーを動かす
    await nextEventLoopTurn();
  }
}

/** 新しいテストファイルの場所から、既存テストと新しいテストの実行のしかたを選ぶ（規則は --help-full） */
async function selectSuite() {
  const lintTests = lintTestFiles();
  if (isNodeTest(lintTests)) {
    await createWorkCopies();
    return {
      ...nodeSuite(lintTests.filter((f) => f !== newTest)),
      headTestNames,
    };
  }
  // Playwright のテストかどうかは、テストの場所の規則の写しを持たないよう Playwright に一覧を出させて決める
  const { res, report } = runForReport(PLAYWRIGHT, ['--list']);
  const errors = PLAYWRIGHT.errors(report);
  const listFailed = res.status !== 0 || errors.length > 0;
  if (listFailed) {
    setListFailure([
      `${webCommand(PLAYWRIGHT)} --list failed`,
      errors.join('\n') || outputTail(res),
    ]);
  }
  if (PLAYWRIGHT.files(report).some(({ file }) => isNewTest(file))) {
    return webSuite(PLAYWRIGHT);
  }
  // 一覧を出せなかったときは、読み込めない Playwright のテストを vitest の既存テストで判定しないよう、
  // vitest が新しいテストを実行することを先に確かめる
  if (listFailed) await runAllWebTests(VITEST);
  return webSuite(VITEST);
}

/**
 * place に当たっている変異体を戻す。戻せなければ、当たったままであることを伝えて偽を返す（呼び出し元が 1 で終える）。
 * シグナルのハンドラーが、ほかの処理を挟まずにすべての場所の変異体を戻せるよう、同期のままにする
 */
function tryRevertMutant(place) {
  if (!place.applied) return true;
  const res = gitIn(place, ['apply', '-R', place.applied]);
  if (res.status === 0) {
    place.applied = null;
    return true;
  }
  // 写しは終了時に消すので、作業ツリーには何も残らない。残りの変異体は、変異体の残った写しでは確かめられない
  if (place !== workingTree) {
    console.error(
      `Error: failed to revert the mutant in the copy of the working tree; the working tree itself is untouched\n${res.stderr}`,
    );
    return false;
  }
  keepMutantsDir = true;
  console.error(
    `Error: failed to revert the mutant. It is STILL APPLIED; revert it with \`git apply -R ${place.applied}\`\n${res.stderr}`,
  );
  return false;
}

/** place に当たっている変異体を戻す。戻せなければ、当たったままであることを伝えて 1 で終える */
async function revertMutant(place) {
  if (!tryRevertMutant(place)) await exit(1);
}

/** file（絶対パス）が Node の構文エラーなら node --check の標準エラーを、そうでなければ（file がないときも）null を返す */
function syntaxError(file) {
  if (!existsSync(file)) return null;
  const res = spawnSync(process.execPath, ['--check', file], {
    encoding: 'utf8',
  });
  return res.status === 0 ? null : res.stderr;
}

/**
 * patch の変異体を当てたら構文を確かめる、place のファイル。パッチが変えるファイルのうち、Node で実行する JavaScript。
 * web/ の対象（構文エラーはビルドかテストの失敗として出る）と、変異体なしで構文エラーの対象（変異体の定義の誤りではない）は除く。
 * 変異体を当てる前に呼ぶ
 */
function syntaxTargets(place, patch) {
  // patchedFiles は、改名でないファイルを前後の両方で 2 回返す
  return [...new Set(patchedFiles(patch))]
    .filter(
      (file) =>
        /\.[cm]?js$/.test(file) && !file.startsWith(`${webDir}${path.sep}`),
    )
    .map((file) => inPlace(place, file))
    .filter((file) => !syntaxError(file));
}

/**
 * targets（syntaxTargets の戻り値）に、当たっている変異体で構文エラーになったファイルがあればその理由を、なければ null を返す。
 * 既存テストが捕まえた故障と区別して、変異体の定義の誤りだと伝えるため。パスは place からの相対パスにし、末尾のスタックトレースと Node のバージョンの行は除く
 */
function syntaxFailure(place, targets) {
  const error = targets.map(syntaxError).find(Boolean);
  if (!error) return null;
  const shown = error
    .replaceAll(`${place.dir}${path.sep}`, '')
    .replace(/(?:\n\s+at [^\n]*)+(?:\n\nNode\.js v[^\n]*)?\s*$/, '')
    .trimEnd();
  return `the mutant is a syntax error; fix the definition\n${shown}`;
}

/** すべての場所の変異体を戻し、変異体入りの成果物を作り直して、1 で終える。シグナルと、結果を返さず止まったテストで、実行を途中で終えるのに使う */
function revertAndExit() {
  // 戻せない変異体があれば、残りの場所とビルドには進まずに終える
  if (places().every(tryRevertMutant)) {
    try {
      rebuildWithoutMutant();
    } catch (err) {
      console.error(`Error: ${err.message}`);
    }
  }
  void exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    // 書き込みを待っている間の 2 回目のシグナルや、読み手が読むのをやめた後のシグナルでも終われるようにする
    if (exiting !== null) process.exit(1);
    revertAndExit();
  });
}

/**
 * 確かめる変異体。--patch の指定順、続けて --mutants の配列順。
 * arg は結果の表示に使う名前（--mutants の変異体は、パスを繰り返さないよう #<番号>/<要素数> <対象> とする）、
 * file（パッチの絶対パス）は作業ディレクトリが変わっても当てて戻せるように使う。
 * パッチを作っている間に届いたシグナルでも一時ディレクトリを消して終えるよう、シグナルのハンドラーを登録した後で作る
 */
const mutants = [
  ...patchArgs.map((arg) => ({ arg, file: path.resolve(arg) })),
  ...(mutantsArg ? await mutantsFromJson() : []),
];
// #<番号> がどのファイルの要素かを、変異体ごとに繰り返さず 1 回だけ出す。変異体が 1 つのときは名前を出さないので要らない
if (mutants.length > 1 && mutantsArg) console.log(`mutants: ${mutantsArg}`);
await exitIfInvalidMutants();
await exitIfBaseMissing();
await exitIfLintFails();
await exitIfWebTestUnsupported();
// 数秒で分かる失敗を、時間のかかる変異体の確認をバックグラウンドで始める前に、前景で確かめられるようにする
if (precheckOnly) {
  if (withExistingTests) {
    const ok = await checkExistingTests().catch((err) => {
      console.error(`Error: ${err.message}`);
      return false;
    });
    if (!ok) await exit(1);
    noteTotal();
  }
  console.log(
    withExistingTests
      ? 'Precheck passed; no mutant was applied, and the existing tests pass without the mutant. Run again without --precheck-only and --with-existing-tests to check the mutants.'
      : 'Precheck passed; no mutant was applied and no test was run. Run again without --precheck-only to check the mutants.',
  );
  await exit(0);
}

/** 変異体のパッチが place に当たらなければその理由を、当たれば null を返す */
function applyFailure(place, patch, check = []) {
  const res = gitIn(place, ['apply', ...check, patch]);
  if (res.status === 0) return null;
  return `the mutant does not apply\n${res.stderr.trimEnd()}`;
}

/**
 * 誤りのある変異体（パッチを作れなかった --mutants の要素と、いまの作業ツリーに当たらない --patch のパッチ）が
 * あれば、そのすべてを理由とともに出して 1 で終える。当てて実行しなくても分かる誤りを、時間のかかるテストとビルドの
 * 前にまとめて伝え、直した後の実行を 1 回で済ませるため
 */
async function exitIfInvalidMutants() {
  const many = mutants.length > 1;
  const invalid = mutants.filter(({ arg, file, error }) => {
    const failure = error ?? applyFailure(workingTree, file, ['--check']);
    if (failure) console.error(`Error: ${many ? `${arg}: ` : ''}${failure}`);
    return failure;
  });
  if (invalid.length === 0) return;
  console.error(
    `Error: ${invalid.length} of ${mutants.length} mutants cannot be checked; no mutant was applied and no test was run`,
  );
  await exit(1);
}

/**
 * --base のつけ忘れ（条件は FIRST_CHECK_USAGE）なら、理由とつける引数を出して 1 で終える。
 * つけ忘れた実行は、HEAD の版にあるこのブランチのテストが変異体を先に捕まえ、すべての変異体を確かめ終えてから失敗するので、
 * 時間のかかるテストとビルドの前に伝える
 */
async function exitIfBaseMissing() {
  if (baseArg !== undefined || onlyPattern !== null) return;
  const head = readHeadVersion();
  if (!head?.changed) return;
  const fork = git(['merge-base', 'HEAD', 'origin/HEAD']);
  if (fork.status !== 0) return;
  if (readVersion(fork.stdout.trim(), newTest)?.equals(head.content)) return;
  console.error(
    `Error: ${testArg} has uncommitted changes, and its HEAD version differs from the one at the branch point, so the tests committed on this branch would run as existing tests and catch the mutants they kill; run again with ${BASE_AT_FORK} (or with --base HEAD to keep them as existing tests); no mutant was applied and no test was run`,
  );
  await exit(1);
}

/**
 * steps の手順を、末尾に args を足して順に実行する。
 * 通らない手順があれば、その出力と、subject を主語にした理由の行（Error: で始まる）をこの順に返す。
 * 出力の末尾だけを読んでも理由が分かるように、理由を最後の行にする。すべて通るか手順がなければ null を返す
 */
function stepFailure(steps, subject, args = []) {
  for (const step of steps) {
    // 手順は mise と同じくシェルに解釈させ、args は引数として末尾に足す
    const res = spawnSync('sh', ['-c', `${step} "$@"`, 'sh', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
    if (res.status === 0) continue;
    // Biome は出力先が端末でなくても色指定とハイパーリンクの制御文字を出す。読む文字数が数倍になるので除く
    const output = stripVTControlCharacters(
      res.error?.message ?? `${res.stdout}${res.stderr}`.trimEnd(),
    );
    const reason = `Error: ${subject} \`${step}\`; no mutant was applied and no test was run`;
    return output ? `${output}\n${reason}` : reason;
  }
  return null;
}

/** mise.toml の lint:* のタスクの手順のうち pattern に当たるものを stepFailure で実行する */
function lintStepFailure(pattern, subject, args) {
  return stepFailure(
    lintSteps().filter((step) => pattern.test(step)),
    subject,
    args,
  );
}

/**
 * web/package.json の scripts の build のうち、tsc で始まる手順（web/src などの型検査）を、リポジトリのルートで実行できる形にしたもの。
 * mise.toml の lint:* のタスクにはこの検査がない（verify の pnpm build が行う）ので、build と同じコマンドを、写しを持たずにここから読む
 */
function buildTscSteps() {
  const { scripts } = JSON.parse(
    readFileSync(path.join(webDir, 'package.json'), 'utf8'),
  );
  return (scripts?.build ?? '')
    .split('&&')
    .map((step) => step.trim())
    .filter((step) => /^tsc(?:\s|$)/.test(step))
    .map((step) => `pnpm --dir web exec ${step}`);
}

/**
 * files（リポジトリのルートからのパス）に web/ の TypeScript があり、web/ が型検査に通らなければその理由を、通れば null を返す。
 * vitest も Playwright も型を検査せずに実行するので、型エラーがあっても変異体は kill され、verify の終わりのビルドまで気づけない。
 * E2E のファイルは mise.toml の lint:* のタスクの tsc の手順で、それ以外は buildTscSteps の手順で検査する
 */
function typeCheckFailure(files) {
  // web/ の TypeScript のうち、E2E の tsconfig（web/tsconfig.e2e.json）が型を検査するファイル
  const isE2e = (file) =>
    /^web\/(?:e2e\/.*\.tsx?|playwright[^/]*\.config\.ts)$/.test(file);
  const isOther = (file) => /^web\/.*\.tsx?$/.test(file) && !isE2e(file);
  const subject = 'web/ does not pass';
  return (
    (files.some(isE2e) ? lintStepFailure(/(?:^|\s)tsc\s/, subject) : null) ??
    (files.some(isOther) ? stepFailure(buildTscSteps(), subject) : null)
  );
}

/**
 * 変異体の対象ファイルと --test のファイルが Biome の手順に、作業ツリーが jscpd（重複コード）の手順に、
 * web/ が型検査（対象か --test に web/ の TypeScript があるときだけ）に通らなければその理由を、通れば null を返す
 */
function lintFailure() {
  const files = [
    ...new Set([...mutants.flatMap(({ file }) => patchedFiles(file)), newTest]),
  ]
    // 変異体が作る・改名するファイルは、いまの作業ツリーにない
    .filter((file) => existsSync(file))
    .map((file) => path.relative(realRoot, file));
  return (
    lintStepFailure(/^biome\s/, `${files.join(', ')} do not pass`, files) ??
    // 重複は対象のファイルとほかのファイルの間にも生じるので、対象を絞らずに調べる
    lintStepFailure(
      /(?:^|\s)jscpd(?:\s|$)/,
      'the working tree does not pass',
    ) ??
    typeCheckFailure(files)
  );
}

/**
 * lintFailure の理由があれば、それを出して 1 で終える。lint の誤りを直すと対象の中身が変わり、変異体の確認を
 * やり直すことになるので、時間のかかるテストとビルドの前に伝える
 */
async function exitIfLintFails() {
  let failure;
  try {
    failure = lintFailure();
  } catch (err) {
    failure = `Error: ${err.message}`;
  }
  if (!failure) return;
  console.error(failure);
  await exit(1);
}

/**
 * --only か --with-existing-tests を渡されていて、--test のファイルが web/ のテストランナーで実行するものなら、理由を出して 1 で終える。
 * --only は、名前での絞り込みの意味がテストランナーごとに違うので、node --test のテストだけを扱う。
 * --with-existing-tests は、web/ の既存テストが全件とビルドになり、前景に収まる見込みを立てられないので、同じく扱わない
 */
async function exitIfWebTestUnsupported() {
  const option =
    onlyPattern !== null
      ? '--only'
      : withExistingTests
        ? '--with-existing-tests'
        : null;
  if (option === null) return;
  try {
    if (isNodeTest(lintTestFiles())) return;
  } catch (err) {
    console.error(`Error: ${err.message}`);
    await exit(1);
  }
  console.error(
    `Error: ${option} supports only the tests that node --test runs, and ${testArg} is a Playwright or vitest test in web/; no mutant was applied and no test was run`,
  );
  await exit(1);
}

/**
 * --with-existing-tests の実行。変異体を 1 つも当てずに、関係する既存テスト（suite.final に、新しいテストの代わりに headTest を渡したもの）を変異体なしで 1 回実行し、
 * すべて通れば真を返す（規則は FIRST_CHECK_USAGE）。落ちたテストがあれば、理由を出して偽を返す。
 * HEAD の版の --test のファイルのテストは、変異体なしで落ちれば、変異体の確認でも判定に使わない（knownFailures）ので、失敗に数えない。
 * 作業ツリーの写しの中で実行し、既存テストの通過結果は保存も再利用もしない。--test のファイルが node --test のテストであることを確かめてから呼ぶ
 */
async function checkExistingTests() {
  const existingTests = lintTestFiles().filter((f) => f !== newTest);
  await createWorkCopies(1);
  const suite = nodeSuite(existingTests);
  let all;
  let scope;
  let headFile = null;
  try {
    writeHeadTest(readHeadVersion());
    headFile = shared.headTest && path.relative(realRoot, shared.headTest);
    const tests = suite.final(
      mutants.map(({ file }) => file),
      shared.headTest ? [shared.headTest] : [],
    );
    scope = tests.scope;
    all = await tests.run();
  } finally {
    removeHeadTest();
  }
  // 読み込めない headTest の失敗は head が偽なので、headTest のテストは写しのパスで見分ける
  const isKnown = ({ file }) => headFile !== null && file === headFile;
  const known = {
    failures: all.failures.filter(isKnown),
    crashed: all.crashed.filter(isKnown),
  };
  const knownCount = known.failures.length + known.crashed.length;
  const failed = [...all.failures, ...all.crashed].filter((f) => !isKnown(f));
  const pass = failed.length === 0 && (all.success || knownCount > 0);
  if (pass) {
    // skip・todo と、テストに属さない失敗を数えないよう、実行されて通ったテストを数える
    console.log(
      `ok: ${all.passed.length} existing tests ${inFiles(scope)}pass without the mutant${took(all.seconds)}`,
    );
  }
  // 既存テストの失敗で終えるときも、数えなかった失敗を読めるようにする
  if (knownCount > 0) {
    console.log(
      `note: ${knownCount} tests in the ${baseName} version of ${testArg} fail without the mutant (changed or removed in the working tree?) and are not counted as failures of the existing tests\n${listFailures(known)}`,
    );
  }
  if (!pass) console.error(`Error: ${brokenExistingReason(failed)}`);
  return pass;
}

/**
 * テストの実行の回数を数えられるようにする。どの変異体も既存テストを通るものとして数える。
 * 既存テストの通過結果を再利用する変異体は、省く実行を数えない（kill の結果も再利用する変異体は、1 回も数えない）。
 * 並行に確かめる変異体の実行は、同時に進む分を 1 回と数える: 変異体を指定の順に、回数の最も少ない場所へ
 * 割り当てたときの、最も多い場所の回数（場所が 1 つなら、すべての変異体の回数の合計）。
 * headTest の有無で回数が変わるので、writeHeadTest の後に呼ぶ
 */
function planRemaining(suite) {
  const total = () => {
    const runs = places().map(() => 0);
    for (const { file } of mutants) {
      // 再利用する変異体では、新しいテストの実行だけを行う。kill の結果も再利用するなら、それも行わない
      runs[runs.indexOf(Math.min(...runs))] += reusableKill(file)
        ? 0
        : passed.reusable.has(file)
          ? 1
          : suite.runs(file);
    }
    return (
      Math.max(...runs) + (shared.headTest ? 1 : 0) + (skipFinalCheck ? 0 : 2)
    );
  };
  remaining = { total, first: null, hold: false };
}

/**
 * headTest があれば、変異体なしで実行して knownFailures を決める。
 * headTest は、変異体を確かめ終えたら removeHeadTest で消す
 */
async function prepareHeadTest(suite) {
  if (!shared.headTest) return;
  // knownFailures で変異体ごとの実行の回数が変わるので、残りの見込みはそれが決まってから出す
  remaining.hold = true;
  const head = await suite.head();
  shared.knownFailures = new Set(
    [...head.failures, ...head.crashed].map(({ id }) => id),
  );
  noteRemaining();
  console.log(
    `ok: ${head.total} tests in the ${baseName} version of ${testArg} run as existing tests${took(head.seconds)}`,
  );
  if (shared.knownFailures.size > 0) {
    console.log(
      `note: ${shared.knownFailures.size} of them fail without the mutant (changed or removed in the working tree?) and are not used to judge the mutants\n${listFailures(head)}`,
    );
  }
}

/** scope があれば、実行したテストファイルの数と総数の表示（後ろに空白がつく）を、なければ空文字列を返す */
function inFiles(scope) {
  return scope
    ? `in ${scope.ran} of ${scope.ran + scope.skipped.length} files `
    : '';
}

// この実行で全件を出した、実行しなかったテストファイルの一覧（表示の文字列）から、それを出した回の呼び名を引く
const shownNotRun = new Map();

/**
 * scope に実行しなかったテストファイルがあれば、その一覧の表示を text に入れて返す。なければ null。changer は変異体の数に合わせた文言。
 * この実行ですでに出した一覧と同じなら、全件の代わりに、先に出した回の呼び名を指す 1 行を text に入れ、repeated を真にする。
 * shownAs は、後の回がこの回を指すのに使う呼び名
 */
function notRunNote(scope, changer, shownAs) {
  if (!scope || scope.skipped.length === 0) return null;
  const list = scope.skipped
    .map((file) => path.relative(realRoot, file))
    .join(', ');
  const shownBy = shownNotRun.get(list);
  if (shownBy) {
    return {
      repeated: true,
      text: `note: skipped the same ${scope.skipped.length} unrelated test files as ${shownBy}`,
    };
  }
  shownNotRun.set(list, shownAs);
  return {
    repeated: false,
    text: `note: not run because they are unrelated to the files ${changer}: ${list}`,
  };
}

/** uncaught（uncaughtByWorkingTree が既存テストが捕まえた理由にしなかった失敗）があれば、それを伝える表示を返す。なければ null */
function uncaughtByWorkingTreeNote(uncaught) {
  if (uncaught.length === 0) return null;
  return `note: ${uncaught.length} tests in the ${baseName} version of ${testArg} fail with the mutant applied, but the tests of the same names in the working tree version pass with it, so they are not counted as existing tests catching the mutant\n${listFailures({ failures: uncaught, crashed: [] })}`;
}

/**
 * patch の変異体を当てた place で、既存テストと新しいテストを実行する（suite.split）。
 * 再利用する通過結果があれば、既存テストは実行せず、それを実行した結果と同じ形にし（実行していないので seconds は null）、
 * 再利用したことを伝える行を reusedNote に入れる（再利用しなければ null）。
 * 既存テストを実行して（seconds が null でない）すべて通ったら、その結果を保存するものに足す。
 * 作業ツリーの版と照合して理由にしない失敗（uncaught）があるときも success は偽なので、保存しない
 */
async function splitOrReuse(suite, patch, place) {
  const reused = passed.reusable.get(patch);
  if (reused) {
    const existing = {
      success: true,
      total: reused.total,
      failures: [],
      crashed: [],
      seconds: null,
    };
    const reusedNote = `note: reused: ${reused.total} existing tests ${reused.inFiles}passed with the mutant applied in an earlier run under the same conditions and were not run again`;
    return { existing, reusedNote, ...(await suite.addedOnly(patch, place)) };
  }
  const result = { ...(await suite.split(patch, place)), reusedNote: null };
  const { existing, errors, scope } = result;
  if (
    passed.tree !== null &&
    errors.length === 0 &&
    existing.success &&
    existing.seconds !== null
  ) {
    passed.toSave.set(patch, {
      total: existing.total,
      inFiles: inFiles(scope),
      tests: suite.selection(patch),
    });
  }
  return result;
}

/** shownAs の変異体が kill されたことと、落ちた新しいテストの表示。秒数は、既存テストと新しいテストの実行の合計 */
function killedLine(shownAs, existing, killed) {
  // 既存テストを実行しなかった（seconds が null）なら、新しいテストの実行の秒数だけになる。どちらも実行しなかったなら出さない
  const seconds =
    killed.seconds === null ? null : (existing.seconds ?? 0) + killed.seconds;
  return `ok: ${shownAs} killed${took(seconds)}\n${listFailures(killed)}`;
}

/** 変異体を当てた新しいテストの結果 killed が、変異体を kill していなければその理由を、kill していれば null を返す */
function notKilledReason(killed) {
  if (killed.success) {
    return `the mutant is not killed: all ${killed.total} tests in the new test file pass with it applied`;
  }
  if (killed.failures.length === 0) {
    return `the mutant is not killed: no test in the new test file fails with it applied; only the file, a describe block or a hook fails\n${listFailures(killed)}`;
  }
  return null;
}

/**
 * patch の変異体に、既存テストの通過結果とともに再利用する kill の結果（規則は --help-full）があれば、
 * 変異体を当てて実行したときと同じ形の表示を out に足して真を返す。なければ偽を返す。shownAs と out は checkMutant と同じ。
 * 既存テストを実行しないので、実行しなかったテストファイルの一覧は出さない
 */
function reuseKill(patch, shownAs, out) {
  const kill = reusableKill(patch);
  if (!kill) return false;
  const killed = { ...kill, seconds: null };
  const { total, inFiles: files } = passed.reusable.get(patch);
  const reusedNote = `note: reused: ${total} existing tests ${files}passed and the new test file failed with the mutant applied in an earlier run under the same conditions; neither was run again`;
  out.lines.push(
    reusedNote,
    `ok: the new test file fails with the mutant applied\n${listFailures(killed)}`,
  );
  out.killed = [reusedNote, killedLine(shownAs, { seconds: null }, killed)];
  return true;
}

/**
 * 変異体を 1 つ place に当てて確かめ、戻す。満たさないものがあればその理由を、kill されれば null を返す。
 * 再利用する kill の結果があれば、当てずに kill されたものとする（--only の実行は通過結果を読み込まないので、再利用しない）。
 * shownAs は、実行しなかったテストファイルの一覧を後の回が指すのに使う、この回の呼び名。
 * 表示する行は、出さずに out に足す（例外で終えても、そこまでの行を呼び出し元が出せる）。
 * out.lines は経過をすべて伝える行、out.killed は kill されたときにだけ足す、結果をまとめた行（規則は --help-full）。
 * 実行しなかったテストファイルの一覧の行は、行の代わりに notRunNote を呼ぶ関数を足し、shownLines が結果を出すときに呼ぶ。
 * 一覧をすでに出したかどうかが、並行に確かめ終えた順ではなく、結果を出す順で決まるようにするため
 */
async function checkMutant(place, patch, suite, shownAs, out) {
  if (reuseKill(patch, shownAs, out)) return null;
  const targets = syntaxTargets(place, patch);
  const failure = applyFailure(place, patch);
  if (failure) return failure;
  place.applied = patch;

  try {
    return (
      syntaxFailure(place, targets) ??
      (await (onlyPattern
        ? checkMatchingTests(place, shownAs, out)
        : checkApplied(place, patch, suite, shownAs, out)))
    );
  } finally {
    await revertMutant(place);
  }
}

// 既存テストを変異体なしで実行した結果（suite.withoutMutant の値から、落ちたテスト failed、テストの外で落ちたものがあれば真の crashed、
// 実行されて通ったテストの名前 passed）の Promise。
// 最初に既存テストが落ちた変異体で 1 回だけ実行し、残りの変異体の判定にも使う。まだ実行していなければ null
let resultWithoutMutant = null;
// 落ちた既存テストがすべて変異体なしでも落ちる変異体があれば、変異体なしで落ちたテスト。なければ null。
// 既存テストを直すまで変異体を判定できないので、残りの変異体は確かめない
let brokenExistingTests = null;

/**
 * 変異体を当てて落ちた既存テスト failed を、変異体なしの結果 without（resultWithoutMutant の値）と照合し、
 * 変異体なしでは通るもの（catching）と、変異体なしでも落ちるか、通ると確かめられないもの（broken）に分ける。
 * 同じ id のテスト（ループで登録した同じ名前のテストなど）は件数で照合する。変異体なしで落ちた件数のほうが少なければ、
 * 表示（文言と値）まで同じ失敗を先に broken とし、残りはどれが変異体なしでも落ちるのかを決められないので、
 * その旨を表示に添えて catching とする
 */
function splitByWithoutMutant(failed, without) {
  const left = Map.groupBy(without.failed, ({ id }) => id);
  const take = (failure, isSame) => {
    const list = left.get(failure.id) ?? [];
    const i = list.findIndex(isSame);
    return i !== -1 && list.splice(i, 1).length > 0;
  };
  const same = failed.filter((f) => take(f, ({ text }) => text === f.text));
  const rest = failed.filter((f) => !same.includes(f));
  const [catching, broken] = [[], [...same]];
  for (const failure of rest) {
    const peers = rest.filter(({ id }) => id === failure.id).length;
    const more = left.get(failure.id)?.length ?? 0;
    // 変異体なしではテストの外で落ちた実行（読み込めないファイル、フックなど）があれば、実行されて通ったと確かめられたテストだけを理由にする
    // HEAD の版のテストは、変異体なしで通ることを prepareHeadTest で確かめてある（落ちるものは knownFailures で除いてある）
    const confirmed =
      failure.head || !without.crashed || without.passed.has(failure.name);
    if (more >= peers || !confirmed) {
      broken.push(failure);
    } else if (more > 0) {
      catching.push({
        ...failure,
        text: `${failure.text} [${more} of the ${peers} failed tests of this name and position fail without the mutant too; which of them cannot be told]`,
      });
    } else {
      catching.push(failure);
    }
  }
  return { catching, broken };
}

// テストファイル（リポジトリのルートからのパス）から、作業ツリーで変わっていれば（HEAD の版にないか、内容が HEAD の版と違う）真を引く
const changedTestFiles = new Map();

function isChangedTestFile(file) {
  if (!changedTestFiles.has(file)) {
    changedTestFiles.set(
      file,
      readHeadVersion(path.resolve(realRoot, file))?.changed ?? true,
    );
  }
  return changedTestFiles.get(file);
}

/**
 * 既存テストの失敗 failures のテストファイル（リポジトリのルートからのパス）が、どれも作業ツリーで変わっていれば、そのファイルを返す。
 * そうでなければ（テストファイルを特定できない失敗か、headTest の失敗があるときも）null
 */
function changedFilesOf(failures) {
  // 読み込めない headTest の失敗は head が偽なので、headTest のテストは写しのパスで見分ける
  const headFile = shared.headTest && path.relative(realRoot, shared.headTest);
  if (failures.some((f) => f.file === null || f.file === headFile)) return null;
  const files = [...new Set(failures.map(({ file }) => file))];
  return files.every(isChangedTestFile) ? files : null;
}

/**
 * 変異体を捕まえた既存テスト catching のテストファイルが、どれも作業ツリーで変わっていれば、それを伝える表示を返す（規則は --help-full）。
 * そうでなければ null。今回の変更で足したテストが捕まえたのなら、「別の変異体を作る」という案内は当てはまらないため
 */
function changedTestFilesNote(catching) {
  const files = changedFilesOf(catching);
  if (!files) return null;
  return `note: all catching tests are in test files changed in the working tree: ${files.join(', ')}; they may be tests added in this change, so check each of those files with --test too instead of making another mutant`;
}

/**
 * 変異体を捕まえた既存テスト catching（テストファイルはどれも作業ツリーで変わっている）が、どれも今回足したテスト
 * （HEAD の版のテストファイルに同じ名前のテストがない。規則は --help-full）なら真。place の変異体は戻してあること
 */
async function areAddedTests(catching, suite, place) {
  for (const { file, name } of catching) {
    const names = await suite.headTestNames(file, place);
    if (!names || names.has(name)) return false;
  }
  return true;
}

/** 今回足したテスト added を、既存テストが捕まえた理由から除いたことを伝える表示 */
function addedTestsNote(added) {
  const list = added.map(({ file, text }) => `  - ${file}: ${text}`).join('\n');
  return `note: ${added.length} tests added in this change (in test files changed in the working tree, with no test of the same name in the ${baseName} version of the file) fail with the mutant applied and are not counted as existing tests catching the mutant; the mutant is judged by the tests in ${testArg}\n${list}`;
}

/**
 * patch の変異体を当てた place で既存テストが落ちたときの判定。place の変異体は戻す。
 * caught は落ちたテスト、crashed はテストに属さない失敗、killed は新しいテストを同じ変異体で実行した結果（実行していなければ null）。
 * 落ちたものを、変異体なしでは通るもの（変異体を捕まえた理由にする）と、変異体なしでも落ちるもの（理由にせず、その旨の行を out に足す）に分ける。
 * 戻り値は次のどれか:
 * - `{ reason }`: 既存テストが変異体を捕まえた。reason は checkApplied の戻り値にする理由。
 *   落ちたものがどれも変異体なしでも落ちるなら、変異体を捕まえたのかを判定できないので、brokenExistingTests を決めて reason を null にする
 *   （呼び出し元が残りの変異体を確かめずに伝える）
 * - `{ killed, note }`: 変異体を捕まえたのがすべて今回足したテスト（規則は --help-full）なので、既存テストが捕まえたとはしない。
 *   killed は新しいテストを変異体を当てて実行した結果で、呼び出し元がこれで kill を判定する。note は除いたテストを伝える表示
 * 落ちたものが空（一覧に出せる失敗のない不合格）なら、変異体なしでは実行せず、これまでどおり既存テストが捕まえたものとする
 */
async function caughtReason(
  { caught: caughtTests, crashed, killed },
  patch,
  suite,
  place,
  out,
) {
  const failed = [...caughtTests, ...crashed];
  const caught = (failures) =>
    `existing tests already catch the mutant; make another one\n${listFailures({ failures, crashed: [] })}`;
  if (failed.length === 0) return { reason: caught([]) };
  // 今回足したテストだけが捕まえたのかもしれなければ、変異体を戻す前に、判定に使う新しいテストの結果を得ておく
  const mayBeAdded =
    Boolean(suite.headTestNames) &&
    crashed.length === 0 &&
    changedFilesOf(failed) !== null;
  const added = mayBeAdded
    ? (killed ?? (await suite.addedOnly(patch, place)).added)
    : null;
  await revertMutant(place);
  // 既存テストの通過結果を再利用する変異体は、既存テストを実行しないので、この結果を使わない
  resultWithoutMutant ??= suite
    .withoutMutant(
      mutants.map(({ file }) => file).filter((f) => !passed.reusable.has(f)),
      place,
    )
    .then(({ failures, crashed: crashedWithout, passed: passedNames }) => ({
      failed: [...failures, ...crashedWithout],
      crashed: crashedWithout.length > 0,
      passed: new Set(passedNames),
    }));
  const { catching, broken } = splitByWithoutMutant(
    failed,
    await resultWithoutMutant,
  );
  if (catching.length === 0) {
    brokenExistingTests = (await resultWithoutMutant).failed;
    return { reason: null };
  }
  if (broken.length > 0) {
    out.lines.push(
      `note: ${broken.length} of the failed existing tests fail or cannot run without the mutant too and are not counted as existing tests catching the mutant\n${listFailures({ failures: broken, crashed: [] })}`,
    );
  }
  if (added && (await areAddedTests(catching, suite, place))) {
    return { killed: added, note: addedTestsNote(catching) };
  }
  const note = changedTestFilesNote(catching);
  return { reason: `${caught(catching)}${note ? `\n${note}` : ''}` };
}

/**
 * patch の変異体を当てた新しいテストの結果 killed で kill を判定する。戻り値と patch・shownAs・out は checkMutant と同じ。
 * existing は既存テストの結果、notes は kill されたときのまとめた行に先に出す行（null は出さない）、notRun は実行しなかったテストファイルの一覧の行
 */
function judgeKill(patch, shownAs, out, { existing, killed, notes, notRun }) {
  const notKilled = notKilledReason(killed);
  if (notKilled) return notKilled;
  keepKill(patch, killed);
  out.lines.push(
    `ok: the new test file fails with the mutant applied${took(killed.seconds)}\n${listFailures(killed)}`,
  );
  out.killed = [...notes, killedLine(shownAs, existing, killed), notRun];
  return null;
}

/** place に当たっている変異体 patch を、ビルドとテストで確かめる。戻り値と引数は checkMutant と同じ */
async function checkApplied(place, patch, suite, shownAs, out) {
  const buildFailure = await buildIfNeeded(suite);
  if (buildFailure) {
    return `the build fails with the mutant applied\n${buildFailure}`;
  }
  const { existing, added, errors, scope, reusedNote } = await splitOrReuse(
    suite,
    patch,
    place,
  );
  if (errors.length > 0) {
    return `the test run fails outside the tests with the mutant applied\n${listFailures({ failures: [], crashed: errors })}`;
  }
  // 既存テストが変異体を捕まえたときも、どのテストファイルで判定したのかを読めるようにする
  const notRun = () => notRunNote(scope, 'the mutant changes', shownAs);
  const { caught, uncaught } = uncaughtByWorkingTree(existing.failures, added);
  const uncaughtNote = uncaughtByWorkingTreeNote(uncaught);
  if (uncaughtNote) out.lines.push(uncaughtNote);
  let killed = added;
  let addedNote = null;
  // 理由にしない失敗がなければ、一覧に出せる失敗がなくても、これまでどおり合否で止める
  if (
    !existing.success &&
    (caught.length + existing.crashed.length > 0 || uncaught.length === 0)
  ) {
    out.lines.push(notRun);
    const result = await caughtReason(
      { caught, crashed: existing.crashed, killed },
      patch,
      suite,
      place,
      out,
    );
    if (!result.killed) return result.reason;
    ({ killed, note: addedNote } = result);
    out.lines.push(addedNote);
  } else {
    out.lines.push(
      reusedNote ??
        `ok: ${existing.total - uncaught.length} existing tests ${inFiles(scope)}pass with the mutant applied${took(existing.seconds)}`,
    );
    out.lines.push(notRun);
  }

  return judgeKill(patch, shownAs, out, {
    existing,
    killed,
    notes: [uncaughtNote, reusedNote, addedNote],
    notRun,
  });
}

/** 変異体なしで落ちた既存テスト failed があって、変異体を確かめられないことを伝える理由 */
function brokenExistingReason(failed) {
  return `${failed.length} existing tests fail without the mutant; fix them before checking mutants\n${listFailures({ failures: failed, crashed: [] })}`;
}

// --only の実行で、名前がパターンに合うテストが 1 つもないと分かったら真
let noMatchingTest = false;

/**
 * --only の実行で、place に当たっている変異体を、--test のファイルのうち名前がパターンに合うテストだけで確かめる。
 * 落ちたテストがなければその理由を、あれば null を返す。shownAs と out は checkMutant と同じ。
 * 合うテストが 1 つもなければ、noMatchingTest を真にして null を返す（どの変異体でも同じなので、呼び出し元が 1 回だけ伝える）
 */
async function checkMatchingTests(place, shownAs, out) {
  const { matched, failures, crashed, seconds } = await runTests(
    [newTest],
    place,
    onlyPattern,
  );
  if (matched === 0 && crashed.length === 0) {
    noMatchingTest = true;
    return null;
  }
  if (failures.length === 0) {
    return crashed.length === 0
      ? `none of the ${matched} tests matching --only fail with the mutant applied`
      : `no test matching --only fails with the mutant applied; only the file, a describe block or a hook fails\n${listFailures({ failures, crashed })}`;
  }
  const line = (subject) =>
    `ok: ${subject}${failures.length} of ${matched} tests matching --only fail with the mutant applied${took(seconds)}\n${listFailures({ failures, crashed })}`;
  out.lines.push(line(''));
  out.killed = [line(`${shownAs}: `)];
  return null;
}

/** 変異体なしで最後の確認のテスト（suite.final）が 2 回続けて通れば null を、そうでなければ理由を返す */
async function testWithoutMutants(suite) {
  const { scope, run } = suite.final(mutants.map(({ file }) => file));
  const notRun = notRunNote(
    scope,
    mutants.length > 1 ? 'the mutants change' : 'the mutant changes',
    'above',
  );
  let seconds = 0;
  for (const round of [1, 2]) {
    const all = await run();
    seconds += all.seconds;
    if (!all.success) {
      if (notRun) console.log(notRun.text);
      return `tests fail without the mutant (run ${round} of 2)\n${listFailures(all)}`;
    }
  }
  console.log(
    `ok: ${scope ? 'tests' : 'all tests'} ${inFiles(scope)}pass twice without the mutant${took(seconds)}`,
  );
  if (notRun) console.log(notRun.text);
  return null;
}

/** 作業ツリーが before と同じなら null を、そうでなければ理由を返す */
function compareTree(before) {
  if (snapshotTree() !== before) {
    return `the working tree differs from before the check\n${mustGit(['status', '--short'])}\n${editedNote(workCopies.length > 0)}`;
  }
  console.log('ok: the working tree is the same as before the check');
  return null;
}

/** arg の変異体を確かめた結果（checkMutant の戻り値 failure と out）のうち、標準出力に出す行（規則は --help-full） */
function shownLines(arg, failure, out) {
  const many = mutants.length > 1;
  // kill された変異体の結果をまとめた行だけを出す回
  const summary = many && !failure;
  const shown = (summary ? out.killed : out.lines)
    .map((line) => {
      if (typeof line !== 'function') return line;
      const note = line();
      // まとめた行には、すでに出した一覧を指す 1 行は出さない
      return summary && note?.repeated ? null : note?.text;
    })
    .filter(Boolean);
  return many && failure ? [`Mutant ${arg}:`, ...shown] : shown;
}

/**
 * すべての変異体を確かめ、満たさないものがあればその理由を出す。満たさなかった変異体の引数を返す。
 * places のそれぞれで、まだ確かめていない変異体を指定の順に 1 つずつ取って確かめる（場所が 2 つ以上なら並行になる）。
 * 結果は、確かめ終えた順ではなく指定の順に、変異体ごとにまとめて出す。
 * 変異体が 1 つのときの出力は、複数指定できるようになる前と同じにする（どの変異体の結果かの表示は複数のときだけ出す）。
 * 複数のときは、kill された変異体の結果をまとめた行だけにし、失敗した変異体は経過をすべて出す（規則は --help-full）
 */
async function checkMutants(suite) {
  const many = mutants.length > 1;
  const notKilled = [];
  // まだ確かめ始めていない変異体。places のそれぞれが、ここから次の変異体を取る
  const queue = mutants.entries();
  // 確かめ終えた変異体の結果（mutants と同じ順）と、そのうち結果を出した数
  const results = [];
  let shown = 0;
  /** 指定の順で、結果をまだ出していない先頭の変異体から、確かめ終えたものが続くかぎり結果を出す */
  const showFinished = () => {
    for (; results[shown]; shown += 1) {
      const { arg } = mutants[shown];
      const { failure, out } = results[shown];
      for (const line of shownLines(arg, failure, out)) console.log(line);
      if (failure) {
        notKilled.push(arg);
        console.error(`Error: ${many ? `${arg}: ` : ''}${failure}`);
      }
    }
  };
  const checkIn = async (place) => {
    for (const [i, { arg, file }] of queue) {
      // シグナルのハンドラーが変異体を戻した後、書き込みを待って終えるまでの間に、次の変異体を当てない
      await exiting;
      // どの変異体でも同じ結果になるので、残りは確かめない
      if (noMatchingTest || brokenExistingTests) return;
      const out = { lines: [], killed: [] };
      // 例外（レポートを判定に使えない実行など）もその変異体の結果とし、残りの変異体を確かめる
      const failure = await checkMutant(
        place,
        file,
        suite,
        many ? arg : 'above',
        out,
      ).catch((err) => err.message);
      results[i] = { failure, out };
      showFinished();
    }
  };
  try {
    await Promise.all(places().map(checkIn));
  } finally {
    // 失敗した変異体があり変異体なしのテストを実行しないときも、変異体入りの成果物を残さない
    rebuildWithoutMutant();
  }
  if (many && notKilled.length > 0) {
    console.error(
      `Error: ${notKilled.length} of ${mutants.length} mutants did not pass the check: ${notKilled.join(', ')}`,
    );
  }
  if (brokenExistingTests) {
    console.error(`Error: ${brokenExistingReason(brokenExistingTests)}`);
  }
  return notKilled;
}

/**
 * すべての変異体が kill され、最後の確認も通れば真を返す。
 * 失敗した変異体があれば直して実行し直すことになるので、最後の確認のうち時間のかかる変異体なしのテストは行わず、作業ツリーだけを比べる。
 * --skip-final-check のときは最後の確認をどちらも行わず、すべての変異体が kill されれば真を返す
 */
async function check() {
  // テストランナーにテストの一覧を出させるだけでテストファイルが読み込まれるので、その前の状態と比べる。
  // 写しの中で確かめるときも、比べるのはもとの作業ツリー。
  // 比べるのは最後の確認だけなので、省くときは状態も取らない
  const before = skipFinalCheck ? null : snapshotTree();
  const head = readHeadVersion();
  loadPassed(head, mutants);
  const suite = await selectSuite();
  dropReusableWithOtherTests(suite);
  let notKilled;
  try {
    // HEAD の版のテストは既存テストの判定にだけ使うので、どの変異体でも通過結果を再利用するなら置かない
    if (mutants.some(({ file }) => !passed.reusable.has(file))) {
      writeHeadTest(head);
    }
    planRemaining(suite);
    await prepareHeadTest(suite);
    notKilled = await checkMutants(suite);
  } finally {
    // 変異体なしのテストと作業ツリーの比較の前に消す
    removeHeadTest();
  }
  savePassed(mutants);
  // 変異体なしでも落ちる既存テストで止めた実行も、失敗した変異体のある実行と同じに扱う
  const allKilled = notKilled.length === 0 && !brokenExistingTests;
  if (skipFinalCheck) return allKilled;

  const failure =
    (allKilled ? await testWithoutMutants(suite) : null) ?? compareTree(before);
  if (failure) console.error(`Error: ${failure}`);
  return allKilled && !failure;
}

/**
 * --only の実行。すべての変異体で、名前がパターンに合うテストが 1 つ以上落ちれば真を返す。
 * 既存テストの実行と判定、通過結果の保存と再利用、最後の確認は行わない（規則は --help-full）
 */
async function checkOnlyMatchingTests() {
  await createWorkCopies();
  const notFailed = await checkMutants(null);
  if (noMatchingTest) {
    console.error(
      `Error: no test in ${testArg} has a name matching --only '${onlyArg}' (a pattern as for node --test --test-name-pattern)`,
    );
  }
  return notFailed.length === 0 && !noMatchingTest;
}

// --only の実行が 0 で終えるときの最後の行。kill の確認の代わりにならないことを伝える
const ONLY_PASSED = `Tests matching --only fail with ${mutants.length > 1 ? `each of the ${mutants.length} mutants` : 'the mutant'}, but this is not a kill check: the existing tests and the final check were not run; run again without --only before finishing`;

// git の失敗などの例外も、理由を出して 1 で終える
const ok = await (onlyPattern ? checkOnlyMatchingTests() : check()).catch(
  (err) => {
    console.error(`Error: ${err.message}`);
    return false;
  },
);
if (!ok) await exit(1);
noteTotal();
console.log(
  onlyPattern
    ? ONLY_PASSED
    : skipFinalCheck
      ? 'Mutants killed, but the final check was skipped; run again without --skip-final-check before finishing'
      : `${mutants.length > 1 ? `All ${mutants.length} mutants killed` : 'Mutant killed'}. Confirm by reading the failures above that each test fails on the intended assertion.`,
);
await exit(0);
