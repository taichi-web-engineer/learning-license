import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { GIT_TEST_ENV as ENV, runGit } from './git_test_helpers.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'make_mutant.mjs');
const TARGET = 'scripts/calc.mjs';

const COMMITTED = `export function add(a, b) {
  return a + b;
}

export function sub(a, b) {
  return a - b;
}
`;
// 対象の未コミットの変更（変異体とは別の行）
const CALC = COMMITTED.replace('add(a, b)', 'add(a, b = 0)');

describe('make_mutant.mjs', () => {
  let base;
  let repo;
  let out;
  let before;

  const git = (...args) => runGit(repo, args);

  const read = (file) => readFileSync(path.join(repo, file), 'utf8');

  function write(file, content) {
    writeFileSync(path.join(repo, file), content);
  }

  // インデックスと作業ツリーの状態と、対象の中身
  function snapshotTree() {
    return [
      git('status', '--short', '--untracked-files=all').stdout,
      git('diff').stdout,
      read(TARGET),
    ];
  }

  /** cwd（リポジトリのルートからのパス）でスクリプトを実行する */
  function runIn(cwd, ...args) {
    before = snapshotTree();
    return spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: path.join(repo, cwd),
      env: ENV,
      encoding: 'utf8',
    });
  }

  /** リポジトリのルートで、TARGET の from を to に置き換える変異体を out に作らせる */
  function make(from, to, file = TARGET) {
    return runIn('.', '--file', file, '--old', from, '--new', to, '--out', out);
  }

  /** エラーで終わり、パッチが書かれず、作業ツリーが変わっていないことを確かめる */
  function assertFailed(res, pattern) {
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(res.stderr, pattern);
    assert.equal(existsSync(out), false, 'the patch must not be written');
    assert.deepEqual(snapshotTree(), before);
  }

  beforeEach(() => {
    base = mkdtempSync(path.join(tmpdir(), 'make-mutant-'));
    repo = path.join(base, 'repo');
    out = path.join(base, 'mutant.diff');
    mkdirSync(path.join(repo, 'scripts'), { recursive: true });
    git('init', '--quiet');
    write(TARGET, COMMITTED);
    git('add', '.');
    git('commit', '--quiet', '-m', 'init');
    write(TARGET, CALC);
  });
  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  it('未コミットの変更がある対象でも、作業ツリーを変えずに、変異体だけを当てるパッチを作る', () => {
    const res = make('a - b', 'a + b');
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.deepEqual(snapshotTree(), before);
    // パッチの変更行は変異体の 1 行だけで、未コミットの変更の行は入らない
    const changed = readFileSync(out, 'utf8')
      .split('\n')
      .filter((line) => /^[-+](?![-+])/.test(line));
    assert.deepEqual(changed, ['-  return a - b;', '+  return a + b;']);
    git('apply', out);
    assert.equal(read(TARGET), CALC.replace('a - b', 'a + b'));
  });

  it('サブディレクトリで実行しても、リポジトリのルートから当たるパッチを作る', () => {
    const res = runIn(
      'scripts',
      ...['--file', 'calc.mjs', '--old', 'a - b', '--new', 'a + b'],
      ...['--out', out],
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    git('apply', out);
    assert.equal(read(TARGET), CALC.replace('a - b', 'a + b'));
  });

  it('実行権限のある対象でも、git apply が警告を出さないパッチを作る', () => {
    chmodSync(path.join(repo, TARGET), 0o755);
    const res = make('a - b', 'a + b');
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(git('apply', '--check', out).stderr, '');
  });

  it('--old が対象に現れなければ、パッチを書かずに 1 で終わる', () => {
    assertFailed(make('a * b', 'a + b'), /^Error: '--old' does not occur/);
  });

  it('--old が対象に 2 回現れれば、パッチを書かずに 1 で終わる', () => {
    assertFailed(make('return a', 'return b'), /^Error: '--old' occurs more/);
  });

  it('--old が重なって 2 回現れるときも、パッチを書かずに 1 で終わる', () => {
    write(TARGET, `${CALC}// ===\n`);
    assertFailed(make('==', '!='), /^Error: '--old' occurs more/);
  });

  it('--new が --old と同じなら、エラーと使い方を出して 1 で終わる', () => {
    assertFailed(
      make('a - b', 'a - b'),
      /^Error: Option '--new' is the same as '--old'\n\nUsage: /,
    );
  });

  it('--out が欠けていれば、エラーと使い方を出して 1 で終わる', () => {
    const res = runIn(
      '.',
      ...['--file', TARGET, '--old', 'a - b', '--new', 'a + b'],
    );
    assertFailed(res, /^Error: Option '--out' is required\n\nUsage: /);
  });

  for (const [where, file] of [
    ['対象', TARGET],
    ['作業ツリーの新しいファイル', 'mutant.diff'],
    ['作業ツリーの .. で始まる名前のファイル', '..mutant.diff'],
  ]) {
    it(`--out が${where}を指していれば、作業ツリーに書かずに 1 で終わる`, () => {
      out = path.join(repo, file);
      const res = make('a - b', 'a + b');
      assert.equal(res.status, 1, res.stdout + res.stderr);
      assert.match(res.stderr, /^Error: Option '--out' is inside the repo/);
      assert.deepEqual(snapshotTree(), before);
    });
  }

  it('git apply で当たらないパッチ（バイナリの対象）は書かずに 1 で終わる', () => {
    write('scripts/data.bin', Buffer.from('ab\0cd\n'));
    assertFailed(
      make('ab', 'xy', 'scripts/data.bin'),
      /^Error: the mutant does not apply/,
    );
  });
});
