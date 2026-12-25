import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, 'lint_ci_tools.mjs');

// リポジトリのルートの代わりに検査させるディレクトリを dir に作る。
// tools は mise.toml の [tools] のツール名、installArgs は ci.yml の install_args
function makeRepo(dir, { tools, installArgs }) {
  writeFileSync(
    path.join(dir, 'mise.toml'),
    `[tools]\n${tools.map((name) => `${name} = "1.0.0"\n`).join('')}\n[settings]\nlockfile = true\n`,
  );
  mkdirSync(path.join(dir, '.github/workflows'), { recursive: true });
  // JSON は YAML としても読めるため、ci.yml も JSON で書く
  writeFileSync(
    path.join(dir, '.github/workflows/ci.yml'),
    JSON.stringify({
      jobs: {
        verify: {
          steps: [
            { uses: 'actions/checkout@v7' },
            {
              uses: 'jdx/mise-action@v5',
              with: { install_args: installArgs },
            },
            { run: 'mise run lint' },
          ],
        },
      },
    }),
  );
}

function run(dir) {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
}

describe('lint_ci_tools.mjs', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'lint-ci-tools-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('[tools] のツールがすべて install_args か CI に入れないツールの一覧にあれば通る', () => {
    makeRepo(dir, {
      tools: ['node', 'codex', 'biome', 'lefthook'],
      installArgs: '--locked biome node',
    });
    const res = run(dir);
    assert.equal(res.status, 0, res.stderr);
  });

  it('[tools] のツールが install_args にも CI に入れないツールの一覧にもなければ、名前を挙げて失敗する', () => {
    makeRepo(dir, {
      tools: ['node', 'codex', 'lefthook', 'worktrunk'],
      installArgs: '--locked node',
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /\[tools\] の「worktrunk」が/);
  });

  it('install_args に [tools] にない名前が残っていれば失敗する', () => {
    makeRepo(dir, {
      tools: ['node', 'codex', 'lefthook'],
      installArgs: '--locked node shfmt',
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /install_args の「shfmt」が/);
  });

  it('CI に入れないツールの一覧に [tools] にない名前が残っていれば失敗する', () => {
    makeRepo(dir, {
      tools: ['node', 'codex'],
      installArgs: '--locked node',
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /NOT_IN_CI の「lefthook」が/);
  });

  it('CI に入れないツールの一覧のツールが install_args にもあれば失敗する', () => {
    makeRepo(dir, {
      tools: ['node', 'codex', 'lefthook'],
      installArgs: '--locked codex node',
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /「codex」が .+ の両方にある/);
  });
});
