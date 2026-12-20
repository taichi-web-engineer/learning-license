import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

const FINISH_SCRIPT = path.resolve(import.meta.dirname, 'finish.sh');
const AGY_STOP = {
  conversationId: 'main-1',
  terminationReason: 'NO_TOOL_CALL',
  fullyIdle: true,
  continuationActive: false,
};

const GIT_LOCAL_ENV_VARS = new Set(
  spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' })
    .stdout.split(/\r?\n/)
    .filter(Boolean),
);

function cleanGitEnv(extra = {}) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!GIT_LOCAL_ENV_VARS.has(key) && value !== undefined) {
      env[key] = value;
    }
  }
  return {
    ...env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    ...extra,
  };
}

function run(cmd, args, { cwd, env, input } = {}) {
  return spawnSync(cmd, args, {
    cwd,
    env: env ?? cleanGitEnv(),
    input,
    encoding: 'utf8',
  });
}

function mustRun(cmd, args, options) {
  const res = run(cmd, args, options);
  assert.equal(
    res.status,
    0,
    `${cmd} ${args.join(' ')} failed (${res.status}):\nstdout: ${res.stdout}\nstderr: ${res.stderr}`,
  );
  return res;
}

function createFixture({ formatFail = false, reviewFail = false } = {}) {
  const baseDir = mkdtempSync(path.join(tmpdir(), 'finish-test-'));
  const remoteDir = path.join(baseDir, 'remote.git');
  const repoDir = path.join(baseDir, 'repo');
  const binDir = path.join(baseDir, 'bin');
  const verifyCountFile = path.join(baseDir, 'verify-count');
  const leaksGitCountFile = path.join(baseDir, 'leaks-git-count');
  const prHeadFile = path.join(baseDir, 'pr-head');

  mkdirSync(binDir, { recursive: true });
  writeFileSync(verifyCountFile, '');
  writeFileSync(leaksGitCountFile, '');
  writeFileSync(prHeadFile, '');

  const miseStub = `#!/usr/bin/env bash
set -euo pipefail
case "\${1:-}" in
  run)
    case "\${2:-}" in
      format)
        if [[ "${formatFail ? '1' : '0'}" == "1" ]]; then
          echo "BIOME_FORMAT_DIAGNOSTIC: unfixable lint error"
          exit 1
        fi
        ;;
      leaks)
        cat >/dev/null
        ;;
      leaks-git)
        echo "1" >>"${leaksGitCountFile}"
        ;;
      verify)
        echo "1" >>"${verifyCountFile}"
        ;;
      *)
        exit 1
        ;;
    esac
    ;;
  exec)
    echo "STUB_REVIEW_FINDING"
    echo "STUB_REVIEW_EXEC_LOG" >&2
    exit ${reviewFail ? '1' : '0'}
    ;;
  *)
    exit 1
    ;;
esac
`;
  const ghStub = `#!/usr/bin/env bash
set -euo pipefail
cat "${prHeadFile}"
`;
  const misePath = path.join(binDir, 'mise');
  const ghPath = path.join(binDir, 'gh');
  writeFileSync(misePath, miseStub);
  writeFileSync(ghPath, ghStub);
  chmodSync(misePath, 0o755);
  chmodSync(ghPath, 0o755);

  mustRun('git', ['init', '--bare', '--initial-branch=develop', remoteDir]);
  mustRun('git', ['clone', remoteDir, repoDir]);
  mustRun('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  mustRun('git', ['config', 'user.email', 'test@example.com'], {
    cwd: repoDir,
  });

  mkdirSync(path.join(repoDir, 'progress'), { recursive: true });
  mkdirSync(path.join(repoDir, 'knowledge'), { recursive: true });
  mkdirSync(path.join(repoDir, 'web'), { recursive: true });
  mkdirSync(path.join(repoDir, '.claude/skills/finish/scripts'), {
    recursive: true,
  });

  const scriptInRepo = path.join(
    repoDir,
    '.claude/skills/finish/scripts/finish.sh',
  );
  writeFileSync(path.join(repoDir, '.gitignore'), '/tmp/\n');
  writeFileSync(path.join(repoDir, 'progress/fsrs_state.json'), '{}\n');
  writeFileSync(path.join(repoDir, 'knowledge/error_notebook.md'), '# log\n');
  writeFileSync(path.join(repoDir, 'web/app.txt'), 'v1\n');
  copyFileSync(FINISH_SCRIPT, scriptInRepo);
  chmodSync(scriptInRepo, 0o755);

  mustRun('git', ['add', '-A'], { cwd: repoDir });
  mustRun('git', ['commit', '-m', 'init'], { cwd: repoDir });
  mustRun('git', ['push', '-u', 'origin', 'develop'], { cwd: repoDir });
  mustRun('git', ['branch', 'main'], { cwd: repoDir });
  mustRun('git', ['remote', 'set-head', 'origin', 'develop'], { cwd: repoDir });

  const env = cleanGitEnv({
    PATH: `${binDir}:${process.env.PATH ?? ''}`,
  });

  const countLines = (file) =>
    readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).length;

  return {
    repoDir,
    prHeadFile,
    verifyCount: () => countLines(verifyCountFile),
    leaksGitCount: () => countLines(leaksGitCountFile),
    finish(args, input) {
      return run(scriptInRepo, args, { cwd: repoDir, env, input });
    },
    cleanup() {
      rmSync(baseDir, { recursive: true, force: true });
    },
  };
}

