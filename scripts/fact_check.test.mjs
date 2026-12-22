import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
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

  mkdirSync(repoDir, { recursive: true });
  mkdirSync(binDir, { recursive: true });

  runGit(repoDir, ['init', '-b', 'develop']);
  writeFileSync(
    path.join(repoDir, 'profile.yaml'),
    'target_exam:\n  term: "2027年度 上期"\n',
  );
  runGit(repoDir, ['add', 'profile.yaml']);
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
  process.stderr.write('TRACE: codex debug line\\n');
  if (fs.existsSync(${JSON.stringify(codexFailFile)})) {
    process.stderr.write('ERROR: simulated codex failure\\n');
    process.exit(1);
  }
  process.stdout.write('- 判定: 確認済み\\n');
  process.exit(0);
}

process.stderr.write('unexpected mise args: ' + JSON.stringify(args) + '\\n');
process.exit(2);
`,
  );
  chmodSync(miseStub, 0o755);

  const env = {
    ...GIT_TEST_ENV,
    PATH: `${binDir}:${GIT_TEST_ENV.PATH ?? ''}`,
  };

  function runScript(args, { cwd = repoDir, input } = {}) {
    return spawnSync(SCRIPT, args, {
      cwd,
      env,
      input,
      encoding: 'utf8',
    });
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
    runScript,
    cleanup() {
      rmSync(baseDir, { recursive: true, force: true });
    },
  };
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
