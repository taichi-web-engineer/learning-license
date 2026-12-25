// .config/wt.toml の finish エイリアスを、一時リポジトリで `wt -y finish <ブランチ>` として実行する回帰テスト
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  GIT_TEST_ENV,
  runGitAsync,
  spawnAsync,
} from '../../scripts/git_test_helpers.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
// エイリアスと、エイリアスが呼ぶスクリプト（一時リポジトリの同じパスに置く）
const ALIAS_FILES = [
  '.config/wt.toml',
  '.config/wt/check-default-branch.sh',
  '.claude/skills/finish/scripts/finish.sh',
];
// wt の実体。PATH の wt が mise のシムだと、シムは PATH の先頭に置いたスタブの mise を呼んでしまう
const WT = spawnSync('mise', ['which', 'wt'], {
  cwd: ROOT,
  encoding: 'utf8',
}).stdout.trim();
assert.ok(WT, 'mise which wt で wt の実体を得られない');
const PR_NUMBER = 7;

async function createFixture() {
  const baseDir = mkdtempSync(path.join(tmpdir(), 'wt-finish-test-'));
  const remoteDir = path.join(baseDir, 'remote.git');
  const repoDir = path.join(baseDir, 'repo');
  const workDir = path.join(baseDir, 'repo.work');
  const binDir = path.join(baseDir, 'bin');
  const homeDir = path.join(baseDir, 'home');
  // gh が受け取った引数（1 回の呼び出しを 1 行）と、gh pr list が返す「<PR 番号> <先頭コミット>」
  const ghCallsFile = path.join(baseDir, 'gh-calls');
  const prFile = path.join(baseDir, 'pr');

  mkdirSync(binDir);
  mkdirSync(path.join(homeDir, '.config'), { recursive: true });
  writeFileSync(ghCallsFile, '');
  writeFileSync(prFile, '');
  writeFileSync(
    path.join(binDir, 'gh'),
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >>"${ghCallsFile}"
if [[ "$1 $2" == "pr list" ]]; then
  cat "${prFile}"
fi
`,
  );
  // エイリアスがメイン worktree で行うツールと依存の導入（mise trust・install・exec）を、何もせず通す
  writeFileSync(path.join(binDir, 'mise'), '#!/usr/bin/env bash\nexit 0\n');
  chmodSync(path.join(binDir, 'gh'), 0o755);
  chmodSync(path.join(binDir, 'mise'), 0o755);
  // エイリアスの中の wt remove が、mise のシムを通らずに実体を呼ぶ
  symlinkSync(WT, path.join(binDir, 'wt'));

  // HOME と XDG_CONFIG_HOME を一時ディレクトリにして、ユーザーの wt の設定を読まず、承認記録（approvals.toml）を書き換えない
  const env = {
    ...GIT_TEST_ENV,
    PATH: `${binDir}:${process.env.PATH ?? ''}`,
    HOME: homeDir,
    XDG_CONFIG_HOME: path.join(homeDir, '.config'),
  };

  await runGitAsync(baseDir, [
    'init',
    '--bare',
    '--initial-branch=develop',
    remoteDir,
  ]);
  await runGitAsync(baseDir, ['clone', remoteDir, repoDir]);
  for (const file of ALIAS_FILES) {
    cpSync(path.join(ROOT, file), path.join(repoDir, file));
  }
  mkdirSync(path.join(repoDir, 'web'));
  writeFileSync(path.join(repoDir, 'web/app.txt'), 'v1\n');
  writeFileSync(path.join(repoDir, 'mise.toml'), '');
  await runGitAsync(repoDir, ['add', '-A']);
  await runGitAsync(repoDir, ['commit', '-m', 'init']);
  await runGitAsync(repoDir, ['push', '-u', 'origin', 'develop']);
  await runGitAsync(repoDir, ['remote', 'set-head', 'origin', 'develop']);

  // 作業ブランチの worktree と、その開いている PR（リモートの refs/pull/<番号>/head）
  await runGitAsync(repoDir, ['worktree', 'add', '-b', 'work', workDir]);
  writeFileSync(path.join(workDir, 'web/work.txt'), 'work\n');
  await runGitAsync(workDir, ['add', '-A']);
  await runGitAsync(workDir, ['commit', '-m', 'work']);

  const fx = {
    workDir,
    // 作業ブランチを push し、その先頭を PR の先頭にする。PR の先頭コミットを返す
    async pushPr() {
      await runGitAsync(workDir, ['push', '-u', 'origin', 'work']);
      await runGitAsync(workDir, [
        'push',
        'origin',
        `work:refs/pull/${PR_NUMBER}/head`,
      ]);
      const head = (
        await runGitAsync(workDir, ['rev-parse', 'HEAD'])
      ).stdout.trim();
      writeFileSync(prFile, `${PR_NUMBER} ${head}\n`);
      return head;
    },
    // 基点ブランチ（origin の develop）を、別の clone からの push で 1 コミット進める
    async advanceBase() {
      const otherDir = path.join(baseDir, 'other');
      await runGitAsync(baseDir, ['clone', remoteDir, otherDir]);
      writeFileSync(path.join(otherDir, 'web/upstream.txt'), 'upstream\n');
      await runGitAsync(otherDir, ['add', '-A']);
      await runGitAsync(otherDir, ['commit', '-m', 'base']);
      await runGitAsync(otherDir, ['push', 'origin', 'develop']);
    },
    // 進んだ基点ブランチを、作業ブランチへマージで取り込む
    async takeInBase() {
      await runGitAsync(workDir, ['fetch', 'origin']);
      await runGitAsync(workDir, ['merge', 'origin/develop']);
    },
    // メイン worktree（develop）で wt -y finish <ブランチ> を実行する
    wtFinish(branch) {
      return spawnAsync(WT, ['-y', 'finish', branch], { cwd: repoDir, env });
    },
    ghCalls: () =>
      readFileSync(ghCallsFile, 'utf8').split('\n').filter(Boolean),
    // wt remove はバックグラウンドで削除するので、worktree が消えるまで待つ。消えたかどうかを返す
    async workDirRemoved() {
      for (let i = 0; i < 100 && existsSync(workDir); i++) {
        await sleep(100);
      }
      return !existsSync(workDir);
    },
    cleanup() {
      rmSync(baseDir, { recursive: true, force: true });
    },
  };
  await fx.pushPr();
  return fx;
}

describe('wt finish', { concurrency: availableParallelism() }, () => {
  it('PR の先頭が origin/develop に後から入った変更を含まなければ、gh pr merge を呼ばずに終了コード 1 で終わる', async () => {
    const fx = await createFixture();
    try {
      await fx.advanceBase();

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 1, res.stderr);
      assert.match(res.stderr, /origin\/develop の先端を含まない/);
      assert.deepEqual(
        fx.ghCalls().filter((call) => call.startsWith('pr merge')),
        [],
      );
      assert.equal(existsSync(fx.workDir), true);
    } finally {
      fx.cleanup();
    }
  });

  it('PR の先頭が origin/develop の先端を含めば、確かめた先頭コミットを指定して gh pr merge を呼び、worktree を削除する', async () => {
    const fx = await createFixture();
    try {
      await fx.advanceBase();
      await fx.takeInBase();
      const head = await fx.pushPr();

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 0, res.stderr);
      assert.deepEqual(
        fx.ghCalls().filter((call) => call.startsWith('pr merge')),
        [`pr merge ${PR_NUMBER} --merge --match-head-commit ${head}`],
      );
      assert.equal(await fx.workDirRemoved(), true);
    } finally {
      fx.cleanup();
    }
  });

  for (const branch of ['develop', 'main']) {
    it(`${branch} を渡すと、gh を呼ばずに終了コード 1 で止まる`, async () => {
      const fx = await createFixture();
      try {
        const res = await fx.wtFinish(branch);

        assert.equal(res.status, 1, res.stderr);
        assert.deepEqual(fx.ghCalls(), []);
      } finally {
        fx.cleanup();
      }
    });
  }
});
