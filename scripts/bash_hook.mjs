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

/**
 * cwd で実行する Bash の command にあるコマンドの実行を、{ name, args, cwd } として書かれた順に返す。
 * name と args は引用符を外した語、cwd はそのコマンドを実行するディレクトリ（手前の cd をたどった先）。
 * command を読めないときは、check（検査の名前）を添えて伝え、1 で終える（フックはコマンドを止めない）
 */
export function* commandCalls(command, cwd, check) {
  // shfmt の版は mise.toml で決まるので、どこで実行されてもこのリポジトリの版を使う
  const shfmt = spawnSync('shfmt', ['--to-json'], {
    cwd: ROOT,
    input: command,
    encoding: 'utf8',
  });
  if (shfmt.status !== 0) {
    console.error(
      `${check} の検査を飛ばした: ${shfmt.error?.message ?? shfmt.stderr}`,
    );
    process.exit(1);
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
