import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { GIT_TEST_ENV, runGit } from './git_test_helpers.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'fact_check.sh');

function createFixture() {
  const baseDir = mkdtempSync(path.join(tmpdir(), 'fact-check-test-'));
  const repoDir = path.join(baseDir, 'repo');
  const binDir = path.join(baseDir, 'bin');
  const leaksInputFile = path.join(baseDir, 'leaks-input.txt');
  const leaksFailFile = path.join(baseDir, 'leaks-fail');
  const codexArgsFile = path.join(baseDir, 'codex-args.json');
  const codexStdinFile = path.join(baseDir, 'codex-stdin.txt');
  const codexFailFile = path.join(baseDir, 'codex-fail');
  // あれば、codex がレポートとしてその内容を出す
  const codexReportFile = path.join(baseDir, 'codex-report');
  // あれば、codex が実行中にそのパス（リポジトリのルートから）のファイルを書き換える
  const codexWritesFile = path.join(baseDir, 'codex-writes');
  // あれば（スクリプトの標準エラー出力の書き出し先）、codex が起動した時点の内容を stderrAtCodexStartFile に写す
  const scriptStderrFile = path.join(baseDir, 'script-stderr.txt');
  const stderrAtCodexStartFile = path.join(
    baseDir,
    'stderr-at-codex-start.txt',
  );

  mkdirSync(repoDir, { recursive: true });
  mkdirSync(binDir, { recursive: true });

  runGit(repoDir, ['init', '-b', 'develop']);
  writeFileSync(
    path.join(repoDir, 'profile.yaml'),
    'target_exam:\n  term: "2027年度 上期"\n',
  );
  // 実行ログとレポートの置き場所は、このリポジトリと同じく git の管理から外す
  writeFileSync(path.join(repoDir, '.gitignore'), '/tmp/\n');
  runGit(repoDir, ['add', 'profile.yaml', '.gitignore']);
  runGit(repoDir, ['commit', '-m', 'init']);

  // スタブの mise（leaks と exec -- codex を記録・制御する）
  const miseStub = path.join(binDir, 'mise');
  writeFileSync(
    miseStub,
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const stdin = fs.readFileSync(0, 'utf8');

if (args[0] === 'run' && args[1] === 'leaks') {
  fs.writeFileSync(${JSON.stringify(leaksInputFile)}, stdin);
  if (fs.existsSync(${JSON.stringify(leaksFailFile)})) {
    process.stderr.write('secret detected\\n');
    process.exit(1);
  }
  process.exit(0);
}

if (args[0] === 'exec' && args[1] === '--' && args[2] === 'codex') {
  fs.writeFileSync(${JSON.stringify(codexArgsFile)}, JSON.stringify(args.slice(3)));
  fs.writeFileSync(${JSON.stringify(codexStdinFile)}, stdin);
  if (fs.existsSync(${JSON.stringify(scriptStderrFile)})) {
    fs.copyFileSync(${JSON.stringify(scriptStderrFile)}, ${JSON.stringify(stderrAtCodexStartFile)});
  }
  process.stderr.write('TRACE: codex debug line\\n');
  if (fs.existsSync(${JSON.stringify(codexWritesFile)})) {
    fs.writeFileSync(
      ${JSON.stringify(repoDir)} + '/' + fs.readFileSync(${JSON.stringify(codexWritesFile)}, 'utf8'),
      'changed during the run\\n',
    );
  }
  const report = fs.existsSync(${JSON.stringify(codexReportFile)})
    ? fs.readFileSync(${JSON.stringify(codexReportFile)}, 'utf8')
    : '- 判定: 確認済み\\n';
  process.stdout.write(report);
  if (fs.existsSync(${JSON.stringify(codexFailFile)})) {
    process.stderr.write('ERROR: simulated codex failure\\n');
    process.exit(1);
  }
  process.exit(0);
}

process.stderr.write('unexpected mise args: ' + JSON.stringify(args) + '\\n');
process.exit(2);
`,
  );
  chmodSync(miseStub, 0o755);

  // finish.sh review の中の検査としてこのテストが動くときも、再利用の指定を引き継がない
  const { FACT_CHECK_REUSE_CACHE: _inherited, ...baseEnv } = GIT_TEST_ENV;
  const env = {
    ...baseEnv,
    PATH: `${binDir}:${GIT_TEST_ENV.PATH ?? ''}`,
  };

  function runScript(args, { cwd = repoDir, input, reuse = false } = {}) {
    return spawnSync(SCRIPT, args, {
      cwd,
      env: reuse ? { ...env, FACT_CHECK_REUSE_CACHE: '1' } : env,
      input,
      encoding: 'utf8',
    });
  }

  // 機密検査と codex の呼び出しの記録を消す。この後の実行がそれらを呼んだかを、記録の有無で確かめる
  function forgetCalls() {
    rmSync(leaksInputFile, { force: true });
    rmSync(codexArgsFile, { force: true });
  }

  return {
    baseDir,
    binDir,
    repoDir,
    leaksInputFile,
    leaksFailFile,
    codexArgsFile,
    codexStdinFile,
    codexFailFile,
    codexReportFile,
    codexWritesFile,
    scriptStderrFile,
    stderrAtCodexStartFile,
    env,
    runScript,
    forgetCalls,
    cleanup() {
      rmSync(baseDir, { recursive: true, force: true });
    },
  };
}

// ほかのファイルの未コミット差分を残したまま、1 ファイルだけを変えるコミットを HEAD に積む（無関係な PR の取り込みにあたる）
function commitFile(repoDir, file, content) {
  writeFileSync(path.join(repoDir, file), content);
  runGit(repoDir, ['add', file]);
  runGit(repoDir, ['commit', '-m', `change ${file}`]);
}

describe('scripts/fact_check.sh', () => {
  it('codex を --search exec -s read-only --ephemeral で呼び、前置きと検証対象を渡し、実行ログを標準出力から分離する', () => {
    const fx = createFixture();
    try {
      const res = fx.runScript([
        'data/cards/numbers_laws.json の絶縁抵抗値を確認',
      ]);
      assert.equal(res.status, 0, res.stderr);

      const codexArgs = JSON.parse(readFileSync(fx.codexArgsFile, 'utf8'));
      assert.deepEqual(codexArgs, [
        '--search',
        'exec',
        '-s',
        'read-only',
        '--ephemeral',
        '--',
        '-',
      ]);

      const sentPrompt = readFileSync(fx.codexStdinFile, 'utf8');
      assert.match(sentPrompt, /profile\.yaml/);
      assert.match(sentPrompt, /shiken\.or\.jp/);
      assert.match(sentPrompt, /scripts\/fact_check\.sh.*再呼び出しせず/);
      assert.match(
        sentPrompt,
        /data\/cards\/numbers_laws\.json の絶縁抵抗値を確認/,
      );

      assert.equal(res.stdout, '- 判定: 確認済み\n');
      assert.doesNotMatch(res.stdout, /TRACE: codex debug line/);

      const logMatch = res.stderr.match(/Codex の実行ログ: (.+)/);
      assert.ok(logMatch, `ログパスが標準エラーにない: ${res.stderr}`);
      assert.match(
        readFileSync(logMatch[1].trim(), 'utf8'),
        /TRACE: codex debug line/,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('codex の起動前に、実行ログのパスを標準エラーへ出力する', () => {
    const fx = createFixture();
    try {
      // 標準エラー出力をファイルに向け、codex のスタブが起動した時点の内容を写しとる
      const stderrFd = openSync(fx.scriptStderrFile, 'w');
      let res;
      try {
        res = spawnSync(SCRIPT, ['テスト'], {
          cwd: fx.repoDir,
          env: fx.env,
          stdio: ['pipe', 'pipe', stderrFd],
          encoding: 'utf8',
        });
      } finally {
        closeSync(stderrFd);
      }
      const stderr = readFileSync(fx.scriptStderrFile, 'utf8');
      assert.equal(res.status, 0, stderr);

      const logPath = readFileSync(fx.stderrAtCodexStartFile, 'utf8').match(
        /^Codex の実行ログ: (.+)$/m,
      )?.[1];
      assert.ok(
        logPath,
        `codex の起動時点でログパスが標準エラーにない: ${stderr}`,
      );
      assert.match(readFileSync(logPath, 'utf8'), /TRACE: codex debug line/);
      assert.equal(stderr.match(/Codex の実行ログ: /g).length, 1, stderr);
    } finally {
      fx.cleanup();
    }
  });

  it('未コミット差分のあるファイル（未追跡を含む）を、検証対象の前に一覧で渡す', () => {
    const fx = createFixture();
    try {
      writeFileSync(
        path.join(fx.repoDir, 'profile.yaml'),
        'target_exam:\n  term: "2027年度 下期"\n',
      );
      mkdirSync(path.join(fx.repoDir, 'data'));
      writeFileSync(path.join(fx.repoDir, 'data', '新規カード.json'), '[]\n');

      const res = fx.runScript(['変更した箇所を確認']);
      assert.equal(res.status, 0, res.stderr);

      const sentPrompt = readFileSync(fx.codexStdinFile, 'utf8');
      const section = sentPrompt.slice(
        sentPrompt.indexOf('## 未コミット差分のあるファイル'),
      );
      assert.match(
        section,
        /^## 未コミット差分のあるファイル\ndata\/新規カード\.json\nprofile\.yaml\n\n.+\n\n## 検証対象\n変更した箇所を確認\n$/,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('未追跡のファイルと、移動したファイルの変更箇所だけが出る差分のコマンドを渡す', () => {
    const fx = createFixture();
    try {
      const lines = Array.from({ length: 20 }, (_, i) => `既存の記述 ${i}`);
      writeFileSync(path.join(fx.repoDir, 'old.md'), `${lines.join('\n')}\n`);
      runGit(fx.repoDir, ['add', 'old.md']);
      runGit(fx.repoDir, ['commit', '-m', 'add old.md']);
      runGit(fx.repoDir, ['mv', 'old.md', 'new.md']);
      writeFileSync(
        path.join(fx.repoDir, 'new.md'),
        `${lines.join('\n')}\n直した記述\n`,
      );
      writeFileSync(path.join(fx.repoDir, 'untracked.md'), '新規の記述\n');

      const res = fx.runScript(['変更した箇所を確認']);
      assert.equal(res.status, 0, res.stderr);

      const command = readFileSync(fx.codexStdinFile, 'utf8').match(
        /`(git diff [^`]+)`/,
      );
      assert.ok(command, '差分のコマンドがプロンプトにない');
      const added = runGit(fx.repoDir, command[1].split(' ').slice(1))
        .stdout.split('\n')
        .filter((line) => /^\+(?!\+\+)/.test(line));
      assert.deepEqual(added, ['+直した記述', '+新規の記述']);
    } finally {
      fx.cleanup();
    }
  });

  it('未コミット差分がなければ、差分のあるファイルを「なし」として渡す', () => {
    const fx = createFixture();
    try {
      const res = fx.runScript(['既存カードを監査']);
      assert.equal(res.status, 0, res.stderr);

      const sentPrompt = readFileSync(fx.codexStdinFile, 'utf8');
      assert.equal(
        sentPrompt.slice(sentPrompt.indexOf('## 未コミット差分のあるファイル')),
        '## 未コミット差分のあるファイル\nなし\n\n## 検証対象\n既存カードを監査\n',
      );
    } finally {
      fx.cleanup();
    }
  });

  it('前置きで、判定対象の判定・総合判定と、対象外の参考指摘を別の節に分けて出力させる', () => {
    const fx = createFixture();
    try {
      const res = fx.runScript(['変更した箇所を確認']);
      assert.equal(res.status, 0, res.stderr);

      const sentPrompt = readFileSync(fx.codexStdinFile, 'utf8');
      const headings = sentPrompt.match(/^###? .+$/gm);
      assert.deepEqual(headings, [
        '## 検証手順',
        '## 判定対象と対象外',
        '## 出力形式',
        '### 総合判定',
        '### 判定対象',
        '### 対象外の参考指摘',
        '## 未コミット差分のあるファイル',
        '## 検証対象',
      ]);
    } finally {
      fx.cleanup();
    }
  });

  it('外部送信前にプロンプトと未コミット差分の両方を mise run leaks へ通し、検出時は codex を呼ばずに失敗する', () => {
    const fx = createFixture();
    try {
      writeFileSync(
        path.join(fx.repoDir, 'draft_card.json'),
        '{"note":"UNCOMMITTED_SENTINEL"}\n',
      );

      const okRes = fx.runScript(['PROMPT_SENTINEL']);
      assert.equal(okRes.status, 0, okRes.stderr);
      const leaksInput = readFileSync(fx.leaksInputFile, 'utf8');
      assert.match(leaksInput, /PROMPT_SENTINEL/);
      assert.match(leaksInput, /UNCOMMITTED_SENTINEL/);

      rmSync(fx.codexArgsFile);
      writeFileSync(fx.leaksFailFile, '1');
      const failRes = fx.runScript(['PROMPT_SENTINEL']);
      assert.notEqual(failRes.status, 0);
      assert.equal(existsSync(fx.codexArgsFile), false);
    } finally {
      fx.cleanup();
    }
  });

  it('サブディレクトリから相対パスで渡した -i 画像を絶対パスに解決し、-- の前に渡す', () => {
    const fx = createFixture();
    try {
      const subDir = path.join(fx.repoDir, 'web', 'public');
      mkdirSync(subDir, { recursive: true });
      const imgPath = path.join(subDir, 'sym-001.webp');
      writeFileSync(imgPath, 'fake-webp');

      const res = fx.runScript(['-i', 'sym-001.webp', '-'], {
        cwd: subDir,
        input: '画像の図記号を確認',
      });
      assert.equal(res.status, 0, res.stderr);

      const codexArgs = JSON.parse(readFileSync(fx.codexArgsFile, 'utf8'));
      const expectedAbs = realpathSync(imgPath);
      const idxI = codexArgs.indexOf('-i');
      const idxDashDash = codexArgs.indexOf('--');
      assert.ok(
        idxI >= 0,
        `codexArgs に -i がない: ${JSON.stringify(codexArgs)}`,
      );
      assert.equal(realpathSync(codexArgs[idxI + 1]), expectedAbs);
      assert.ok(
        idxDashDash > idxI + 1,
        `-- が -i の後にない: ${JSON.stringify(codexArgs)}`,
      );
      assert.equal(codexArgs[idxDashDash + 1], '-');
    } finally {
      fx.cleanup();
    }
  });

  it('引数なしで標準入力からプロンプトを受け取って実行できる', () => {
    const fx = createFixture();
    try {
      const res = fx.runScript([], { input: '標準入力からの検証対象' });
      assert.equal(res.status, 0, res.stderr);
      assert.match(
        readFileSync(fx.codexStdinFile, 'utf8'),
        /標準入力からの検証対象/,
      );
    } finally {
      fx.cleanup();
    }
  });

  it('空白のみのプロンプトや存在しない画像では codex を呼ばずに 1 で終了する', () => {
    const fx = createFixture();
    try {
      const emptyRes = fx.runScript([], { input: '   \n\t  ' });
      assert.equal(emptyRes.status, 1);
      assert.match(emptyRes.stderr, /プロンプトが空/);
      assert.equal(existsSync(fx.codexArgsFile), false);

      const missingImgRes = fx.runScript(['-i', 'missing.webp', 'テスト']);
      assert.equal(missingImgRes.status, 1);
      assert.match(missingImgRes.stderr, /画像ファイルが見つからない/);
      assert.equal(existsSync(fx.codexArgsFile), false);
    } finally {
      fx.cleanup();
    }
  });

  it('codex が失敗したらログの末尾を標準エラーに出して 1 で終了する', () => {
    const fx = createFixture();
    try {
      writeFileSync(fx.codexFailFile, '1');
      const res = fx.runScript(['テスト']);
      assert.equal(res.status, 1);
      assert.match(res.stderr, /ERROR: simulated codex failure/);
      assert.match(res.stderr, /実行ログ:/);
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE=1 では、同じ内容で成功済みのレポートを、機密検査も codex も呼ばずに実行ログのパスとともに返す', () => {
    const fx = createFixture();
    try {
      writeFileSync(path.join(fx.repoDir, 'draft_card.json'), '{}\n');
      const first = fx.runScript(['カードを確認']);
      assert.equal(first.status, 0, first.stderr);
      const logPath = first.stderr.match(/Codex の実行ログ: (.+)/)[1].trim();
      fx.forgetCalls();

      const reused = fx.runScript(['別の観点で確認'], { reuse: true });
      assert.equal(reused.status, 0, reused.stderr);
      assert.equal(existsSync(fx.codexArgsFile), false);
      assert.equal(existsSync(fx.leaksInputFile), false);
      assert.match(reused.stdout, /再利用/);
      assert.match(reused.stdout, /^- 判定: 確認済み$/m);
      assert.ok(reused.stdout.includes(logPath), reused.stdout);
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE がなければ、同じ内容で成功済みのレポートがあっても codex を実行する', () => {
    const fx = createFixture();
    try {
      assert.equal(fx.runScript(['カードを確認']).status, 0);
      fx.forgetCalls();

      const res = fx.runScript(['画像も確認']);
      assert.equal(res.status, 0, res.stderr);
      assert.equal(existsSync(fx.codexArgsFile), true);
      assert.equal(res.stdout, '- 判定: 確認済み\n');
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE=1 でも、検証の後にファイルを変えた内容では codex を実行する', () => {
    const fx = createFixture();
    try {
      assert.equal(fx.runScript(['カードを確認']).status, 0);
      writeFileSync(path.join(fx.repoDir, 'draft_card.json'), '{}\n');
      fx.forgetCalls();

      const res = fx.runScript(['カードを確認'], { reuse: true });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(existsSync(fx.codexArgsFile), true);
      assert.equal(existsSync(fx.leaksInputFile), true);
      assert.equal(res.stdout, '- 判定: 確認済み\n');
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE=1 では、未コミット差分にも profile.yaml にも触れないコミットを HEAD へ取り込んだ後も、成功済みのレポートを機密検査も codex も呼ばずに返す', () => {
    const fx = createFixture();
    try {
      writeFileSync(path.join(fx.repoDir, 'draft_card.json'), '{}\n');
      assert.equal(fx.runScript(['カードを確認']).status, 0);
      commitFile(fx.repoDir, 'unrelated.md', 'unrelated\n');
      fx.forgetCalls();

      const res = fx.runScript(['カードを確認'], { reuse: true });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(existsSync(fx.codexArgsFile), false);
      assert.equal(existsSync(fx.leaksInputFile), false);
      assert.match(res.stdout, /^- 判定: 確認済み$/m);
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE=1 でも、取り込んだコミットが未コミット差分のファイルの変更前の内容を変えたら codex を実行する', () => {
    const fx = createFixture();
    try {
      const card = path.join(fx.repoDir, 'card.json');
      commitFile(fx.repoDir, 'card.json', '"base v1"\n');
      writeFileSync(card, '"edited"\n');
      assert.equal(fx.runScript(['カードを確認']).status, 0);
      // 作業ツリーの内容（リポジトリ全体の tree）は変えずに、変更前の側だけを進める
      commitFile(fx.repoDir, 'card.json', '"base v2"\n');
      writeFileSync(card, '"edited"\n');
      fx.forgetCalls();

      const res = fx.runScript(['カードを確認'], { reuse: true });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(existsSync(fx.codexArgsFile), true);
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE=1 でも、取り込んだコミットが profile.yaml を変えたら、未コミット差分が同じでも codex を実行する', () => {
    const fx = createFixture();
    try {
      writeFileSync(path.join(fx.repoDir, 'draft_card.json'), '{}\n');
      assert.equal(fx.runScript(['カードを確認']).status, 0);
      commitFile(
        fx.repoDir,
        'profile.yaml',
        'target_exam:\n  term: "2027年度 下期"\n',
      );
      fx.forgetCalls();

      const res = fx.runScript(['カードを確認'], { reuse: true });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(existsSync(fx.codexArgsFile), true);
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE=1 でも、未コミット差分がなければ、コミットを取り込んでリポジトリ全体の内容が変わった後は codex を実行する', () => {
    const fx = createFixture();
    try {
      assert.equal(fx.runScript(['既存教材を監査']).status, 0);
      commitFile(fx.repoDir, 'unrelated.md', 'unrelated\n');
      fx.forgetCalls();

      const res = fx.runScript(['既存教材を監査'], { reuse: true });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(existsSync(fx.codexArgsFile), true);
    } finally {
      fx.cleanup();
    }
  });

  it('codex が失敗した実行と、実行中に内容が変わった実行のレポートは、同じ内容に戻っても再利用しない', () => {
    const fx = createFixture();
    try {
      writeFileSync(fx.codexFailFile, '1');
      assert.equal(fx.runScript(['カードを確認']).status, 1);
      rmSync(fx.codexFailFile);

      writeFileSync(fx.codexWritesFile, 'draft_card.json');
      const changed = fx.runScript(['カードを確認']);
      assert.equal(changed.status, 0, changed.stderr);
      rmSync(fx.codexWritesFile);
      // 実行を始めたときの内容に戻す
      rmSync(path.join(fx.repoDir, 'draft_card.json'));
      fx.forgetCalls();

      const res = fx.runScript(['カードを確認'], { reuse: true });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(existsSync(fx.codexArgsFile), true);
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE=1 では、同じ内容で成功済みのレポートが複数あればすべて返す', () => {
    const fx = createFixture();
    try {
      writeFileSync(fx.codexReportFile, 'REPORT_TEXT\n');
      assert.equal(fx.runScript(['カードを確認']).status, 0);
      writeFileSync(fx.codexReportFile, 'REPORT_IMAGE\n');
      assert.equal(fx.runScript(['画像を確認']).status, 0);
      fx.forgetCalls();

      const res = fx.runScript(['カードを確認'], { reuse: true });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(existsSync(fx.codexArgsFile), false);
      assert.match(res.stdout, /^REPORT_TEXT$/m);
      assert.match(res.stdout, /^REPORT_IMAGE$/m);
    } finally {
      fx.cleanup();
    }
  });

  it('FACT_CHECK_REUSE_CACHE=1 では、成功から 24 時間以内のレポートは再利用し、24 時間を過ぎたレポートは再利用せず codex を実行する', () => {
    const fx = createFixture();
    try {
      assert.equal(fx.runScript(['カードを確認']).status, 0);
      const cacheDir = path.join(fx.repoDir, 'tmp/fact-check/cache');
      const [tree] = readdirSync(cacheDir);
      const [name] = readdirSync(path.join(cacheDir, tree));
      const setAgeHours = (hours) => {
        const at = new Date(Date.now() - hours * 60 * 60 * 1000);
        utimesSync(path.join(cacheDir, tree, name), at, at);
      };

      setAgeHours(23);
      fx.forgetCalls();
      const fresh = fx.runScript(['カードを確認'], { reuse: true });
      assert.equal(fresh.status, 0, fresh.stderr);
      assert.equal(existsSync(fx.codexArgsFile), false);

      setAgeHours(25);
      // レポートでないファイル（Finder の作る .DS_Store など）は、新しくても再利用の対象にしない
      writeFileSync(path.join(cacheDir, tree, '.DS_Store'), '');
      const stale = fx.runScript(['カードを確認'], { reuse: true });
      assert.equal(stale.status, 0, stale.stderr);
      assert.equal(existsSync(fx.codexArgsFile), true);
      assert.doesNotMatch(stale.stdout, /再利用/);
    } finally {
      fx.cleanup();
    }
  });

  it('index の複写に失敗したら機密検査を続行せず codex を呼ばずに失敗する', () => {
    const fx = createFixture();
    try {
      const cpStub = path.join(fx.binDir, 'cp');
      writeFileSync(cpStub, '#!/usr/bin/env sh\nexit 1\n');
      chmodSync(cpStub, 0o755);
      const res = fx.runScript(['テスト']);
      assert.notEqual(res.status, 0);
      assert.equal(existsSync(fx.codexArgsFile), false);
    } finally {
      fx.cleanup();
    }
  });
});
