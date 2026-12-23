// Bash の PreToolUse フック（bash_hook.mjs を使うスクリプト）のテストが共有する、フックの実行
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

/**
 * フックの script に input（標準入力の JSON にする値）を渡し、拒否の理由を返す。拒否しなければ undefined。
 * options は spawnSync に渡す（cwd・env）
 */
export function denyReason(script, input, options = {}) {
  const res = spawnSync(process.execPath, [script], {
    ...options,
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  if (res.stdout === '') return undefined;
  const { hookSpecificOutput: output } = JSON.parse(res.stdout);
  assert.equal(output.hookEventName, 'PreToolUse');
  assert.equal(output.permissionDecision, 'deny');
  return output.permissionDecisionReason;
}
