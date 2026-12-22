#!/usr/bin/env node
// Claude Code の PreToolUse フック（.claude/settings.json）。push 済みのコミットを書き換える git commit --amend を拒否する。
// 直前の git commit がコミット前フックで失敗したことに気づかずに --amend すると、HEAD のままの push 済みのコミットが書き換わるため。
//
// push 済みかは手元の追跡ブランチ（refs/remotes/origin/*）で判定し、fetch はしない。
// コミットメッセージやヒアドキュメントに書かれた「git commit --amend」と区別するため、コマンドは shfmt の構文木で読む。
// 誤って書き換えることへの備えなので、コマンドや HEAD を読めないときは止めない。
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { ROOT } from './paths.mjs';

// 値を次の引数に取る、git のサブコマンドより前のオプション
const GIT_VALUE_OPTIONS = ['-C', '-c', '--git-dir', '--work-tree'];

// サブシェルで実行される部分の、shfmt の構文木での型
const SUBSHELL_TYPES = ['Subshell', 'CmdSubst'];

// 引用符を外した語。変数やコマンド置換の値は分からないので空文字にする
const wordText = ({ Parts = [] }) =>
  Parts.map((part) => part.Value ?? wordText(part)).join('');

// git の引数が commit --amend なら、それを実行するディレクトリ（-C をたどった先）を返す
function amendDirectory(args, cwd) {
  let directory = cwd;
  let i = 0;
  while (args[i]?.startsWith('-')) {
    if (args[i] === '-C') directory = path.resolve(directory, args[i + 1]);
    i += GIT_VALUE_OPTIONS.includes(args[i]) ? 2 : 1;
  }
  return args[i] === 'commit' && args.includes('--amend', i)
    ? directory
    : undefined;
}

// 構文木にある git commit --amend のそれぞれを実行するディレクトリを、書かれた順に返す。
// shell.cwd は手前の cd で進める。サブシェルの中の cd は外に影響しないので、写しを渡す
function* amendDirectories(node, shell) {
  if (node === null || typeof node !== 'object') return;
  if (node.Type === 'CallExpr' && node.Args) {
    const [name, ...args] = node.Args.map(wordText);
    if (name === 'cd' && args.length > 0) {
      shell.cwd = path.resolve(shell.cwd, args.at(-1));
    }
    const directory = name === 'git' && amendDirectory(args, shell.cwd);
    if (directory) yield directory;
  }
  const inner = SUBSHELL_TYPES.includes(node.Type) ? { ...shell } : shell;
  for (const child of Object.values(node)) {
    yield* amendDirectories(child, inner);
  }
}

// directory の HEAD が push 済みなら「<短いハッシュ> <題名>」を、そうでなければ空文字を返す
function pushedHead(directory) {
  const git = (...args) =>
    spawnSync('git', ['-C', directory, ...args], {
      encoding: 'utf8',
    }).stdout.trim();
  return (
    git(
      'for-each-ref',
      '--count=1',
      '--contains=HEAD',
      'refs/remotes/origin',
    ) && git('log', '-1', '--format=%h %s')
  );
}

const { cwd, tool_input: input } = JSON.parse(await text(process.stdin));
if (input.command.includes('--amend')) {
  // shfmt の版は mise.toml で決まるので、どこで実行されてもこのリポジトリの版を使う
  const shfmt = spawnSync('shfmt', ['--to-json'], {
    cwd: ROOT,
    input: input.command,
    encoding: 'utf8',
  });
  if (shfmt.status !== 0) {
    console.error(
      `git commit --amend の検査を飛ばした: ${shfmt.error?.message ?? shfmt.stderr}`,
    );
    process.exit(1);
  }
  const head = amendDirectories(JSON.parse(shfmt.stdout), { cwd })
    .map(pushedHead)
    .find(Boolean);
  if (head) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `HEAD（${head}）は push 済みのコミット。直前の git commit が失敗していないか git log -1 で確かめる`,
        },
      }),
    );
  }
}
