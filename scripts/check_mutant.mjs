#!/usr/bin/env node

/**
 * docs/testing.md の手順 2〜4 のうち、実行結果で判定できる部分を確かめる CLI。
 * 変異体のパッチを 1 つずつ当て、既存テストが通り新しいテストが落ちることを確かめてから、パッチを戻す。
 *
 * 使い方は `node scripts/check_mutant.mjs --help` で確かめる。
 */

import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, globSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { run } from 'node:test';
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
// 既存テストから取り除くときに git が返すパスと一致するよう、シンボリックリンクを解決しておく
const newTest = realpathSync(testArg);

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
    const message = String(error?.cause?.message ?? error?.message ?? '');
    const line = `${data.name}: ${message.split('\n')[0]}`;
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

function listFailures({ failures, crashed }) {
  return [...failures, ...crashed].map((f) => `  - ${f}`).join('\n');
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

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    revertMutant();
    process.exit(1);
  });
}

/** 変異体を 1 つ当てて確かめ、戻す。満たさないものがあればその理由を、kill されれば null を返す */
async function checkMutant(patch, existingTests) {
  const apply = git(['apply', patch]);
  if (apply.status !== 0) {
    return `the mutant does not apply\n${apply.stderr.trimEnd()}`;
  }
  applied = patch;

  try {
    const existing = await runTests(existingTests);
    if (!existing.success) {
      return `existing tests already catch the mutant; make another one\n${listFailures(existing)}`;
    }
    console.log(
      `ok: ${existing.total} existing tests pass with the mutant applied`,
    );

    const killed = await runTests([newTest]);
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
async function checkWithoutMutants(allTests, before) {
  for (const round of [1, 2]) {
    const all = await runTests(allTests);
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
 * すべての変異体を指定の順に確かめ、満たさないものがあればその理由を出す。すべて kill され、最後の確認も通れば真を返す。
 * 最後の確認は kill された変異体の裏づけなので、1 つも kill されなければ行わない。
 * 変異体が 1 つのときの出力は、複数指定できるようになる前と同じにする（どの変異体の結果かの表示は複数のときだけ出す）
 */
async function check() {
  const existingTests = globSync(lintTestPatterns(), { cwd: root })
    .map((f) => realpathSync(path.resolve(root, f)))
    .filter((f) => f !== newTest);
  const before = snapshotTree();
  const many = patches.length > 1;

  const notKilled = [];
  for (const [i, { arg, file }] of patches.entries()) {
    if (many) console.log(`Mutant ${i + 1} of ${patches.length}: ${arg}`);
    const failure = await checkMutant(file, existingTests);
    if (failure) {
      notKilled.push(arg);
      console.error(`Error: ${many ? `${arg}: ` : ''}${failure}`);
    } else if (many) {
      console.log(`Mutant killed: ${arg}`);
    }
  }
  if (many && notKilled.length > 0) {
    console.error(
      `Error: ${notKilled.length} of ${patches.length} mutants did not pass the check: ${notKilled.join(', ')}`,
    );
  }
  if (notKilled.length === patches.length) return false;

  const failure = await checkWithoutMutants(
    [...existingTests, newTest],
    before,
  );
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
