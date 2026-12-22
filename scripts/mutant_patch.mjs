// 変異体（対象ファイルの文字列 1 か所の置き換え）のパッチを作る。
// scripts/make_mutant.mjs（パッチをファイルに書く）と scripts/check_mutant.mjs の --mutants（実行のたびに作る）が共有する

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** コマンドを実行して結果を返す。起動できなければ例外を投げる。差分は末尾の改行まで保つよう Buffer のまま受ける */
function run(command, args, cwd) {
  const res = spawnSync(command, args, { cwd, maxBuffer: 2 ** 28 });
  if (res.error) {
    throw new Error(
      `${command} ${args.join(' ')} failed\n${res.error.message}`,
    );
  }
  return res;
}

/** カレントディレクトリのリポジトリのルート（シンボリックリンクを解決したパス） */
export function repositoryRoot() {
  const top = run('git', ['rev-parse', '--show-toplevel'], process.cwd());
  if (top.status !== 0) {
    throw new Error(`git rev-parse --show-toplevel failed\n${top.stderr}`);
  }
  return realpathSync(top.stdout.toString().trimEnd());
}

/** file が dir の中にあれば真。`..` で始まる名前のファイルを dir の外と取り違えない */
export function isInside(dir, file) {
  const relative = path.relative(dir, file);
  return (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

/**
 * 変異体の指定のうち、対象の中身を読まずに確かめられるもの。file が存在しない、newText が oldText と同じなら例外を投げる。
 * label はエラーに出す対象の名前（利用者が渡したままのパス）
 */
export function validateMutant({ file, label, oldText, newText }) {
  if (!existsSync(file)) throw new Error(`File not found: ${label}`);
  if (newText === oldText) {
    throw new Error("Option '--new' is the same as '--old'");
  }
}

/** needle が haystack に現れる位置を、重なって現れるものも含めて max 個まで返す */
function occurrences(haystack, needle, max) {
  const found = [];
  let at = haystack.indexOf(needle);
  while (at !== -1 && found.length < max) {
    found.push(at);
    at = haystack.indexOf(needle, at + 1);
  }
  return found;
}

/**
 * target（リポジトリのルートからのパス）の中身 original を mutated に変える差分を返す。
 * ラベルを a/<target>・b/<target> にするよう、一時ディレクトリの a/ と b/ に同じパスで置いて git に比べさせる
 */
function diff(target, original, mutated, mode, dir) {
  for (const [side, content] of [
    ['a', original],
    ['b', mutated],
  ]) {
    const file = path.join(dir, side, target);
    mkdirSync(path.dirname(file), { recursive: true });
    // 実行権限の違いがパッチに入らないよう、対象と同じにする
    writeFileSync(file, content, { mode });
  }
  const res = run(
    'git',
    [
      'diff',
      '--no-index',
      // パスに a/・b/ を含めて渡すので、git には足させない
      '--no-prefix',
      // ユーザーの git の設定で差分の形が変わらないようにする
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '--',
      path.join('a', target),
      path.join('b', target),
    ],
    dir,
  );
  // 差分があるときの終了コードは 1
  if (res.status !== 1) {
    throw new Error(`git diff --no-index failed\n${res.stderr}`.trimEnd());
  }
  return res.stdout;
}

/**
 * file のいまの内容（作業ツリーの版）の oldText を newText に置き換える変異体のパッチを作り、
 * root（repositoryRoot の値）から git apply --check で当たることを確かめて返す。作業ツリーには書き込まない。
 * 返す target は root からの対象のパス、patch はパッチの中身。
 * validateMutant が投げる形、file が root の外にある、oldText が file にちょうど 1 回現れない、パッチが当たらないときは例外を投げる。
 * label は validateMutant と同じ
 */
export function createMutantPatch({ root, file, label, oldText, newText }) {
  validateMutant({ file, label, oldText, newText });
  const realFile = realpathSync(file);
  if (!isInside(root, realFile)) {
    throw new Error(`${label} is outside the repository ${root}`);
  }
  const target = path.relative(root, realFile);

  // 文字コードによらず中身をそのまま保つよう、バイト列のまま置き換える
  const original = readFileSync(realFile);
  const oldBytes = Buffer.from(oldText);
  const found = occurrences(original, oldBytes, 2);
  if (found.length !== 1) {
    throw new Error(
      found.length === 0
        ? `'--old' does not occur in ${label}`
        : `'--old' occurs more than once in ${label}; add surrounding text to '--old' and '--new' so that it occurs once`,
    );
  }
  const mutated = Buffer.concat([
    original.subarray(0, found[0]),
    Buffer.from(newText),
    original.subarray(found[0] + oldBytes.length),
  ]);

  const dir = mkdtempSync(path.join(os.tmpdir(), 'make-mutant-'));
  try {
    const mode = statSync(realFile).mode & 0o777;
    const patch = diff(target, original, mutated, mode, dir);
    const patchFile = path.join(dir, 'mutant.diff');
    writeFileSync(patchFile, patch);
    // 当たらないパッチを呼び出し元に渡さない
    const check = run('git', ['apply', '--check', patchFile], root);
    if (check.status !== 0) {
      throw new Error(
        `the mutant does not apply with git apply --check\n${check.stderr}`.trimEnd(),
      );
    }
    return { target, patch };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
