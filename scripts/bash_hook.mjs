// Claude Code の Bash の PreToolUse フック（.claude/settings.json）が共有する、入力の読み取り・コマンドの構文木・拒否の出力。
// コマンドの引数やヒアドキュメントに書かれた文字列と、実行されるコマンドを区別するため、コマンドは shfmt の構文木で読む。
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { ROOT } from './paths.mjs';

// サブシェルで実行される部分の、shfmt の構文木での型
const SUBSHELL_TYPES = ['Subshell', 'CmdSubst'];

// 引用符を外した語。変数やコマンド置換の値は分からないので空文字にする
const wordText = ({ Parts = [] }) =>
  Parts.map((part) => part.Value ?? wordText(part)).join('');

// 構文木にあるコマンドの実行を、書かれた順に返す。
// shell.cwd は手前の cd で進める。サブシェルの中の cd は外に影響しないので、写しを渡す
function* walk(node, shell) {
  if (node === null || typeof node !== 'object') return;
  if (node.Type === 'CallExpr' && node.Args) {
    const [name, ...args] = node.Args.map(wordText);
    if (name === 'cd' && args.length > 0) {
      shell.cwd = path.resolve(shell.cwd, args.at(-1));
    }
    yield { name, args, cwd: shell.cwd };
  }
  const inner = SUBSHELL_TYPES.includes(node.Type) ? { ...shell } : shell;
  for (const child of Object.values(node)) {
    yield* walk(child, inner);
  }
}

/** フックの入力（標準入力の JSON） */
export const readHookInput = async () => JSON.parse(await text(process.stdin));

// shfmt を待つ上限。通常の解析は数十ミリ秒で終わる。止まった shfmt を待ち続けると、Bash の実行そのものが止まる
const SHFMT_TIMEOUT_MS = 5000;

// shfmt が command を読めなかった [原因, エージェントが次にとる行動]
function unreadable({ error, signal, stderr }) {
  if (error?.code === 'ETIMEDOUT') {
    return [
      `shfmt が ${SHFMT_TIMEOUT_MS / 1000} 秒で終わらなかった`,
      '同じコマンドをそのまま実行し直す',
    ];
  }
  if (error) {
    return [
      `shfmt を起動できない: ${error.message}`,
      'mise install を実行してから、同じコマンドを実行し直す',
    ];
  }
  return [
    `shfmt: ${stderr.trim() || `${signal} で終了した`}`,
    'shfmt が読める書き方に直して実行し直す',
  ];
}

/**
 * cwd で実行する Bash の command にあるコマンドの実行を、{ name, args, cwd } として書かれた順に返す。
 * name と args は引用符を外した語、cwd はそのコマンドを実行するディレクトリ（手前の cd をたどった先）。
 * command を読めないとき（shfmt が解析に失敗した・起動できない・時間切れになった）は、検査を受けないコマンドを通さないよう、
 * check（検査の名前）と原因を理由にしてコマンドを拒否し、何も返さない
 */
export function* commandCalls(command, cwd, check) {
  // shfmt の版は mise.toml で決まるので、どこで実行されてもこのリポジトリの版を使う
  const shfmt = spawnSync('shfmt', ['--to-json'], {
    cwd: ROOT,
    input: command,
    encoding: 'utf8',
    // 長いコマンドの構文木は spawnSync の既定の上限（1 MiB）を超える。待つ時間は timeout が抑える
    maxBuffer: Number.POSITIVE_INFINITY,
    timeout: SHFMT_TIMEOUT_MS,
    // SIGTERM を受けても終わらない shfmt を待たない
    killSignal: 'SIGKILL',
  });
  if (shfmt.status !== 0) {
    const [cause, next] = unreadable(shfmt);
    deny(`${check} の検査がコマンドを読めなかった（${cause}）。${next}`);
    return;
  }
  yield* walk(JSON.parse(shfmt.stdout), { cwd });
}

/** コマンドの実行を拒否し、reason を Claude に返す */
export function deny(reason) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
}
