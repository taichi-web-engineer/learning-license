#!/usr/bin/env node
// Claude Code の PreToolUse フック（.claude/settings.json）。push 済みのコミットを書き換える git commit --amend を拒否する。
// 直前の git commit がコミット前フックで失敗したことに気づかずに --amend すると、HEAD のままの push 済みのコミットが書き換わるため。
//
// push 済みかは手元の追跡ブランチ（refs/remotes/origin/*）で判定し、fetch はしない。
// 誤って書き換えることへの備えなので、HEAD を読めないときは止めない。コマンドを読めないときは拒否する（bash_hook.mjs の commandCalls）。
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { commandCalls, deny, readHookInput } from './bash_hook.mjs';

// 値を次の引数に取る、git のサブコマンドより前のオプション
const GIT_VALUE_OPTIONS = ['-C', '-c', '--git-dir', '--work-tree'];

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

const { cwd, tool_input: input } = await readHookInput();
if (input.command.includes('--amend')) {
  const head = commandCalls(input.command, cwd, 'git commit --amend')
    .filter(({ name }) => name === 'git')
    .map(({ args, cwd }) => amendDirectory(args, cwd))
    .filter(Boolean)
    .map(pushedHead)
    .find(Boolean);
  if (head) {
    deny(
      `HEAD（${head}）は push 済みのコミット。直前の git commit が失敗していないか git log -1 で確かめる`,
    );
  }
}
