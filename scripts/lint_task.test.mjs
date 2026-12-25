// mise.toml の tasks.lint が、lint:* の検査を途中で止めずにすべて実行し、失敗をまとめて報告することを確かめる
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

// 本物の tasks.lint の run（写しを持たずに mise から読む）
const LINT_RUN = JSON.parse(
  spawnSync('mise', ['tasks', 'info', 'lint', '--json'], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
  }).stdout,
).run;

describe('mise run lint', () => {
  let dir;

  beforeEach(() => {
    // macOS の tmpdir はシンボリックリンク。mise が信頼する設定のパスと一致するよう解決しておく
    dir = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'lint-task-')));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /**
   * 本物の tasks.lint の run と、checks（名前 → シェルのコマンド）を lint:<名前> のタスクにした mise.toml を
   * 一時ディレクトリに置き、そこで mise run lint を実行する
   */
  function runLint(checks) {
    fs.writeFileSync(
      path.join(dir, 'mise.toml'),
      [
        `[tasks.lint]\nrun = ${JSON.stringify(LINT_RUN)}`,
        ...Object.entries(checks).map(
          ([name, command]) =>
            `[tasks."lint:${name}"]\nrun = ${JSON.stringify(command)}`,
        ),
      ].join('\n\n'),
    );
    return spawnSync('mise', ['run', 'lint'], {
      cwd: dir,
      // このテストを実行している mise run lint が渡す、このリポジトリを指す変数（MISE_CONFIG_ROOT など）を引き継がない
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([key]) => !key.startsWith('MISE_'),
          ),
        ),
        MISE_TRUSTED_CONFIG_PATHS: dir,
      },
      encoding: 'utf8',
    });
  }

  it('複数の検査が失敗しても残りの検査を止めず、失敗したすべての検査の出力を出して非 0 で終わる', () => {
    const res = runLint({
      // 先に失敗する検査が、後から終わる検査を止めないことを確かめるため、後の 2 つは遅らせる
      'a-fails': 'echo a-output; exit 1',
      'b-fails': 'sleep 1; echo b-output >&2; exit 2',
      'c-passes': 'sleep 1; touch c-ran',
    });
    const output = res.stdout + res.stderr;

    assert.notEqual(res.status, 0, output);
    assert.match(output, /a-output/);
    assert.match(output, /b-output/);
    assert.ok(fs.existsSync(path.join(dir, 'c-ran')), output);
  });

  it('すべての検査が通れば 0 で終わる', () => {
    const res = runLint({ 'a-passes': 'true', 'b-passes': 'true' });

    assert.equal(res.status, 0, res.stdout + res.stderr);
  });
});
