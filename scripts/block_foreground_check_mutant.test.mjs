import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { denyReason as hookDenyReason } from './bash_hook_test_helpers.mjs';
import { ROOT } from './paths.mjs';

const SCRIPT = path.resolve(
  import.meta.dirname,
  'block_foreground_check_mutant.mjs',
);

describe('block_foreground_check_mutant.mjs', () => {
  // フックに Bash のツール入力を渡し、拒否の理由を返す。拒否しなければ undefined
  const denyReason = (command, toolInput = {}) =>
    hookDenyReason(SCRIPT, {
      cwd: ROOT,
      tool_input: { command, ...toolInput },
    });
  const assertDenied = (command, toolInput) =>
    assert.match(
      denyReason(command, toolInput) ?? '',
      /run_in_background: true/,
      command,
    );

  it('前景での実行を、バックグラウンドでの実行を求めて拒否する', () => {
    assert.equal(
      denyReason(
        'node scripts/check_mutant.mjs --mutants m.json --test scripts/a.test.mjs',
      ),
      'scripts/check_mutant.mjs は 10 分を超えることがある。run_in_background: true で実行し、終了通知を待つ',
    );
  });

  it('run_in_background が true なら拒否しない', () => {
    const command = 'node scripts/check_mutant.mjs --mutants m.json';
    assert.equal(denyReason(command, { run_in_background: true }), undefined);
    assertDenied(command, { run_in_background: false });
  });

  it('パイプ・リダイレクト・time・環境変数・node のオプションがついた実行も拒否する', () => {
    for (const command of [
      'node scripts/check_mutant.mjs --mutants m.json 2>&1 | tail -60',
      'node scripts/check_mutant.mjs --mutants m.json > out.log 2>&1',
      'time node scripts/check_mutant.mjs --mutants m.json',
      'FOO=1 node scripts/check_mutant.mjs --mutants m.json',
      'node --no-warnings scripts/check_mutant.mjs --mutants m.json',
      'node --import ./setup.mjs scripts/check_mutant.mjs --mutants m.json',
      'env FOO=1 node scripts/check_mutant.mjs --mutants m.json',
    ]) {
      assertDenied(command);
    }
  });

  it('node へのパスが絶対でも、cd の先からの相対パスでも拒否する', () => {
    for (const command of [
      `${process.execPath} ${path.join(ROOT, 'scripts', 'check_mutant.mjs')} --mutants m.json`,
      'cd scripts && node check_mutant.mjs --mutants m.json',
      'cd web && node ../scripts/check_mutant.mjs --mutants m.json',
    ]) {
      assertDenied(command);
    }
  });

  it('--help と -h の実行は拒否しない', () => {
    for (const command of [
      'node scripts/check_mutant.mjs --help',
      'node scripts/check_mutant.mjs -h | head -20',
    ]) {
      assert.equal(denyReason(command), undefined, command);
    }
  });

  it('--help-full（使い方の全文の表示）の実行は拒否しない', () => {
    const command =
      'node scripts/check_mutant.mjs --help-full | grep -- --only';
    assert.equal(denyReason(command), undefined, command);
  });

  it('--precheck-only（変異体を当てる前の検査だけ）の実行は拒否しない', () => {
    assert.equal(
      denyReason(
        'node scripts/check_mutant.mjs --mutants m.json --test scripts/a.test.mjs --precheck-only',
      ),
      undefined,
    );
  });

  it('--precheck-only に --with-existing-tests を足した実行は拒否しない', () => {
    assert.equal(
      denyReason(
        'node scripts/check_mutant.mjs --mutants m.json --test scripts/a.test.mjs --precheck-only --with-existing-tests',
      ),
      undefined,
    );
  });

  it('--precheck-only のない --with-existing-tests だけの実行は拒否する', () => {
    assertDenied(
      'node scripts/check_mutant.mjs --mutants m.json --test scripts/a.test.mjs --with-existing-tests',
    );
  });

  it('--only <pattern> と --only=<pattern> の実行は拒否しない', () => {
    for (const command of [
      'node scripts/check_mutant.mjs --mutants m.json --test scripts/a.test.mjs --only 前景',
      'node scripts/check_mutant.mjs --mutants m.json --test scripts/a.test.mjs --only=-h',
    ]) {
      assert.equal(denyReason(command), undefined, command);
    }
  });

  it('--only のない --skip-final-check だけの実行は拒否する', () => {
    assertDenied(
      'node scripts/check_mutant.mjs --mutants m.json --test scripts/a.test.mjs --skip-final-check',
    );
  });

  it('node --check（構文の検査）は拒否しない', () => {
    for (const command of [
      'node --check scripts/check_mutant.mjs',
      'node -c scripts/check_mutant.mjs',
    ]) {
      assert.equal(denyReason(command), undefined, command);
    }
  });

  it('名前を引数や本文に含むだけのコマンドは拒否しない', () => {
    for (const command of [
      'git diff scripts/check_mutant.mjs',
      'grep -n node scripts/check_mutant.mjs',
      "sed -n '1,20p' scripts/check_mutant.mjs",
      'node --test scripts/check_mutant.test.mjs',
      'env FOO=1 git diff scripts/check_mutant.mjs',
      'node scripts/make_mutant.mjs --file scripts/check_mutant.mjs --old a --new b --out m.diff',
      'echo "node scripts/check_mutant.mjs --mutants m.json"',
      "gh issue create --body-file - <<'BODY'\nnode scripts/check_mutant.mjs --mutants m.json\nBODY",
    ]) {
      assert.equal(denyReason(command), undefined, command);
    }
  });
});
