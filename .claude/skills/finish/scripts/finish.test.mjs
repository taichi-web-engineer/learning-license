import assert from 'node:assert/strict';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  GIT_TEST_ENV,
  runGitAsync,
  spawnAsync,
} from '../../../../scripts/git_test_helpers.mjs';

const FINISH_SCRIPT = path.resolve(import.meta.dirname, 'finish.sh');
// mise.toml の tasks.verify の run（スタブの mise run verify が、検査一式だけを差し替えてこれを実行する）
const VERIFY_TASK_RUN = readFileSync(
  path.resolve(import.meta.dirname, '../../../../mise.toml'),
  'utf8',
).match(/^\[tasks\.verify\]\n(?:.*\n)*?run = "([^"]+)"$/m)?.[1];
assert.ok(VERIFY_TASK_RUN, 'mise.toml の tasks.verify に run の文字列がない');
// lefthook.yml の pre-commit の lint ジョブの run（スタブの mise run lint と組み合わせて実行する）
const LINT_HOOK_RUN = readFileSync(
  path.resolve(import.meta.dirname, '../../../../lefthook.yml'),
  'utf8',
).match(/^\s*-\s*name:\s*lint\n\s*run:\s*(.+)$/m)?.[1];
assert.ok(LINT_HOOK_RUN, 'lefthook.yml の lint ジョブに run がない');
// scripts/check_mutant.mjs が --test のファイルの HEAD の版の写しの名前に挟む印（writeHeadTest）。
// finish.sh の見ている形が check_mutant.mjs のつける名前からずれたらテストが落ちるよう、check_mutant.mjs から読む
const HEAD_TEST_MARK = readFileSync(
  path.resolve(import.meta.dirname, '../../../../scripts/check_mutant.mjs'),
  'utf8',
).match(/\$\{name\.slice\(0, stemEnd\)\}(\S+?)\$\{process\.pid\}/)?.[1];
assert.ok(
  HEAD_TEST_MARK,
  'scripts/check_mutant.mjs の writeHeadTest に一時ファイルの名前がない',
);
const AGY_STOP = {
  conversationId: 'main-1',
  terminationReason: 'NO_TOOL_CALL',
  fullyIdle: true,
  continuationActive: false,
};

