import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { GIT_TEST_ENV, runGit } from './git_test_helpers.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'block_pushed_amend.mjs');

describe('block_pushed_amend.mjs', () => {
  let dir;
  let pushed;
  let unpushed;

  const commit = (repo, title) =>
    runGit(repo, ['commit', '--quiet', '--allow-empty', '-m', title]);
  // HEAD が、遅れて作った origin/develop に含まれるリポジトリ。HEAD は追跡ブランチの先端ではなく、その祖先
  const makePushedRepo = (name) => {
    const repo = path.join(dir, name);
    runGit(dir, ['init', '--quiet', name]);
    commit(repo, 'pushed');
    commit(repo, 'newer');
    runGit(repo, ['update-ref', 'refs/remotes/origin/develop', 'HEAD']);
    runGit(repo, ['reset', '--quiet', '--hard', 'HEAD~1']);
    return repo;
  };
  // フックに command を渡し、拒否の理由を返す。拒否しなければ undefined
  const denyReason = (cwd, command) => {
    const res = spawnSync(process.execPath, [SCRIPT], {
      cwd: dir,
      env: GIT_TEST_ENV,
      input: JSON.stringify({ cwd, tool_input: { command } }),
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, res.stderr);
    if (res.stdout === '') return undefined;
    const { hookSpecificOutput: output } = JSON.parse(res.stdout);
    assert.equal(output.hookEventName, 'PreToolUse');
    assert.equal(output.permissionDecision, 'deny');
    return output.permissionDecisionReason;
  };

  // フックはリポジトリを変えないので、全テストで共有する
  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'block-pushed-amend-'));
    pushed = makePushedRepo('pushed');
    unpushed = makePushedRepo('unpushed');
    commit(unpushed, 'local');
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('HEAD が push 済みなら、HEAD を示して拒否する', () => {
    const hash = runGit(pushed, ['rev-parse', '--short', 'HEAD']).stdout.trim();
    assert.equal(
      denyReason(pushed, 'git commit --amend --no-edit'),
      `HEAD（${hash} pushed）は push 済みのコミット。直前の git commit が失敗していないか git log -1 で確かめる`,
    );
  });

  it('HEAD が未 push なら拒否しない', () => {
    assert.equal(
      denyReason(unpushed, 'git commit --amend --no-edit'),
      undefined,
    );
  });

  it('メッセージやヒアドキュメントの中の git commit --amend では拒否しない', () => {
    for (const command of [
      'git commit -m "git commit --amend を止める"',
      `git commit -m "$(cat <<'BODY'\nit's "quoted"\ngit commit --amend\nBODY\n)"`,
      "gh pr create --body-file - <<'BODY'\ngit commit --amend\nBODY",
      'git log --grep commit -- --amend',
    ]) {
      assert.equal(denyReason(pushed, command), undefined, command);
    }
  });

  it('ほかのコマンドとつないだ git commit --amend も拒否する', () => {
    for (const command of [
      'git add -A && git commit --amend --no-edit 2>&1 | tail -5',
      'git -c core.editor=true commit --amend',
      'if true; then (git commit -a --amend); fi',
    ]) {
      assert.match(denyReason(pushed, command) ?? '', /push 済み/, command);
    }
  });

  it('cd と git -C の先のリポジトリの HEAD で判定する', () => {
    for (const command of [
      'cd ../pushed && git commit --amend',
      'git -C ../pushed commit --amend',
    ]) {
      assert.match(denyReason(unpushed, command) ?? '', /push 済み/, command);
    }
    for (const command of [
      `cd "${unpushed}" && git commit --amend`,
      'git -C ../unpushed commit --amend',
    ]) {
      assert.equal(denyReason(pushed, command), undefined, command);
    }
  });

  it('サブシェルとコマンド置換の中の cd は、その外の判定に影響しない', () => {
    for (const command of [
      '(cd ../unpushed && git status) && git commit --amend',
      'echo "$(cd ../unpushed && pwd)" && git commit --amend',
    ]) {
      assert.match(denyReason(pushed, command) ?? '', /push 済み/, command);
    }
  });
});
