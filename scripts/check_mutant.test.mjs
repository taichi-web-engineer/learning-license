import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, 'check_mutant.mjs');

const CALC = `export function add(a, b) {
  return a + b;
}

export function sub(a, b) {
  return a - b;
}

export function mul(a, b) {
  return a * b;
}
`;

function testFile(name, expression, expected, calcPath = './calc.mjs') {
  return `import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as calc from '${calcPath}';

it('${name}', () => {
  assert.equal(calc.${expression}, ${expected});
});
`;
}

// 引き継がない環境変数。git がコミット前フックに渡す変数は、一時リポジトリではなくこのリポジトリを操作させる。
// NODE_TEST_CONTEXT があると、スクリプトの中の node:test の run() が入れ子と見なして何も実行しない
const DROPPED_ENV_VARS = [
  ...spawnSync('git', ['rev-parse', '--local-env-vars'], {
    encoding: 'utf8',
  }).stdout.split('\n'),
  'NODE_TEST_CONTEXT',
];
const ENV = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !DROPPED_ENV_VARS.includes(key),
    ),
  ),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

describe('check_mutant.mjs', () => {
  let base;
  let repo;
  let before;

  function git(...args) {
    const res = spawnSync('git', args, {
      cwd: repo,
      env: ENV,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
    return res.stdout;
  }

  function write(file, content) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), content);
  }

  // 作業ツリーとインデックスの中身と、未追跡ファイルの一覧
  function snapshotTree() {
    return [
      git('diff'),
      git('diff', '--cached'),
      git('status', '--short', '--untracked-files=all'),
    ];
  }

  /** calc.mjs の from を to に置き換える変異体のパッチを name の名前で作り、そのパスを返す */
  function mutant(from, to, name = 'mutant.diff') {
    assert.ok(CALC.includes(from));
    write('scripts/calc.mjs', CALC.replace(from, to));
    const file = path.join(base, name);
    writeFileSync(file, git('diff', 'scripts/calc.mjs'));
    write('scripts/calc.mjs', CALC);
    return file;
  }

  // runScript が PATH の先頭に置く。setLintRun が偽の mise を置くまでは空で、本物の mise が使われる
  const bin = () => path.join(base, 'bin');

  /** スクリプトが読む mise.toml の tasks.lint の run を steps にする（steps を返す偽の mise を bin に置く） */
  function setLintRun(steps) {
    mkdirSync(bin());
    const json = path.join(bin(), 'lint.json');
    writeFileSync(json, JSON.stringify({ run: steps }));
    writeFileSync(path.join(bin(), 'mise'), `#!/bin/sh\nexec cat '${json}'\n`, {
      mode: 0o755,
    });
  }

  /** sub が引くことを確かめる .claude/skills/ 配下のテスト（sub の変異体を捕まえる既存テストになる）を置く */
  function writeSkillTest() {
    write(
      '.claude/skills/finish/scripts/finish.test.mjs',
      testFile(
        'スキルのテスト',
        'sub(5, 2)',
        3,
        '../../../../scripts/calc.mjs',
      ),
    );
  }

  function runScript(...args) {
    before = snapshotTree();
    return spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: repo,
      env: { ...ENV, PATH: `${bin()}${path.delimiter}${ENV.PATH}` },
      encoding: 'utf8',
    });
  }

  function check(...patches) {
    return runScript(
      ...patches.flatMap((patch) => ['--patch', patch]),
      '--test',
      'scripts/calc_new.test.mjs',
    );
  }

  // 新しいテストファイルが実行されるたびに 1 行足されるファイル（作業ツリーの外に置く）
  const runsLog = () => path.join(base, 'runs.log');

  /** 新しいテストファイルを、実行された回数を runsLog に残すものにする */
  function countNewTestRuns() {
    write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { appendFileSync } from 'node:fs';
appendFileSync(${JSON.stringify(runsLog())}, 'run\\n');
`,
    );
  }

  function newTestRuns() {
    return readFileSync(runsLog(), 'utf8').split('\n').filter(Boolean).length;
  }

  function assertFailed(res, pattern) {
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.match(res.stderr, pattern);
  }

  function assertTreeUnchanged() {
    assert.deepEqual(snapshotTree(), before);
  }

  beforeEach(() => {
    base = mkdtempSync(path.join(os.tmpdir(), 'check-mutant-'));
    repo = path.join(base, 'repo');
    mkdirSync(path.join(repo, 'scripts'), { recursive: true });
    git('init', '--quiet');
    write('scripts/calc.mjs', CALC);
    write('scripts/calc.test.mjs', testFile('add は足す', 'add(1, 2)', 3));
    write('notes.txt', 'notes\n');
    git('add', '.');
    git('commit', '--quiet', '-m', 'init');
    // 変異体を戻すときに巻き込まれうる、未コミット・ステージ済み・未追跡の作業を置く
    write('notes.txt', '未コミットの作業\n');
    write('staged.txt', 'staged\n');
    write('untracked.txt', 'untracked\n');
    git('add', 'staged.txt');
    write('scripts/calc_new.test.mjs', testFile('sub は引く', 'sub(5, 2)', 3));
  });
  afterEach(() => {
    rmSync(base, { recursive: true, force: true });
  });

  it('既存テストが通り新しいテストが落ちる変異体では、落ちたテスト名を出して 0 で終わり、作業ツリーを元に戻す', () => {
    const res = check(mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /^ {2}- sub は引く: /m);
    assertTreeUnchanged();
  });

  it('当たらないパッチでは 1 で終わる', () => {
    const patch = mutant('a - b', 'a + b');
    write('scripts/calc.mjs', CALC.replace('a - b', 'b - a'));
    assertFailed(check(patch), /^Error: the mutant does not apply/);
    assertTreeUnchanged();
  });

  it('既存テストが落ちる変異体では、落ちた既存テスト名を出して 1 で終わり、作業ツリーを元に戻す', () => {
    const res = check(mutant('a + b', 'a - b'));
    assertFailed(
      res,
      /^Error: existing tests already catch the mutant.*\n {2}- add は足す: /,
    );
    assertTreeUnchanged();
  });

  it('新しいテストが落ちない変異体では 1 で終わり、作業ツリーを元に戻す', () => {
    assertFailed(
      check(mutant('a * b', 'a / b')),
      /^Error: the mutant is not killed: all 1 tests /,
    );
    assertTreeUnchanged();
  });

  it('変異体を戻しても落ちる新しいテストでは 1 で終わる', () => {
    write('scripts/calc_new.test.mjs', testFile('sub は引く', 'sub(5, 2)', 4));
    const res = check(mutant('a - b', 'a + b'));
    assertFailed(
      res,
      /^Error: tests fail without the mutant.*\n {2}- sub は引く: /,
    );
    assertTreeUnchanged();
  });

  it('新しいテストが未追跡ファイルの中身を書き換えると 1 で終わる', () => {
    write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { writeFileSync } from 'node:fs';
writeFileSync(new URL('../untracked.txt', import.meta.url), 'overwritten');
`,
    );
    assertFailed(
      check(mutant('a - b', 'a + b')),
      /^Error: the working tree differs/,
    );
  });

  it('新しいテストファイルが読み込みで止まるだけの変異体では 1 で終わり、作業ツリーを元に戻す', () => {
    // 名前つきの import は、変異体が sub を消すとアサーションに届く前に失敗する
    write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(5, 2)', 3)
        .replace('* as calc', '{ sub }')
        .replace('calc.sub', 'sub'),
    );
    assertFailed(
      check(mutant('function sub', 'function subtract')),
      /^Error: the mutant is not killed: no test in the new test file fails /,
    );
    assertTreeUnchanged();
  });

  it('todo のテストだけが落ちる変異体では 1 で終わる', () => {
    write(
      'scripts/calc_new.test.mjs',
      testFile('sub は引く', 'sub(5, 2)', 3).replace(
        "', () =>",
        "', { todo: true }, () =>",
      ),
    );
    assertFailed(
      check(mutant('a - b', 'a + b')),
      /^Error: the mutant is not killed: all 1 tests /,
    );
  });

  it('.claude/worktrees/ 配下の別ブランチのテストは既存テストとして実行しない', () => {
    write(
      '.claude/worktrees/other/scripts/dummy.test.mjs',
      testFile(
        '別ブランチのテスト',
        'add(1, 2)',
        0,
        '../../../../scripts/calc.mjs',
      ),
    );
    const res = check(mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assertTreeUnchanged();
  });

  it('.claude/skills/ 配下のテストは既存テストとして実行する', () => {
    writeSkillTest();
    assertFailed(
      check(mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- スキルのテスト: /,
    );
    assertTreeUnchanged();
  });

  it('mise.toml の tasks.lint が node --test に渡すパターンに入らないテストは、既存テストとして実行しない', () => {
    setLintRun([
      'biome ci --error-on-warnings',
      "node --test 'scripts/**/*.test.mjs'",
      { task: 'leaks-git' },
    ]);
    writeSkillTest();
    const res = check(mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assertTreeUnchanged();
  });

  it('mise.toml の tasks.lint に node --test の手順がなければ 1 で終わり、変異体を当てない', () => {
    setLintRun(['biome ci --error-on-warnings', { task: 'leaks-git' }]);
    assertFailed(
      check(mutant('a - b', 'a + b')),
      /^Error: mise\.toml's tasks\.lint has no `node --test` step/,
    );
    assertTreeUnchanged();
  });

  it('mise.toml の tasks.lint の node --test の手順が複数あっても、引数の間の空白が複数でも、すべてのパターンのテストを既存テストとして実行する', () => {
    setLintRun([
      "node --test 'web/**/*.test.mjs'",
      "node --test 'scripts/**/*.test.mjs'  '.claude/skills/**/*.test.mjs'",
    ]);
    writeSkillTest();
    assertFailed(
      check(mutant('a - b', 'a + b')),
      /^Error: existing tests already catch the mutant.*\n {2}- スキルのテスト: /,
    );
    assertTreeUnchanged();
  });

  for (const [kind, args] of [
    [
      '二重引用符のパターン',
      `'scripts/**/*.test.mjs' ".claude/skills/**/*.test.mjs"`,
    ],
    [
      '単一引用符で囲んだオプション',
      `'--test-name-pattern=add' 'scripts/**/*.test.mjs'`,
    ],
  ]) {
    it(`mise.toml の tasks.lint の node --test に${kind}があれば 1 で終わり、変異体を当てない`, () => {
      setLintRun([`node --test ${args}`]);
      assertFailed(
        check(mutant('a - b', 'a + b')),
        /^Error: cannot read the test patterns from mise\.toml's tasks\.lint step/,
      );
      assertTreeUnchanged();
    });
  }

  it('--test がシンボリックリンクを通るパスでも、新しいテストを既存テストに数えない', () => {
    symlinkSync(repo, path.join(base, 'link'));
    const res = runScript(
      '--patch',
      mutant('a - b', 'a + b'),
      '--test',
      path.join(base, 'link/scripts/calc_new.test.mjs'),
    );
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assertTreeUnchanged();
  });

  it('describe が落ちるだけでテストが 1 件も落ちない変異体では 1 で終わる', () => {
    write(
      'scripts/calc_new.test.mjs',
      `import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as calc from './calc.mjs';

describe('sub', () => {
  assert.equal(calc.sub(5, 2), 3);
  it('何も確かめない', () => {});
});
`,
    );
    assertFailed(
      check(mutant('a - b', 'a + b')),
      /^Error: the mutant is not killed: no test in the new test file fails /,
    );
  });

  it('フックが落ちるだけでテスト本体が何も確かめない変異体では 1 で終わる', () => {
    write(
      'scripts/calc_new.test.mjs',
      `import assert from 'node:assert/strict';
import { beforeEach, it } from 'node:test';
import * as calc from './calc.mjs';

beforeEach(() => {
  assert.equal(calc.sub(5, 2), 3);
});
it('何も確かめない', () => {});
`,
    );
    assertFailed(
      check(mutant('a - b', 'a + b')),
      /^Error: the mutant is not killed: no test in the new test file fails /,
    );
  });

  it('テスト名がテストファイルのパスと同じでも、落ちたテストとして数える', () => {
    write(
      'scripts/calc_new.test.mjs',
      testFile('scripts/calc_new.test.mjs', 'sub(5, 2)', 3),
    );
    const res = check(mutant('a - b', 'a + b'));
    assert.equal(res.status, 0, res.stdout + res.stderr);
  });

  it('新しいテストがステージの状態だけを変えると 1 で終わる', () => {
    // git add -N はインデックスの tree を変えず、git status の表示だけを変える
    write(
      'scripts/calc_new.test.mjs',
      `${testFile('sub は引く', 'sub(5, 2)', 3)}
import { execFileSync } from 'node:child_process';
execFileSync('git', ['add', '-N', 'untracked.txt'], { cwd: new URL('..', import.meta.url) });
`,
    );
    assertFailed(
      check(mutant('a - b', 'a + b')),
      /^Error: the working tree differs/,
    );
  });

  it('kill される変異体を 2 つ渡すと、変異体ごとに Mutant killed を出して 0 で終わり、変異体なしの全テストは最後に 2 回だけ実行する', () => {
    countNewTestRuns();
    const first = mutant('a - b', 'a + b', 'first.diff');
    const second = mutant('a - b', 'b - a', 'second.diff');
    const res = check(first, second);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    for (const patch of [first, second]) {
      assert.ok(res.stdout.includes(`Mutant killed: ${patch}\n`), res.stdout);
    }
    // 変異体を当てた実行が変異体ごとに 1 回と、変異体なしの実行が 2 回
    assert.equal(newTestRuns(), 4);
    assertTreeUnchanged();
  });

  it('kill されない変異体の後に kill される変異体を渡すと、両方の結果を出して 1 で終わり、作業ツリーを元に戻す', () => {
    countNewTestRuns();
    const first = mutant('a * b', 'a / b', 'first.diff');
    const second = mutant('a - b', 'a + b', 'second.diff');
    const res = check(first, second);
    assert.equal(res.status, 1, res.stdout + res.stderr);
    assert.ok(
      res.stderr.includes(`Error: ${first}: the mutant is not killed: `),
      res.stderr,
    );
    assert.ok(res.stdout.includes(`Mutant killed: ${second}\n`), res.stdout);
    // kill されない変異体があっても、kill された変異体の裏づけとして変異体なしの確認を 2 回行う
    assert.equal(newTestRuns(), 4);
    assertTreeUnchanged();
  });

  it('kill されない変異体と、変異体を戻しても落ちる新しいテストで落ちる変異体を渡すと、両方の理由を出して 1 で終わる', () => {
    write('scripts/calc_new.test.mjs', testFile('sub は引く', 'sub(5, 2)', 4));
    const first = mutant('a + b', 'a - b', 'first.diff');
    const res = check(first, mutant('a - b', 'a + b', 'second.diff'));
    assertFailed(
      res,
      /^Error: tests fail without the mutant.*\n {2}- sub は引く: /m,
    );
    assert.ok(
      res.stderr.includes(`Error: ${first}: existing tests already catch `),
      res.stderr,
    );
    assertTreeUnchanged();
  });

  it('--test が欠けているとエラーと使い方を出して 1 で終わり、変異体を当てない', () => {
    const res = runScript('--patch', mutant('a - b', 'a + b'));
    assertFailed(res, /^Error: .*--test.*\n\nUsage: /);
    assertTreeUnchanged();
  });
});
