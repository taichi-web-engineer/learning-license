#!/usr/bin/env node
// Claude Code の PreToolUse フック（.claude/settings.json）。scripts/check_mutant.mjs の前景での実行を拒否する。
// --test のテストファイルが重いと 10 分を超え、前景では Bash の上限（600 秒）に達するまで待つだけになるため。
// 所要時間は最初のテスト実行を測るまで分からないので、起動の時点でバックグラウンドへ寄せる。
// すぐ終わるオプションの実行と --only の実行だけは前景で通す。
//
// コマンドを読めないときは拒否する（bash_hook.mjs の commandCalls）。
import path from 'node:path';
import { commandCalls, deny, readHookInput } from './bash_hook.mjs';

const SCRIPT_SUFFIX = path.join(path.sep, 'scripts', 'check_mutant.mjs');

// テストもビルドも実行せずすぐ終わるオプション（使い方の表示と、変異体を当てる前の検査だけの実行）
const QUICK_OPTIONS = ['--help', '-h', '--help-full', '--precheck-only'];

// 前景で通す実行の引数か。すぐ終わるオプションと、--only（通す根拠は docs/testing.md の手順 4）。
// --only は値を次の引数に取る形と --only=<pattern> の形がある
const allowsForeground = (arg) =>
  QUICK_OPTIONS.includes(arg) || arg === '--only' || arg.startsWith('--only=');

// 値を次の引数に取る node のオプション（--import=<値> の形は 1 語なので挙げない）
const NODE_VALUE_OPTIONS = [
  '-r',
  '--require',
  '--import',
  '--loader',
  '--experimental-loader',
  '-C',
  '--conditions',
  '--env-file',
];

// スクリプトを実行しない node のオプション（構文の検査）
const NODE_CHECK_OPTIONS = ['--check', '-c'];

// node が check_mutant.mjs を、前景で通す引数なしで実行するか。env を通した実行は、その先のコマンドで判定する
function runsCheckMutant({ name, args, cwd }) {
  if (path.basename(name) === 'env') {
    const i = args.findIndex(
      (arg) => !arg.startsWith('-') && !arg.includes('='),
    );
    return (
      i !== -1 &&
      runsCheckMutant({ name: args[i], args: args.slice(i + 1), cwd })
    );
  }
  if (path.basename(name) !== 'node') return false;
  let i = 0;
  while (args[i]?.startsWith('-')) {
    if (NODE_CHECK_OPTIONS.includes(args[i])) return false;
    i += NODE_VALUE_OPTIONS.includes(args[i]) ? 2 : 1;
  }
  return (
    args[i] !== undefined &&
    path.resolve(cwd, args[i]).endsWith(SCRIPT_SUFFIX) &&
    !args.slice(i + 1).some(allowsForeground)
  );
}

const { cwd, tool_input: input } = await readHookInput();
if (
  input.run_in_background !== true &&
  commandCalls(input.command, cwd, 'check_mutant.mjs の前景での実行').some(
    runsCheckMutant,
  )
) {
  deny(
    'scripts/check_mutant.mjs は 10 分を超えることがある。run_in_background: true で実行し、終了通知を待つ',
  );
}