function writeFreshHtml(repoDir, deltaMs = 10_000) {
  const htmlPath = path.join(repoDir, 'tmp/changes.html');
  const allDiffPath = path.join(repoDir, 'tmp/finish/all.diff');
  writeFileSync(htmlPath, '<html lang="ja"><body>ok</body></html>\n');
  const now = Date.now();
  const baseTime = new Date(now - 10_000);
  const htmlTime = new Date(now + deltaMs);
  utimesSync(allDiffPath, baseTime, baseTime);
  utimesSync(htmlPath, htmlTime, htmlTime);
}

describe('finish.sh', () => {
  it('develop 上の学習セッション専用パスだけの更新は Stop フックで差し戻さない', () => {
    const fx = createFixture();
    try {
      mkdirSync(path.join(fx.repoDir, 'progress/ginou_runs'), {
        recursive: true,
      });
      writeFileSync(
        path.join(fx.repoDir, 'progress/fsrs_state.json'),
        '{"a":1}\n',
      );
      writeFileSync(
        path.join(fx.repoDir, 'progress/ginou_runs/2026-12-20_no01.md'),
        '# run\n',
      );
      writeFileSync(
        path.join(fx.repoDir, 'knowledge/error_notebook.md'),
        '# log\n- entry\n',
      );

      const claudeRes = fx.finish(['hook', 'claude'], '{}');
      assert.equal(claudeRes.status, 0);
      assert.equal(claudeRes.stderr, '');

      const agyRes = fx.finish(['hook', 'agy'], JSON.stringify(AGY_STOP));
      assert.equal(agyRes.status, 0);
      assert.equal(agyRes.stdout.trim(), '{}');
    } finally {
      fx.cleanup();
    }
  });

  it('develop 上のコード変更と作業ブランチ上の progress 変更は Stop フックで差し戻す', () => {
    const fx = createFixture();
    try {
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      const devCodeRes = fx.finish(['hook', 'agy'], JSON.stringify(AGY_STOP));
      assert.equal(devCodeRes.status, 0);
      assert.equal(JSON.parse(devCodeRes.stdout).decision, 'continue');

      mustRun('git', ['checkout', '--', 'web/app.txt'], { cwd: fx.repoDir });
      mustRun('git', ['checkout', '-b', 'feat-schema'], { cwd: fx.repoDir });
      writeFileSync(
        path.join(fx.repoDir, 'progress/fsrs_state.json'),
        '{"v":2}\n',
      );

      const featProgressRes = fx.finish(['hook', 'claude'], '{}');
      assert.equal(featProgressRes.status, 2);
      assert.match(featProgressRes.stderr, /finish スキル/);
    } finally {
      fx.cleanup();
    }
  });

  it('同一ツリーの再発火・ループ防止フラグ・エラー停止・サブエージェント停止では差し戻さない', () => {
    const fx = createFixture();
    try {
      mustRun('git', ['checkout', '-b', 'feat-guards'], { cwd: fx.repoDir });
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const first = fx.finish(['hook', 'agy'], JSON.stringify(AGY_STOP));
      assert.equal(JSON.parse(first.stdout).decision, 'continue');

      const sameTree = fx.finish(['hook', 'agy'], JSON.stringify(AGY_STOP));
      assert.equal(sameTree.stdout.trim(), '{}');

      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v3\n');
      for (const payload of [
        { ...AGY_STOP, continuationActive: true },
        { ...AGY_STOP, fullyIdle: false },
        { ...AGY_STOP, terminationReason: 'ERROR' },
        { ...AGY_STOP, rootConversationId: 'parent-1' },
      ]) {
        const res = fx.finish(['hook', 'agy'], JSON.stringify(payload));
        assert.equal(res.status, 0);
        assert.equal(res.stdout.trim(), '{}');
      }

      const claudeLoop = fx.finish(
        ['hook', 'claude'],
        JSON.stringify({ stop_hook_active: true }),
      );
      assert.equal(claudeLoop.status, 0);
      assert.equal(claudeLoop.stderr, '');
    } finally {
      fx.cleanup();
    }
  });

  it('scope は保護ブランチ develop と main を拒否する', () => {
    const fx = createFixture();
    try {
      const devRes = fx.finish(['scope']);
      assert.equal(devRes.status, 1);
      assert.match(devRes.stderr, /作業ブランチにいない/);

      mustRun('git', ['checkout', 'main'], { cwd: fx.repoDir });
      const mainRes = fx.finish(['scope']);
      assert.equal(mainRes.status, 1);
      assert.match(mainRes.stderr, /作業ブランチにいない/);
    } finally {
      fx.cleanup();
    }
  });

  it('scope 中の format 失敗時に標準出力の診断を stderr へ表示する', () => {
    const fx = createFixture({ formatFail: true });
    try {
      mustRun('git', ['checkout', '-b', 'feat-fmt-err'], { cwd: fx.repoDir });
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const res = fx.finish(['scope']);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /BIOME_FORMAT_DIAGNOSTIC/);
    } finally {
      fx.cleanup();
    }
  });

  it('review は Codex の標準出力だけを流し、標準エラー出力はログファイルに残す', () => {
    const fx = createFixture();
    try {
      mustRun('git', ['checkout', '-b', 'feat-review-out'], {
        cwd: fx.repoDir,
      });
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const res = fx.finish(['review']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(res.stdout.split('STUB_REVIEW_FINDING').length - 1, 1);
      assert.doesNotMatch(res.stdout + res.stderr, /STUB_REVIEW_EXEC_LOG/);

      const logPath = res.stdout.match(/実行ログ: (\S+)/)?.[1];
      assert.ok(logPath, res.stdout);
      assert.match(
        readFileSync(path.join(fx.repoDir, logPath), 'utf8'),
        /STUB_REVIEW_EXEC_LOG/,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('review は Codex の失敗時にログの末尾を表示し、レビュー済みとして記録しない', () => {
    const fx = createFixture({ reviewFail: true });
    try {
      mustRun('git', ['checkout', '-b', 'feat-review-fail'], {
        cwd: fx.repoDir,
      });
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const res = fx.finish(['review']);
      assert.notEqual(res.status, 0);
      assert.match(res.stderr, /STUB_REVIEW_EXEC_LOG/);
      assert.equal(
        existsSync(path.join(fx.repoDir, 'tmp/finish/reviewed')),
        false,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('ready と done が未レビュー・古い HTML・ステージ不整合を止め、同一ツリーで verify を再実行しない', () => {
    const fx = createFixture();
    try {
      mustRun('git', ['checkout', '-b', 'feat-flow'], { cwd: fx.repoDir });
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      assert.equal(fx.finish(['scope']).status, 0);

      const unreviewed = fx.finish(['ready']);
      assert.equal(unreviewed.status, 1);
      assert.match(unreviewed.stderr, /レビューしていない変更がある/);

      const rev = fx.finish(['review']);
      assert.equal(rev.status, 0);
      assert.equal(fx.finish(['scope']).status, 0);

      writeFreshHtml(fx.repoDir, -20_000);
      const staleHtml = fx.finish(['ready']);
      assert.equal(staleHtml.status, 1);
      assert.match(staleHtml.stderr, /最後の scope より後に作る/);

      writeFreshHtml(fx.repoDir);

      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v1.5\n');
      mustRun('git', ['add', 'web/app.txt'], { cwd: fx.repoDir });
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      const indexMismatch = fx.finish(['ready']);
      assert.equal(indexMismatch.status, 1);
      assert.match(
        indexMismatch.stderr,
        /ステージした内容と作業ツリーが食い違う/,
      );

      mustRun('git', ['add', 'web/app.txt'], { cwd: fx.repoDir });
      const readyOk = fx.finish(['ready']);
      assert.equal(readyOk.status, 0, readyOk.stderr);
      assert.equal(fx.verifyCount(), 1);
      assert.equal(fx.leaksGitCount(), 0);

      mustRun('git', ['commit', '-m', 'chore: test flow'], { cwd: fx.repoDir });
      const head = mustRun('git', ['rev-parse', 'HEAD'], {
        cwd: fx.repoDir,
      }).stdout.trim();
      writeFileSync(fx.prHeadFile, `${head}\n`);

      const doneOk = fx.finish(['done']);
      assert.equal(doneOk.status, 0, doneOk.stderr);
      assert.match(doneOk.stdout, /verify を飛ばす/);
      assert.equal(fx.verifyCount(), 1);
      assert.equal(fx.leaksGitCount(), 1);

      const doneAgain = fx.finish(['done']);
      assert.equal(doneAgain.status, 0, doneAgain.stderr);
      assert.equal(fx.leaksGitCount(), 1);

      const hookAfterDone = fx.finish(['hook', 'claude'], '{}');
      assert.equal(hookAfterDone.status, 0);
      assert.equal(hookAfterDone.stderr, '');
    } finally {
      fx.cleanup();
    }
  });

  it('ready はステージ済みの移動元・削除元に再作成されたファイルを不整合として止める', () => {
    const fx = createFixture();
    try {
      mustRun('git', ['checkout', '-b', 'feat-mv'], { cwd: fx.repoDir });
      mustRun('git', ['mv', 'web/app.txt', 'web/app-new.txt'], {
        cwd: fx.repoDir,
      });
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'recreated\n');

      assert.equal(fx.finish(['scope']).status, 0);
      assert.equal(fx.finish(['review']).status, 0);
      assert.equal(fx.finish(['scope']).status, 0);

      writeFreshHtml(fx.repoDir);

      const mismatch = fx.finish(['ready']);
      assert.equal(mismatch.status, 1);
      assert.match(mismatch.stderr, /ステージした内容と作業ツリーが食い違う/);

      mustRun('git', ['add', 'web/app.txt'], { cwd: fx.repoDir });
      const ok = fx.finish(['ready']);
      assert.equal(ok.status, 0, ok.stderr);
    } finally {
      fx.cleanup();
    }
  });

  it('ready はグロブ記号を含むファイル名をリテラルとして比較する', () => {
    const fx = createFixture();
    try {
      mustRun('git', ['checkout', '-b', 'feat-literal'], { cwd: fx.repoDir });
      writeFileSync(path.join(fx.repoDir, 'web/[id].tsx'), 'v1\n');
      writeFileSync(path.join(fx.repoDir, 'web/i.tsx'), 'unstaged\n');
      mustRun('git', ['--literal-pathspecs', 'add', 'web/[id].tsx'], {
        cwd: fx.repoDir,
      });

      assert.equal(fx.finish(['scope']).status, 0);
      assert.equal(fx.finish(['review']).status, 0);
      assert.equal(fx.finish(['scope']).status, 0);
      writeFreshHtml(fx.repoDir);

      const res = fx.finish(['ready']);
      assert.equal(res.status, 0, res.stderr);
    } finally {
      fx.cleanup();
    }
  });
});
