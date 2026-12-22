#!/usr/bin/env node

/**
 * docs/testing.md の手順 2 の変異体のパッチを、作業ツリーを書き換えずに作る CLI。
 * 作ったパッチは scripts/check_mutant.mjs の --patch に渡す。
 *
 * 使い方は `node scripts/make_mutant.mjs --help` で確かめる。
 */

import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { formatOptions, parseOrExit, parseStrictArgs } from './cli_args.mjs';
import {
  createMutantPatch,
  isInside,
  repositoryRoot,
  validateMutant,
} from './mutant_patch.mjs';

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
  validateMutant({
    file: values.file,
    label: values.file,
    oldText: values.old,
    newText: values.new,
  });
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

function makeMutant() {
  const root = repositoryRoot();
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
  // 当たることを確かめたパッチだけを --out に書く
  const { target, patch } = createMutantPatch({
    root,
    file: fileArg,
    label: fileArg,
    oldText,
    newText,
  });
  writeFileSync(out, patch);
  console.log(`Wrote the mutant of ${target} to ${outArg}`);
}

try {
  makeMutant();
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
