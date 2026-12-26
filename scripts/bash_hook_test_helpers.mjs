// Bash の PreToolUse フック（bash_hook.mjs を使うスクリプト）のテストが共有する、フックの実行
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { spawnAsync } from './git_test_helpers.mjs';

// フックの実行結果 res から拒否の理由を読む。拒否していなければ undefined
function reasonOf(res) {
  assert.equal(res.status, 0, res.stderr);
  if (res.stdout === '') return undefined;
  const { hookSpecificOutput: output } = JSON.parse(res.stdout);
  assert.equal(output.hookEventName, 'PreToolUse');
  assert.equal(output.permissionDecision, 'deny');
  return output.permissionDecisionReason;
}

/**
 * フックの script に input（標準入力の JSON にする値）を渡し、拒否の理由を返す。拒否しなければ undefined。
 * options は spawnSync に渡す（cwd・env）
 */
export function denyReason(script, input, options = {}) {
  return reasonOf(
    spawnSync(process.execPath, [script], {
      ...options,
      input: JSON.stringify(input),
      encoding: 'utf8',
    }),
  );
}

/** denyReason の非同期版。待ち時間のあるフックの実行を並列に進めるために使う */
export async function denyReasonAsync(script, input, options = {}) {
  return reasonOf(
    await spawnAsync(process.execPath, [script], {
      ...options,
      input: JSON.stringify(input),
    }),
  );
}
