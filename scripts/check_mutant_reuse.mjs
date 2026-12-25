/**
 * scripts/check_mutant.mjs の、既存テストの通過結果の保存と再利用（規則は --help-full）。
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// 保存する内容の形か、再利用の条件を変えたら増やす（前の形で保存した結果を再利用しない）
const PASSED_FORMAT = 1;

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

// 本体から最初に 1 回受け取る値（setUpPassedResults）。realRoot はリポジトリのルートの実体のパス、newTest は --test のファイルの実体のパス、
// testArg は渡された --test の値、passedDir は通過結果の置き場所。mustGit・withWorkingTreeIndex・importedPaths は本体の同名の関数
let realRoot;
let newTest;
let testArg;
let passedDir;
let mustGit;
let withWorkingTreeIndex;
let importedPaths;

/**
 * 本体の値を受け取る。ほかの関数より先に 1 回呼ぶ。
 * 変異体の一覧（mutants）は本体で後から決まるので、ここではなく loadPassed と savePassed の呼び出しで受け取る
 */
export function setUpPassedResults(values) {
  ({
    realRoot,
    newTest,
    testArg,
    mustGit,
    withWorkingTreeIndex,
    importedPaths,
  } = values);
  // 写しの中で確かめるときも、もとの作業ツリーに置く
  passedDir = path.join(realRoot, 'tmp', 'check_mutant');
}

/**
 * 既存テストの通過結果の保存と再利用（規則は --help-full）。
 * tree は実行の始めの、--test のファイルを除く作業ツリーの内容（null なら保存も再利用もしない）、head は readHeadVersion の値。
 * files は変異体のパッチから、その通過結果を置くファイル（実行の始めのパッチの内容で決めたもの）を引く。
 * reusable は変異体のパッチから、再利用する結果を引く（total は通った既存テストの件数、inFiles は inFiles の表示、
 * tests は suite.selection の値）。toSave は、この実行で既存テストがすべて通った変異体のパッチから、保存する結果を引く
 */
export const passed = {
  tree: null,
  head: null,
  files: new Map(),
  reusable: new Map(),
  toSave: new Map(),
};

/** --test のファイルを除く作業ツリーの内容（未コミットの変更と、無視対象でない未追跡のファイルを含む）を表す tree */
function treeWithoutNewTest() {
  return withWorkingTreeIndex((env) => {
    const relative = path.relative(realRoot, newTest);
    // リポジトリの外のテストは、はじめから作業ツリーの内容に入らない
    if (!relative.startsWith('..')) {
      mustGit(['update-index', '--force-remove', '--', relative], { env });
    }
    return mustGit(['write-tree'], { env });
  });
}

/** ほかのファイルが --test のファイルを相対パスの import で読み込んでいれば真。拡張子を省いた・書き換えた import も数える */
function isNewTestImported() {
  const stem = (file) => file.slice(0, -path.extname(file).length || undefined);
  return mustGit([
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
  ])
    .split('\0')
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .map((file) => path.join(realRoot, file))
    .filter((file) => file !== newTest && existsSync(file))
    .some((file) =>
      importedPaths(file, readFileSync(file, 'utf8')).some(
        (imported) =>
          imported === stem(newTest) || stem(imported) === stem(newTest),
      ),
    );
}

/** patch の変異体の通過結果を置くファイル。名前は、再利用の条件のすべてから決める */
function passedFile(patch) {
  const { tree, head } = passed;
  const key = sha256(
    JSON.stringify([
      PASSED_FORMAT,
      tree,
      path.relative(realRoot, newTest),
      head && [sha256(head.content), head.changed],
      sha256(readFileSync(patch)),
    ]),
  );
  return path.join(passedDir, `${key}.json`);
}

/** 再利用の条件を決め、保存してある通過結果のうち、条件が同じ変異体のものを passed.reusable に入れる */
export function loadPassed(head, mutants) {
  if (isNewTestImported()) return;
  passed.tree = treeWithoutNewTest();
  passed.head = head;
  for (const { file } of mutants) {
    passed.files.set(file, passedFile(file));
    let entry;
    try {
      entry = JSON.parse(readFileSync(passed.files.get(file), 'utf8'));
    } catch {
      // 保存していないか、読めない結果は再利用しない
      continue;
    }
    if (Number.isInteger(entry?.total) && typeof entry.inFiles === 'string') {
      passed.reusable.set(file, entry);
    }
  }
}

/**
 * passed.reusable から、既存テストとして実行するテストファイルが保存したときと違う結果を除く。
 * --test のファイルの変更で、変異体に関係するテストファイルが変わることがあるため
 */
export function dropReusableWithOtherTests(suite) {
  for (const [patch, { tests }] of passed.reusable) {
    if (JSON.stringify(tests) !== JSON.stringify(suite.selection(patch))) {
      passed.reusable.delete(patch);
    }
  }
}

/**
 * passed.toSave の通過結果を保存する。--test のファイルを除く作業ツリーの内容が実行の始めと違えば、
 * 何に対する結果かを決められないので保存しない。実行のあいだにパッチの内容が変わった変異体の結果も、同じ理由で保存しない。
 * 保存を見送ったら、次の実行で再利用されない理由を読めるよう、理由を出す（保存する結果がなければ何も出さない）。
 * 変異体と HEAD の版の --test のファイルの写しを消してから呼ぶ
 */
export function savePassed(mutants) {
  if (passed.toSave.size === 0) return;
  if (treeWithoutNewTest() !== passed.tree) {
    console.log(
      `note: the results of the existing tests were not saved for reuse because the working tree (other than ${testArg}) changed during the run`,
    );
    return;
  }
  try {
    mkdirSync(passedDir, { recursive: true });
    // 無視対象でないリポジトリでも、作業ツリーの内容として数えられないようにする
    writeFileSync(path.join(passedDir, '.gitignore'), '*\n');
    for (const { arg, file: patch } of mutants) {
      const entry = passed.toSave.get(patch);
      if (!entry) continue;
      const file = passed.files.get(patch);
      if (passedFile(patch) === file) {
        writeFileSync(file, JSON.stringify(entry));
      } else {
        console.log(
          `note: the result of the existing tests for ${arg} was not saved for reuse because its patch changed during the run`,
        );
      }
    }
  } catch (err) {
    // 保存できなくても、この実行の判定は変わらない
    console.log(
      `note: could not save the results of the existing tests for reuse: ${err.message}`,
    );
  }
}
