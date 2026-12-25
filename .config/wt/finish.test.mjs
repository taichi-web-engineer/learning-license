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
  realpathSync,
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
  '.config/wt/take-in-base.sh',
  '.config/wt/install-deps.sh',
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
  // mise が受け取った呼び出し（1 回を「<作業ディレクトリ> <引数>」の 1 行）と、あれば mise run verify の代わりに実行する bash スクリプト
  const miseCallsFile = path.join(baseDir, 'mise-calls');
  const verifyScriptFile = path.join(baseDir, 'verify-script');

  mkdirSync(binDir);
  mkdirSync(path.join(homeDir, '.config'), { recursive: true });
  writeFileSync(ghCallsFile, '');
  writeFileSync(prFile, '');
  writeFileSync(miseCallsFile, '');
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
  // ツールと依存の導入（mise trust・install・exec）は記録だけして通す。
  // mise run verify は mise.toml の tasks.verify と同じく finish.sh verify を実行する（検査一式の mise run verify-checks は記録だけして通る）
  writeFileSync(
    path.join(binDir, 'mise'),
    `#!/usr/bin/env bash
printf '%s %s\\n' "$PWD" "$*" >>"${miseCallsFile}"
if [[ "$*" == "run verify" ]]; then
  if [[ -e "${verifyScriptFile}" ]]; then
    source "${verifyScriptFile}"
  fi
  exec .claude/skills/finish/scripts/finish.sh verify
fi
`,
  );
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
  // finish.sh の状態（tmp/finish/）を、このリポジトリと同じく git 管理外にする
  writeFileSync(path.join(repoDir, '.gitignore'), 'tmp/\n');
  await runGitAsync(repoDir, ['add', '-A']);
  await runGitAsync(repoDir, ['commit', '-m', 'init']);
  await runGitAsync(repoDir, ['push', '-u', 'origin', 'develop']);
  await runGitAsync(repoDir, ['remote', 'set-head', 'origin', 'develop']);

  // 作業ブランチの worktree と、その開いている PR（リモートの refs/pull/<番号>/head）
  await runGitAsync(repoDir, ['worktree', 'add', '-b', 'work', workDir]);
  writeFileSync(path.join(workDir, 'web/work.txt'), 'work\n');
  await runGitAsync(workDir, ['add', '-A']);
  await runGitAsync(workDir, ['commit', '-m', 'work']);

  // wt remove が worktree を消した後も mise の記録と突き合わせられるよう、実体のパスを先に得る
  const realWorkDir = realpathSync(workDir);
  const fx = {
    workDir,
    remoteDir,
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
    // 基点ブランチ（origin の develop）を、別の clone からの push で 1 コミット進める（file は web/ の下に書くファイル）
    async advanceBase(file = 'upstream.txt') {
      const otherDir = path.join(baseDir, 'other');
      await runGitAsync(baseDir, ['clone', remoteDir, otherDir]);
      writeFileSync(path.join(otherDir, 'web', file), 'upstream\n');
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
    prMergeCalls: () =>
      fx.ghCalls().filter((call) => call.startsWith('pr merge')),
    // 作業ブランチの worktree で呼んだ mise の引数（呼んだ順）
    miseCalls: () =>
      readFileSync(miseCallsFile, 'utf8')
        .split('\n')
        .filter((call) => call.startsWith(`${realWorkDir} `))
        .map((call) => call.slice(realWorkDir.length + 1)),
    // 取り込み後の mise run verify の中で、finish.sh verify の前に script（bash）を実行させる
    duringVerify(script) {
      writeFileSync(verifyScriptFile, script);
    },
    // 基点ブランチを別の clone から進める bash（duringVerify に渡す）
    advanceBaseScript: `(git clone -q "${remoteDir}" "${baseDir}/late" && cd "${baseDir}/late" && echo late >web/late.txt && git add -A && git commit -qm late && git push -q origin develop)\n`,
    // rev（コミットを指す式）を dir で解決したコミット
    async rev(dir, rev) {
      return (await runGitAsync(dir, ['rev-parse', rev])).stdout.trim();
    },
    // リモートにある作業ブランチの先頭
    remoteWork: () => fx.rev(remoteDir, 'refs/heads/work'),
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
  it('PR の先頭が origin/develop に後から入った変更を含まず、競合しなければ、worktree で取り込んで verify を通し、push した先頭を gh pr merge に渡して worktree を削除する', async () => {
    const fx = await createFixture();
    try {
      const head = await fx.remoteWork();
      await fx.advanceBase();

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 0, res.stderr);
      const merged = await fx.remoteWork();
      // worktree は消えているので、リモートで確かめる
      assert.deepEqual(
        [
          await fx.rev(fx.remoteDir, `${merged}^1`),
          await fx.rev(fx.remoteDir, `${merged}^2`),
        ],
        [head, await fx.rev(fx.remoteDir, 'refs/heads/develop')],
      );
      assert.deepEqual(fx.miseCalls(), [
        '-q trust ./mise.toml',
        'install',
        'exec -- pnpm --dir web install --frozen-lockfile',
        'run verify',
        'run verify-checks',
      ]);
      assert.deepEqual(fx.prMergeCalls(), [
        `pr merge ${PR_NUMBER} --merge --match-head-commit ${merged}`,
      ]);
      assert.equal(await fx.workDirRemoved(), true);
    } finally {
      fx.cleanup();
    }
  });

  it('origin/develop に後から入った変更と競合すれば、取り込みを取り消して、gh pr merge を呼ばずに終了コード 1 で終わる', async () => {
    const fx = await createFixture();
    try {
      const head = await fx.rev(fx.workDir, 'HEAD');
      await fx.advanceBase('work.txt');

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 1, res.stderr);
      assert.match(res.stderr, /origin\/develop と競合する/);
      assert.deepEqual(fx.prMergeCalls(), []);
      assert.equal(
        (await runGitAsync(fx.workDir, ['status', '--porcelain'])).stdout,
        '',
      );
      assert.equal(await fx.rev(fx.workDir, 'HEAD'), head);
    } finally {
      fx.cleanup();
    }
  });

  it('取り込んだ内容で verify が失敗すれば、push せず、gh pr merge を呼ばずに終了コード 1 で終わる', async () => {
    const fx = await createFixture();
    try {
      const head = await fx.remoteWork();
      await fx.advanceBase();
      fx.duringVerify('exit 1\n');

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 1, res.stderr);
      assert.equal(await fx.remoteWork(), head);
      assert.deepEqual(fx.prMergeCalls(), []);
      assert.equal(existsSync(fx.workDir), true);
    } finally {
      fx.cleanup();
    }
  });

  it('verify が、検査中に内容が変わったために記録せず成功で終われば、push せず、gh pr merge を呼ばずに終了コード 1 で終わる', async () => {
    const fx = await createFixture();
    try {
      const head = await fx.remoteWork();
      await fx.advanceBase();
      // finish.sh verify は、検査の前後で内容が違うと記録せずに終了コード 0 で終わる。ここでは記録せずに成功させて同じ状態を作る
      fx.duringVerify('exit 0\n');

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 1, res.stderr);
      assert.equal(await fx.remoteWork(), head);
      assert.deepEqual(fx.prMergeCalls(), []);
    } finally {
      fx.cleanup();
    }
  });

  it('verify のあいだに origin/develop がさらに進めば、gh pr merge を呼ばずに終了コード 1 で終わり、実行し直すと続きを取り込んでマージする', async () => {
    const fx = await createFixture();
    try {
      await fx.advanceBase();
      fx.duringVerify(fx.advanceBaseScript);

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 1, res.stderr);
      assert.deepEqual(fx.prMergeCalls(), []);

      fx.duringVerify('');
      const pushed = await fx.pushPr();
      const again = await fx.wtFinish('work');

      assert.equal(again.status, 0, again.stderr);
      const merged = await fx.remoteWork();
      assert.deepEqual(
        [
          await fx.rev(fx.remoteDir, `${merged}^1`),
          await fx.rev(fx.remoteDir, `${merged}^2`),
        ],
        [pushed, await fx.rev(fx.remoteDir, 'refs/heads/develop')],
      );
      assert.deepEqual(fx.prMergeCalls(), [
        `pr merge ${PR_NUMBER} --merge --match-head-commit ${merged}`,
      ]);
    } finally {
      fx.cleanup();
    }
  });

  it('worktree に push していないコミットがあれば、取り込まず、push せず、gh pr merge を呼ばずに終了コード 1 で終わる', async () => {
    const fx = await createFixture();
    try {
      const head = await fx.remoteWork();
      await fx.advanceBase();
      await runGitAsync(fx.workDir, [
        'commit',
        '--allow-empty',
        '-m',
        'unpushed',
      ]);
      const local = await fx.rev(fx.workDir, 'HEAD');

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 1, res.stderr);
      assert.equal(await fx.remoteWork(), head);
      assert.equal(await fx.rev(fx.workDir, 'HEAD'), local);
      assert.deepEqual(fx.prMergeCalls(), []);
    } finally {
      fx.cleanup();
    }
  });

  it('worktree にコミットしていない変更があれば、取り込まず、gh pr merge を呼ばずに終了コード 1 で終わる', async () => {
    const fx = await createFixture();
    try {
      const head = await fx.rev(fx.workDir, 'HEAD');
      await fx.advanceBase();
      writeFileSync(path.join(fx.workDir, 'web/draft.txt'), 'draft\n');

      const res = await fx.wtFinish('work');

      assert.equal(res.status, 1, res.stderr);
      assert.equal(await fx.rev(fx.workDir, 'HEAD'), head);
      assert.deepEqual(fx.prMergeCalls(), []);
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
      assert.deepEqual(fx.prMergeCalls(), [
        `pr merge ${PR_NUMBER} --merge --match-head-commit ${head}`,
      ]);
      assert.deepEqual(fx.miseCalls(), []);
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