async function createFixture({
  formatFail = false,
  reviewFail = false,
  externalDiff = false,
} = {}) {
  const baseDir = mkdtempSync(path.join(tmpdir(), 'finish-test-'));
  const remoteDir = path.join(baseDir, 'remote.git');
  const repoDir = path.join(baseDir, 'repo');
  const binDir = path.join(baseDir, 'bin');
  const verifyCountFile = path.join(baseDir, 'verify-count');
  const leaksGitCountFile = path.join(baseDir, 'leaks-git-count');
  // verify-checks が依存タスク（lint）まで実行した回数
  const lintCountFile = path.join(baseDir, 'lint-count');
  // mise run lint を直接実行した回数と、失敗させる印
  const lintRunCountFile = path.join(baseDir, 'lint-run-count');
  const lintFailFile = path.join(baseDir, 'lint-fail');
  const prHeadFile = path.join(baseDir, 'pr-head');
  // 機密検査（tasks.leaks）が最後に受け取った差分と、このファイルがあれば検査を失敗させる印
  const leaksInputFile = path.join(baseDir, 'leaks-input');
  const leaksFailFile = path.join(baseDir, 'leaks-fail');
  // 検査一式（tasks.verify-checks）のふるまい。空なら通る、fail なら失敗、modify なら検査中に作業ツリーを変えて通る。
  // race なら、検査中に別の mise run verify を始めてそれを失敗させ、自分は通る。
  // leaks-fail と leaks-term は、検査一式は通り、コミット履歴の機密検査（tasks.leaks-git）が失敗するか、呼び出し元を中断させる
  const verifyModeFile = path.join(baseDir, 'verify-mode');
  // 整形（tasks.format）を実行した回数と、このファイルがあれば整形中に作るファイルのパス（リポジトリのルートから）
  const formatCountFile = path.join(baseDir, 'format-count');
  const formatWritesFile = path.join(baseDir, 'format-writes');
  // codex review（mise exec）が受け取った環境変数 FACT_CHECK_REUSE_CACHE の値
  const reviewReuseFile = path.join(baseDir, 'review-reuse');
  // codex review（mise exec）が受け取った引数
  const reviewArgsFile = path.join(baseDir, 'review-args');

  mkdirSync(binDir, { recursive: true });
  writeFileSync(verifyCountFile, '');
  writeFileSync(formatCountFile, '');
  writeFileSync(leaksGitCountFile, '');
  writeFileSync(lintCountFile, '');
  writeFileSync(lintRunCountFile, '');
  writeFileSync(prHeadFile, '');
  writeFileSync(verifyModeFile, '');

  const miseStub = `#!/usr/bin/env bash
set -euo pipefail
case "\${1:-}" in
  run)
    case "\${2:-}" in
      format)
        echo "1" >>"${formatCountFile}"
        if [[ -e "${formatWritesFile}" ]]; then
          echo "v1" >"${repoDir}/$(cat "${formatWritesFile}")"
        fi
        if [[ "${formatFail ? '1' : '0'}" == "1" ]]; then
          echo "BIOME_FORMAT_DIAGNOSTIC: unfixable lint error"
          exit 1
        fi
        ;;
      leaks)
        cat >"${leaksInputFile}"
        [[ ! -e "${leaksFailFile}" ]] || exit 1
        ;;
      lint)
        echo "1" >>"${lintRunCountFile}"
        [[ ! -e "${lintFailFile}" ]] || exit 1
        ;;
      leaks-git)
        echo "1" >>"${leaksGitCountFile}"
        case "$(cat "${verifyModeFile}")" in
          leaks-fail)
            echo "STUB_LEAKS_GIT_LOG"
            exit 3
            ;;
          # 呼び出した finish.sh を中断させ、自分は成功で終わる（タイムアウトで止められた実行）
          leaks-term) kill -TERM "$PPID" ;;
        esac
        ;;
      verify)
        # mise と同じく、タスクへの引数を run の後ろに足して実行する
        shift 2
        cd "${repoDir}"
        exec ${VERIFY_TASK_RUN} "$@"
        ;;
      verify-checks)
        if [[ "\${MISE_TASK_SKIP_DEPENDS:-}" != true && ",\${MISE_TASK_SKIP:-}," != *,lint,* ]]; then
          echo "1" >>"${lintCountFile}"
        fi
        echo "1" >>"${verifyCountFile}"
        case "$(cat "${verifyModeFile}")" in
          fail) exit 1 ;;
          modify) echo "changed" >>"${repoDir}/web/app.txt" ;;
          race)
            echo fail >"${verifyModeFile}"
            "$0" run verify || true
            ;;
        esac
        ;;
      *)
        exit 1
        ;;
    esac
    ;;
  exec)
    echo "\${FACT_CHECK_REUSE_CACHE:-}" >"${reviewReuseFile}"
    echo "$*" >"${reviewArgsFile}"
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

  await runGitAsync(baseDir, [
    'init',
    '--bare',
    '--initial-branch=develop',
    remoteDir,
  ]);
  await runGitAsync(baseDir, ['clone', remoteDir, repoDir]);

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

  await runGitAsync(repoDir, ['add', '-A']);
  await runGitAsync(repoDir, ['commit', '-m', 'init']);
  await runGitAsync(repoDir, ['push', '-u', 'origin', 'develop']);
  await runGitAsync(repoDir, ['branch', 'main']);
  await runGitAsync(repoDir, ['remote', 'set-head', 'origin', 'develop']);
  if (externalDiff) {
    // 利用者の Git 設定にある外部の diff ツールの代わり。差分の代わりに、ファイルごとに印の 1 行だけを出す
    const extDiffPath = path.join(binDir, 'ext-diff');
    writeFileSync(
      extDiffPath,
      '#!/usr/bin/env bash\necho "STUB_EXTERNAL_DIFF $1"\n',
    );
    chmodSync(extDiffPath, 0o755);
    await runGitAsync(repoDir, ['config', 'diff.external', extDiffPath]);
  }

  const env = {
    ...GIT_TEST_ENV,
    PATH: `${binDir}:${process.env.PATH ?? ''}`,
  };
  // finish.sh review の中の検査としてこのテストが動くときも、再利用の指定を引き継がない
  delete env.FACT_CHECK_REUSE_CACHE;

  const countLines = (file) =>
    readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).length;

  const lastLine = async (...argv) => {
    const res = await spawnAsync('bash', ['-c', '"$@" 2>&1', 'bash', ...argv], {
      cwd: repoDir,
      env,
    });
    return {
      status: res.status,
      lastLine: res.stdout.trimEnd().split('\n').at(-1),
    };
  };

  return {
    repoDir,
    prHeadFile,
    setVerifyMode: (mode) => writeFileSync(verifyModeFile, mode),
    verifyCount: () => countLines(verifyCountFile),
    formatCount: () => countLines(formatCountFile),
    writeOnFormat: (file) => writeFileSync(formatWritesFile, file),
    leaksGitCount: () => countLines(leaksGitCountFile),
    leaksInput: () => readFileSync(leaksInputFile, 'utf8'),
    reviewReuse: () => readFileSync(reviewReuseFile, 'utf8').trim(),
    // codex review が --commit で受け取ったコミット
    reviewCommit: () =>
      readFileSync(reviewArgsFile, 'utf8').match(/--commit (\S+)/)?.[1],
    failLeaks: () => writeFileSync(leaksFailFile, ''),
    lintCount: () => countLines(lintCountFile),
    lintRunCount: () => countLines(lintRunCountFile),
    setLintFail(fail) {
      if (fail) {
        writeFileSync(lintFailFile, '');
      } else {
        rmSync(lintFailFile, { force: true });
      }
    },
    runLintHook() {
      return spawnAsync('sh', ['-c', LINT_HOOK_RUN], { cwd: repoDir, env });
    },
    finish(args, input) {
      return spawnAsync(scriptInRepo, args, { cwd: repoDir, env, input });
    },
    // finish.sh <command> の、標準出力と標準エラー出力を 1 本にまとめた出力（2>&1）の最後の行と、終了コード
    finishLastLine: (command) => lastLine(scriptInRepo, command),
    // mise run verify の、同じく最後の行と終了コード
    verifyLastLine: () => lastLine(misePath, 'run', 'verify'),
    mise(args, extraEnv = {}) {
      return spawnAsync(path.join(binDir, 'mise'), args, {
        cwd: repoDir,
        env: { ...env, ...extraEnv },
      });
    },
    cleanup() {
      rmSync(baseDir, { recursive: true, force: true });
    },
  };
}

// 作業ツリーを変えたあと、scope・review・scope と HTML を済ませて ready を実行できる状態にする
async function prepareReady(fx) {
  assert.equal((await fx.finish(['scope'])).status, 0);
  assert.equal((await fx.finish(['review'])).status, 0);
  assert.equal((await fx.finish(['scope'])).status, 0);
  writeFreshHtml(fx.repoDir);
}

// 基点ブランチ（origin の develop）を、別の clone からの push で 1 コミット進める
async function advanceBase(fx, file, content) {
  const remoteDir = path.join(fx.repoDir, '../remote.git');
  const otherDir = mkdtempSync(path.join(fx.repoDir, '../other-'));
  await runGitAsync(fx.repoDir, ['clone', remoteDir, otherDir]);
  writeFileSync(path.join(otherDir, file), content);
  await runGitAsync(otherDir, ['add', '-A']);
  await runGitAsync(otherDir, ['commit', '-m', 'base']);
  await runGitAsync(otherDir, ['push', 'origin', 'develop']);
}

// 進んだ基点ブランチを、作業ブランチへ how（merge か rebase）で取り込む
async function takeInBase(fx, how) {
  await runGitAsync(fx.repoDir, ['fetch', 'origin']);
  await runGitAsync(fx.repoDir, [how, 'origin/develop']);
}

// 進んだ基点ブランチを作業ブランチへマージし、競合した file を content にして解消する
async function mergeBaseResolving(fx, file, content) {
  await runGitAsync(fx.repoDir, ['fetch', 'origin']);
  const merge = await spawnAsync('git', ['merge', 'origin/develop'], {
    cwd: fx.repoDir,
    env: GIT_TEST_ENV,
  });
  assert.equal(merge.status, 1, merge.stderr);
  writeFileSync(path.join(fx.repoDir, file), content);
  await runGitAsync(fx.repoDir, ['add', file]);
  await runGitAsync(fx.repoDir, ['commit', '--no-edit']);
}

// count 行のテキスト（新規ファイルの差分は、ヘッダー 6 行＋この行数になる）
function lines(count) {
  return Array.from({ length: count }, (_, i) => `line ${i}\n`).join('');
}

// scope が表示したファイル別の差分の一覧（パス → 表示された行数）
function listedSplitDiffs(stdout) {
  return new Map(
    [...stdout.matchAll(/^ *(\d+) (tmp\/finish\/\S.*\.diff)$/gm)].map((m) => [
      m[2],
      Number(m[1]),
    ]),
  );
}

// 外部の diff ツールを設定していないリポジトリと設定したリポジトリの組に、同じ setup を行って返す
async function createExternalDiffPair(setup) {
  const pair = await Promise.all([
    createFixture(),
    createFixture({ externalDiff: true }),
  ]);
  await Promise.all(pair.map(setup));
  return pair;
}

// tmp/finish/ の差分のファイル（相対パス → 内容）
function stateDiffs(repoDir) {
  return Object.fromEntries(
    Object.entries(stateFiles(repoDir)).filter(([file]) =>
      file.endsWith('.diff'),
    ),
  );
}

// tmp/finish/ の全ファイル（相対パス → 内容）
function stateFiles(repoDir) {
  const dir = path.join(repoDir, 'tmp/finish');
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(entry.parentPath, entry.name))
      .sort()
      .map((file) => [path.relative(dir, file), readFileSync(file, 'utf8')]),
  );
}

function writeFreshHtml(repoDir, deltaMs = 10_000, body = 'ok') {
  const htmlPath = path.join(repoDir, 'tmp/changes.html');
  const allDiffPath = path.join(repoDir, 'tmp/finish/all.diff');
  writeFileSync(htmlPath, `<html lang="ja"><body>${body}</body></html>\n`);
  const now = Date.now();
  const baseTime = new Date(now - 10_000);
  const htmlTime = new Date(now + deltaMs);
  utimesSync(allDiffPath, baseTime, baseTime);
  utimesSync(htmlPath, htmlTime, htmlTime);
}

// 外部の diff ツールの設定の影響を受けない出力だけを使う git diff の指定
const GIT_DIFF_NO_CONTENT_FLAGS = ['--quiet', '--stat', '--name-only'];

// シェルスクリプトの 1 行から、引用符の外にある行末コメント（行頭か空白の後の # 以降）を除く
function stripShellComment(text) {
  // 引用符の中とエスケープした文字を、同じ長さの印に置き換えてからコメントの始まりを探す
  const end = text
    .replace(/\\.|"(?:\\.|[^"\\])*"|'[^']*'/g, (quoted) =>
      '_'.repeat(quoted.length),
    )
    .search(/(?:^|\s)#/);
  return end < 0 ? text : text.slice(0, end);
}

// シェルスクリプトの本文から、git diff の呼び出しを、行番号・行の内容・引数で返す。
// 本文は文字列として読むだけで、実行しない。コメント行と行末コメントは対象にしない。
// 呼び出しの範囲は、git diff から、次のパイプ・; ・&・次の git diff・行末のいちばん近いものまで
function findGitDiffCalls(script) {
  return script
    .split('\n')
    .flatMap((text, index) =>
      Array.from(
        stripShellComment(text).matchAll(
          /(?<![\w-])git diff(?=\s|$)((?:(?!git diff(?:\s|$))[^|;&])*)/g,
        ),
        (call) => ({ line: index + 1, text: text.trim(), args: call[1] }),
      ),
    );
}

// --stat・--name-only と併用すると、差分の中身（外部の diff ツールの設定の影響を受ける）も出しうる指定。
// --quiet は何も出力しないので、併用しても指定を求めない（--quiet より後に --no-quiet があれば、--quiet がないものとして扱う）
const GIT_DIFF_PATCH_FLAG =
  /^(?:-p|-u|-U\d*|--patch|--unified|--binary|--patch-with-(?:stat|raw))(?:=|$)/;

// findGitDiffCalls の呼び出しのうち、Git 標準の差分を使う指定（--no-ext-diff）も --quiet も持たず、
// --stat・--name-only のどちらも持たないか、差分の中身も出しうる指定を持つものを、行番号と行の内容で返す
function findGitDiffCallsWithoutStandardDiff(script) {
  const hasFlag = (args, flags) =>
    args.some((arg) =>
      flags.some((flag) => arg === flag || arg.startsWith(`${flag}=`)),
    );
  return findGitDiffCalls(script)
    .filter(({ args }) => {
      const all = args.split(/\s+/);
      const quiet = all.lastIndexOf('--quiet') > all.lastIndexOf('--no-quiet');
      const list = quiet ? all : all.filter((arg) => arg !== '--quiet');
      return (
        !hasFlag(list, ['--no-ext-diff', '--quiet']) &&
        (!hasFlag(list, GIT_DIFF_NO_CONTENT_FLAGS) ||
          list.some((arg) => GIT_DIFF_PATCH_FLAG.test(arg)))
      );
    })
    .map(({ line, text }) => ({ line, text }));
}

describe('finish.sh', { concurrency: availableParallelism() }, () => {
  it('develop 上の学習セッション専用パスだけの更新は Stop フックで差し戻さない', async () => {
    const fx = await createFixture();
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

      const claudeRes = await fx.finish(['hook', 'claude'], '{}');
      assert.equal(claudeRes.status, 0);
      assert.equal(claudeRes.stderr, '');

      const agyRes = await fx.finish(['hook', 'agy'], JSON.stringify(AGY_STOP));
      assert.equal(agyRes.status, 0);
      assert.equal(agyRes.stdout.trim(), '{}');
    } finally {
      fx.cleanup();
    }
  });

  it('develop 上のコード変更と作業ブランチ上の progress 変更は Stop フックで差し戻す', async () => {
    const fx = await createFixture();
    try {
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      const devCodeRes = await fx.finish(
        ['hook', 'agy'],
        JSON.stringify(AGY_STOP),
      );
      assert.equal(devCodeRes.status, 0);
      assert.equal(JSON.parse(devCodeRes.stdout).decision, 'continue');

      await runGitAsync(fx.repoDir, ['checkout', '--', 'web/app.txt']);
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-schema']);
      writeFileSync(
        path.join(fx.repoDir, 'progress/fsrs_state.json'),
        '{"v":2}\n',
      );

      const featProgressRes = await fx.finish(['hook', 'claude'], '{}');
      assert.equal(featProgressRes.status, 2);
      assert.match(featProgressRes.stderr, /finish スキル/);
    } finally {
      fx.cleanup();
    }
  });

  it('同一ツリーの再発火・ループ防止フラグ・エラー停止・サブエージェント停止では差し戻さない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-guards']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const first = await fx.finish(['hook', 'agy'], JSON.stringify(AGY_STOP));
      assert.equal(JSON.parse(first.stdout).decision, 'continue');

      const sameTree = await fx.finish(
        ['hook', 'agy'],
        JSON.stringify(AGY_STOP),
      );
      assert.equal(sameTree.stdout.trim(), '{}');

      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v3\n');
      for (const payload of [
        { ...AGY_STOP, continuationActive: true },
        { ...AGY_STOP, fullyIdle: false },
        { ...AGY_STOP, terminationReason: 'ERROR' },
        { ...AGY_STOP, rootConversationId: 'parent-1' },
      ]) {
        const res = await fx.finish(['hook', 'agy'], JSON.stringify(payload));
        assert.equal(res.status, 0);
        assert.equal(res.stdout.trim(), '{}');
      }

      const claudeLoop = await fx.finish(
        ['hook', 'claude'],
        JSON.stringify({ stop_hook_active: true }),
      );
      assert.equal(claudeLoop.status, 0);
      assert.equal(claudeLoop.stderr, '');
    } finally {
      fx.cleanup();
    }
  });

  it('Claude Code でバックグラウンドのタスクが残っている停止は差し戻さず、終わった後の停止は同じ内容でも差し戻す', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-background']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      const stop = (backgroundTasks) =>
        fx.finish(
          ['hook', 'claude'],
          JSON.stringify({ background_tasks: backgroundTasks }),
        );

      const waiting = await stop([
        { id: 'task-1', type: 'subagent', status: 'running' },
      ]);
      assert.equal(waiting.status, 0);
      assert.equal(waiting.stderr, '');

      const finished = await stop([]);
      assert.equal(finished.status, 2);
      assert.match(finished.stderr, /finish スキル/);
    } finally {
      fx.cleanup();
    }
  });

  it('scope は保護ブランチ develop と main を拒否する', async () => {
    const fx = await createFixture();
    try {
      const devRes = await fx.finish(['scope']);
      assert.equal(devRes.status, 1);
      assert.match(devRes.stderr, /作業ブランチにいない/);

      await runGitAsync(fx.repoDir, ['checkout', 'main']);
      const mainRes = await fx.finish(['scope']);
      assert.equal(mainRes.status, 1);
      assert.match(mainRes.stderr, /作業ブランチにいない/);
    } finally {
      fx.cleanup();
    }
  });

  it('scope は、基点ブランチに入った変更と現在の内容が競合すれば、競合ファイルと案内を出して止まり、状態を書き換えない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-conflict']);
      // コミットしていない変更（finish の手順では、コミットは PR を作る直前）
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      assert.equal((await fx.finish(['scope'])).status, 0);
      const before = stateFiles(fx.repoDir);

      await advanceBase(fx, 'web/app.txt', 'v3\n');
      writeFileSync(path.join(fx.repoDir, 'web/other.txt'), 'new\n');
      const res = await fx.finish(['scope']);
      assert.equal(res.status, 1, res.stdout);
      assert.match(res.stderr, /^web\/app\.txt$/m);
      assert.doesNotMatch(res.stderr, /other\.txt/);
      assert.match(
        res.stderr,
        /基点ブランチを取り込んで競合を解消してから scope をやり直す/,
      );
      assert.deepEqual(stateFiles(fx.repoDir), before);
    } finally {
      fx.cleanup();
    }
  });

  it('scope は、基点ブランチに学習セッションのパスだけが入った間は分岐点からの変更を対象にして進め、ほかの変更が入れば競合しなくても取り込みの案内を出して止まり、状態を書き換えない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-base-ahead']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await advanceBase(fx, 'progress/fsrs_state.json', '{"synced":1}\n');

      const res = await fx.finish(['scope']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(res.stderr, '');
      assert.match(res.stdout, /レビューしていない変更: .*1 巡目/);
      const allDiff = readFileSync(
        path.join(fx.repoDir, 'tmp/finish/all.diff'),
        'utf8',
      );
      assert.match(allDiff, /web\/app\.txt/);
      assert.doesNotMatch(allDiff, /synced/);
      const before = stateFiles(fx.repoDir);

      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');
      const behind = await fx.finish(['scope']);
      assert.equal(behind.status, 1, behind.stdout);
      assert.match(
        behind.stderr,
        /HEAD が origin\/develop の先端を含まない.*独自コミットがないため、まず git merge --ff-only origin\/develop で取り込んでから、scope からやり直す/,
      );
      assert.deepEqual(stateFiles(fx.repoDir), before);

      // 案内どおり、コミットを作らずに取り込める
      const head = (
        await runGitAsync(fx.repoDir, ['rev-parse', 'origin/develop'])
      ).stdout;
      await runGitAsync(fx.repoDir, ['merge', '--ff-only', 'origin/develop']);
      assert.equal(
        (await runGitAsync(fx.repoDir, ['rev-parse', 'HEAD'])).stdout,
        head,
      );
      const merged = await fx.finish(['scope']);
      assert.equal(merged.status, 0, merged.stderr);
    } finally {
      fx.cleanup();
    }
  });

  it('基点ブランチに遅れたときの案内は、作業ブランチに独自コミットがあるときと、uptodate に HEAD 以外のコミットを渡したときは、コミットしてからの取り込みにする（fast-forward を案内しない）', async () => {
    const fx = await createFixture();
    try {
      const old = (
        await runGitAsync(fx.repoDir, ['rev-parse', 'HEAD'])
      ).stdout.trim();
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-own-commit']);
      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');
      const commitFirst =
        /先端を含まない（[^）]*）。対象をコミットし、git merge origin\/develop で取り込んでから、scope からやり直す。$/m;

      // HEAD に独自コミットがなくても、渡したコミットの案内は変えない（作業ツリーのコミットとは限らない）
      const uptodate = await fx.finish(['uptodate', old]);
      assert.equal(uptodate.status, 1, uptodate.stdout);
      assert.match(uptodate.stderr, commitFirst);

      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: app']);
      const scope = await fx.finish(['scope']);
      assert.equal(scope.status, 1, scope.stdout);
      assert.match(scope.stderr, commitFirst);
    } finally {
      fx.cleanup();
    }
  });

  it('ready と done は、scope の後に基点ブランチへ変更が入ると verify を実行せずに止まり、取り込んで scope からやり直すと進む', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-base-moves']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await prepareReady(fx);
      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');

      for (const command of ['ready', 'done']) {
        const res = await fx.finishLastLine(command);
        assert.equal(res.status, 1);
        assert.match(
          res.lastLine,
          new RegExp(
            `^finish\\.sh ${command}: NG（HEAD が origin/develop の先端を含まない`,
          ),
        );
      }
      assert.equal(fx.verifyCount(), 0);

      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: app']);
      await runGitAsync(fx.repoDir, ['merge', 'origin/develop']);
      // 競合なく取り込めたので、レビューはやり直さない
      assert.equal((await fx.finish(['scope'])).status, 0);
      const merged = await fx.finish(['ready']);
      assert.equal(merged.status, 0, merged.stderr);
      assert.equal(fx.verifyCount(), 1);
    } finally {
      fx.cleanup();
    }
  });

  it('レビュー済みのブランチに基点ブランチを競合なしでマージし、対象の差分が変わらなければ、scope と review はレビューしていない変更はないとする', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-merge-same']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      assert.equal((await fx.finish(['review'])).status, 0);
      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: app']);
      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');
      await takeInBase(fx, 'merge');

      const scope = await fx.finish(['scope']);
      assert.equal(scope.status, 0, scope.stderr);
      assert.match(scope.stdout, /レビューしていない変更はない。/);
      const review = await fx.finish(['review']);
      assert.equal(review.status, 1);
      assert.match(review.stderr, /レビューしていない変更はない。/);
    } finally {
      fx.cleanup();
    }
  });

  it('レビュー済みのブランチを基点ブランチへリベースした後に対象を変えると、scope は変えた分だけを続きの巡のレビューしていない変更にする', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-rebase-same']);
      const appPath = path.join(fx.repoDir, 'web/app.txt');
      for (const content of ['v2\n', 'v3\n']) {
        writeFileSync(appPath, content);
        assert.equal((await fx.finish(['review'])).status, 0);
      }
      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: app']);
      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');
      await takeInBase(fx, 'rebase');
      const same = await fx.finish(['scope']);
      assert.match(same.stdout, /レビューしていない変更はない。/);
      assert.equal(stateFiles(fx.repoDir).rounds, '2\n');

      writeFileSync(appPath, 'v4\n');
      const changed = await fx.finish(['scope']);
      assert.equal(changed.status, 0, changed.stderr);
      assert.equal(
        changed.stdout.match(/レビューしていない変更: .*（(\d+) 巡目）/)?.[1],
        '3',
      );
      const scopeDiff = readFileSync(
        path.join(fx.repoDir, 'tmp/finish/scope.diff'),
        'utf8',
      );
      assert.match(scopeDiff, /^-v3\n\+v4$/m);
      assert.equal(scopeDiff.includes('upstream'), false);
    } finally {
      fx.cleanup();
    }
  });

  it('基点ブランチを取り込んだ後に対象の行を変えると、scope は変えた分だけを続きの巡のレビューしていない変更にする', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-merge-fixed']);
      const appPath = path.join(fx.repoDir, 'web/app.txt');
      writeFileSync(appPath, 'v2\n');
      assert.equal((await fx.finish(['review'])).status, 0);
      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: app']);
      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');
      await takeInBase(fx, 'merge');
      writeFileSync(appPath, 'v3\n');

      const res = await fx.finish(['scope']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(
        res.stdout.match(/レビューしていない変更: .*（(\d+) 巡目）/)?.[1],
        '2',
      );
      const scopeDiff = stateFiles(fx.repoDir)['scope.diff'];
      assert.match(scopeDiff, /^-v2\n\+v3$/m);
      assert.equal(scopeDiff.includes('upstream'), false);
    } finally {
      fx.cleanup();
    }
  });

  it('基点ブランチが対象と同じファイルを競合なしに変えていれば、取り込み後の scope はレビューしていない変更はないとし、ready は review なしで verify へ進む', async () => {
    const fx = await createFixture();
    try {
      await advanceBase(fx, 'web/long.txt', lines(20));
      await runGitAsync(fx.repoDir, ['pull']);
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-merge-shifted']);
      writeFileSync(
        path.join(fx.repoDir, 'web/long.txt'),
        `${lines(20)}tail\n`,
      );
      assert.equal((await fx.finish(['review'])).status, 0);
      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: long']);
      await advanceBase(fx, 'web/long.txt', `top\n${lines(20)}`);
      await takeInBase(fx, 'merge');

      const scope = await fx.finish(['scope']);
      assert.equal(scope.status, 0, scope.stderr);
      assert.match(scope.stdout, /レビューしていない変更はない。/);
      assert.equal(stateFiles(fx.repoDir).rounds, '1\n');
      writeFreshHtml(fx.repoDir);
      const ready = await fx.finish(['ready']);
      assert.equal(ready.status, 0, ready.stderr);
      assert.equal(fx.verifyCount(), 1);
    } finally {
      fx.cleanup();
    }
  });

  it('最後の review の後に対象を変えてから基点ブランチを取り込むと、scope は review の後に変えた分だけを続きの巡のレビューしていない変更にする', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-merge-pending']);
      const appPath = path.join(fx.repoDir, 'web/app.txt');
      writeFileSync(appPath, 'v2\n');
      assert.equal((await fx.finish(['review'])).status, 0);
      writeFileSync(appPath, 'v3\n');
      assert.match((await fx.finish(['scope'])).stdout, /2 巡目/);
      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: app']);
      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');
      await takeInBase(fx, 'merge');

      const res = await fx.finish(['scope']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(
        res.stdout.match(/レビューしていない変更: .*（(\d+) 巡目）/)?.[1],
        '2',
      );
      const scopeDiff = stateFiles(fx.repoDir)['scope.diff'];
      assert.match(scopeDiff, /^-v2\n\+v3$/m);
      assert.equal(scopeDiff.includes('upstream'), false);
    } finally {
      fx.cleanup();
    }
  });

  it('レビュー済みの変更が基点ブランチの変更と競合すれば、競合を解消して取り込んだ後の scope は対象の全体を 1 巡目のレビューしていない変更に戻す', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-merge-conflict']);
      const appPath = path.join(fx.repoDir, 'web/app.txt');
      writeFileSync(appPath, 'v2\n');
      assert.equal((await fx.finish(['review'])).status, 0);
      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: app']);
      await advanceBase(fx, 'web/app.txt', 'v3\n');
      await mergeBaseResolving(fx, 'web/app.txt', 'resolved\n');

      const res = await fx.finish(['scope']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(
        res.stdout.match(/レビューしていない変更: .*（(\d+) 巡目）/)?.[1],
        '1',
      );
      const state = stateFiles(fx.repoDir);
      assert.equal(state['scope.diff'], state['all.diff']);
    } finally {
      fx.cleanup();
    }
  });

  it('レビューしていない変更だけが基点ブランチの変更と競合すれば、競合を解消して取り込んだ後の scope は、解消した内容を続きの巡のレビューしていない変更にし、レビュー済みの変更を含めない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-merge-resolved']);
      writeFileSync(path.join(fx.repoDir, 'web/reviewed.txt'), 'reviewed\n');
      assert.equal((await fx.finish(['review'])).status, 0);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await runGitAsync(fx.repoDir, ['add', '-A']);
      await runGitAsync(fx.repoDir, ['commit', '-m', 'feat: app']);
      await advanceBase(fx, 'web/app.txt', 'v3\n');
      await mergeBaseResolving(fx, 'web/app.txt', 'resolved\n');

      const res = await fx.finish(['scope']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(
        res.stdout.match(/レビューしていない変更: .*（(\d+) 巡目）/)?.[1],
        '2',
      );
      const scopeDiff = stateFiles(fx.repoDir)['scope.diff'];
      assert.match(scopeDiff, /^-v3\n\+resolved$/m);
      assert.equal(scopeDiff.includes('reviewed.txt'), false);
    } finally {
      fx.cleanup();
    }
  });

  it('分岐点が記録した分岐点の子孫でない位置へ移ると、review は対象の全体を 1 巡目としてレビューする', async () => {
    const fx = await createFixture();
    try {
      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');
      await runGitAsync(fx.repoDir, ['pull']);
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-base-back']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      assert.equal((await fx.finish(['review'])).status, 0);
      await runGitAsync(fx.repoDir, ['commit', '-am', 'feat: app']);
      // 作業ブランチを、分岐点の 1 つ前のコミットへ載せ替える
      await runGitAsync(fx.repoDir, [
        'rebase',
        '--onto',
        'origin/develop~1',
        'origin/develop',
      ]);

      const review = await fx.finish(['review']);
      assert.equal(review.status, 0, review.stderr);
      assert.equal(stateFiles(fx.repoDir).rounds, '1\n');
      assert.equal(fx.leaksInput().includes('upstream'), false);
    } finally {
      fx.cleanup();
    }
  });

  it('uptodate は、渡したコミットが基点ブランチの先端を含むかを fetch してから判定し、fetch できなければ、含まないときと違う終了コードで止まる（HEAD ではなく、渡したコミットを見る）', async () => {
    const fx = await createFixture();
    try {
      const revParse = async (rev) =>
        (await runGitAsync(fx.repoDir, ['rev-parse', rev])).stdout.trim();
      const old = await revParse('HEAD');
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-pr']);
      // 手元の origin/develop は進む前のまま。uptodate が fetch して先端を得る
      await advanceBase(fx, 'web/upstream.txt', 'upstream\n');

      const behind = await fx.finish(['uptodate', old]);
      assert.equal(behind.status, 1, behind.stdout);
      assert.match(
        behind.stderr,
        new RegExp(`^${old} が origin/develop の先端を含まない`),
      );

      // HEAD は遅れたまま、先端を含むコミットを渡す
      const tip = await revParse('origin/develop');
      assert.notEqual(tip, old);
      const current = await fx.finish(['uptodate', tip]);
      assert.equal(current.status, 0, current.stderr);

      // 先端を含むブランチにいても、遅れたコミットを渡せば止まる
      await runGitAsync(fx.repoDir, ['merge', 'origin/develop']);
      assert.equal((await fx.finish(['uptodate', old])).status, 1);
      assert.equal((await fx.finish(['uptodate'])).status, 1);

      // fetch できなければ、手元の参照では先端を含むコミットでも止まる
      await runGitAsync(fx.repoDir, [
        'remote',
        'set-url',
        'origin',
        path.join(fx.repoDir, '../missing.git'),
      ]);
      const offline = await fx.finish(['uptodate', tip]);
      // 先端を含まない（1）と区別する。呼び出し側（.config/wt/take-in-base.sh）は、1 のときだけ取り込みに進む
      assert.equal(offline.status, 2, offline.stdout);
      assert.match(offline.stderr, /origin\/develop を fetch できない/);
    } finally {
      fx.cleanup();
    }
  });

  it('scope は、fetch に失敗しても 1 行出して進め、手元の基点ブランチの参照と競合すれば止まる', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-offline']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await advanceBase(fx, 'web/app.txt', 'v3\n');
      const remoteUrl = path.join(fx.repoDir, '../remote.git');
      const setRemote = (url) =>
        runGitAsync(fx.repoDir, ['remote', 'set-url', 'origin', url]);

      // 手元の origin/develop は進む前のまま（競合しない）
      await setRemote(path.join(fx.repoDir, '../missing.git'));
      const offline = await fx.finish(['scope']);
      assert.equal(offline.status, 0, offline.stderr);
      assert.equal(
        offline.stderr,
        'origin/develop を fetch できなかったので、手元の origin/develop で確かめる。\n',
      );
      assert.match(offline.stdout, /レビューしていない変更: .*1 巡目/);

      // 手元の origin/develop を進めた後は、fetch できなくても競合を検出する
      await setRemote(remoteUrl);
      await runGitAsync(fx.repoDir, ['fetch', 'origin']);
      await setRemote(path.join(fx.repoDir, '../missing.git'));
      const conflict = await fx.finish(['scope']);
      assert.equal(conflict.status, 1, conflict.stdout);
      assert.match(conflict.stderr, /fetch できなかった/);
      assert.match(conflict.stderr, /^web\/app\.txt$/m);
    } finally {
      fx.cleanup();
    }
  });

  it('scope は、整形後の内容で競合を確かめる（整形で競合がなくなれば、競合ではなく先端を含まないことを理由に止まる）', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-format-first']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      writeFileSync(path.join(fx.repoDir, 'web/other.txt'), 'new\n');
      await advanceBase(fx, 'web/app.txt', 'v3\n');
      // 整形が web/app.txt を分岐点の内容（v1）に戻すので、整形後は競合しない
      fx.writeOnFormat('web/app.txt');

      const res = await fx.finish(['scope']);
      assert.equal(res.status, 1, res.stdout);
      assert.doesNotMatch(res.stderr, /競合するファイルがある/);
      assert.match(res.stderr, /origin\/develop の先端を含まない/);
    } finally {
      fx.cleanup();
    }
  });

  it('scope 中の format 失敗時に標準出力の診断を stderr へ表示する', async () => {
    const fx = await createFixture({ formatFail: true });
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-fmt-err']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const res = await fx.finish(['scope']);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /BIOME_FORMAT_DIAGNOSTIC/);
    } finally {
      fx.cleanup();
    }
  });

  it('review は Codex の標準出力だけを流し、標準エラー出力はログファイルに残す', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-review-out']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const res = await fx.finish(['review']);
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

  it('review は、レビューの中の scripts/fact_check.sh に検証済みのレポートを再利用させる指定（FACT_CHECK_REUSE_CACHE=1）を Codex に渡す', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-review-reuse']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const res = await fx.finish(['review']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(fx.reviewReuse(), '1');
    } finally {
      fx.cleanup();
    }
  });

  it('review は Codex の失敗時にログの末尾を表示し、レビュー済みとして記録しない', async () => {
    const fx = await createFixture({ reviewFail: true });
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-review-fail']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const res = await fx.finish(['review']);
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

  it('巡の上限に達した後、review は止まり、review --extra は増分を機密検査とログ分離を通してレビュー済みにする', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-extra']);
      const appPath = path.join(fx.repoDir, 'web/app.txt');
      const reviewed = () =>
        readFileSync(path.join(fx.repoDir, 'tmp/finish/reviewed'), 'utf8');
      for (let round = 1; round <= 4; round++) {
        writeFileSync(appPath, `round${round}\n`);
        assert.equal((await fx.finish(['review'])).status, 0);
      }
      const atLimit = reviewed();

      writeFileSync(appPath, 'round5\n');
      const refused = await fx.finish(['review']);
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /巡の上限/);
      assert.equal(reviewed(), atLimit);

      const res = await fx.finish(['review', '--extra']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(res.stdout.split('STUB_REVIEW_FINDING').length - 1, 1);
      assert.doesNotMatch(res.stdout + res.stderr, /STUB_REVIEW_EXEC_LOG/);
      assert.match(
        readFileSync(path.join(fx.repoDir, 'tmp/finish/review.log'), 'utf8'),
        /STUB_REVIEW_EXEC_LOG/,
      );
      // 機密検査とレビューの対象は、直前のレビュー済みからの増分だけ
      assert.match(fx.leaksInput(), /^-round4\n\+round5$/m);
      assert.doesNotMatch(fx.leaksInput(), /round3|v1/);
      const afterExtra = reviewed();
      assert.equal(
        (await runGitAsync(fx.repoDir, ['rev-parse', `${afterExtra.trim()}^`]))
          .stdout,
        atLimit,
      );
      assert.equal(
        (
          await runGitAsync(fx.repoDir, [
            'show',
            `${afterExtra.trim()}:web/app.txt`,
          ])
        ).stdout,
        'round5\n',
      );

      const nothingPending = await fx.finish(['review', '--extra']);
      assert.equal(nothingPending.status, 1);
      assert.match(nothingPending.stderr, /レビューしていない変更はない/);

      writeFileSync(appPath, 'round6\n');
      fx.failLeaks();
      assert.equal((await fx.finish(['review', '--extra'])).status, 1);
      assert.equal(reviewed(), afterExtra);
    } finally {
      fx.cleanup();
    }
  });

  it('review は --extra 以外の引数と余分な引数を拒否し、レビューを実行しない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-review-args']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      for (const args of [['--force'], ['--extra', '--extra']]) {
        const res = await fx.finish(['review', ...args]);
        assert.equal(res.status, 1, args.join(' '));
        assert.match(res.stderr, /usage: .*review \[--extra\]/);
        assert.doesNotMatch(res.stdout, /STUB_REVIEW_FINDING/);
      }
      assert.equal(
        existsSync(path.join(fx.repoDir, 'tmp/finish/reviewed')),
        false,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('scope は 400 行を超える差分を変更ファイルごとにも書き出し、前回の分割ファイルを残さない', async () => {
    const fx = await createFixture();
    try {
      writeFileSync(path.join(fx.repoDir, 'web/Readme.txt'), 'readme\n');
      await runGitAsync(fx.repoDir, ['add', 'web/Readme.txt']);
      await runGitAsync(fx.repoDir, ['commit', '-m', 'add readme']);
      await runGitAsync(fx.repoDir, ['push', 'origin', 'develop']);
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-split']);
      writeFileSync(path.join(fx.repoDir, 'web/big.txt'), lines(450));
      writeFileSync(path.join(fx.repoDir, 'web/メモ 1.txt'), 'memo\n');
      // ファイルを同名のディレクトリに置き換える
      rmSync(path.join(fx.repoDir, 'web/app.txt'));
      mkdirSync(path.join(fx.repoDir, 'web/app.txt'));
      writeFileSync(path.join(fx.repoDir, 'web/app.txt/sub.txt'), 'sub\n');
      // 大文字・小文字だけの移動（macOS の既定のファイルシステムでは、移動の元と先の出力先が重なる）
      await runGitAsync(fx.repoDir, ['mv', 'web/Readme.txt', 'web/readme.txt']);
      await runGitAsync(fx.repoDir, [
        'mv',
        'knowledge/error_notebook.md',
        'knowledge/n.md',
      ]);

      const first = await fx.finish(['scope']);
      assert.equal(first.status, 0, first.stderr);
      // パス → そのファイルの差分だけにある行（移動は、移動元の削除と移動先の追加に分かれる）
      const expected = new Map([
        ['web/big.txt', /^\+line 449$/m],
        ['web/メモ 1.txt', /^\+memo$/m],
        ['web/app.txt', /^deleted file mode/m],
        ['web/app.txt/sub.txt', /^\+sub$/m],
        ['knowledge/error_notebook.md', /^deleted file mode/m],
        ['knowledge/n.md', /^new file mode/m],
      ]);
      const listed = listedSplitDiffs(first.stdout);
      for (const dir of ['scope', 'all']) {
        for (const [file, marker] of expected) {
          const rel = `tmp/finish/${dir}/${file}.diff`;
          const content = readFileSync(path.join(fx.repoDir, rel), 'utf8');
          assert.equal(content.match(/^diff --git /gm)?.length, 1, rel);
          assert.match(content, marker, rel);
          assert.equal(listed.get(rel), content.split('\n').length - 1, rel);
        }
      }
      // 大文字・小文字だけの移動は、移動元の削除と移動先の追加をどちらも読める
      for (const dir of ['scope', 'all']) {
        const moved = [...listed.keys()]
          .filter((rel) =>
            new RegExp(
              `^tmp/finish/${dir}/web/readme\\.txt~*\\.diff$`,
              'i',
            ).test(rel),
          )
          .map((rel) => readFileSync(path.join(fx.repoDir, rel), 'utf8'));
        assert.equal(moved.length, 2, first.stdout);
        assert.ok(
          moved.some((c) => /^deleted file mode/m.test(c)) &&
            moved.some((c) => /^new file mode/m.test(c)),
          moved.join('\n'),
        );
      }
      assert.equal(listed.size, (expected.size + 2) * 2, first.stdout);

      // 差分から外れたファイルの分割ファイルを、次の scope が残さない
      rmSync(path.join(fx.repoDir, 'web/app.txt'), { recursive: true });
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v1\n');
      rmSync(path.join(fx.repoDir, 'web/メモ 1.txt'));
      const second = await fx.finish(['scope']);
      assert.equal(second.status, 0, second.stderr);
      for (const stale of [
        'tmp/finish/scope/web/app.txt.diff',
        'tmp/finish/all/web/メモ 1.txt.diff',
      ]) {
        assert.equal(existsSync(path.join(fx.repoDir, stale)), false, stale);
      }
      assert.ok(
        listedSplitDiffs(second.stdout).has(
          'tmp/finish/scope/web/big.txt.diff',
        ),
        second.stdout,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('scope は 400 行以下の差分を分けず、ファイル別の案内を出さない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-no-split']);
      // 新規ファイルの差分はヘッダー 6 行を足してちょうど 400 行になる
      writeFileSync(path.join(fx.repoDir, 'web/big.txt'), lines(394));
      const res = await fx.finish(['scope']);
      assert.equal(res.status, 0, res.stderr);
      const allDiff = readFileSync(
        path.join(fx.repoDir, 'tmp/finish/all.diff'),
        'utf8',
      );
      assert.equal(allDiff.split('\n').length - 1, 400);
      assert.equal(listedSplitDiffs(res.stdout).size, 0, res.stdout);
      assert.doesNotMatch(res.stdout, /ファイル別/);
      for (const dir of ['scope', 'all']) {
        assert.equal(
          existsSync(path.join(fx.repoDir, 'tmp/finish', dir)),
          false,
        );
      }

      // レビュー後、レビューしていない変更だけが小さくなれば、対象の全体だけを分ける
      writeFileSync(path.join(fx.repoDir, 'web/big.txt'), lines(395));
      assert.equal((await fx.finish(['review'])).status, 0);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      const afterReview = await fx.finish(['scope']);
      assert.equal(afterReview.status, 0, afterReview.stderr);
      assert.deepEqual(
        [...listedSplitDiffs(afterReview.stdout).keys()].sort(),
        ['tmp/finish/all/web/app.txt.diff', 'tmp/finish/all/web/big.txt.diff'],
      );
      assert.equal(
        existsSync(path.join(fx.repoDir, 'tmp/finish/scope')),
        false,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('外部の diff ツールが設定されていても、scope は設定のないときと同じ差分（scope.diff・all.diff・ファイル別）を書き出し、対象を変えない再実行では all.diff を書き直さない', async () => {
    const [plain, ext] = await createExternalDiffPair(async (fx) => {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-ext-scope']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      writeFileSync(path.join(fx.repoDir, 'web/big.txt'), lines(450));
      assert.equal((await fx.finish(['scope'])).status, 0);
    });
    try {
      const expected = stateDiffs(plain.repoDir);
      assert.match(expected['scope.diff'], /^-v1\n\+v2$/m);
      assert.match(expected['scope/web/big.txt.diff'], /^\+line 449$/m);
      const actual = stateDiffs(ext.repoDir);
      assert.equal(actual['scope.diff'], expected['scope.diff']);
      assert.equal(actual['all.diff'], expected['all.diff']);
      assert.equal(
        actual['scope/web/big.txt.diff'],
        expected['scope/web/big.txt.diff'],
      );
      assert.equal(
        actual['all/web/big.txt.diff'],
        expected['all/web/big.txt.diff'],
      );

      const allDiffPath = path.join(ext.repoDir, 'tmp/finish/all.diff');
      const past = new Date(Date.now() - 60_000);
      utimesSync(allDiffPath, past, past);
      assert.equal((await ext.finish(['scope'])).status, 0);
      assert.equal(statSync(allDiffPath).mtimeMs, past.getTime());
    } finally {
      plain.cleanup();
      ext.cleanup();
    }
  });

  it('外部の diff ツールが設定されていても、review は設定のないときと同じ差分を機密検査へ渡してからレビューを実行し、ready は scope の後に変更がないと判定する', async () => {
    const reviews = new Map();
    const [plain, ext] = await createExternalDiffPair(async (fx) => {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-ext-review']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      reviews.set(fx, await fx.finish(['review']));
    });
    try {
      assert.equal(reviews.get(plain).status, 0, reviews.get(plain).stderr);
      assert.match(plain.leaksInput(), /^-v1\n\+v2$/m);
      assert.equal(reviews.get(ext).status, 0, reviews.get(ext).stderr);
      assert.equal(ext.leaksInput(), plain.leaksInput());
      // レビューへ渡したコミットの変更が、機密検査を通した差分と同じ
      const reviewed = await runGitAsync(ext.repoDir, [
        'show',
        '--no-ext-diff',
        '--format=',
        ext.reviewCommit(),
      ]);
      assert.equal(reviewed.stdout, ext.leaksInput());

      assert.equal((await ext.finish(['scope'])).status, 0);
      writeFreshHtml(ext.repoDir);
      const ready = await ext.finish(['ready']);
      assert.equal(ready.status, 0, ready.stderr);
    } finally {
      plain.cleanup();
      ext.cleanup();
    }
  });

  it('ready と done が未レビュー・古い HTML・ステージ不整合を止め、同一ツリーで verify を再実行しない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-flow']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      assert.equal((await fx.finish(['scope'])).status, 0);

      const unreviewed = await fx.finish(['ready']);
      assert.equal(unreviewed.status, 1);
      assert.match(unreviewed.stderr, /レビューしていない変更がある/);

      const rev = await fx.finish(['review']);
      assert.equal(rev.status, 0);
      assert.equal((await fx.finish(['scope'])).status, 0);

      writeFreshHtml(fx.repoDir, -20_000);
      const staleHtml = await fx.finish(['ready']);
      assert.equal(staleHtml.status, 1);
      assert.match(staleHtml.stderr, /最後の scope より後に作る/);

      writeFreshHtml(fx.repoDir);

      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v1.5\n');
      await runGitAsync(fx.repoDir, ['add', 'web/app.txt']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      const indexMismatch = await fx.finish(['ready']);
      assert.equal(indexMismatch.status, 1);
      assert.match(
        indexMismatch.stderr,
        /ステージした内容と作業ツリーが食い違う/,
      );

      await runGitAsync(fx.repoDir, ['add', 'web/app.txt']);
      const readyOk = await fx.finish(['ready']);
      assert.equal(readyOk.status, 0, readyOk.stderr);
      assert.equal(fx.verifyCount(), 1);
      assert.equal(fx.leaksGitCount(), 0);

      await runGitAsync(fx.repoDir, ['commit', '-m', 'chore: test flow']);
      const head = (
        await runGitAsync(fx.repoDir, ['rev-parse', 'HEAD'])
      ).stdout.trim();
      writeFileSync(fx.prHeadFile, `${head}\n`);

      const doneOk = await fx.finish(['done']);
      assert.equal(doneOk.status, 0, doneOk.stderr);
      assert.match(doneOk.stdout, /verify を飛ばす/);
      assert.equal(fx.verifyCount(), 1);
      assert.equal(fx.leaksGitCount(), 1);

      const doneAgain = await fx.finish(['done']);
      assert.equal(doneAgain.status, 0, doneAgain.stderr);
      assert.equal(fx.leaksGitCount(), 1);

      const hookAfterDone = await fx.finish(['hook', 'claude'], '{}');
      assert.equal(hookAfterDone.status, 0);
      assert.equal(hookAfterDone.stderr, '');
    } finally {
      fx.cleanup();
    }
  });

  it('HTML を作ったあと、対象を変えずに scope を再実行しても ready は HTML を理由に止めない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-rescope']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await prepareReady(fx);
      // HTML を過去の時刻にし、再実行した scope が all.diff を書き直せば HTML より新しくなるようにする
      writeFreshHtml(fx.repoDir, -5_000);

      assert.equal((await fx.finish(['scope'])).status, 0);
      const res = await fx.finish(['ready']);
      assert.equal(res.status, 0, res.stderr);
    } finally {
      fx.cleanup();
    }
  });

  it('HTML を作ったあとに対象を変えて scope を実行すると、ready は HTML を理由に止める', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-rescope-changed']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await prepareReady(fx);
      writeFreshHtml(fx.repoDir, -5_000);

      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v3\n');
      assert.equal((await fx.finish(['scope'])).status, 0);
      assert.equal((await fx.finish(['review'])).status, 0);
      assert.equal((await fx.finish(['scope'])).status, 0);
      const res = await fx.finish(['ready']);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /最後の scope より後に作る/);
    } finally {
      fx.cleanup();
    }
  });

  it('note は、標準入力の空でない行を 1 件ずつ控えに書き足して件数・番号の範囲・絶対パスを出し、develop の上でも origin/HEAD がなくても動く', async () => {
    const fx = await createFixture();
    try {
      // 学習セッション（develop の上）で、基点ブランチとの分岐点を得られない状態
      await runGitAsync(fx.repoDir, [
        'remote',
        'set-head',
        'origin',
        '--delete',
      ]);
      const findingsPath = path.join(fx.repoDir, 'tmp/finish/findings.txt');
      const shown = path.join(
        realpathSync(fx.repoDir),
        'tmp/finish/findings.txt',
      );
      const quoted = 'web/a.txt: `rm x` と "引用" と \'単引用\' と $HOME';

      const first = await fx.finish(
        ['note'],
        `${quoted}\n\n  \nweb/b.txt: 2 件目`,
      );
      assert.equal(first.status, 0, first.stderr);
      assert.equal(first.stdout, `2 件を控えた（[F1]〜[F2]）: ${shown}\n`);
      assert.equal(
        readFileSync(findingsPath, 'utf8'),
        `${quoted}\nweb/b.txt: 2 件目\n`,
      );

      // 続きの番号は、すでにある控えの行数から数える
      const second = await fx.finish(['note'], 'web/c.txt: 3 件目\n');
      assert.equal(second.status, 0, second.stderr);
      assert.equal(second.stdout, `1 件を控えた（[F3]）: ${shown}\n`);
      assert.equal(
        readFileSync(findingsPath, 'utf8'),
        `${quoted}\nweb/b.txt: 2 件目\nweb/c.txt: 3 件目\n`,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('note は、並行して実行しても控えごとに別の番号を返し、改行で終わらない控えには行を分けて書き足す（scope も、その最後の行を 1 件に数える）', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-findings-note']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      const findingsPath = path.join(fx.repoDir, 'tmp/finish/findings.txt');
      mkdirSync(path.dirname(findingsPath), { recursive: true });
      // 手で編集して、最後の改行が落ちた控え
      writeFileSync(findingsPath, 'web/a.txt: 1 件目');

      const scope = await fx.finish(['scope']);
      assert.equal(scope.status, 0, scope.stderr);
      assert.match(scope.stdout, /findings\.txt（\[F1\]）。/);

      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          fx.finish(['note'], `web/n.txt: 並行 ${i}\n`),
        ),
      );
      assert.deepEqual(
        results
          .map((res) => `${res.status} ${res.stdout.match(/\[F\d+\]/)?.[0]}`)
          .sort(),
        Array.from({ length: 8 }, (_, i) => `0 [F${i + 2}]`),
      );
      const written = readFileSync(findingsPath, 'utf8').split('\n');
      assert.equal(written[0], 'web/a.txt: 1 件目');
      assert.deepEqual(written.slice(1).sort(), [
        '',
        ...Array.from({ length: 8 }, (_, i) => `web/n.txt: 並行 ${i}`),
      ]);
    } finally {
      fx.cleanup();
    }
  });

  it('note は、引数があるか標準入力に 1 件もなければ、標準入力での渡し方を出して失敗し、控えを変えない', async () => {
    const fx = await createFixture();
    try {
      const findingsPath = path.join(fx.repoDir, 'tmp/finish/findings.txt');
      assert.equal(
        (await fx.finish(['note'], 'web/a.txt: 1 件目\n')).status,
        0,
      );
      const before = readFileSync(findingsPath, 'utf8');

      for (const [args, input] of [
        [['note', 'web/b.txt: 引数の指摘'], 'web/c.txt: 標準入力の指摘\n'],
        [['note'], ''],
        [['note'], '\n  \n'],
        [['note'], undefined],
      ]) {
        const res = await fx.finish(args, input);
        assert.equal(res.status, 1, JSON.stringify([args, input]));
        assert.match(res.stderr, /note <<'EOF'/);
        assert.equal(res.stdout, '');
        assert.equal(readFileSync(findingsPath, 'utf8'), before);
      }
    } finally {
      fx.cleanup();
    }
  });

  it('scope は、控えがあるときだけ、確認用の HTML のパスの後に控えのパスと番号の範囲を出す', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-findings-scope']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      const none = await fx.finish(['scope']);
      assert.equal(none.status, 0, none.stderr);
      assert.doesNotMatch(none.stdout + none.stderr, /控え|\[F/);

      assert.equal(
        (await fx.finish(['note'], 'web/a.txt: 1 件目\n')).status,
        0,
      );
      const one = await fx.finish(['scope']);
      assert.equal(one.status, 0, one.stderr);
      assert.match(
        one.stdout,
        /確認用の HTML: tmp\/changes\.html\n無関係な指摘の控え: tmp\/finish\/findings\.txt（\[F1\]）。.*\[F<行番号>\]/,
      );

      assert.equal(
        (await fx.finish(['note'], 'web/b.txt: 2 件目\n')).status,
        0,
      );
      const two = await fx.finish(['scope']);
      assert.equal(two.status, 0, two.stderr);
      assert.match(two.stdout, /findings\.txt（\[F1\]〜\[F2\]）。/);
    } finally {
      fx.cleanup();
    }
  });

  it('ready と done は、[F<行番号>] が確認用の HTML にない控えがあれば、その控えを番号つきで出して verify の前に止まり、done の後に番号が落ちても止まる', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-findings-ready']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      assert.equal(
        (await fx.finish(['note'], 'web/a.txt: 1 件目\nweb/b.txt: 2 件目\n'))
          .status,
        0,
      );
      await prepareReady(fx);

      // 裸の番号（埋め込んだ画像の base64 に現れうる）は、載せたものとして数えない
      writeFreshHtml(fx.repoDir, 10_000, '[F1] /F2/ F2+');
      for (const command of ['ready', 'done']) {
        const res = await fx.finish([command]);
        assert.equal(res.status, 1);
        assert.match(res.stderr, /^\[F2\] web\/b\.txt: 2 件目$/m);
        assert.doesNotMatch(res.stderr, /^\[F1\] /m);
        assert.deepEqual(await fx.finishLastLine(command), {
          status: 1,
          lastLine: `finish.sh ${command}: NG（控え（tmp/finish/findings.txt）の 1 件の番号が tmp/changes.html にない。上の控えを、番号を [F<行番号>] の形でつけて載せる（報告しない控えは、番号と理由を並べる）。）`,
        });
      }
      assert.equal(fx.verifyCount(), 0);

      // HTML に番号を足せば、scope をやり直さずに通る
      writeFreshHtml(fx.repoDir, 10_000, '[F1] [F2]');
      const readyOk = await fx.finish(['ready']);
      assert.equal(readyOk.status, 0, readyOk.stderr);
      assert.equal(fx.verifyCount(), 1);

      await runGitAsync(fx.repoDir, ['commit', '-am', 'chore: test findings']);
      const head = (
        await runGitAsync(fx.repoDir, ['rev-parse', 'HEAD'])
      ).stdout.trim();
      writeFileSync(fx.prHeadFile, `${head}\n`);
      const doneOk = await fx.finish(['done']);
      assert.equal(doneOk.status, 0, doneOk.stderr);

      // done まで済んだ控えも対象にする（次の PR の HTML には、前の番号を報告済みとして並べる）
      writeFreshHtml(fx.repoDir, 10_000, '[F2]');
      const dropped = await fx.finish(['ready']);
      assert.equal(dropped.status, 1);
      assert.match(dropped.stderr, /^\[F1\] web\/a\.txt: 1 件目$/m);
    } finally {
      fx.cleanup();
    }
  });

  it('ready はステージ済みの移動元・削除元に再作成されたファイルを不整合として止める', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-mv']);
      await runGitAsync(fx.repoDir, ['mv', 'web/app.txt', 'web/app-new.txt']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'recreated\n');

      await prepareReady(fx);

      const mismatch = await fx.finish(['ready']);
      assert.equal(mismatch.status, 1);
      assert.match(mismatch.stderr, /ステージした内容と作業ツリーが食い違う/);

      await runGitAsync(fx.repoDir, ['add', 'web/app.txt']);
      const ok = await fx.finish(['ready']);
      assert.equal(ok.status, 0, ok.stderr);
    } finally {
      fx.cleanup();
    }
  });

  it('ready はグロブ記号を含むファイル名をリテラルとして比較する', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-literal']);
      writeFileSync(path.join(fx.repoDir, 'web/[id].tsx'), 'v1\n');
      writeFileSync(path.join(fx.repoDir, 'web/i.tsx'), 'unstaged\n');
      await runGitAsync(fx.repoDir, [
        '--literal-pathspecs',
        'add',
        'web/[id].tsx',
      ]);

      await prepareReady(fx);

      const res = await fx.finish(['ready']);
      assert.equal(res.status, 0, res.stderr);
    } finally {
      fx.cleanup();
    }
  });

  it('ready と done は、成功・fail での停止・タスクの失敗のどれでも最後の行に成否を出す', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-summary']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await prepareReady(fx);

      // verify（set -e で止まる）の失敗は、タスク名を理由にし、タスクの終了コードのまま終える
      fx.setVerifyMode('fail');
      for (const command of ['ready', 'done']) {
        assert.deepEqual(await fx.finishLastLine(command), {
          status: 1,
          lastLine: `finish.sh ${command}: NG（verify が失敗）`,
        });
      }
      fx.setVerifyMode('');

      assert.deepEqual(await fx.finishLastLine('ready'), {
        status: 0,
        lastLine: 'finish.sh ready: OK',
      });
      // fail での停止は、その理由を書く
      assert.deepEqual(await fx.finishLastLine('done'), {
        status: 1,
        lastLine: 'finish.sh done: NG（コミットしていない変更がある。）',
      });

      await runGitAsync(fx.repoDir, ['commit', '-am', 'chore: test summary']);
      const head = (
        await runGitAsync(fx.repoDir, ['rev-parse', 'HEAD'])
      ).stdout.trim();
      writeFileSync(fx.prHeadFile, `${head}\n`);

      fx.setVerifyMode('leaks-fail');
      for (const command of ['ready', 'done']) {
        assert.deepEqual(await fx.finishLastLine(command), {
          status: 3,
          lastLine: `finish.sh ${command}: NG（leaks-git が失敗）`,
        });
      }

      // シグナルで中断された実行（EXIT トラップの中の終了コードが 0 になり得る）を成功と出さない
      fx.setVerifyMode('leaks-term');
      for (const command of ['ready', 'done']) {
        assert.deepEqual(await fx.finishLastLine(command), {
          status: 143,
          lastLine: `finish.sh ${command}: NG（leaks-git が失敗）`,
        });
      }
      fx.setVerifyMode('');

      assert.deepEqual(await fx.finishLastLine('done'), {
        status: 0,
        lastLine: 'finish.sh done: OK',
      });

      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v3\n');
      assert.deepEqual(await fx.finishLastLine('ready'), {
        status: 1,
        lastLine:
          'finish.sh ready: NG（レビューしていない変更がある。scope を実行する。）',
      });
    } finally {
      fx.cleanup();
    }
  });

  it('verify は、記録した通過・検査の失敗・記録しなかった通過を最後の行で区別して出す', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-verify-summary']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');

      assert.deepEqual(await fx.verifyLastLine(), {
        status: 0,
        lastLine: 'finish.sh verify: OK',
      });

      fx.setVerifyMode('fail');
      assert.deepEqual(await fx.verifyLastLine(), {
        status: 1,
        lastLine: 'finish.sh verify: NG（検査が失敗）',
      });

      // 検査は通ったが記録しなかった実行は、終了コードは 0 のまま、OK とは別の行にする
      fx.setVerifyMode('modify');
      assert.deepEqual(await fx.verifyLastLine(), {
        status: 0,
        lastLine:
          'finish.sh verify: 記録なし（検査は通ったが、途中で内容が変わった）',
      });

      fx.setVerifyMode('race');
      assert.deepEqual(await fx.verifyLastLine(), {
        status: 0,
        lastLine:
          'finish.sh verify: 記録なし（検査は通ったが、後から始まった別の verify がある）',
      });
    } finally {
      fx.cleanup();
    }
  });

  it('手で mise run verify を通した内容では ready が verify を飛ばし、ファイルを変えた後は verify を実行する', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-manual-verify']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await prepareReady(fx);

      const manual = await fx.mise(['run', 'verify']);
      assert.equal(manual.status, 0, manual.stderr);
      assert.equal(fx.verifyCount(), 1);

      const skipped = await fx.finish(['ready']);
      assert.equal(skipped.status, 0, skipped.stderr);
      assert.match(
        skipped.stdout,
        /この内容は verify 済みなので、verify を飛ばす。/,
      );
      assert.equal(fx.verifyCount(), 1);

      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v3\n');
      await prepareReady(fx);
      const rerun = await fx.finish(['ready']);
      assert.equal(rerun.status, 0, rerun.stderr);
      assert.doesNotMatch(rerun.stdout, /verify を飛ばす/);
      assert.equal(fx.verifyCount(), 2);
    } finally {
      fx.cleanup();
    }
  });

  it('verify が失敗した内容と、検査中に変わった内容は verify 済みとして記録しない', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-verify-guard']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await prepareReady(fx);

      // 引数で絞り込んだ実行は検査一式の通過にしない
      assert.notEqual((await fx.mise(['run', 'verify', '--help'])).status, 0);
      assert.equal(fx.verifyCount(), 0);

      // 依存タスクや lint を飛ばす指定があっても、記録する実行では lint まで実行する
      for (const skipEnv of [
        { MISE_TASK_SKIP_DEPENDS: 'true' },
        { MISE_TASK_SKIP: 'lint' },
      ]) {
        assert.equal((await fx.mise(['run', 'verify'], skipEnv)).status, 0);
      }
      assert.equal(fx.lintCount(), 2);

      // 一度通った内容でも、同じ内容で verify が失敗したら記録を消し、次の ready で verify を実行する
      fx.setVerifyMode('fail');
      assert.notEqual((await fx.mise(['run', 'verify'])).status, 0);
      fx.setVerifyMode('');
      const afterFail = await fx.finish(['ready']);
      assert.equal(afterFail.status, 0, afterFail.stderr);
      assert.doesNotMatch(afterFail.stdout, /verify を飛ばす/);
      assert.equal(fx.verifyCount(), 4);

      // 重なった実行のうち後から始まった実行が失敗したら、先に始まった実行が通っても記録しない
      fx.setVerifyMode('race');
      assert.equal((await fx.mise(['run', 'verify'])).status, 0);
      fx.setVerifyMode('');
      const afterRace = await fx.finish(['ready']);
      assert.equal(afterRace.status, 0, afterRace.stderr);
      assert.doesNotMatch(afterRace.stdout, /verify を飛ばす/);
      assert.equal(fx.verifyCount(), 7);

      // 検査中に作業ツリーが変わったら、ready は止まり、変わった後の内容も verify 済みにしない
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v3\n');
      await prepareReady(fx);
      fx.setVerifyMode('modify');
      const modified = await fx.finish(['ready']);
      assert.equal(modified.status, 1);
      assert.match(modified.stderr, /verify の実行中に内容が変わった/);
      fx.setVerifyMode('');
      await prepareReady(fx);
      const afterModify = await fx.finish(['ready']);
      assert.equal(afterModify.status, 0, afterModify.stderr);
      assert.doesNotMatch(afterModify.stdout, /verify を飛ばす/);
      assert.equal(fx.verifyCount(), 9);
    } finally {
      fx.cleanup();
    }
  });

  it('check_mutant.mjs の一時ファイルが作業ツリーにあるあいだ、scope と review は対象・巡の数・レビュー済みの記録を変えずに止まる', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-head-test']);
      const appPath = path.join(fx.repoDir, 'web/app.txt');
      writeFileSync(appPath, 'v2\n');
      assert.equal((await fx.finish(['scope'])).status, 0);
      assert.equal((await fx.finish(['review'])).status, 0);
      writeFileSync(appPath, 'v3\n');
      assert.equal((await fx.finish(['scope'])).status, 0);

      // 未追跡の一時ファイル（check_mutant.mjs は --test のファイルと同じディレクトリに置く）
      const headTest = `web/app${HEAD_TEST_MARK}24856.txt`;
      const headTestPath = path.join(fx.repoDir, headTest);
      writeFileSync(headTestPath, 'v1\n');
      const before = stateFiles(fx.repoDir);
      const formatted = fx.formatCount();
      const assertStopped = async (args) => {
        const res = await fx.finish(args);
        assert.equal(res.status, 1, args.join(' '));
        assert.ok(res.stderr.includes(headTest), res.stderr);
        assert.match(res.stderr, /check_mutant\.mjs の実行が終わってから/);
        assert.match(res.stderr, /実行中でなければ、このファイルを消して/);
        assert.doesNotMatch(res.stdout, /STUB_REVIEW_FINDING/);
        assert.deepEqual(stateFiles(fx.repoDir), before, args.join(' '));
      };
      for (const args of [['scope'], ['review'], ['review', '--extra']]) {
        await assertStopped(args);
      }
      // 変異体を当てているあいだのファイルを整形しない
      assert.equal(fx.formatCount(), formatted);

      // ステージされた一時ファイルでも止まる
      await runGitAsync(fx.repoDir, ['add', '-A']);
      await assertStopped(['scope']);

      // index にだけ残っている一時ファイル（ステージした後に check_mutant.mjs が消したもの）では止まらない
      rmSync(headTestPath);
      const resumed = await fx.finish(['scope']);
      assert.equal(resumed.status, 0, resumed.stderr);
      assert.match(resumed.stdout, /レビューしていない変更: .*（2 巡目）/);

      // scope の整形中に置かれた一時ファイルでも止まる
      await runGitAsync(fx.repoDir, ['reset', '-q']);
      const beforeFormat = stateFiles(fx.repoDir);
      fx.writeOnFormat(headTest);
      const duringFormat = await fx.finish(['scope']);
      assert.equal(duringFormat.status, 1);
      assert.ok(duringFormat.stderr.includes(headTest), duringFormat.stderr);
      assert.deepEqual(stateFiles(fx.repoDir), beforeFormat);
    } finally {
      fx.cleanup();
    }
  });

  it('数字の続かない似た名前のファイルでは scope と review を止めず、ready は一時ファイルを未レビューの変更として止める', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-head-test-pass']);
      const similar = `web/app${HEAD_TEST_MARK}notes.txt`;
      writeFileSync(path.join(fx.repoDir, similar), 'memo\n');

      const scope = await fx.finish(['scope']);
      assert.equal(scope.status, 0, scope.stderr);
      assert.match(scope.stdout, /レビューしていない変更: .*（1 巡目）/);
      const review = await fx.finish(['review']);
      assert.equal(review.status, 0, review.stderr);
      assert.match(review.stdout, /STUB_REVIEW_FINDING/);
      assert.equal((await fx.finish(['scope'])).status, 0);
      writeFreshHtml(fx.repoDir);

      writeFileSync(
        path.join(fx.repoDir, `web/app${HEAD_TEST_MARK}24856.txt`),
        'v1\n',
      );
      const ready = await fx.finish(['ready']);
      assert.equal(ready.status, 1);
      assert.match(
        ready.stderr,
        /レビューしていない変更がある。scope を実行する。/,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('verified と lefthook の lint ジョブは、verify 済みと完全一致するときだけ mise run lint をスキップし、記録なし・失敗後は実行する', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, ['checkout', '-b', 'feat-verified']);
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v2\n');
      await runGitAsync(fx.repoDir, ['add', 'web/app.txt']);

      // verify 未実行のときは verified が 1 を返し、lefthook の lint ジョブは mise run lint を実行する
      const unverified = await fx.finish(['verified']);
      assert.equal(unverified.status, 1);
      assert.equal(unverified.stderr, '');
      fx.setLintFail(true);
      assert.equal((await fx.runLintHook()).status, 1);
      assert.equal(fx.lintRunCount(), 1);
      fx.setLintFail(false);
      assert.equal((await fx.runLintHook()).status, 0);
      assert.equal(fx.lintRunCount(), 2);

      // 手動 mise run verify 通過後に全ステージ済みなら mise run lint をスキップする
      assert.equal((await fx.mise(['run', 'verify'])).status, 0);
      assert.equal((await fx.finish(['verified'])).status, 0);
      fx.setLintFail(true);
      assert.equal((await fx.runLintHook()).status, 0);
      assert.equal(fx.lintRunCount(), 2);

      // 未追跡ファイルを含めて verify を通し、その後すべてステージした場合もスキップする
      writeFileSync(path.join(fx.repoDir, 'web/new.txt'), 'new\n');
      assert.equal((await fx.mise(['run', 'verify'])).status, 0);
      await runGitAsync(fx.repoDir, ['add', '-A']);
      assert.equal((await fx.finish(['verified'])).status, 0);
      assert.equal((await fx.runLintHook()).status, 0);
      assert.equal(fx.lintRunCount(), 2);

      // finish.sh ready 経由で verify を通した場合もスキップする
      writeFileSync(path.join(fx.repoDir, 'web/app.txt'), 'v3\n');
      await prepareReady(fx);
      await runGitAsync(fx.repoDir, ['add', '-A']);
      assert.equal((await fx.finish(['ready'])).status, 0);
      assert.equal((await fx.finish(['verified'])).status, 0);
      assert.equal((await fx.runLintHook()).status, 0);
      assert.equal(fx.lintRunCount(), 2);

      // verify が失敗して記録が消えた後は mise run lint を実行する
      fx.setVerifyMode('fail');
      assert.notEqual((await fx.mise(['run', 'verify'])).status, 0);
      fx.setVerifyMode('');
      assert.equal((await fx.finish(['verified'])).status, 1);
      assert.equal((await fx.runLintHook()).status, 1);
      assert.equal(fx.lintRunCount(), 3);

      // leaks_head が空・未作成のときも mise run lint を実行する
      assert.equal((await fx.mise(['run', 'verify'])).status, 0);
      assert.equal((await fx.finish(['verified'])).status, 0);
      const leaksHeadPath = path.join(fx.repoDir, 'tmp/finish/leaks_head');
      writeFileSync(leaksHeadPath, '');
      assert.equal((await fx.finish(['verified'])).status, 1);
      assert.equal((await fx.runLintHook()).status, 1);
      assert.equal(fx.lintRunCount(), 4);
      rmSync(leaksHeadPath);
      assert.equal((await fx.finish(['verified'])).status, 1);

      // 余分な引数は拒否する
      assert.equal((await fx.mise(['run', 'verify'])).status, 0);
      const badArgs = await fx.finish(['verified', '--extra']);
      assert.equal(badArgs.status, 1);
      assert.match(badArgs.stderr, /usage: .*verified/);
    } finally {
      fx.cleanup();
    }
  });

  it('verified と lefthook の lint ジョブは、作業ツリー不一致・部分ステージ・HEAD 不一致で mise run lint を実行する', async () => {
    const fx = await createFixture();
    try {
      await runGitAsync(fx.repoDir, [
        'checkout',
        '-b',
        'feat-verified-mismatch',
      ]);
      const appPath = path.join(fx.repoDir, 'web/app.txt');
      const otherPath = path.join(fx.repoDir, 'web/other.txt');
      writeFileSync(appPath, 'v2\n');
      writeFileSync(otherPath, 'o1\n');
      await runGitAsync(fx.repoDir, ['add', '-A']);
      assert.equal((await fx.mise(['run', 'verify'])).status, 0);
      fx.setLintFail(true);
      assert.equal((await fx.runLintHook()).status, 0);
      assert.equal(fx.lintRunCount(), 0);

      // 作業ツリー不一致: ステージ済みは verify と一致するが、未ステージ編集がある
      writeFileSync(appPath, 'v3\n');
      assert.equal((await fx.finish(['verified'])).status, 1);
      assert.equal((await fx.runLintHook()).status, 1);
      assert.equal(fx.lintRunCount(), 1);
      writeFileSync(appPath, 'v2\n');
      assert.equal((await fx.finish(['verified'])).status, 0);

      // 作業ツリー不一致: 未追跡ファイルが増えた
      const untrackedPath = path.join(fx.repoDir, 'web/untracked.txt');
      writeFileSync(untrackedPath, 'extra\n');
      assert.equal((await fx.finish(['verified'])).status, 1);
      assert.equal((await fx.runLintHook()).status, 1);
      assert.equal(fx.lintRunCount(), 2);
      rmSync(untrackedPath);
      assert.equal((await fx.finish(['verified'])).status, 0);

      // 作業ツリー・ステージの両方が verify 後に書き換わった（先行フォーマッタによる変更相当）
      writeFileSync(appPath, 'v2-fmt\n');
      await runGitAsync(fx.repoDir, ['add', 'web/app.txt']);
      assert.equal((await fx.finish(['verified'])).status, 1);
      assert.equal((await fx.runLintHook()).status, 1);
      assert.equal(fx.lintRunCount(), 3);
      writeFileSync(appPath, 'v2\n');
      await runGitAsync(fx.repoDir, ['add', 'web/app.txt']);
      assert.equal((await fx.finish(['verified'])).status, 0);

      // 部分ステージ不一致: 作業ツリーは verify と一致するが、一部しかステージしていない
      await runGitAsync(fx.repoDir, ['reset', 'HEAD', '--', 'web/other.txt']);
      assert.equal((await fx.finish(['verified'])).status, 1);
      assert.equal((await fx.runLintHook()).status, 1);
      assert.equal(fx.lintRunCount(), 4);
      await runGitAsync(fx.repoDir, ['add', 'web/other.txt']);
      assert.equal((await fx.finish(['verified'])).status, 0);

      // HEAD 不一致: ツリー内容は verify 済みと同じでも、コミットして HEAD が変わった
      await runGitAsync(fx.repoDir, ['commit', '-m', 'chore: verified commit']);
      assert.equal((await fx.finish(['verified'])).status, 1);
      assert.equal((await fx.runLintHook()).status, 1);
      assert.equal(fx.lintRunCount(), 5);
    } finally {
      fx.cleanup();
    }
  });

  it('git diff の分類は、Git 標準の差分を使う指定も出力の中身を使わない指定もない呼び出しだけを、行番号と行の内容で返す', () => {
    // 実行しない合成の文字列。$( や < <( の中、パイプの前後、1 行に複数の呼び出し、差分の中身も出す指定の併用、行末コメントを含む
    const script = [
      '# git diff "$a" "$b"',
      'git diff --no-ext-diff "$a" "$b" >out.diff',
      '  ! git diff --quiet "$a" "$b"',
      'git diff --stat "$a" "$b"',
      'done < <(git diff -z --no-renames --name-only "$a" "$b")',
      'git diff-index --cached --quiet "$a"',
      'git diff "$a" "$b" >out.diff',
      '  git diff --no-ext-diff "$a" | cmp -s - x || git diff --no-renames "$a" >x',
      'x=$(git diff "$a") && git diff --quiet "$a"',
      'git diff --no-renames "$a" | grep -- --no-ext-diff',
      'git diff --statistics "$a"',
      'git diff --stat -p "$a" "$b"',
      'git diff --no-ext-diff --stat --patch "$a" "$b"',
      'git diff "$a" "$b" >out.diff # --no-ext-diff が要る',
      'git diff --no-ext-diff "$a" >out.diff # 標準の差分',
      'git diff --stat --binary "$a" "$b"',
      'git diff --quiet -p "$a" "$b"',
      'git diff --stat "$a" # git diff -p との比較',
      'echo "対象 #1"; git diff "$a" "$b"',
      'echo \'対象 #1\'; git diff "$a"',
      'git diff --quiet --no-quiet -p "$a"',
      'git diff --no-quiet --quiet -p "$a"',
    ].join('\n');
    assert.deepEqual(findGitDiffCallsWithoutStandardDiff(script), [
      { line: 7, text: 'git diff "$a" "$b" >out.diff' },
      {
        line: 8,
        text: 'git diff --no-ext-diff "$a" | cmp -s - x || git diff --no-renames "$a" >x',
      },
      { line: 9, text: 'x=$(git diff "$a") && git diff --quiet "$a"' },
      { line: 10, text: 'git diff --no-renames "$a" | grep -- --no-ext-diff' },
      { line: 11, text: 'git diff --statistics "$a"' },
      { line: 12, text: 'git diff --stat -p "$a" "$b"' },
      { line: 14, text: 'git diff "$a" "$b" >out.diff # --no-ext-diff が要る' },
      { line: 16, text: 'git diff --stat --binary "$a" "$b"' },
      { line: 19, text: 'echo "対象 #1"; git diff "$a" "$b"' },
      { line: 20, text: 'echo \'対象 #1\'; git diff "$a"' },
      { line: 21, text: 'git diff --quiet --no-quiet -p "$a"' },
    ]);
  });

  it('finish.sh の git diff の呼び出しは、どれも Git 標準の差分を使う指定か、出力の中身を使わない指定を持つ', () => {
    const script = readFileSync(FINISH_SCRIPT, 'utf8');
    // 分類が finish.sh の呼び出しを実際に拾っていること（1 件も拾えずに通るのを防ぐ）
    assert.ok(
      findGitDiffCalls(script).length >= 5,
      'finish.sh から git diff の呼び出しを拾えていない',
    );
    assert.deepEqual(
      findGitDiffCallsWithoutStandardDiff(script),
      [],
      `--no-ext-diff も ${GIT_DIFF_NO_CONTENT_FLAGS.join('・')} も持たない git diff の呼び出しがある`,
    );
  });
});
