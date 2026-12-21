#!/usr/bin/env node

/**
 * docs/testing.md の手順 2 の変異体のパッチを、作業ツリーを書き換えずに作る CLI。
 * 作ったパッチは scripts/check_mutant.mjs の --patch に渡す。
 *
 * 使い方は `node scripts/make_mutant.mjs --help` で確かめる。
 */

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
import { formatOptions, parseOrExit, parseStrictArgs } from './cli_args.mjs';

// util.parseArgs の options と --help の表示を兼ねる。description は表示用
const OPTIONS = {
  file: {
    type: 'string',
    valueName: 'file',
    description: '変異体を埋め込む対象のファイル',
  },
  old: {
    type: 'string',
    valueName: 'string',
    description: '置き換える文字列。<file> にちょうど 1 回現れること',
  },
  new: {
    type: 'string',
    valueName: 'string',
    description: '置き換えた後の文字列。--old と異なること',
  },
  out: {
    type: 'string',
    valueName: 'mutant.diff',
    description: 'パッチの書き出し先。リポジトリの外に置く（あれば上書きする）',
  },
  help: {
    type: 'boolean',
    short: 'h',
    description: 'この使い方を表示して終える（何も書かない）',
  },
};

function usage() {
  return [
    'Usage: node scripts/make_mutant.mjs --file <file> --old <string> --new <string> --out <mutant.diff>',
    '',
    '<file> のいまの内容（作業ツリーの版。未コミットの変更を含む）の --old を --new に置き換える変異体のパッチを <mutant.diff> に書く。',
    'パッチはリポジトリのルートから git apply で当たる差分で、変異体だけを含む（<file> の未コミットの変更は入らない）。',
    '<file> を含め、作業ツリーのファイルには書き込まない。',
    'パッチが git apply --check で当たることを確かめてから <mutant.diff> に書いて 0 で終える。',
    '次のときは <mutant.diff> を書かず、理由を出して 1 で終える。',
    '  --old が <file> に 1 回も現れない、または 2 回以上現れる（重なって現れる場合も数える）。',
    '  --new が --old と同じ。',
    '  <file> がリポジトリの外にある、<mutant.diff> がリポジトリの中にある、パッチが当たらない（バイナリのファイルなど）。',
    '',
    '--old と --new は、文字列をそのまま比べて置き換える（正規表現ではない）。',
    '  2 回以上現れる文字列は、前後の文字や行を --old と --new の両方に足して 1 回だけ現れるようにする。',
    '  空の値は渡せないので、文字列を消す変異体も、前後の文字を両方に足して作る（例: --old "!ok" --new "ok"）。',
    "  - で始まる値は --old=-1 のように = でつなぐ。改行を含む値はシェルの $'...\\n...' で渡す。",
    '',
    'Options:',
    ...formatOptions(OPTIONS),
  ].join('\n');
}

/** 引数を解釈する。不明な引数、値の空の引数、必須の引数の欠け、存在しない --file、--old と同じ --new では例外を投げる */
function parseCommandLine(argv) {
  const { help, ...values } = parseStrictArgs(argv, OPTIONS).values;
  if (help) return { help };
  for (const name of ['file', 'old', 'new', 'out']) {
    if (values[name] === undefined) {
      throw new Error(`Option '--${name}' is required`);
    }
  }
  if (!existsSync(values.file)) {
    throw new Error(`File not found: ${values.file}`);
  }
  if (values.new === values.old) {
    throw new Error("Option '--new' is the same as '--old'");
  }
  return {
    fileArg: values.file,
    oldText: values.old,
    newText: values.new,
    outArg: values.out,
  };
}

const { fileArg, oldText, newText, outArg } = parseOrExit(
  parseCommandLine,
  usage,
);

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

/** file が dir の中にあれば真。`..` で始まる名前のファイルを dir の外と取り違えない */
function isInside(dir, file) {
  const relative = path.relative(dir, file);
  return (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function makeMutant() {
  const top = run('git', ['rev-parse', '--show-toplevel'], process.cwd());
  if (top.status !== 0) {
    throw new Error(`git rev-parse --show-toplevel failed\n${top.stderr}`);
  }
  const root = realpathSync(top.stdout.toString().trimEnd());
  const file = realpathSync(fileArg);
  const target = path.relative(root, file);
  if (!isInside(root, file)) {
    throw new Error(`${fileArg} is outside the repository ${root}`);
  }
  const out = path.resolve(outArg);
  // 作業ツリーのファイル（対象を含む）をパッチで上書きしないよう、書き出し先の実体の場所で確かめる
  const realOut = existsSync(out)
    ? realpathSync(out)
    : path.join(realpathSync(path.dirname(out)), path.basename(out));
  if (isInside(root, realOut)) {
    throw new Error(
      `Option '--out' is inside the repository ${root}; write the patch outside the working tree`,
    );
  }

  // 文字コードによらず中身をそのまま保つよう、バイト列のまま置き換える
  const original = readFileSync(file);
  const oldBytes = Buffer.from(oldText);
  const found = occurrences(original, oldBytes, 2);
  if (found.length !== 1) {
    throw new Error(
      found.length === 0
        ? `'--old' does not occur in ${fileArg}`
        : `'--old' occurs more than once in ${fileArg}; add surrounding text to '--old' and '--new' so that it occurs once`,
    );
  }
  const mutated = Buffer.concat([
    original.subarray(0, found[0]),
    Buffer.from(newText),
    original.subarray(found[0] + oldBytes.length),
  ]);

  const dir = mkdtempSync(path.join(os.tmpdir(), 'make-mutant-'));
  try {
    const patch = path.join(dir, 'mutant.diff');
    const mode = statSync(file).mode & 0o777;
    writeFileSync(patch, diff(target, original, mutated, mode, dir));
    // --out に書く前に確かめ、当たらないパッチを残さない
    const check = run('git', ['apply', '--check', patch], root);
    if (check.status !== 0) {
      throw new Error(
        `the mutant does not apply with git apply --check\n${check.stderr}`.trimEnd(),
      );
    }
    writeFileSync(out, readFileSync(patch));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`Wrote the mutant of ${target} to ${outArg}`);
}

try {
  makeMutant();
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
