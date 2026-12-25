#!/usr/bin/env node

/**
 * docs/testing.md の手順 2〜4 のうち、実行結果で判定できる部分を確かめる CLI。
 * 変異体のパッチを 1 つずつ当て、既存テストが通り新しいテストが落ちることを確かめてから、パッチを戻す。
 * scripts/ などの node --test のテストと、web/ の Playwright・vitest のテストを扱う。
 * node --test のテストは作業ツリーの写しの中で確かめ、作業ツリーを書き換えない（web/ のテストは作業ツリーの中で確かめる）。
 * 写しの中で確かめる変異体が 2 つ以上あれば、--jobs の数までの写しで並行に確かめる。
 * 既存テストがすべて通った結果は保存し、条件の変わらない次の実行では既存テストを実行しない。
 * --only を渡すと、kill の確認の代わりに、変異体ごとに名前がパターンに合うテストだけを実行して落ちるかどうかを出す。
 * --precheck-only に --with-existing-tests を足すと、変異体を当てる前の検査に続けて、関係する既存テストを変異体なしで 1 回だけ実行する。
 *
 * 使い方は `node scripts/check_mutant.mjs --help`（要点）と `--help-full`（規則の全文）で確かめる。
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  globSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from 'node:test';
import { setImmediate as immediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { inspect, stripVTControlCharacters } from 'node:util';
import {
  formatOptions,
  parseOrExit,
  parseStrictArgs,
  requireOption,
  toInteger,
} from './cli_args.mjs';
import { createMutantPatch } from './mutant_patch.mjs';

// --jobs の既定の値。2 並行では、テストの実行 1 回あたりの時間が延びなかった（Issue #273 の実測）
const DEFAULT_JOBS = 2;

// util.parseArgs の options と --help の表示を兼ねる。description は表示用
const OPTIONS = {
  patch: {
    type: 'string',
    multiple: true,
    valueName: 'mutant.diff',
    description:
      '変異体のパッチ（リポジトリのルートから git apply で当たる差分）。複数回指定できる',
  },
  mutants: {
    type: 'string',
    valueName: 'mutants.json',
    description:
      '変異体の定義の JSON。[{ "file": "<対象>", "old": "<置換前>", "new": "<置換後>" }, ...] の配列。"new": "" は old を消す変異体',
  },
  test: {
    type: 'string',
    valueName: 'file',
    description:
      '変異体を kill する新しいテストを書いたファイル（新しいファイルでも、テストを足した既存のファイルでもよい）',
  },
  base: {
    type: 'string',
    valueName: 'commit',
    description:
      '既存テストとして実行する <file> の版を、HEAD の版ではなく <commit> の版にする。テストをコミットした後に同じ <file> を変えて確かめ直すときに、テストを足す前のコミット（ブランチの分岐点など）を渡す',
  },
  jobs: {
    type: 'string',
    valueName: 'N',
    description: `作業ツリーの写しの中で、同時に確かめる変異体の数（1 以上の整数。既定: ${DEFAULT_JOBS}）。1 なら順に確かめる`,
  },
  'skip-final-check': {
    type: 'boolean',
    description:
      '最後の確認（変異体なしのテスト 2 回と作業ツリーの比較）を省き、変異体ごとの判定だけを行う。kill できない変異体を直して確かめ直すあいだだけ使い、テストを確定する前に必ずオプションなしで 1 回実行する',
  },
  only: {
    type: 'string',
    valueName: 'pattern',
    description:
      'kill の確認の代わりに、変異体ごとに、<file> のテストのうち名前が <pattern> に合うものだけを実行して、落ちるかどうかを出す（node --test の --test-name-pattern と同じ正規表現）。足したテストを書き直しているあいだだけ使い、テストを確定する前に必ず --only なしで 1 回実行する',
  },
  'precheck-only': {
    type: 'boolean',
    description:
      '変異体を当てる前の検査（最初の検査）だけを行い、テストもビルドも実行せずに終える。バックグラウンドで実行する前に、前景で先に通す',
  },
  'with-existing-tests': {
    type: 'boolean',
    description:
      '--precheck-only に足す。最初の検査に通った後、変異体を当てずに、関係する既存テストを変異体なしで 1 回実行する（web/ の外のテストだけ）。対象コードを変えた後の最初の実行で、変異体なしでも落ちる既存テストを先に見つける',
  },
  help: {
    type: 'boolean',
    short: 'h',
    description: '使い方の要点を表示して終える（何も書き換えない）',
  },
  'help-full': {
    type: 'boolean',
    description:
      '詳しい規則を含む使い方の全文を表示して終える（何も書き換えない）',
  },
};

// コミット済みの --test のファイルを変えて確かめ直すときに渡す引数。ブランチの分岐点を、テストを足す前のコミットとして渡す
const BASE_AT_FORK = '--base $(git merge-base HEAD origin/HEAD)';

// --help-full のうち、変異体を当てる前の検査の説明
const FIRST_CHECK_USAGE = [
  '最初に、テストもビルドも実行しないうちに、渡されたすべての変異体を検査する。',
  '  --mutants の要素はパッチを作れるかを、--patch のパッチはいまの作業ツリーに git apply --check で当たるかを確かめる。',
  '  誤りのある変異体が 1 つでもあれば、そのすべてを理由とともに出し、変異体を 1 つも当てずに 1 で終える（--skip-final-check でも同じ）。',
  '  続けて、--base のつけ忘れを検査する。次のすべてを満たせば、理由と、つける引数（`' +
    BASE_AT_FORK +
    '`）を出し、変異体を 1 つも当てずに 1 で終える。',
  '    --base も --only も渡していない。',
  '    <file> が HEAD にあり、作業ツリーの版と内容が違う。',
  '    `git merge-base HEAD origin/HEAD`（ブランチの分岐点）を解決でき、HEAD の版の <file> が分岐点の版と内容が違う（分岐点に <file> がない場合を含む）。',
  '    HEAD の版にこのブランチでコミットしたテストがあると、それが既存テストとして実行され、自分が kill するはずの変異体を先に捕まえるため（下記の --base）。',
  '    コミット済みのテストを既存テストのままにして確かめるなら、--base HEAD を渡す。',
  '  続けて、変異体の対象ファイル（パッチが変えるファイルのうち、いま作業ツリーにあるもの）と <file> を Biome で検査する。',
  '    mise.toml の lint:* のタスクの biome で始まる手順を、末尾にそれらのパスを足して実行する（その手順がなければ検査しない）。',
  '    それ以外のファイルの Biome の誤りでは止めない（mise run lint で確かめる）。',
  '    Biome が検査しない種類のファイルは、Biome が読み飛ばす。',
  '  Biome の検査に通れば、作業ツリーの重複コードを jscpd で検査する。',
  '    mise.toml の lint:* のタスクの jscpd の手順をそのまま実行する（その手順がなければ検査しない）。',
  '    調べる範囲は jscpd の設定で決まり、変異体の対象でも <file> でもないファイルどうしの重複でも止める。',
  '  jscpd の検査に通れば、変異体の対象ファイルか <file> に web/ の .ts・.tsx があるときだけ、web/ の型を tsc で検査する。',
  '    web/e2e/ の .ts・.tsx か web/playwright*.config.ts があれば、mise.toml の lint:* のタスクの tsc の手順をそのまま実行する。',
  '    それ以外の web/ の .ts・.tsx（web/src/ など）があれば、web/package.json の scripts の build のうち tsc で始まる手順を、pnpm --dir web exec で実行する。',
  '    両方があれば、この順に両方を実行する。当たる手順がなければ検査しない。',
  '    調べる範囲は tsconfig で決まり、変異体の対象でも <file> でもないファイルの型エラーでも止める。',
  '    vitest と Playwright は型を検査せずにテストを実行するので、型エラーがあっても変異体は kill される。',
  '  Biome・jscpd・tsc のどれかの検査に通らなければ、その出力に続けて、理由（Error: で始まる行）を最後の行に出し、変異体を 1 つも当てずに 1 で終える（--skip-final-check でも同じ）。',
  '    誤りを直すと対象の中身が変わり、時間のかかる変異体の確認をやり直すことになるため、先に伝える。',
  '  ほかの lint:* のタスクの手順（shfmt、knip など）で見つかる誤りでは止めない（mise run lint で確かめる）。',
  '  --precheck-only では、ここまでの検査だけを同じ順・同じ出力で行う。',
  '    通れば `Precheck passed` で始まる 1 行を出して 0 で終え、通らなければ上と同じ理由を出して 1 で終える。',
  '    変異体を 1 つも当てず、テストもビルドも実行せず、作業ツリーの写しも既存テストの通過結果（tmp/check_mutant/）も作らない・読まない。',
  '  --precheck-only に --with-existing-tests を足すと、ここまでの検査に通った後、変異体を 1 つも当てずに、関係する既存テストを変異体なしで 1 回実行する。',
  '    変異体を当てた既存テストが落ちるまで分からない「変異体なしでも落ちる既存テスト」（下記）を、変異体の確認をバックグラウンドで始める前に見つけるのに使う。',
  '    実行するのは、変異体のどれかに関係するテストファイル（下記。<file> は除く）と、HEAD の版の <file> のテスト（下記）。作業ツリーの写し 1 つの中で実行する。',
  '    すべて通れば、`ok: <N> existing tests in <実行した数> of <総数> files pass without the mutant (<N> s)` の行に続けて、`Precheck passed` で始まる 1 行を最後に出して 0 で終える。',
  '    落ちたテストがあれば、`Error: <N> existing tests fail without the mutant; fix them before checking mutants` に続けて落ちたテストの行を出して 1 で終える。',
  '    HEAD の版の <file> のテストのうち落ちたものは、既存テストの失敗に数えず、`note: <N> tests in the HEAD version of <file> fail without the mutant ...` に続けて出す。',
  '    既存テストの通過結果（tmp/check_mutant/）は保存も再利用もしない。変異体を当てた既存テストと <file> のテストは実行しないので、kill の確認の代わりにはならない。',
  '    --precheck-only なしで渡すと、エラーと使い方を出して 1 で終える。',
  '    <file> が web/ の Playwright・vitest のテストなら、最初の検査の後、テストもビルドも実行せずに理由を出して 1 で終える（web/ の既存テストは全件とビルドになるため）。',
];

// --help-full のうち、HEAD の版のテストと --base の説明
const HEAD_TEST_USAGE = [
  '<file> が HEAD にあり、作業ツリーで変わっていれば（既存のテストファイルにテストを足したとき）、HEAD の版の <file> のテストも既存テストとして実行する。',
  '  HEAD の版は <file> と同じディレクトリの一時ファイル（<名前>.check-mutant-head-<pid><拡張子>）に書き出して実行し、変異体を確かめ終えたら消す。',
  '    web/ の外のテストでは、一時ファイルは作業ツリーの写しの中に置き、作業ツリーには置かない。',
  '  そのうち変異体なしでも落ちるテスト（作業ツリーで書き換えた・消したテスト）は、一覧を出したうえで変異体の判定に使わない。',
  '  HEAD の版のテストが変異体で落ちたら、同じ変異体を当てた <file>（作業ツリーの版）にある同じ名前のテストの結果も見て判定する。',
  '    同じ名前のテストがどれも通れば、既存テストが捕まえた理由にせず、そのテスト名を note: で出す',
  '      （共通の準備を作業ツリーで変えたために、古い準備のまま動く HEAD の版でだけ落ちるテスト）。',
  '    同じ名前のテストが 1 件でも落ちれば、既存テストが捕まえたとする。',
  '    同じ名前のテストが実行されていなければ（改名・削除・skip・todo）、いまも守られているかを判定できないので、',
  '      既存テストが捕まえたとし、落ちたテストの行に同じ名前のテストが実行されていないことを添える。',
  '    HEAD の版がテストに属さない形で落ちたとき（読み込みの失敗、describe、フックなど）と、ほかの既存テストが落ちたときは、既存テストが捕まえたとする。',
  '    名前は、落ちたテストとして表示する名前（node --test はテスト名だけ、vitest と Playwright は describe の名前を含む）。',
  '    web/ の vitest のテストでは、HEAD の版のテストのほかに落ちた既存テストがあれば、それだけを理由に出して止める（HEAD の版のテストは照合しない）。',
  '    vitest は、テストの落ちた実行ではテストに属さない未処理の例外を伝えないので、テストの落ちた HEAD の版の未処理の例外はこの判定で見ない。',
  '',
  '--base <commit> を渡すと、この使い方の「HEAD の版の <file>」を、どこでも <commit> の版の <file> に読み替える（表示の `the HEAD version of` は `the <commit> version of` になる）。',
  '  HEAD にコミット済みのテストは HEAD の版では既存テストになるので、そのテストが kill する変異体を確かめ直すときに、テストを足す前のコミットを渡す。',
  '    ブランチでコミットしたテストのある <file> を変えたのに渡し忘れた実行は、最初の検査が止める（条件は上記）。',
  '  <commit> に <file> がなければ、<file> のテストをすべて新しいテストとして扱う。',
  '  <file> が作業ツリーで HEAD から変わっていなくても、<commit> の版と違えば、<commit> の版のテストを既存テストとして実行する。',
  '  <file> 以外のテストファイルは、--base を渡しても作業ツリーの版を既存テストとして実行する。',
  '  <commit> をコミットとして解決できなければ、変異体を 1 つも当てずに理由を出して 1 で終える（--precheck-only でも同じ）。',
];

// --help と --help-full の、変異体の渡し方の説明の始まり
const MUTANTS_HEAD_USAGE = [
  '変異体は --patch と --mutants のどちらか、または両方で渡す（確かめる順は --patch の指定順、続けて <mutants.json> の配列順）。',
  '  --mutants の変異体は、実行のたびに、対象のいまの内容から scripts/make_mutant.mjs と同じ規則でパッチを作って確かめる。',
];

// --help と --help-full の、--mutants の変異体の定義の書式の説明
const MUTANT_FIELDS_USAGE = [
  '    file はリポジトリのルートからの対象のパス、old と new は make_mutant.mjs の --old と --new（規則は make_mutant.mjs の --help）。ただし new だけは空文字列 "" にでき、old を消す変異体になる。',
];

// --help-full のうち、--mutants の変異体の説明（MUTANTS_HEAD_USAGE に続ける。定義の書式は MUTANT_FIELDS_USAGE）
const MUTANTS_USAGE = [
  '    対象を直した後も、置換前の文字列がちょうど 1 回現れるあいだは <mutants.json> を変えずに確かめ直せる。',
  ...MUTANT_FIELDS_USAGE,
  '    パッチは作業ツリーの外の一時ディレクトリに作り、終了時に消す。',
  '    結果の表示では #<配列の番号（1 始まり）>/<配列の要素数> <file> の名前で指す（--patch の変異体は、渡した <mutant.diff> で指す）。',
  '      <mutants.json> のパスは、変異体が 2 つ以上のときに、最初の `mutants: <mutants.json>` の 1 行にだけ出す。',
  '    <mutants.json> が JSON として読めない、または 1 つ以上の要素のある配列でなければ、変異体を 1 つも当てずに 1 で終える。',
];

// 落ちたテストの行に添える actual と expected の、それぞれの長さの上限。1 件を 1 行で読める長さに収める
const SHOWN_VALUE_LENGTH = 80;
// actual と expected を食い違う位置の近くから切り出すときに、食い違う位置の前に残す文字数
const SHOWN_VALUE_CONTEXT = 20;

// --help と --help-full の、落ちたテストの行の形の説明
const FAILED_TEST_LINE_USAGE = [
  '落ちたテストは、1 件を `  - <テスト名> (<行>:<列>): <文言の 1 行目> actual: <値>, expected: <値>` の 1 行で出す。',
  '  (<行>:<列>) は落ちたアサーションの位置。失敗のスタックのうち、そのテストのあるテストファイル（HEAD の版のテストなら、その一時ファイル）を指す最初のフレームの行と列。',
  '    そのフレームがなければ添えない（テストに属さない失敗、スタックのない例外など）。',
];

// --help-full のうち、落ちたテストの行の説明（行の形に、値の説明を続ける）
const FAILED_TEST_USAGE = [
  ...FAILED_TEST_LINE_USAGE,
  '  actual: と expected: は、node --test のテストの失敗に actual と expected があるときに添える（どちらも undefined なら添えない）。',
  `    値は node:util の inspect で 1 行に収め、${SHOWN_VALUE_LENGTH} 文字を超える分は … で切る。`,
  `    2 つの値が先頭から ${SHOWN_VALUE_LENGTH} 文字以上同じなら、どちらも最初に食い違う位置の ${SHOWN_VALUE_CONTEXT} 文字前から切り出し、先頭に … を添える。`,
  '    vitest のテストには添えない（JSON のレポートに、値は文言の中にしか載らないため）。',
  '  Playwright のテストには、代わりに文言の 2 行目以降にある `Expected…: <値>`・`Received…: <値>` の行と `Error: <原因>` の行（要素が見つからないなど）を、文言での順に `, ` で区切って添える。',
  '    <値> と <原因> は、それぞれ同じ長さで切る。どの行もなければ添えない（文言が 1 行だけの失敗、差分で値を示す失敗など）。',
];

// テストの結果が 1 件も届かないまま待つ秒数の上限。超えたら、止まったと判定して終える（規則は STALLED_USAGE）。
// 実行の全体の時間で切ると、--test のファイルが重くて 10 分を超える正常な実行を止めてしまうので、結果の届く間隔で判定する。
// CHECK_MUTANT_STALL_SECONDS があれば、代わりにその値にする（check_mutant_test_helpers.mjs の setStallSeconds が、上限を待たずに確かめるのに使う）
const STALL_SECONDS = Number(process.env.CHECK_MUTANT_STALL_SECONDS) || 300;

// --help と --help-full の、結果を返さず止まったテストの説明
const STALLED_USAGE = [
  `node --test のテストの実行で、テストの結果（通った・落ちた）が ${STALL_SECONDS} 秒のあいだ 1 件も届かなければ、止まったと判定して 1 で終える。`,
  '  終了しないテスト、無限ループになる変異体、終了しない子プロセスを待つテストなど。結果がこの間隔のうちに届き続ける実行は、全体でどれだけかかっても止めない。',
  '  実行中のテストのプロセスを子孫ごと終了させ、変異体を戻し、作業ツリーの写しを消して、',
  `    \`Error: no test result from <実行中のテストファイル> for ${STALL_SECONDS} s\` を出す（実行中のファイルが複数あれば \`, \` で区切ってすべて挙げる）。`,
  '    変異体を当てた実行なら、末尾に ` with the mutant <変異体の名前> applied` を添える。',
  '  変異体を当てた実行で止まっても、kill とは判定しない（止まった理由が、懸念を指すアサーションかどうか分からないため）。残りの変異体も最後の確認も行わない。',
  '  web/ の Playwright・vitest のテスト（テストランナーが時間の上限を持つ）と、最初の検査には、この判定はない。',
];

// --help-full のうち、変異体が 2 つ以上のときの表示の説明
const MANY_MUTANTS_USAGE = [
  '変異体が 2 つ以上のときは、出力が長くなって切り詰められないよう、kill された変異体の結果を次の行だけにまとめる。',
  '  `ok: <変異体の名前> killed (<N> s)` の 1 行と、落ちた新しいテストの行（形は上記）。',
  '  HEAD の版のテストについての note: の行と、実行しなかったテストファイルの一覧（その実行で初めて出す一覧だけ）は、あれば出す。',
  '  失敗した変異体は、`Mutant <変異体の名前>:` の行に続けて、変異体が 1 つのときと同じ ok: と note: の行を出し、理由を `Error: <変異体の名前>: ` に続けて出す。',
];

// 残りの見込みの行に続けて出す、実行のあいだ作業ツリーを書き換えないことの案内
const NO_EDIT_NOTE =
  'note: do not edit the working tree until this run ends; the final check compares it with the tree at the start';

// 作業ツリーの写しの中で確かめた実行でだけ、editedNote の案内に入れる部分
const JUDGED_AT_START =
  'the mutants were judged against the tree at the start, so ';

/**
 * 作業ツリーが実行前と違って最後の確認が失敗したときに、理由に続けて出す案内。
 * inCopies は、作業ツリーの写しの中で確かめた実行なら真（作業ツリーの中で確かめた実行では、書き換えが判定に入りうる）
 */
function editedNote(inCopies) {
  return `note: the working tree was edited during the run (the list above also shows changes that were there before it); ${inCopies ? JUDGED_AT_START : ''}run again without editing the working tree while this script runs`;
}

// --help-full のうち、作業ツリーの写しの説明
const WORK_COPY_USAGE = [
  '<file> が web/ の外にあれば、変異体の適用・HEAD の版の <file> の書き出し・テストの実行を、作業ツリーの写しの中で行う。',
  '  実行のあいだ作業ツリーには変異体も一時ファイルも現れないので、作業ツリーを読むだけの手順（mise run verify など）を並行して実行できる。',
  '  写しは、作業ツリーの外の一時ディレクトリに git worktree add で作り、終了時（例外やシグナルで終えるときも）に git worktree list の項目とともに消す。',
  '  写しの内容は、最初の検査（上記）に通った時点の作業ツリーの、追跡しているファイルと無視対象でない未追跡のファイル（未コミットの変更を含む）。',
  '    無視対象のファイルは写さない（<file> だけは無視対象でも写す）。ステージの状態は写さず、写しのインデックスは HEAD の内容にする。',
  '    web/node_modules は、もとの作業ツリーのものへのシンボリックリンクにする（写しの git status には未追跡として出る）。',
  '  --patch と --mutants の変異体は、もとの作業ツリーのいまの内容から作り、写しに当てる。',
  '  最後の確認で実行前と比べるのは、写しではなく、もとの作業ツリー。実行のあいだにもとの作業ツリーを書き換えると、この確認に通らない。',
  '    通らないときは、理由 `the working tree differs from before the check` と git status --short の出力（実行の前からある変更も並ぶ）に続けて、次の行を出す。',
  `      \`${editedNote(true)}\``,
  `      写しを作らない実行（下記）では、書き換えが変異体の判定に入りうるので、この行から \`${JUDGED_AT_START}\` を除いて出す。`,
  '  <file> がリポジトリの外にあるときと、web/ にあるときは、写しを作らず作業ツリーの中で行う。',
  '  変異体が 2 つ以上あれば、写しを --jobs の数（変異体の数まで）だけ作り、写しごとに変異体を 1 つずつ当てて、並行に確かめる。',
  '    変異体ごとの結果は、確かめ終えた順ではなく上の順に、変異体ごとにまとめて出す（先の変異体を確かめ終えるまで、後の変異体の結果は出さない）。',
  '    HEAD の版の <file> を変異体なしで実行するのは最初の 1 回だけで、その結果をどの写しの変異体の判定にも使う。',
  '    最後の確認は、並行にせず 1 回だけ行う。',
  '    残りの見込みでは、並行に確かめる変異体の実行は、同時に進む分を 1 回と数える',
  '      （変異体を上の順に、回数の最も少ない写しへ割り当てたときの、最も多い写しの回数）。',
  '    写しを作らないとき（上記）は、--jobs を渡しても順に確かめる。',
];

// --help-full のうち、既存テストの通過結果の再利用の説明
const REUSE_USAGE = [
  '変異体を当てて既存テストを実行し、すべて通ったら、その結果を保存する。次からの実行で条件が同じ変異体では、既存テストを実行しない（再利用）。',
  '  <file> だけを直して確かめ直すときに、結果の変わらない既存テストの実行を省く。',
  '  条件は、次のすべてが保存したときと同じこと。1 つでも違えば、既存テストを実行する。',
  '    変異体のパッチの内容。',
  '    <file> を除く作業ツリーの内容（未コミットの変更と、無視対象でない未追跡のファイルを含む。無視対象のファイルは比べない）。',
  '    <file> のパス、HEAD の版の <file> の内容、作業ツリーの <file> が HEAD の版と違うかどうか。',
  '    web/ の外のテストでは、変異体に関係する既存のテストファイル（下記。<file> の import の変更で変わりうる）。',
  '  ほかのファイルが <file> を相対パスの import で読み込んでいれば、<file> の変更で既存テストの結果が変わりうるので、保存も再利用もしない。',
  '  保存するのは、既存テストを実行してすべて通った結果だけ。',
  '    既存テストが落ちたとき、テストの外で失敗したとき、HEAD の版でだけ落ちるテストを既存テストが捕まえた理由にしなかったとき（下記）は保存しない。',
  '    実行の終わりに、<file> を除く作業ツリーの内容が実行の始めと違えば、その実行の結果は保存しない。変異体のパッチの内容が違えば、その変異体の結果は保存しない。',
  '      保存する結果があるのに見送ったときは、理由を出す。',
  '      作業ツリーなら `note: the results of the existing tests were not saved for reuse because the working tree (other than <file>) changed during the run` を 1 回、',
  '      パッチなら `note: the result of the existing tests for <変異体の名前> was not saved for reuse because its patch changed during the run` を変異体ごとに。',
  '    置き場所は、作業ツリーの tmp/check_mutant/（その中の .gitignore で git の管理から外す）。作業ツリーの写しの中で確かめるときも、もとの作業ツリーに置く。',
  '    このディレクトリを消せば、次の実行はどの変異体でも既存テストを実行する。',
  '  再利用する変異体では、変異体を当てて <file> のテストだけを実行し、落ちることを確かめる。',
  '    web/ の Playwright のテストは、scripts の test:e2e に <file> の絞り込みを渡して実行する。',
  '    web/ のそれ以外のテストは、`pnpm --dir web exec vitest run <file>` で実行する（scripts の test は、絞り込みを足しても全テストを実行するため）。',
  '    HEAD の版の <file> のテストは実行しない。すべての変異体で再利用するなら、変異体なしでの実行（下記）も行わない。',
  '    `ok: <N> existing tests ... pass with the mutant applied` の行の代わりに、`note: reused: <N> existing tests ...` の行を出す（変異体が 2 つ以上のときは、killed の行の前に出す）。',
  '    残りの見込みは、省いた実行を除いて数える。',
  '  保存した後で不安定な既存テストが変異体を捕まえることがあっても、再利用するあいだは保存した通過を正とし、止めない。',
  '  最後の確認は再利用せず、毎回実行する。',
];

// --help-full のうち、変異体なしでも落ちる既存テストの説明
const BROKEN_EXISTING_USAGE = [
  '  変異体を当てた既存テスト（HEAD の版の <file> のテストは下記の規則で扱う）が落ちたら、変異体を戻し、既存テストを変異体なしで実行して判定を分ける。',
  '    落ちた既存テストに、変異体なしでは通るものが 1 件でもあれば、それを `existing tests already catch the mutant; make another one` の理由に出す。',
  '      落ちた既存テストのうち変異体なしでも落ちるものは、理由に出さず、`note: <N> of the failed existing tests fail or cannot run without the mutant too ...` に続けて出す。',
  '      変異体なしではテストの外で落ちた実行（読み込めないファイル、フックなど）があれば、変異体なしで実行されて通ったと確かめられないテストも、変異体なしでも落ちるものとして扱う。',
  '      定義の位置も名前も同じテスト（ループで登録したテストなど）は件数で照合し、どれが変異体なしでも落ちるのかを決められなければ、その旨を落ちたテストの行に添えて理由に出す。',
  '      理由に出したテストのテストファイルが、どれも作業ツリーで変わっていれば（基点のコミット（--base があればそのコミット、なければ HEAD）にないか、作業ツリーの内容が基点の版と違う）、',
  '        落ちたテストの行の後に `note: all catching tests are in test files changed in the working tree: <ファイル（リポジトリのルートからのパス。`, ` 区切り）>; ...` の 1 行を足す。',
  '        今回の変更で足したテストが捕まえたのかもしれないので、別の変異体を作る前に、そのファイルも --test に渡して確かめる。判定と終了コードは変えない。',
  '        テストに属さない失敗（読み込めないファイル、describe、フック）は、落ちたテストファイルで判定する。',
  '        基点の版から変わっていないテストファイルのテスト、HEAD の版の <file> のテスト（読み込めない HEAD の版の <file> を含む）、テストファイルを特定できない失敗が 1 件でも理由にあれば、足さない。',
  '    落ちた既存テストがすべて変異体なしでも落ちるなら、既存テストが捕まえたとはせず、残りの変異体を当てずに、',
  '      `Error: <N> existing tests fail without the mutant; fix them before checking mutants` に続けて変異体なしで落ちたテストの行を出して 1 で終える（最後の確認は、作業ツリーの比較だけを行う）。',
  '      並行に確かめている途中のほかの変異体は、確かめ終えて結果を出す。',
  '    変異体なしでの実行は、最初に既存テストが落ちた変異体で 1 回だけ行い、その結果を残りの変異体の判定にも使う。',
  '      web/ のテストでは既存テストのすべてを、それ以外では変異体のどれかに関係するテストファイル（下記）を実行する。',
];

// --help-full のうち、構文エラーになる変異体の説明
const SYNTAX_USAGE = [
  '  変異体を当てた対象が構文エラーになれば、その変異体のテストは実行せず、`the mutant is a syntax error; fix the definition` に続けて node --check の出力（ファイルの行と文言）を理由に出す。',
  '    確かめるのは、パッチが変えるファイルのうち、web/ の外の .mjs・.js・.cjs で、変異体なしでは node --check に通るもの（web/ の対象の構文エラーは、これまでどおりビルドかテストの失敗として出る）。',
];

// --help-full のうち、--only の説明
const ONLY_USAGE = [
  '--only <pattern> を渡すと、kill の確認の代わりに、変異体を上の順に 1 つずつ当て、<file> のテストのうち名前が <pattern> に合うものだけを実行して戻す。',
  '  足したテストを書き直している途中に、そのテストが変異体で落ちるかどうかだけを、<file> のほかのテストを待たずに確かめるのに使う。',
  '  <pattern> は node --test の --test-name-pattern と同じ正規表現（/<正規表現>/<フラグ> の形でも書ける）。describe の名前に合えば、その中のテストをすべて実行する。',
  '    正規表現として読めなければ、エラーと使い方を出して 1 で終える。',
  '  省くもの: 既存テスト（HEAD の版の <file> のテストを含む）の実行と判定、既存テストの通過結果の保存と再利用、最後の確認（変異体なしのテストと作業ツリーの比較）、残りの見込みの表示。',
  '    --base と --skip-final-check は、渡してもテストの実行と判定を変えない（コミットとして解決できない --base は、--only を渡さないときと同じく理由を出して 1 で終える）。',
  '  省かないもの: 最初の検査、構文エラーになる変異体の検査、作業ツリーの写しの中での実行（--jobs の並行を含む）、例外やシグナルで終えるときに変異体を戻すこと。',
  '  変異体ごとに、落ちたテストがあれば `ok: <落ちた数> of <合った数> tests matching --only fail with the mutant applied (<N> s)` の行と落ちたテストの行（形は下記）を出す。',
  '    変異体が 2 つ以上のときは、ok: の後に `<変異体の名前>: ` を挟む。',
  '    落ちたテストがなければ、`Error: ` に続けて（変異体が 2 つ以上のときは `<変異体の名前>: ` を挟んで）理由を出す。',
  '  すべての変異体で 1 つ以上のテストが落ちれば 0 で、落ちない変異体があれば 1 で終える。',
  '    名前が <pattern> に合うテストが 1 つもなければ、残りの変異体は確かめずに、理由を出して 1 で終える。',
  '  kill の確認の代わりにはならない（既存テストが捕まえる変異体かどうかも、変異体なしでテストが通るかどうかも確かめない）。',
  '    0 で終えるときも `Mutant killed` とは出さず、--only なしで実行し直すよう最後の行で伝える。',
  '  <file> が web/ の Playwright・vitest のテストなら、最初の検査の後、変異体を 1 つも当てずに理由を出して 1 で終える（--precheck-only でも同じ）。',
];

// --help-full のうち、--only・結果の表示・既存テストの通過結果の再利用・止まったテストの説明（それぞれの後に空行を置く）
const RESULT_USAGE = [
  ONLY_USAGE,
  FAILED_TEST_USAGE,
  MANY_MUTANTS_USAGE,
  REUSE_USAGE,
  STALLED_USAGE,
].flatMap((lines) => [...lines, '']);

const SECONDS_USAGE = [
  'テストを実行した回の ok: の行には、その実行にかかった秒数を (<N> s) で添える（最後の確認は 2 回の合計。テストを実行しなかった回の行には添えない）。',
  '  変異体が 2 つ以上のときの killed の行には、その変異体を当てたテストの実行の合計を添える。',
  'テストを 1 回以上実行して終えるときは、起動からの秒数（事前の検査や作業ツリーの写しの時間も含む）を `note: total <N> s` の 1 行で標準出力に出す。',
  '  0 で終えるときは最後の行（結論）の直前に、1 で終えるときは標準出力の最後に出す。',
  '  テストを 1 回も実行せずに終えるとき（--with-existing-tests のない --precheck-only、--help、事前の検査や引数の誤り）は出さない。',
  '  環境変数 CHECK_MUTANT_TEST_SECONDS があるときは、計った値の代わりに、その値 × テストを実行した回数を出す（ok: の行の秒数もその値にする。テスト用）。',
];

const USAGE_LINE =
  'Usage: node scripts/check_mutant.mjs [--patch <mutant.diff>]... [--mutants <mutants.json>] --test <file> [--base <commit>] [--jobs <N>] [--skip-final-check] [--only <pattern>] [--precheck-only [--with-existing-tests]]';

const optionsUsage = () => ['Options:', ...formatOptions(OPTIONS)];

// --help-full のうち、残りの見込みの説明
const REMAINING_USAGE = [
  'テストを最初に実行した回が終わった時点で、残りの見込みが 120 秒以上なら `note: about <N> min remaining; run in the background` を 1 行出す。',
  '  この行が出たら、前景で待たずにバックグラウンドで実行する。',
  `  最後の確認を行う実行では、その直後に \`${NO_EDIT_NOTE}\` を 1 行出す。`,
  '    実行が終わるまで、作業ツリーを書き換えずに待つ（最後の確認を行わない --skip-final-check と --only の実行では出さない）。',
  '  見込みは、残りのテストの実行の回数（どの変異体も既存テストを通るものとして数える）に、最初の回にかかった秒数を掛けた値。',
  '    1 回の秒数はマシンの負荷で数倍変わるので、以前の実行の秒数ではなく、その実行の最初の回の秒数を使う。',
  '    web/ のビルドの時間は数えない。',
];

/** --help の使い方（要点）。エラーのときにも出す。文面は --help-full と同じ定数から組み立てる */
function shortUsage() {
  return [
    USAGE_LINE,
    '',
    ...MUTANTS_HEAD_USAGE,
    ...MUTANT_FIELDS_USAGE,
    '',
    ...FAILED_TEST_LINE_USAGE,
    '',
    ...STALLED_USAGE,
    '',
    ...optionsUsage(),
    '',
    '詳しい規則は `node scripts/check_mutant.mjs --help-full`（長いので、必要な節だけを grep などで絞って読む）。',
  ].join('\n');
}

/** --help-full の使い方（規則の全文） */
function fullUsage() {
  return [
    USAGE_LINE,
    '',
    ...MUTANTS_HEAD_USAGE,
    ...MUTANTS_USAGE,
    '',
    ...FIRST_CHECK_USAGE,
    '',
    '変異体を上の順に 1 つずつ当て、<file> を除く既存テストがすべて通り、<file> のテストが落ちることを確かめて戻す。',
    '当てて実行して分かる失敗（既存テストが捕まえる、kill されない、ビルドが失敗するなど）があっても残りの変異体は確かめ、変異体ごとに結果を出す。',
    ...SYNTAX_USAGE,
    ...BROKEN_EXISTING_USAGE,
    'すべての変異体が kill されたら、変異体なしのテストが 2 回続けて通り、作業ツリーが実行前と同じであることを最後に 1 回確かめる（最後の確認）。',
    '  失敗した変異体が 1 つでもあれば、変異体やテストを直して実行し直すことになるので、変異体なしのテストは実行せず、作業ツリーが実行前と同じであることだけを確かめる。',
    '    変異体なしでも落ちるテストのうち、変異体を当てた既存テストの失敗として現れないもの（<file> のテストなど）は、すべての変異体が kill された回の最後の確認で伝える。',
    'すべて満たせば 0 で、どれかを満たさなければ理由を出して 1 で終える。変異体はどの場合も戻す。',
    '',
    ...RESULT_USAGE,
    ...WORK_COPY_USAGE,
    '',
    ...SECONDS_USAGE,
    ...REMAINING_USAGE,
    '',
    ...HEAD_TEST_USAGE,
    '',
    'ほかの既存テストは <file> の場所で決まる。',
    '  web/ の Playwright のテスト: web/package.json の scripts の test:e2e が実行するテスト。',
    '    ビルドの壊れる変異体をテストの失敗と分けて伝えるよう、変異体を当てるたびに scripts の build を実行し、Playwright の起動時のビルドは PLAYWRIGHT_SKIP_BUILD=1 を渡して省く。',
    '    最後に変異体を戻した後にも、変異体から作った成果物を残さないよう build を実行する。',
    '  web/ のそれ以外のテスト: scripts の test が実行するテスト。',
    '    web/ の最後の確認は、どちらも全テストで行う。',
    '  それ以外: mise.toml の lint:* のタスクが node --test に渡すパターンのテストのうち、変異体に関係するテストファイル。',
    '    関係するファイル: 変異体のパッチが変えるファイルと、それを相対パスの import で直接・間接に読み込むファイル',
    '      （上のパターンのテストファイルと scripts/・.claude/skills/ の .mjs、そこから import でたどれるファイルを調べる）。',
    '    関係するテストファイル: 関係するファイルそのものか、関係するファイルのどれかのファイル名（basename）を本文に含むテストファイル。',
    '      import するファイルの名前は本文にあるので、関係するファイルを import するテストファイルもこれに入る。',
    '    HEAD の版の <file> のテストは常に実行する。実行しなかったテストファイルは変異体ごとに出す。',
    '      同じ実行ですでに出した一覧と同じなら、全件の代わりに `note: skipped the same <N> unrelated test files as <先に出した変異体の名前>` の 1 行を出す',
    '      （変異体が 1 つのときは as above）。変異体が 2 つ以上のときは、kill された変異体ではこの 1 行も出さない。',
    '    ファイル名を本文に書かずに対象を起動するテストだけが捕まえる変異体は、既存テストが捕まえたと判定しない。',
    '    最後の確認は、<file> と、変異体のどれかに関係するテストファイルで行い、実行しなかったテストファイルを出す（すでに出した一覧と同じなら、上と同じ 1 行）。',
    '    どの変異体にも関係しないテストファイルが変異体なしで落ちることは、全テストを実行する mise run lint で確かめる。',
    '',
    ...optionsUsage(),
  ].join('\n');
}

/** 使い方。--help-full を渡されたときだけ全文にする */
const usage = (opts) => (opts?.helpFull ? fullUsage() : shortUsage());

/**
 * --only の値を、node --test の --test-name-pattern と同じ規則で正規表現にする（/<正規表現>/<フラグ> の形ならその中身とフラグ）。
 * 変異体を当てる前に誤りを伝えるよう、正規表現として読めなければ例外を投げる
 */
function toNamePattern(value) {
  const [, source = value, flags = ''] = /^\/(.*)\/([a-z]*)$/.exec(value) ?? [];
  try {
    return new RegExp(source, flags);
  } catch (err) {
    throw new Error(
      `'--only' must be a regular expression, got '${value}': ${err.message}`,
    );
  }
}

/** 引数を解釈する。不明な引数、値の空の引数、--patch と --mutants の両方の欠け、--test の欠け、--jobs の範囲外、正規表現でない --only、--precheck-only のない --with-existing-tests では例外を投げる */
function parseCommandLine(argv) {
  const { values } = parseStrictArgs(argv, OPTIONS);
  if (values.help || values['help-full']) {
    return { help: true, helpFull: values['help-full'] ?? false };
  }
  const patchArgs = values.patch ?? [];
  const mutantsArg = values.mutants;
  if (patchArgs.length === 0 && !mutantsArg) {
    throw new Error("One of '--patch' and '--mutants' is required");
  }
  // 変異体の確認に足されたものとして読み飛ばすと、既存テストを確かめたつもりの実行になる
  if (values['with-existing-tests'] && !values['precheck-only']) {
    throw new Error(
      "Option '--with-existing-tests' can be given only with '--precheck-only'",
    );
  }
  return {
    patchArgs,
    mutantsArg,
    testArg: requireOption(values, 'test'),
    baseArg: values.base,
    jobs: toInteger('jobs', values.jobs ?? String(DEFAULT_JOBS), { min: 1 }),
    skipFinalCheck: values['skip-final-check'] ?? false,
    onlyArg: values.only,
    onlyPattern: values.only === undefined ? null : toNamePattern(values.only),
    precheckOnly: values['precheck-only'] ?? false,
    withExistingTests: values['with-existing-tests'] ?? false,
  };
}

const {
  patchArgs,
  mutantsArg,
  testArg,
  baseArg,
  jobs,
  skipFinalCheck,
  onlyArg,
  onlyPattern,
  precheckOnly,
  withExistingTests,
} = parseOrExit(parseCommandLine, usage);

// exit を呼んだ後は、その返した Promise。呼ぶまでは null
let exiting = null;

// 始めたテストの実行の回数と、実行全体の秒数の行（noteTotal）を出したかどうか
let runsStarted = 0;
let totalNoted = false;

/** テストの実行を 1 回始めたことを数え、始めた時刻（performance.now() の値）を返す */
function startRun() {
  runsStarted += 1;
  return performance.now();
}

/**
 * テストを 1 回以上実行していれば、実行全体の秒数を 1 行出す（規則は SECONDS_USAGE）。1 回の実行で 1 行だけ出す。
 * performance.now() は起動からのミリ秒
 */
function noteTotal() {
  if (runsStarted === 0 || totalNoted) return;
  totalNoted = true;
  const fixed = process.env.CHECK_MUTANT_TEST_SECONDS;
  const seconds = fixed
    ? Number(fixed) * runsStarted
    : performance.now() / 1000;
  console.log(`note: total ${Math.round(seconds)} s`);
}

/**
 * 標準出力と標準エラーへの書き込みを終えてから code で終える。実行全体の秒数の行をまだ出していなければ、先に出す（noteTotal）。
 * 出力先がパイプだと書き込みは非同期で、書き終える前に process.exit を呼ぶと、長い出力の末尾（結論の行）が切れる。
 * 返す Promise は解決しないので、await した呼び出し元は先へ進まない。2 回目からの呼び出しは、最初の code のまま待つ。
 * 読み手が読むのをやめたパイプへの書き込みは終わらないので、待っている間に届いたシグナルでは、ハンドラーが待たずに終える
 */
function exit(code) {
  if (exiting === null) noteTotal();
  exiting ??= new Promise(() =>
    process.stdout.write('', () =>
      process.stderr.write('', () => process.exit(code)),
    ),
  );
  return exiting;
}

/**
 * spawnSync の間に届いていたシグナルのハンドラーが動けるよう、イベントループに制御を返す。
 * ハンドラーが変異体を戻して exit を呼んだら、書き込みを待って終えるまでの間に、呼び出し元を先へ進めない
 */
async function nextEventLoopTurn() {
  await immediate();
  await exiting;
}

// 存在しないファイルは引数の書き方の誤りではなく、使い方を読んでも直せない。
// 出力の末尾だけを読んでも理由が見えるよう、使い方の全文は出さない
const missingFile = [...patchArgs, mutantsArg ?? [], testArg]
  .flat()
  .find((file) => !existsSync(file));
if (missingFile) {
  console.error(
    `Error: File not found: ${missingFile}\n詳しくは node scripts/check_mutant.mjs --help`,
  );
  await exit(1);
}

function git(args, { cwd = root, env } = {}) {
  return spawnSync('git', args, { cwd, env, encoding: 'utf8' });
}

/** コマンドを実行して標準出力を返す。失敗したら、欠けた出力で判定を進めないよう例外を投げる */
function mustRun(command, args, options) {
  const res = spawnSync(command, args, { ...options, encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed\n${res.error?.message ?? res.stderr.trimEnd()}`,
    );
  }
  return res.stdout.trimEnd();
}

function mustGit(args, options) {
  return mustRun('git', args, { cwd: root, ...options });
}

// lintSteps が読んだ手順。まだ読んでいなければ null
let lintStepsRead = null;

/**
 * mise.toml の lint:* のタスクの手順のうち、コマンドで書かれたもの。lint と同じコマンドを使うため、写しを持たずに mise から読む。
 * このスクリプトと同じリポジトリの mise.toml を読むよう、スクリプトの場所で実行する
 */
function lintSteps() {
  lintStepsRead ??= JSON.parse(
    mustRun('mise', ['tasks', 'ls', '--no-global', '--hidden', '--json'], {
      cwd: import.meta.dirname,
    }),
  )
    .filter(({ name }) => name.startsWith('lint:'))
    .flatMap(({ run }) => run)
    .filter((step) => typeof step === 'string');
  return lintStepsRead;
}

/** mise.toml の lint:* のタスクが `node --test` に渡すテストのパターン。lint と同じテストを既存テストとして実行するのに使う */
function lintTestPatterns() {
  const commands = lintSteps().filter((step) =>
    step.startsWith('node --test '),
  );
  if (commands.length === 0) {
    throw new Error("mise.toml's lint:* tasks have no `node --test` step");
  }
  // パターンは、シェルではなく node が展開するよう単一引用符で囲まれている。
  // パターンの前の --test-reporter=<名前> は、表示の形式だけを決め、選ばれるテストを変えないので読み飛ばす。
  // それ以外の引数（ほかのオプションを含む）があれば、lint と同じテストを選べないので読まずに止める
  return commands.flatMap((command) => {
    const args = command.slice('node --test '.length);
    if (
      !/^[ \t]*(?:--test-reporter=[\w./@-]+[ \t]+)?'[^'-][^']*'(?:[ \t]+'[^'-][^']*')*[ \t]*$/.test(
        args,
      )
    ) {
      throw new Error(
        `cannot read the test patterns from mise.toml's lint:* step \`${command}\`; write single-quoted patterns, optionally preceded by one \`--test-reporter=<name>\`, and no other options`,
      );
    }
    return [...args.matchAll(/'([^']+)'/g)].map(([, pattern]) => pattern);
  });
}

const root = await mustGitOrExit(['rev-parse', '--show-toplevel']);
// 既存テストから取り除くときに git やテストランナーが返すパスと一致するよう、シンボリックリンクを解決しておく
const newTest = realpathSync(testArg);
const realRoot = realpathSync(root);
const webDir = path.join(realRoot, 'web');
// 既存テストとして実行する --test のファイルの版を読むコミット（--base がなければ HEAD）と、その表示
const baseCommit = await resolveBaseOrExit();
const baseName = baseArg ?? 'HEAD';

/** --base の値をコミットに解決する。解決できなければ、変異体を当てる前に理由を出して 1 で終える */
async function resolveBaseOrExit() {
  if (baseArg === undefined) return 'HEAD';
  // ^{commit}: コミットでないもの（tree、blob）を通さない
  const res = git([
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${baseArg}^{commit}`,
  ]);
  if (res.status === 0) return res.stdout.trim();
  console.error(
    `Error: --base: '${baseArg}' is not a commit; no mutant was applied and no test was run`,
  );
  return exit(1);
}

async function mustGitOrExit(args) {
  try {
    return mustRun('git', args, { cwd: process.cwd() });
  } catch (err) {
    console.error(`Error: ${err.message}`);
    return exit(1);
  }
}

// 変異体を当ててテストを実行する場所。dir はそのディレクトリ、applied は当たっている変異体のパッチ（なければ null）
const workingTree = { dir: realRoot, applied: null };

// 作業ツリーの写し（規則は --help-full）。上に加えて、parent は写しを置く一時ディレクトリ、env は写しの中の git に渡す環境変数。
// 空なら、作業ツリーの中で行う
const workCopies = [];

/** 変異体を当ててテストを実行する場所のすべて。写しがあれば写し、なければ作業ツリー */
function places() {
  return workCopies.length > 0 ? workCopies : [workingTree];
}

/** 作業ツリーの file（絶対パス）の、place でのパス */
function inPlace(place, file) {
  return path.join(place.dir, path.relative(realRoot, file));
}

/** file が place の中のパスなら place からの相対パスを、そうでなければ file をそのまま返す */
function fromPlace(place, file) {
  return file?.startsWith(`${place.dir}${path.sep}`)
    ? path.relative(place.dir, file)
    : file;
}

/** place で git を実行する */
function gitIn(place, args) {
  return git(args, { cwd: place.dir, env: place.env });
}

/** 作業ツリーの写しをすべて消す。git worktree list の項目も残さない */
function removeWorkCopies() {
  for (const { parent, dir } of workCopies.splice(0)) {
    git(['worktree', 'remove', '--force', dir]);
    // rmSync はシンボリックリンクをたどらないので、web/node_modules のリンク先は消えない
    rmSync(parent, { recursive: true, force: true });
  }
}
// 例外やシグナルで終えるときも残さない
process.on('exit', removeWorkCopies);

/**
 * 作業ツリーの写しを 1 つ作り、workCopies に足す。内容は、いまの作業ツリーの追跡しているファイルと
 * 無視対象でない未追跡のファイル。インデックスは HEAD の内容にする（ステージの状態は写さない）。
 * git の操作（HEAD を読むテストなど）が作業ツリーと同じに動くよう、同じリポジトリの worktree にする
 */
function createWorkCopy() {
  // テストランナーが返すパスと一致するよう、シンボリックリンクを解決しておく
  const parent = realpathSync(
    mkdtempSync(path.join(os.tmpdir(), 'check-mutant-tree-')),
  );
  const dir = path.join(parent, 'tree');
  // 呼び出し元がもとの作業ツリーのインデックスなどを環境変数で指していても（git のフックの中など）、写しを操作させる
  const local = mustGit(['rev-parse', '--local-env-vars']).split('\n');
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !local.includes(key)),
  );
  // 作っている途中で終えるときも消されるよう、先に入れる
  const copy = { parent, dir, env, applied: null };
  workCopies.push(copy);
  // --no-checkout: ファイルは作業ツリーから写す。post-checkout フックも動かさない
  mustGit(['worktree', 'add', '--quiet', '--detach', '--no-checkout', dir]);
  mustGit(['read-tree', 'HEAD'], { cwd: dir, env });
  const modules = path.join(webDir, 'node_modules');
  const files = mustGit([
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
  ])
    .split('\0')
    .filter(Boolean)
    .map((file) => path.join(realRoot, file))
    // リンクの web/node_modules は無視対象にならず、ここに出る。下でリンクにする
    .filter((file) => file !== modules);
  // --test のファイルは、無視対象でも写す。重複は、マージの途中のファイルと合わせて除く
  for (const file of new Set([...files, newTest])) {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    const copied = inPlace(copy, file);
    // 作業ツリーで消したファイルと、ディレクトリ（サブモジュール、入れ子のリポジトリ）は写さない
    if (stat?.isSymbolicLink()) {
      mkdirSync(path.dirname(copied), { recursive: true });
      symlinkSync(readlinkSync(file), copied);
    } else if (stat?.isFile()) {
      mkdirSync(path.dirname(copied), { recursive: true });
      // 実行権限も写る
      copyFileSync(file, copied);
    }
  }
  // scripts/ の CLI とテストが読む依存。無視対象なので写しにはなく、入れ直すと時間がかかるのでリンクにする
  if (existsSync(modules)) {
    mkdirSync(inPlace(copy, webDir), { recursive: true });
    symlinkSync(modules, inPlace(copy, modules));
  }
}

// --mutants の変異体のパッチを置く一時ディレクトリ（作業ツリーの外）。作っていなければ null
let mutantsDir = null;
// 変異体を戻せなかったら真。利用者が戻すのに使うパッチを消さない
let keepMutantsDir = false;
// 例外やシグナルで終えるときも残さない
process.on('exit', () => {
  if (mutantsDir && !keepMutantsDir) {
    rmSync(mutantsDir, { recursive: true, force: true });
  }
});

/**
 * --mutants の JSON を読み、要素ごとにパッチを mutantsDir に作って、patch の要素と同じ形で返す。
 * パッチを作れない要素は、file の代わりにその理由を error に入れる（exitIfInvalidMutants がまとめて出して終える）。
 * JSON として読めない、または 1 つ以上の要素のある配列でなければ、理由を出して 1 で終える
 */
async function mutantsFromJson() {
  let definitions;
  try {
    definitions = JSON.parse(readFileSync(mutantsArg, 'utf8'));
  } catch (err) {
    console.error(
      `Error: cannot read the mutants from ${mutantsArg}
${err.message}`,
    );
    await exit(1);
  }
  if (!Array.isArray(definitions) || definitions.length === 0) {
    console.error(
      `Error: ${mutantsArg} is not a JSON array of one or more { "file", "old", "new" }`,
    );
    await exit(1);
  }
  mutantsDir = mkdtempSync(path.join(os.tmpdir(), 'check-mutant-mutants-'));
  /** definitions の i 番目の要素の変異体 */
  const fromDefinition = (definition, i) => {
    const { file, old: oldText, new: newText } = definition ?? {};
    const isText = (value) => typeof value === 'string' && value !== '';
    // new は空文字列でもよい（old を消す変異体）
    if (!isText(file) || !isText(oldText) || typeof newText !== 'string') {
      return {
        arg: `#${i + 1}/${definitions.length}`,
        error:
          'the mutant is not an object with non-empty strings "file" and "old" and a string "new" ("new" may be "")',
      };
    }
    const arg = `#${i + 1}/${definitions.length} ${file}`;
    try {
      const { patch } = createMutantPatch({
        root: realRoot,
        file: path.resolve(realRoot, file),
        label: file,
        oldText,
        newText,
      });
      const patchFile = path.join(mutantsDir, `${i + 1}.diff`);
      writeFileSync(patchFile, patch);
      return { arg, file: patchFile };
    } catch (err) {
      return { arg, error: err.message };
    }
  };
  const made = [];
  for (const [i, definition] of definitions.entries()) {
    made.push(fromDefinition(definition, i));
    // パッチを作る spawnSync の間はシグナルのハンドラーが動かないので、要素ごとに、届いていたシグナルで終われるようにする
    await nextEventLoopTurn();
  }
  return made;
}

/**
 * 実行の前後で比べる状態: HEAD、ステージの状態、インデックスの内容、作業ツリーの内容（未追跡ファイルの中身を含む）。
 * 作業ツリーの内容は .claude/skills/finish/scripts/finish.sh の snapshot と同じく、インデックスの複写に全ファイルを足した tree で表す
 */
function snapshotTree() {
  return withWorkingTreeIndex((env) =>
    [
      mustGit(['rev-parse', 'HEAD']),
      mustGit(['status', '--short', '--untracked-files=all']),
      mustGit(['write-tree']),
      mustGit(['write-tree'], { env }),
    ].join('\n'),
  );
}

/**
 * インデックスの複写に作業ツリーの全ファイル（無視対象を除く）を足し、それを指す環境変数を use に渡して、その戻り値を返す。
 * 複写は終えるときに消す
 */
function withWorkingTreeIndex(use) {
  // 複写は git の管理領域に置き、作業ツリーの内容として数えられないようにする
  const index = (name) =>
    path.resolve(root, mustGit(['rev-parse', '--git-path', name]));
  const env = {
    ...process.env,
    GIT_INDEX_FILE: index(`check-mutant-index-${process.pid}`),
  };
  try {
    // 更新時刻を保つ（同じ時刻に書かれたファイルを git が読み直す判定に使う）
    cpSync(index('index'), env.GIT_INDEX_FILE, { preserveTimestamps: true });
    mustGit(['add', '--all'], { env });
    return use(env);
  } finally {
    rmSync(env.GIT_INDEX_FILE, { force: true });
  }
}

// 既存テストの通過結果の置き場所。写しの中で確かめるときも、もとの作業ツリーに置く
const passedDir = path.join(realRoot, 'tmp', 'check_mutant');
// 保存する内容の形か、再利用の条件を変えたら増やす（前の形で保存した結果を再利用しない）
const PASSED_FORMAT = 1;

/**
 * 既存テストの通過結果の保存と再利用（規則は --help-full）。
 * tree は実行の始めの、--test のファイルを除く作業ツリーの内容（null なら保存も再利用もしない）、head は readHeadVersion の値。
 * files は変異体のパッチから、その通過結果を置くファイル（実行の始めのパッチの内容で決めたもの）を引く。
 * reusable は変異体のパッチから、再利用する結果を引く（total は通った既存テストの件数、inFiles は inFiles の表示、
 * tests は suite.selection の値）。toSave は、この実行で既存テストがすべて通った変異体のパッチから、保存する結果を引く
 */
const passed = {
  tree: null,
  head: null,
  files: new Map(),
  reusable: new Map(),
  toSave: new Map(),
};

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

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
function loadPassed(head) {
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
function dropReusableWithOtherTests(suite) {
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
function savePassed() {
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

// 残りの見込みがこの秒数以上なら、バックグラウンドで実行するよう伝える
const NOTE_SECONDS = 120;

// 残りの見込みを出すための数え上げ。total は行うテストの実行の回数を返す関数、
// first は最初の回にかかった秒数（まだなら null）、hold は真なら最初の回が済んでも見込みを出さずに待つ。
// 回数を数えられる（planRemaining）までは null で、見込みを出さない
let remaining = null;

/**
 * start（performance.now() の値）からの秒数。CHECK_MUTANT_TEST_SECONDS があれば、代わりにその値を返す
 * （check_mutant_test_helpers.mjs の setRunSeconds が、マシンの負荷によらず同じ秒数と見込みを確かめるのに使う）
 */
function secondsSince(start) {
  const fixed = process.env.CHECK_MUTANT_TEST_SECONDS;
  return fixed ? Number(fixed) : (performance.now() - start) / 1000;
}

/** ok: の行に添える、テストの実行にかかった秒数の表示。実行しなかった（seconds が null）なら空文字列 */
function took(seconds) {
  return seconds === null ? '' : ` (${Math.round(seconds)} s)`;
}

/**
 * 残りの見込み（残りの実行の回数 × 最初の回の秒数。回数の数え方は planRemaining）が NOTE_SECONDS 以上なら 1 行出す。
 * 最初の回が済んだ時点で 1 回だけ呼ぶので、残りは全体から 1 回を引いた数
 */
function noteRemaining() {
  const estimate = (remaining.total() - 1) * remaining.first;
  if (estimate < NOTE_SECONDS) return;
  console.log(
    `note: about ${Math.round(estimate / 60)} min remaining; run in the background`,
  );
  // 最後の確認を行わない実行は、作業ツリーを比べない
  if (!skipFinalCheck) console.log(NO_EDIT_NOTE);
}

/**
 * start に始めたテストの実行が終わったことを数え、かかった秒数を返す。
 * テストを実際に実行した最初の回なら、残りの見込みを出す（hold が真なら、呼び出し元が後で出す）
 */
function finishRun(start) {
  const seconds = secondsSince(start);
  if (!remaining) return seconds;
  if (remaining.first === null) {
    remaining.first = seconds;
    if (!remaining.hold) noteRemaining();
  }
  return seconds;
}

/** node:test の実行のイベントが、実行されて通ったテスト（describe ではなく、skip でも todo でもない）なら真 */
function isPassedTest(type, data) {
  return (
    type === 'test:pass' &&
    data.details.type === 'test' &&
    // 理由のない skip・todo は true、理由があればその文字列（空文字列もある）
    data.skip === undefined &&
    data.todo === undefined
  );
}

/** node:test の実行のイベントが、テスト（describe ではなく、ファイルそのものでもない）1 件の結果なら真。skip と todo も数える */
function isTestResult(type, data) {
  return (
    (type === 'test:pass' || type === 'test:fail') &&
    data.details.type === 'test' &&
    // ファイルそのものの結果には entryFile がない
    Boolean(data.entryFile)
  );
}

/**
 * node:test の test:fail のイベントが、テスト自体の失敗ではないものなら真: ファイルが実行できなかった
 * （entryFile のない失敗が 1 件届く）、describe やフックが落ちた、フックが落ちて取り消された
 */
function isCrash(data) {
  return (
    !data.entryFile ||
    data.details.type !== 'test' ||
    ['hookFailed', 'cancelledByParent'].includes(
      data.details.error?.failureType,
    )
  );
}

/** このプロセスの子孫のプロセスを、いまあるものすべて終了させる。node:test の run() は、テストファイルごとの子プロセスを呼び出し元に渡さないので、プロセスの一覧からたどる */
function killDescendants() {
  const { stdout } = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], {
    encoding: 'utf8',
  });
  const children = Map.groupBy(
    (stdout ?? '').split('\n').map((line) => line.trim().split(/\s+/)),
    ([, ppid]) => Number(ppid),
  );
  const pids = [process.pid];
  for (const parent of pids) {
    for (const [pid] of children.get(parent) ?? []) {
      pids.push(Number(pid));
      try {
        process.kill(Number(pid), 'SIGKILL');
      } catch {
        // 一覧を取った後に終了したプロセス（ps そのものなど）
      }
    }
  }
}

/**
 * place でのテストの実行が、結果を返さず止まったときの後始末（規則は STALLED_USAGE）。running は実行中のテストファイル（place からの相対パス）。
 * テストのプロセスを終了させ、理由を出し、変異体を戻して 1 で終える。並行に確かめているほかの写しのテストも終了させる
 */
function stopStalledRun(running, place) {
  killDescendants();
  const mutant = mutants.find(({ file }) => file === place.applied);
  console.error(
    `Error: no test result from ${running.join(', ')} for ${STALL_SECONDS} s${mutant ? ` with the mutant ${mutant.arg} applied` : ''}`,
  );
  revertAndExit();
}

/**
 * place でのテストの実行を、結果が STALL_SECONDS 秒のあいだ 1 件も届かなければ stopStalledRun で終えるよう見張る。
 * 呼び出し元は、node:test の実行のイベントを see に渡し、実行が終わったら stop を呼ぶ
 */
function watchForStall(place) {
  // 実行中のテストファイル。ファイルそのものの test:dequeue で始まり、test:complete で終わる（どちらにも entryFile がない）
  const running = new Set();
  let timer;
  const waitForResult = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => stopStalledRun([...running], place),
      STALL_SECONDS * 1000,
    );
  };
  waitForResult();
  return {
    see(type, data) {
      // test:pass と test:fail は、並行に実行したファイルのうち先のファイルが終わるまで届かないので、テストが終わった時点で届く test:complete で計り直す
      if (type === 'test:complete') waitForResult();
      if (data.entryFile || data.nesting !== 0) return;
      const file = fromPlace(place, data.file);
      if (type === 'test:dequeue') running.add(file);
      if (type === 'test:complete') running.delete(file);
    },
    stop: () => clearTimeout(timer),
  };
}

/** place での node:test の実行の test:fail のイベント data から、落ちたテスト（failureLine の値）を作る */
function nodeFailureLine(place, data) {
  const local = (file) => fromPlace(place, file);
  const error = data.details.error;
  const name = local(data.name);
  const line = failureLine(
    name,
    error?.cause?.message ?? error?.message,
    // 同じ名前のテストを取り違えないよう、場所も合わせる。file は共通のヘルパーの中のこともあるので、実行したファイルも合わせる
    `${local(data.entryFile)}:${local(data.file)}:${data.line}:${data.column}:${name}`,
    {
      // data.line はテストの定義の行なので、落ちたアサーションの行はスタックから読む
      at: frameIn(error?.cause?.stack, data.entryFile),
      values: shownValues(error?.cause),
    },
  );
  line.head = isHeadTest(place, data.entryFile);
  // 読み込めないファイルの失敗には entryFile がなく、file がそのテストファイルを指す
  line.file = local(data.entryFile ?? data.file) ?? null;
  return line;
}

/**
 * files のテストを実行する。success は `node --test` の合否と同じ。
 * failures は落ちたテスト、crashed は実行できなかったファイルと、落ちた describe・フック。
 * passed は実行されて通ったテストの名前（skip と todo は実行されていないものとして含めない）。
 * seconds は実行にかかった秒数で、files が空で実行しなかったときは null。
 * namePattern を渡すと、名前がそれに合うテストだけを実行する。matched は、結果の届いたテストの件数
 * （合うテストのないファイルは、ファイルそのものが通ったテストとして届き total に数えられるので、それを除いて数える）。
 * テストの結果が STALL_SECONDS 秒のあいだ 1 件も届かなければ、stopStalledRun で終える
 */
async function runTests(files, place, namePattern = undefined) {
  // 前の実行の間にシグナルが届いていたら、次の実行を始めない
  await exiting;
  const result = {
    success: true,
    total: 0,
    matched: 0,
    passed: [],
    failures: [],
    crashed: [],
    seconds: null,
  };
  if (files.length === 0) return result;
  const start = startRun();
  // ある写しで決めた knownFailures を、ほかの写しの同じテストと照合できるよう、id と名前にある place の中のパスは相対パスにする。
  // 実行できなかったファイルの失敗は、run に渡したパスが名前になる。通ったテストの名前も、落ちたテストの名前と照合できるよう同じにする
  const local = (file) => fromPlace(place, file);
  const stall = watchForStall(place);
  for await (const { type, data } of run({
    files: files.map((file) => inPlace(place, file)),
    cwd: place.dir,
    concurrency: true,
    testNamePatterns: namePattern,
  })) {
    stall.see(type, data);
    // file のない summary が全ファイルの集計
    if (type === 'test:summary' && !data.file) {
      result.success = data.success;
      result.total = data.counts.tests;
    }
    if (isPassedTest(type, data)) result.passed.push(local(data.name));
    result.matched += Number(isTestResult(type, data));
    if (type !== 'test:fail') continue;
    // todo の失敗は node --test が合格として扱う。subtestsFailed は中のテストの失敗を繰り返すだけ
    if (data.todo || data.details.error?.failureType === 'subtestsFailed') {
      continue;
    }
    const line = nodeFailureLine(place, data);
    (isCrash(data) ? result.crashed : result.failures).push(line);
  }
  stall.stop();
  // 止まったテストのプロセスを終了させた後に届く結果で、判定を進めない
  await exiting;
  result.seconds = finishRun(start);
  return result;
}

/**
 * stack のうち、file（テストファイルの絶対パス）を指す最初のフレームの `<行>:<列>`。落ちたアサーションの位置にあたる。
 * そのフレームがなければ（テストに属さない失敗、スタックのない例外など）null
 */
function frameIn(stack, file) {
  if (typeof stack !== 'string' || !file) return null;
  // ES モジュールのフレームは file: の URL、それ以外（vitest、Playwright）はパスで載る
  const targets = [file, pathToFileURL(file).href];
  for (const line of stripVTControlCharacters(stack).split('\n')) {
    const frame = /^\s+at (.*):(\d+):(\d+)\)?$/.exec(line);
    if (!frame) continue;
    const [, where, row, column] = frame;
    // フレームは `at <関数名> (<場所>)` か `at <場所>`（async などの語が前につくことがある）
    const isAt = (t) =>
      where === t || where.endsWith(`(${t}`) || where.endsWith(` ${t}`);
    if (targets.some(isAt)) {
      return `${row}:${column}`;
    }
  }
  return null;
}

/** value を 1 行に収めた表示 */
function oneLine(value) {
  // breakLength: Infinity でも、複数行の文言を持つ値（Error など）は改行を含む
  return inspect(value, { breakLength: Infinity }).replace(/\s*\n\s*/g, ' ');
}

/** text の start 文字目から SHOWN_VALUE_LENGTH 文字を切り出す。前後を省いたら、その側に … を添える */
function clip(text, start = 0) {
  const end = start + SHOWN_VALUE_LENGTH;
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${text.length > end ? '…' : ''}`;
}

/** a と b が最初に食い違う位置。一方がもう一方の先頭と同じなら短いほうの長さ */
function firstDifference(a, b) {
  const length = Math.min(a.length, b.length);
  let at = 0;
  while (at < length && a[at] === b[at]) at += 1;
  return at;
}

/**
 * 失敗の原因 cause（node:test の details.error.cause）に actual と expected があれば、その表示を返す。なければ空文字列。
 * どちらも undefined の失敗（assert.fail、assert.rejects など、比べる値のないアサーション）にも添えない。
 * 先頭から切ると食い違う部分が両方とも切り捨てられる 2 つの値は、並べて読めるよう、食い違う位置の少し前の同じ位置から切り出す
 */
function shownValues(cause) {
  if (
    cause === null ||
    typeof cause !== 'object' ||
    !('actual' in cause && 'expected' in cause) ||
    (cause.actual === undefined && cause.expected === undefined)
  ) {
    return '';
  }
  const actual = oneLine(cause.actual);
  const expected = oneLine(cause.expected);
  const difference = firstDifference(actual, expected);
  const start =
    actual !== expected && difference >= SHOWN_VALUE_LENGTH
      ? difference - SHOWN_VALUE_CONTEXT
      : 0;
  return `actual: ${clip(actual, start)}, expected: ${clip(expected, start)}`;
}

/**
 * Playwright の失敗の文言 message の 2 行目以降にある、比べた値の行（`Expected: `、`Received string: `、`Expected asymmetric matcher: ` など）と
 * 原因の行（`Error: element(s) not found` など）を、文言での順に 1 行にまとめた表示。どの行もなければ空文字列。
 * Playwright の JSON のレポートは値を文言の中にしか載せず、1 行目はマッチャーの名前だけなので、値の不一致と要素の未検出を見分けるのに要る
 */
function playwrightValues(message) {
  return stripVTControlCharacters(String(message ?? ''))
    .split('\n')
    .slice(1)
    .map((line) =>
      /^((?:Expected|Received)(?: \w+)*|Error): +(.*)$/.exec(line.trim()),
    )
    .filter(Boolean)
    .map(([, label, value]) => `${label}: ${clip(value)}`)
    .join(', ');
}

/**
 * 落ちたテスト。text は表示で、文言は 1 行目だけを、端末の色指定を除いて載せる。
 * at（落ちたアサーションの位置。frameIn の値）と values（shownValues か playwrightValues の値）は、あれば表示に添える。
 * id は同じテストファイルの別の実行で同じテストを見分ける値（knownFailures との照合に使う）。
 * name は作業ツリーの版の同じ名前のテストとの照合に使う（uncaughtByWorkingTree）。
 * head は headTest のテストなら真で、テストを実行した側が入れる。
 * file は落ちたテストファイル（リポジトリのルートからのパス。headTest なら、その写しのパス）で、これもテストを実行した側が入れる。特定できなければ null
 */
function failureLine(
  name,
  message,
  id = name,
  { at = null, values = '' } = {},
) {
  const first = stripVTControlCharacters(String(message ?? '')).split('\n')[0];
  return {
    id,
    name,
    head: false,
    file: null,
    text: `${name}${at ? ` (${at})` : ''}: ${first}${values && ` ${values}`}`,
  };
}

function listFailures({ failures, crashed }) {
  return [...failures, ...crashed].map((f) => `  - ${f.text}`).join('\n');
}

// --test のファイルの HEAD の版の写しの、作業ツリーでのパス（置くのは、places のそれぞれの中の同じパス）。
// テストを足す前からあるテストを既存テストとして実行するために置く。置いていなければ null
let headTest = null;
// headTest のテストのうち、変異体なしでも落ちるもの（作業ツリーで書き換えた・消したテストなど）の id。変異体の判定に使わない
let knownFailures = new Set();

/**
 * file（作業ツリーでの絶対パス。既定は --test のファイル）の HEAD の版（--base を渡されていれば、そのコミットの版。以下のコメントと名前の「HEAD の版」も同じ）。
 * content はその中身、changed は作業ツリーの版がそれと違えば真。そのコミットにないファイル（新しいテストファイル）なら null
 */
function readHeadVersion(file = newTest) {
  const content = readVersion(baseCommit, file);
  if (content === null) return null;
  return { content, changed: !content.equals(readFileSync(file)) };
}

/** file（作業ツリーでの絶対パス）の commit の版の中身。commit にないファイルなら null */
function readVersion(commit, file) {
  // git show は glob の特殊文字のあるパスを commit になくても成功として扱うので、cat-file で読む。
  // 末尾の改行まで比べられるよう、出力は Buffer のまま受ける
  const relative = path.relative(realRoot, file).split(path.sep).join('/');
  const res = spawnSync('git', ['cat-file', 'blob', `${commit}:${relative}`], {
    cwd: root,
    maxBuffer: 2 ** 28,
  });
  return res.status === 0 ? res.stdout : null;
}

/**
 * head（readHeadVersion の値）が作業ツリーで変わっていれば、HEAD の版を places のそれぞれに書き出し、headTest を決める。
 * テストが import.meta.dirname などからの相対パスで読むものを同じに保つよう、同じディレクトリに置く。
 * テストランナーのパターンが名前の前後どちらを見ていても当たるよう、名前と拡張子の間に印を挟む。
 * 印の形は .claude/skills/finish/scripts/finish.sh も見ている（写しがあるあいだ scope と review を止める）。変えるときは合わせる
 */
function writeHeadTest(head) {
  if (!head?.changed) return;
  const name = path.basename(newTest);
  const dot = name.indexOf('.', 1);
  const stemEnd = dot === -1 ? name.length : dot;
  const file = path.join(
    path.dirname(newTest),
    `${name.slice(0, stemEnd)}.check-mutant-head-${process.pid}${name.slice(stemEnd)}`,
  );
  for (const place of places()) {
    // wx: 同じ名前のファイルがあれば上書きせずに止める
    writeFileSync(inPlace(place, file), head.content, { flag: 'wx' });
  }
  headTest = file;
}

/** file（place でのパス）が、place に置いた headTest なら真 */
function isHeadTest(place, file) {
  return headTest !== null && file === inPlace(place, headTest);
}

function removeHeadTest() {
  if (!headTest) return;
  for (const place of places()) {
    rmSync(inPlace(place, headTest), { force: true });
  }
  headTest = null;
}
// 例外やシグナルで終えるときも写しを残さない
process.on('exit', removeHeadTest);

function isUnknownFailure({ id }) {
  return !knownFailures.has(id);
}

/** result から knownFailures の失敗を除く。除いたテストは total にも数えない。残る失敗がなければ通ったものとする */
function ignoreKnownFailures(result) {
  const failures = result.failures.filter(isUnknownFailure);
  const crashed = result.crashed.filter(isUnknownFailure);
  const left = failures.length + crashed.length;
  const ignored = result.failures.length + result.crashed.length - left;
  return {
    ...result,
    // failures はテスト 1 件ずつの失敗。crashed はテストの件数に入らない
    total: result.total - (result.failures.length - failures.length),
    failures,
    crashed,
    success: result.success || (ignored > 0 && left === 0),
  };
}

/** 既存テストの結果 existing に headTest のテストの失敗があれば真。その失敗は、作業ツリーの版の同じ名前のテストの結果と合わせて判定する */
function needsWorkingTree(existing) {
  return existing.failures.some(({ head }) => head);
}

/**
 * 既存テストの失敗 failures を、変異体を捕まえた理由にするもの（caught）としないもの（uncaught）に分ける。
 * 理由にしないのは headTest のテストの失敗のうち、同じ変異体を当てた作業ツリーの版（結果は added）の同じ名前のテストが
 * 実行され、どれも通ったもの（共通の準備を作業ツリーで変えたために、HEAD の版でだけ落ちるテスト）。
 * 同じ名前のテストが実行されていない失敗は、いまも守られているかを判定できないので理由にし、表示にその旨を添える
 */
function uncaughtByWorkingTree(failures, added) {
  const failed = new Set(added?.failures.map(({ name }) => name));
  const passed = new Set(added?.passed);
  const caught = [];
  const uncaught = [];
  for (const failure of failures) {
    if (!failure.head || !added || failed.has(failure.name)) {
      caught.push(failure);
    } else if (passed.has(failure.name)) {
      uncaught.push(failure);
    } else {
      caught.push({
        ...failure,
        text: `${failure.text} [no test of the same name ran in the working tree version of ${testArg}]`,
      });
    }
  }
  return { caught, uncaught };
}

/** web/package.json の scripts の 1 つを実行する。web/ のテストもビルドも、コマンドの写しを持たないようここから呼ぶ */
function pnpmRun(script, args = [], env = {}) {
  return pnpm(['run', script], args, env);
}

/** web/ で pnpm の command を、args を足して実行する */
function pnpm(command, args, env) {
  const res = spawnSync('pnpm', ['--dir', webDir, ...command, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 2 ** 28,
  });
  if (res.error) {
    throw new Error(`pnpm ${command.join(' ')} failed\n${res.error.message}`);
  }
  return res;
}

function outputTail({ stdout, stderr }) {
  return `${stdout}\n${stderr}`.trim().split('\n').slice(-20).join('\n');
}

/** Playwright のレポートの suite（titles は外側の describe の名前）にあるテストを、describe の名前を含む名前（name）をつけて順に返す */
function* playwrightTests({ specs, suites = [] }, titles) {
  for (const spec of specs) {
    const name = [...titles, spec.title].join(' › ');
    for (const test of spec.tests) yield { ...test, name };
  }
  for (const child of suites) {
    yield* playwrightTests(child, [...titles, child.title]);
  }
}

/**
 * web/ のテストランナー。args と env は JSON のレポートを file に書かせる指定で、files はレポートから
 * テストファイルごとの結果（file は絶対パス）を、errors はどのテストにも属さない失敗（読み込めないファイルなど）を取り出す
 */
const PLAYWRIGHT = {
  script: 'test:e2e',
  // Playwright の webServer の起動時のビルドに任せると、変異体によるビルドの失敗が「テストの外の失敗」として
  // しか出ないので、先にビルドして「ビルドが壊れる変異体」と分けて伝える
  needsBuild: true,
  // --forbid-only: 新しいテストに test.only が残っていると、既存テストが実行されないまま通ってしまう
  args: () => ['--forbid-only', '--reporter=json'],
  // PLAYWRIGHT_SKIP_BUILD: いまのソースをビルドし終えているときだけ、起動時のビルド（web/playwright.config.ts）を省かせる。
  // そうでないときは、呼び出し元の環境変数の 1 を引き継がないよう 0 を渡す
  env: (file) => ({
    PLAYWRIGHT_JSON_OUTPUT_FILE: file,
    PLAYWRIGHT_SKIP_BUILD: isBuildCurrent() ? '1' : '0',
  }),
  // file だけを実行させる pnpm の command と、それに足す引数。
  // Playwright は絞り込みの引数を正規表現として絶対パスに当てるので、web/ からの相対パスの特殊文字をエスケープして渡す
  only: (file) => ({
    command: ['run', 'test:e2e'],
    args: [
      path
        .relative(webDir, file)
        .split(path.sep)
        .join('/')
        .replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'),
    ],
  }),
  files: ({ config, suites }) =>
    suites.map((suite) => {
      const file = path.resolve(config.rootDir, suite.file);
      const result = { total: 0, passed: [], failures: [], crashed: [] };
      for (const { name, status, results } of playwrightTests(suite, [])) {
        result.total += 1;
        // flaky（再試行で通った）は、失敗に数えないのと同じく通ったものとする。skipped は実行されていない
        if (status === 'expected' || status === 'flaky') {
          result.passed.push(name);
        }
        if (status !== 'unexpected') continue;
        // 再試行があれば、最後の実行の失敗を出す
        const error = results.at(-1)?.error;
        result.failures.push(
          failureLine(
            name,
            error?.message,
            // 同じ名前のテストを取り違えないよう、ファイルの中での順番も合わせる
            `${result.total}:${name}`,
            {
              at: frameIn(error?.stack, file),
              values: playwrightValues(error?.message),
            },
          ),
        );
      }
      return { file, ...result };
    }),
  errors: ({ errors }) => errors.map(({ message }) => message),
};

const VITEST = {
  script: 'test',
  needsBuild: false,
  args: (file) => ['--reporter=json', `--outputFile=${file}`],
  env: () => ({}),
  // scripts の test は絞り込みを足しても全テストを実行する（絞り込みは、どれかに当たるファイルを選ぶ）ので、vitest を直に呼ぶ。
  // 絞り込みは、パスにその文字列を含むファイルを選ぶ
  only: (file) => ({
    command: ['exec', 'vitest', 'run'],
    args: [path.relative(webDir, file)],
  }),
  // files を除いて実行させる引数。vitest はテストに属さない失敗（未処理の例外）をレポートに載せず終了コードだけで伝えるので、
  // 既存テストがそれで落ちたのかを、新しいテストを除いた実行の終了コードで確かめるのに使う
  // --exclude は web/ からの相対パスの glob なので、files だけに当たるよう特殊文字をエスケープする。
  // --passWithNoTests: 新しいテストのほかにテストがなくても、既存テストが 0 件で通ったものとして進める
  exclude: (files) => [
    ...files.flatMap((file) => [
      '--exclude',
      path.relative(webDir, file).replace(/[\\*?[\]{}()!+@|]/g, '\\$&'),
    ]),
    '--passWithNoTests',
  ],
  files: ({ testResults }) =>
    testResults.map(({ name, status, message, assertionResults }) => {
      // 同じ名前のテストを取り違えないよう、id にはファイルの中での順番も合わせる
      const failed = assertionResults
        .map((a, index) => ({ ...a, index }))
        .filter((a) => a.status === 'failed');
      return {
        file: name,
        total: assertionResults.length,
        passed: assertionResults
          .filter((a) => a.status === 'passed')
          .map((a) => a.fullName),
        failures: failed.map((a) =>
          failureLine(
            a.fullName,
            a.failureMessages[0],
            `${a.index}:${a.fullName}`,
            // failureMessages は、文言にスタックが続く
            { at: frameIn(a.failureMessages[0], name) },
          ),
        ),
        // テストが 1 件も落ちていないのに失敗したファイルは、読み込みなどテストの外で落ちている。
        // message はファイル単位のエラー（ファイル直下のフックなど）で、テストの失敗と同時にも起こる
        crashed:
          status === 'failed' && (failed.length === 0 || message)
            ? [
                failureLine(
                  path.relative(root, name),
                  message,
                  // 変異体なしでも起きるエラーと、変異体で起きる別のエラーを取り違えないよう、文言も合わせる
                  `crashed:${message}`,
                ),
              ]
            : [],
      };
    }),
  errors: () => [],
};

/** runner の script（command があれば、代わりにその pnpm の command）を extraArgs を足して実行し、終了コード・出力・レポートを返す。レポートは作業ツリーの外に書かせる */
function runForReport(runner, extraArgs = [], command = scriptCommand(runner)) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'check-mutant-'));
  const file = path.join(dir, 'report.json');
  try {
    const res = pnpm(
      command,
      [...extraArgs, ...runner.args(file)],
      runner.env(file),
    );
    if (!existsSync(file)) {
      throw new Error(
        `\`pnpm ${command.join(' ')}\` wrote no report\n${outputTail(res)}`,
      );
    }
    return { res, report: JSON.parse(readFileSync(file, 'utf8')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function isSameFile(file, other) {
  return existsSync(file) && realpathSync(file) === other;
}

function isNewTest(file) {
  return isSameFile(file, newTest);
}

/**
 * runner のテストを extraArgs を足して（command があれば、その pnpm の command で）1 回実行し、新しいテストファイルの結果（added）とそれ以外の結果（existing）に分けて返す。
 * existing には headTest の結果を knownFailures を除いて含める。head は headTest の除く前の結果で、実行されなければ null。
 * seconds は実行にかかった秒数で、existing にも同じ値を入れる（added は null）。
 * errors はどのテストにも属さない失敗。終了コードがレポートの合否と食い違う実行は、どのテストが落ちたのかを読めないので例外を投げる
 */
async function runWebTests(
  runner,
  extraArgs = [],
  command = scriptCommand(runner),
) {
  const start = startRun();
  const { res, report } = runForReport(runner, extraArgs, command);
  const seconds = finishRun(start);
  // spawnSync の間はシグナルのハンドラーが動かないので、実行のたびに、届いていたシグナルで変異体を戻して終われるようにする
  await nextEventLoopTurn();
  // 1 回の実行で両方の結果が出るので、秒数は existing にだけ持たせる
  const existing = { total: 0, passed: [], failures: [], crashed: [], seconds };
  const added = {
    total: 0,
    passed: [],
    failures: [],
    crashed: [],
    seconds: null,
  };
  // 別のファイルの同じ名前のテストを取り違えないよう、id にファイルを含める
  const inFile = (file) => (f) => ({
    ...f,
    id: `${file}:${f.id}`,
    head: isSameFile(file, headTest),
    file: path.relative(realRoot, file),
  });
  const files = runner.files(report).map((result) => ({
    ...result,
    failures: result.failures.map(inFile(result.file)),
    crashed: result.crashed.map(inFile(result.file)),
  }));
  const errors = runner.errors(report).map((m) => failureLine('error', m));
  // 終了コードと比べるのは、knownFailures を除く前のレポートの合否
  const reportSuccess =
    errors.length === 0 &&
    files.every((f) => f.failures.length + f.crashed.length === 0);
  if ((res.status === 0) !== reportSuccess) {
    throw new Error(
      `${webCommand(runner, command)} exited with ${res.status}, which does not match the test results in its report\n${outputTail(res)}`,
    );
  }
  for (const result of files) {
    const side = isNewTest(result.file) ? added : existing;
    // knownFailures の id はファイルを含むので、headTest の失敗だけが除かれる
    const { total, failures, crashed } = ignoreKnownFailures(result);
    side.total += total;
    side.passed.push(...result.passed);
    side.failures.push(...failures);
    side.crashed.push(...crashed);
  }
  for (const side of [existing, added]) {
    side.success = side.failures.length + side.crashed.length === 0;
  }
  const success = existing.success && added.success && errors.length === 0;
  const ranNewTest = files.some(({ file }) => isNewTest(file));
  const head = files.find(({ file }) => isSameFile(file, headTest)) ?? null;
  return { success, existing, added, head, errors, ranNewTest, seconds };
}

/** runner の script を実行する pnpm の command */
function scriptCommand(runner) {
  return ['run', runner.script];
}

function webCommand(runner, command = scriptCommand(runner)) {
  return `\`pnpm --dir web ${command.join(' ')}\``;
}

// Playwright がテストの一覧を出せなかったときの診断。一覧にない新しいテストは vitest のテストとして扱うので、
// vitest も実行しなかったときに、Playwright のテストが読み込めなかった可能性を伝えるのに使う
let listFailure = [];

/** runner の全テストを実行する。新しいテストファイルが実行されなければ例外を投げる */
async function runAllWebTests(runner) {
  const all = await runWebTests(runner);
  if (all.errors.length === 0 && !all.ranNewTest) {
    throw new Error(
      [`${webCommand(runner)} does not run ${testArg}`, ...listFailure].join(
        '\n',
      ),
    );
  }
  return all;
}

// 相対パスの import・export … from。文字列やコメントの中の同じ形と、パスを直に書いた import() にも当たる
// （余分に当たっても、関係するファイルが増えて実行するテストが増えるだけ）
const RELATIVE_IMPORT =
  /\b(?:from|import)\s*\(?\s*(['"])(\.{1,2}\/[^'"\n]+)\1/g;

/** file（本文は text）が相対パスの import で指すパス（あるかどうかは確かめない） */
function importedPaths(file, text) {
  return (
    [...text.matchAll(RELATIVE_IMPORT)]
      // ?v=1 などのクエリとフラグメントは、読み込むファイルを変えない
      .map(([, , specifier]) =>
        path.resolve(path.dirname(file), specifier.replace(/[?#].*$/, '')),
      )
  );
}

/** entries と、そこから相対パスの import でたどれるファイルの、本文（text）と import するファイル（imports） */
function readSources(entries) {
  const sources = new Map();
  const queue = [...entries];
  // queue に足した分も、この for がたどる
  for (const file of queue) {
    if (sources.has(file)) continue;
    const text = readFileSync(file, 'utf8');
    const imports = importedPaths(file, text)
      .filter((f) => statSync(f, { throwIfNoEntry: false })?.isFile())
      .map((f) => realpathSync(f));
    sources.set(file, { text, imports });
    queue.push(...imports);
  }
  return sources;
}

/** 変異体のパッチが変えるファイル（改名は前後の両方） */
function patchedFiles(patch) {
  // numstat は改名後のパスだけを出すので、逆向きに読んだパッチからも集めて改名前のパスを得る
  return [[], ['-R']].flatMap((direction) =>
    mustGit(['apply', ...direction, '--numstat', '-z', patch])
      .split('\0')
      // 行数（バイナリは -）の後にパスが続く
      .map((entry) => entry.replace(/^(?:\d+|-)\t(?:\d+|-)\t/, ''))
      .filter(Boolean)
      .map((file) => path.resolve(realRoot, file)),
  );
}

/** tests のうち、patch の変異体に関係するテストファイル（規則は --help-full） */
function relatedTests(tests, sources, patch) {
  const related = new Set(patchedFiles(patch));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [file, { imports }] of sources) {
      if (related.has(file) || !imports.some((f) => related.has(f))) continue;
      related.add(file);
      grew = true;
    }
  }
  const names = [...related].map((file) => path.basename(file));
  return tests.filter(
    (test) =>
      related.has(test) ||
      names.some((name) => sources.get(test).text.includes(name)),
  );
}

/**
 * 既存テストと新しいテストの実行のしかた。
 * split は、patch の変異体を当てた place で、既存テスト（existing）と新しいテスト（added）を分けて実行する。added は、実行しなかったときは null。
 * 既存テストが落ちても、headTest のテストが落ちていれば（needsWorkingTree）、作業ツリーの版の同じ名前のテストと照合できるよう新しいテストも実行する。
 * existing には、headTest があればそのテストを knownFailures を除いて含める。
 * 既存テストを patch の変異体に関係するテストファイルに絞ったときは、scope に実行したファイルの数（ran）と
 * 実行しなかったファイル（skipped）を入れる。
 * selection は、patch の変異体の既存テストとして実行するテストファイル（headTest を除く。リポジトリのルートからのパス）を返す。全テストを実行するなら null。
 * addedOnly は、既存テストの通過結果を再利用するときに、patch の変異体を当てた place で新しいテストだけを実行する（added、errors、scope は split と同じ）。
 * runs は、patch の変異体 1 つを確かめるのに行うテストの実行の回数を返す（残りの見込みに使う。再利用する変異体は数えない）。
 * final は最後の確認のテストを決める。run はそれを変異体なしで 1 回実行する。結果は runTests と同じ形で、
 * errors はどのテストにも属さない失敗。patchFiles の変異体のどれかに関係するテストファイルに絞ったときは、split と同じ形の scope を入れる。
 * head は変異体なしで headTest を実行し、その結果を返す。
 * node --test のテストの final は、新しいテストの代わりに実行するテストファイル extra を受け取る（--with-existing-tests の実行が、あれば headTest を渡す）。
 * withoutMutant は、変異体を戻した place で、既存テスト（patchFiles の変異体のどれかに関係するテストファイルに絞ることがある）を
 * 変異体なしで 1 回実行し、その結果を返す（failures と crashed の id は、split の existing のものと照合できる）
 */
/** existingTests のうち relatedSet のテストファイルと extra を実行するときの、実行するファイル（files）と scope */
function selectTests(existingTests, relatedSet, extra) {
  const tests = existingTests.filter((test) => relatedSet.has(test));
  return {
    files: [...tests, ...extra],
    scope: {
      ran: tests.length + extra.length,
      skipped: existingTests.filter((test) => !relatedSet.has(test)),
    },
  };
}

function nodeSuite(existingTests) {
  const fromRoot = (file) => path.relative(realRoot, file);
  // 変異体を当てる前の中身で関係を調べる
  const sources = readSources([
    ...existingTests,
    ...globSync(['scripts/**/*.mjs', '.claude/skills/**/*.mjs'], {
      cwd: root,
    }).map((f) => realpathSync(path.resolve(root, f))),
  ]);
  // 変異体のパッチごとの、関係する既存テストファイル。最後の確認が、変異体の判定に使ったものを読み直さずに使う
  const relatedByPatch = new Map();
  const related = (patch) => {
    if (!relatedByPatch.has(patch)) {
      relatedByPatch.set(patch, relatedTests(existingTests, sources, patch));
    }
    return relatedByPatch.get(patch);
  };
  const select = (relatedSet, extra) =>
    selectTests(existingTests, relatedSet, extra);
  // patchFiles の変異体のどれかに関係するテストファイルと extra
  const selectForAny = (patchFiles, extra) =>
    select(new Set(patchFiles.flatMap((patch) => related(patch))), extra);
  return {
    needsBuild: false,
    // 関係する既存テストファイルも headTest もなければ、既存テストは実行しない
    runs: (patch) => (related(patch).length > 0 || headTest ? 1 : 0) + 1,
    async split(patch, place) {
      const { files, scope } = select(
        new Set(related(patch)),
        headTest ? [headTest] : [],
      );
      // knownFailures の id はファイルを含むので、headTest の失敗だけが除かれる
      const existing = ignoreKnownFailures(await runTests(files, place));
      return {
        existing,
        added:
          existing.success || needsWorkingTree(existing)
            ? await runTests([newTest], place)
            : null,
        errors: [],
        scope,
      };
    },
    selection: (patch) => related(patch).map(fromRoot),
    addedOnly: async (patch, place) => ({
      scope: select(new Set(related(patch)), []).scope,
      added: await runTests([newTest], place),
      errors: [],
    }),
    final(patchFiles, extra = [newTest]) {
      const { files, scope } = selectForAny(patchFiles, extra);
      return { scope, run: () => runTests(files, places()[0]) };
    },
    // どの写しも変異体なしでは同じ内容なので、1 つで実行した結果をすべての写しの変異体の判定に使う
    head: () => runTests([headTest], places()[0]),
    // 残りの変異体の判定にも使えるよう、どの変異体の既存テストになるテストファイルも実行する
    withoutMutant: (patchFiles, place) =>
      runTests(selectForAny(patchFiles, []).files, place),
  };
}

/** files（新しいテストを含む）を除いて runner のテストを実行し、既存テストの結果を返す */
async function runWebTestsExcluding(runner, files) {
  const { existing, ranNewTest } = await runWebTests(
    runner,
    runner.exclude(files),
  );
  // 新しいテストの失敗が混ざると、既存テストがテストの外で落ちたのかを終了コードから読めない
  if (ranNewTest) {
    throw new Error(
      `${webCommand(runner)} ran ${testArg} although it was excluded`,
    );
  }
  return existing;
}

/**
 * 新しいテストを除いた実行の結果 first だけで既存テストが変異体を捕まえたと決まるなら、止める理由にする結果を返す。
 * 通ったか、落ちたのが headTest のテストだけなら（作業ツリーの版の同じ名前のテストと照合するために続ける）null を返す。
 * headTest のテストのほかの失敗は、後の実行で再現しなくても既存テストが捕まえたものとし、それだけを理由にする
 */
function caughtWithoutWorkingTree(first) {
  const certain = first.failures.filter(({ head }) => !head);
  const headTestsOnly =
    needsWorkingTree(first) && certain.length + first.crashed.length === 0;
  return first.success || headTestsOnly
    ? null
    : { ...first, failures: certain };
}

/** runner の新しいテストファイルだけを実行し、その結果（added）と、どのテストにも属さない失敗（errors）を返す。実行されなければ例外を投げる */
async function runOnlyNewWebTest(runner) {
  const { command, args } = runner.only(newTest);
  const { added, errors, ranNewTest, seconds } = await runWebTests(
    runner,
    args,
    command,
  );
  if (errors.length === 0 && !ranNewTest) {
    throw new Error(
      `${webCommand(runner, command)} ${args.join(' ')} does not run ${testArg}`,
    );
  }
  return { added: { ...added, seconds }, errors };
}

/** 変異体なしの実行の前に、要れば web/ をビルドする。失敗すれば例外を投げる */
async function buildWithoutMutant(runner) {
  const failure = await buildIfNeeded(runner);
  if (failure) {
    throw new Error(`the build fails without the mutant\n${failure}`);
  }
}

/** 変異体なしの実行に、どのテストにも属さない失敗 errors があれば例外を投げる */
function throwIfErrorsWithoutMutant(errors) {
  if (errors.length > 0) {
    throw new Error(
      `the test run fails outside the tests without the mutant\n${listFailures({ failures: [], crashed: errors })}`,
    );
  }
}

function webSuite(runner) {
  const stop = (existing) => ({ existing, added: null, errors: [] });
  return {
    needsBuild: runner.needsBuild,
    // 新しいテストを除いた実行（exclude があれば）と全テストの実行。knownFailures の失敗があれば、headTest も除いた実行が足される
    runs: () => (runner.exclude ? (knownFailures.size > 0 ? 2 : 1) : 0) + 1,
    async split() {
      if (!runner.exclude) return runAllWebTests(runner);
      const first = await runWebTestsExcluding(runner, [newTest]);
      const caught = caughtWithoutWorkingTree(first);
      if (caught) return stop(caught);
      let excludedSeconds = first.seconds;
      // headTest のテストが落ちると（knownFailures の失敗か、変異体による失敗）、その失敗で終了コードが決まり、
      // ほかの既存テストがテストの外で落ちたのかを読めない。そのときは headTest も除いた実行を足す
      if (knownFailures.size > 0 || !first.success) {
        const others = await runWebTestsExcluding(runner, [newTest, headTest]);
        if (!others.success) return stop(others);
        excludedSeconds += others.seconds;
      }
      const all = await runAllWebTests(runner);
      // 既存テストは除いた実行で、新しいテストは全テストの実行で判定したものとして秒数を分ける
      return {
        ...all,
        existing: { ...all.existing, seconds: excludedSeconds },
        added: { ...all.added, seconds: all.seconds },
      };
    },
    selection: () => null,
    addedOnly: () => runOnlyNewWebTest(runner),
    final: () => ({
      async run() {
        const { success, existing, added, errors, seconds } =
          await runAllWebTests(runner);
        return {
          success,
          seconds,
          failures: [...existing.failures, ...added.failures],
          crashed: [...existing.crashed, ...added.crashed, ...errors],
        };
      },
    }),
    async withoutMutant() {
      await buildWithoutMutant(runner);
      if (runner.exclude) return runWebTestsExcluding(runner, [newTest]);
      const { existing, errors } = await runWebTests(runner);
      throwIfErrorsWithoutMutant(errors);
      return existing;
    },
    async head() {
      await buildWithoutMutant(runner);
      const { head, errors, seconds } = await runWebTests(runner);
      throwIfErrorsWithoutMutant(errors);
      if (!head) {
        throw new Error(
          `${webCommand(runner)} does not run ${path.relative(root, headTest)}, the copy of the ${baseName} version of ${testArg}`,
        );
      }
      return { ...head, seconds };
    },
  };
}

/** mise.toml の lint:* のタスクが `node --test` で実行するテストファイル */
function lintTestFiles() {
  return globSync(lintTestPatterns(), { cwd: root }).map((f) =>
    realpathSync(path.resolve(root, f)),
  );
}

/** 新しいテストファイルが、web/ のテストランナーではなく node --test で実行するものなら真。lintTests は lintTestFiles の値 */
function isNodeTest(lintTests) {
  return (
    lintTests.includes(newTest) || !newTest.startsWith(`${webDir}${path.sep}`)
  );
}

/**
 * node --test のテストを確かめる作業ツリーの写しを count 個（既定は、同時に確かめる変異体の数）作る。
 * リポジトリの外のテストは、写しの中のファイルを読まないので、写しを作らず作業ツリーの中で確かめる
 */
async function createWorkCopies(count = Math.min(jobs, mutants.length)) {
  if (path.relative(realRoot, newTest).startsWith('..')) return;
  // 同時に確かめる数だけ作り、変異体を確かめ終えるたびに次の変異体に使い回す
  for (let i = 0; i < count; i += 1) {
    createWorkCopy();
    // 写しを作る spawnSync の間に届いていたシグナルのハンドラーを動かす
    await nextEventLoopTurn();
  }
}

/** 新しいテストファイルの場所から、既存テストと新しいテストの実行のしかたを選ぶ（規則は --help-full） */
async function selectSuite() {
  const lintTests = lintTestFiles();
  if (isNodeTest(lintTests)) {
    await createWorkCopies();
    return nodeSuite(lintTests.filter((f) => f !== newTest));
  }
  // Playwright のテストかどうかは、テストの場所の規則の写しを持たないよう Playwright に一覧を出させて決める
  const { res, report } = runForReport(PLAYWRIGHT, ['--list']);
  const errors = PLAYWRIGHT.errors(report);
  if (res.status !== 0 || errors.length > 0) {
    listFailure = [
      `${webCommand(PLAYWRIGHT)} --list failed`,
      errors.join('\n') || outputTail(res),
    ];
  }
  if (PLAYWRIGHT.files(report).some(({ file }) => isNewTest(file))) {
    return webSuite(PLAYWRIGHT);
  }
  // 一覧を出せなかったときは、読み込めない Playwright のテストを vitest の既存テストで判定しないよう、
  // vitest が新しいテストを実行することを先に確かめる
  if (listFailure.length > 0) await runAllWebTests(VITEST);
  return webSuite(VITEST);
}

/**
 * place に当たっている変異体を戻す。戻せなければ、当たったままであることを伝えて偽を返す（呼び出し元が 1 で終える）。
 * シグナルのハンドラーが、ほかの処理を挟まずにすべての場所の変異体を戻せるよう、同期のままにする
 */
function tryRevertMutant(place) {
  if (!place.applied) return true;
  const res = gitIn(place, ['apply', '-R', place.applied]);
  if (res.status === 0) {
    place.applied = null;
    return true;
  }
  // 写しは終了時に消すので、作業ツリーには何も残らない。残りの変異体は、変異体の残った写しでは確かめられない
  if (place !== workingTree) {
    console.error(
      `Error: failed to revert the mutant in the copy of the working tree; the working tree itself is untouched\n${res.stderr}`,
    );
    return false;
  }
  keepMutantsDir = true;
  console.error(
    `Error: failed to revert the mutant. It is STILL APPLIED; revert it with \`git apply -R ${place.applied}\`\n${res.stderr}`,
  );
  return false;
}

/** place に当たっている変異体を戻す。戻せなければ、当たったままであることを伝えて 1 で終える */
async function revertMutant(place) {
  if (!tryRevertMutant(place)) await exit(1);
}

// web/ のビルド済みの成果物が、変異体を当てたソースから作られていれば真
let builtFromMutant = false;

// web/ の成果物を最後に作り終えたビルドのソースに当たっていた変異体のパッチ（なければ null）。
// この実行でビルドしていないか、最後のビルドが失敗していれば NOT_BUILT
const NOT_BUILT = Symbol('not built');
let builtWith = NOT_BUILT;

/** web/ の成果物が、いまのソース（当たっている変異体を含む）をこの実行でビルドし終えたものなら真。web/ のテストは作業ツリーの中で確かめる */
function isBuildCurrent() {
  return builtWith === workingTree.applied;
}

/** web/ をビルドする。成功すれば null を、失敗すれば出力の末尾（出力がなければ終了コード）を返す */
function build() {
  builtFromMutant = workingTree.applied !== null;
  builtWith = NOT_BUILT;
  const res = pnpmRun('build');
  if (res.status === 0) {
    builtWith = workingTree.applied;
    return null;
  }
  return (
    outputTail(res) || `\`pnpm --dir web run build\` exited with ${res.status}`
  );
}

/** file（絶対パス）が Node の構文エラーなら node --check の標準エラーを、そうでなければ（file がないときも）null を返す */
function syntaxError(file) {
  if (!existsSync(file)) return null;
  const res = spawnSync(process.execPath, ['--check', file], {
    encoding: 'utf8',
  });
  return res.status === 0 ? null : res.stderr;
}

/**
 * patch の変異体を当てたら構文を確かめる、place のファイル。パッチが変えるファイルのうち、Node で実行する JavaScript。
 * web/ の対象（構文エラーはビルドかテストの失敗として出る）と、変異体なしで構文エラーの対象（変異体の定義の誤りではない）は除く。
 * 変異体を当てる前に呼ぶ
 */
function syntaxTargets(place, patch) {
  // patchedFiles は、改名でないファイルを前後の両方で 2 回返す
  return [...new Set(patchedFiles(patch))]
    .filter(
      (file) =>
        /\.[cm]?js$/.test(file) && !file.startsWith(`${webDir}${path.sep}`),
    )
    .map((file) => inPlace(place, file))
    .filter((file) => !syntaxError(file));
}

/**
 * targets（syntaxTargets の戻り値）に、当たっている変異体で構文エラーになったファイルがあればその理由を、なければ null を返す。
 * 既存テストが捕まえた故障と区別して、変異体の定義の誤りだと伝えるため。パスは place からの相対パスにし、末尾のスタックトレースと Node のバージョンの行は除く
 */
function syntaxFailure(place, targets) {
  const error = targets.map(syntaxError).find(Boolean);
  if (!error) return null;
  const shown = error
    .replaceAll(`${place.dir}${path.sep}`, '')
    .replace(/(?:\n\s+at [^\n]*)+(?:\n\nNode\.js v[^\n]*)?\s*$/, '')
    .trimEnd();
  return `the mutant is a syntax error; fix the definition\n${shown}`;
}

/** needsBuild が真なら web/ をビルドする。失敗すれば build と同じく失敗の内容を、そうでなければ null を返す */
async function buildIfNeeded({ needsBuild }) {
  if (!needsBuild) return null;
  const failure = build();
  // spawnSync の間に届いていたシグナルのハンドラーを動かす
  await nextEventLoopTurn();
  return failure;
}

/** 変異体を当てたソースから作った成果物が残っていれば、いまのソースでビルドし直す。変異体を戻してから呼ぶ */
function rebuildWithoutMutant() {
  if (!builtFromMutant) return;
  const failure = build();
  if (failure) {
    builtFromMutant = true;
    throw new Error(
      `failed to rebuild web/ without the mutant. Its build output is STILL BUILT FROM THE MUTANT; rebuild it with \`pnpm --dir web run build\`\n${failure}`,
    );
  }
}

/** すべての場所の変異体を戻し、変異体入りの成果物を作り直して、1 で終える。シグナルと、結果を返さず止まったテストで、実行を途中で終えるのに使う */
function revertAndExit() {
  // 戻せない変異体があれば、残りの場所とビルドには進まずに終える
  if (places().every(tryRevertMutant)) {
    try {
      rebuildWithoutMutant();
    } catch (err) {
      console.error(`Error: ${err.message}`);
    }
  }
  void exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    // 書き込みを待っている間の 2 回目のシグナルや、読み手が読むのをやめた後のシグナルでも終われるようにする
    if (exiting !== null) process.exit(1);
    revertAndExit();
  });
}

/**
 * 確かめる変異体。--patch の指定順、続けて --mutants の配列順。
 * arg は結果の表示に使う名前（--mutants の変異体は、パスを繰り返さないよう #<番号>/<要素数> <対象> とする）、
 * file（パッチの絶対パス）は作業ディレクトリが変わっても当てて戻せるように使う。
 * パッチを作っている間に届いたシグナルでも一時ディレクトリを消して終えるよう、シグナルのハンドラーを登録した後で作る
 */
const mutants = [
  ...patchArgs.map((arg) => ({ arg, file: path.resolve(arg) })),
  ...(mutantsArg ? await mutantsFromJson() : []),
];
// #<番号> がどのファイルの要素かを、変異体ごとに繰り返さず 1 回だけ出す。変異体が 1 つのときは名前を出さないので要らない
if (mutants.length > 1 && mutantsArg) console.log(`mutants: ${mutantsArg}`);
await exitIfInvalidMutants();
await exitIfBaseMissing();
await exitIfLintFails();
await exitIfWebTestUnsupported();
// 数秒で分かる失敗を、時間のかかる変異体の確認をバックグラウンドで始める前に、前景で確かめられるようにする
if (precheckOnly) {
  if (withExistingTests) {
    const ok = await checkExistingTests().catch((err) => {
      console.error(`Error: ${err.message}`);
      return false;
    });
    if (!ok) await exit(1);
    noteTotal();
  }
  console.log(
    withExistingTests
      ? 'Precheck passed; no mutant was applied, and the existing tests pass without the mutant. Run again without --precheck-only and --with-existing-tests to check the mutants.'
      : 'Precheck passed; no mutant was applied and no test was run. Run again without --precheck-only to check the mutants.',
  );
  await exit(0);
}

/** 変異体のパッチが place に当たらなければその理由を、当たれば null を返す */
function applyFailure(place, patch, check = []) {
  const res = gitIn(place, ['apply', ...check, patch]);
  if (res.status === 0) return null;
  return `the mutant does not apply\n${res.stderr.trimEnd()}`;
}

/**
 * 誤りのある変異体（パッチを作れなかった --mutants の要素と、いまの作業ツリーに当たらない --patch のパッチ）が
 * あれば、そのすべてを理由とともに出して 1 で終える。当てて実行しなくても分かる誤りを、時間のかかるテストとビルドの
 * 前にまとめて伝え、直した後の実行を 1 回で済ませるため
 */
async function exitIfInvalidMutants() {
  const many = mutants.length > 1;
  const invalid = mutants.filter(({ arg, file, error }) => {
    const failure = error ?? applyFailure(workingTree, file, ['--check']);
    if (failure) console.error(`Error: ${many ? `${arg}: ` : ''}${failure}`);
    return failure;
  });
  if (invalid.length === 0) return;
  console.error(
    `Error: ${invalid.length} of ${mutants.length} mutants cannot be checked; no mutant was applied and no test was run`,
  );
  await exit(1);
}

/**
 * --base のつけ忘れ（条件は FIRST_CHECK_USAGE）なら、理由とつける引数を出して 1 で終える。
 * つけ忘れた実行は、HEAD の版にあるこのブランチのテストが変異体を先に捕まえ、すべての変異体を確かめ終えてから失敗するので、
 * 時間のかかるテストとビルドの前に伝える
 */
async function exitIfBaseMissing() {
  if (baseArg !== undefined || onlyPattern !== null) return;
  const head = readHeadVersion();
  if (!head?.changed) return;
  const fork = git(['merge-base', 'HEAD', 'origin/HEAD']);
  if (fork.status !== 0) return;
  if (readVersion(fork.stdout.trim(), newTest)?.equals(head.content)) return;
  console.error(
    `Error: ${testArg} has uncommitted changes, and its HEAD version differs from the one at the branch point, so the tests committed on this branch would run as existing tests and catch the mutants they kill; run again with ${BASE_AT_FORK} (or with --base HEAD to keep them as existing tests); no mutant was applied and no test was run`,
  );
  await exit(1);
}

/**
 * steps の手順を、末尾に args を足して順に実行する。
 * 通らない手順があれば、その出力と、subject を主語にした理由の行（Error: で始まる）をこの順に返す。
 * 出力の末尾だけを読んでも理由が分かるように、理由を最後の行にする。すべて通るか手順がなければ null を返す
 */
function stepFailure(steps, subject, args = []) {
  for (const step of steps) {
    // 手順は mise と同じくシェルに解釈させ、args は引数として末尾に足す
    const res = spawnSync('sh', ['-c', `${step} "$@"`, 'sh', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
    if (res.status === 0) continue;
    // Biome は出力先が端末でなくても色指定とハイパーリンクの制御文字を出す。読む文字数が数倍になるので除く
    const output = stripVTControlCharacters(
      res.error?.message ?? `${res.stdout}${res.stderr}`.trimEnd(),
    );
    const reason = `Error: ${subject} \`${step}\`; no mutant was applied and no test was run`;
    return output ? `${output}\n${reason}` : reason;
  }
  return null;
}

/** mise.toml の lint:* のタスクの手順のうち pattern に当たるものを stepFailure で実行する */
function lintStepFailure(pattern, subject, args) {
  return stepFailure(
    lintSteps().filter((step) => pattern.test(step)),
    subject,
    args,
  );
}

/**
 * web/package.json の scripts の build のうち、tsc で始まる手順（web/src などの型検査）を、リポジトリのルートで実行できる形にしたもの。
 * mise.toml の lint:* のタスクにはこの検査がない（verify の pnpm build が行う）ので、build と同じコマンドを、写しを持たずにここから読む
 */
function buildTscSteps() {
  const { scripts } = JSON.parse(
    readFileSync(path.join(webDir, 'package.json'), 'utf8'),
  );
  return (scripts?.build ?? '')
    .split('&&')
    .map((step) => step.trim())
    .filter((step) => /^tsc(?:\s|$)/.test(step))
    .map((step) => `pnpm --dir web exec ${step}`);
}

/**
 * files（リポジトリのルートからのパス）に web/ の TypeScript があり、web/ が型検査に通らなければその理由を、通れば null を返す。
 * vitest も Playwright も型を検査せずに実行するので、型エラーがあっても変異体は kill され、verify の終わりのビルドまで気づけない。
 * E2E のファイルは mise.toml の lint:* のタスクの tsc の手順で、それ以外は buildTscSteps の手順で検査する
 */
function typeCheckFailure(files) {
  // web/ の TypeScript のうち、E2E の tsconfig（web/tsconfig.e2e.json）が型を検査するファイル
  const isE2e = (file) =>
    /^web\/(?:e2e\/.*\.tsx?|playwright[^/]*\.config\.ts)$/.test(file);
  const isOther = (file) => /^web\/.*\.tsx?$/.test(file) && !isE2e(file);
  const subject = 'web/ does not pass';
  return (
    (files.some(isE2e) ? lintStepFailure(/(?:^|\s)tsc\s/, subject) : null) ??
    (files.some(isOther) ? stepFailure(buildTscSteps(), subject) : null)
  );
}

/**
 * 変異体の対象ファイルと --test のファイルが Biome の手順に、作業ツリーが jscpd（重複コード）の手順に、
 * web/ が型検査（対象か --test に web/ の TypeScript があるときだけ）に通らなければその理由を、通れば null を返す
 */
function lintFailure() {
  const files = [
    ...new Set([...mutants.flatMap(({ file }) => patchedFiles(file)), newTest]),
  ]
    // 変異体が作る・改名するファイルは、いまの作業ツリーにない
    .filter((file) => existsSync(file))
    .map((file) => path.relative(realRoot, file));
  return (
    lintStepFailure(/^biome\s/, `${files.join(', ')} do not pass`, files) ??
    // 重複は対象のファイルとほかのファイルの間にも生じるので、対象を絞らずに調べる
    lintStepFailure(
      /(?:^|\s)jscpd(?:\s|$)/,
      'the working tree does not pass',
    ) ??
    typeCheckFailure(files)
  );
}

/**
 * lintFailure の理由があれば、それを出して 1 で終える。lint の誤りを直すと対象の中身が変わり、変異体の確認を
 * やり直すことになるので、時間のかかるテストとビルドの前に伝える
 */
async function exitIfLintFails() {
  let failure;
  try {
    failure = lintFailure();
  } catch (err) {
    failure = `Error: ${err.message}`;
  }
  if (!failure) return;
  console.error(failure);
  await exit(1);
}

/**
 * --only か --with-existing-tests を渡されていて、--test のファイルが web/ のテストランナーで実行するものなら、理由を出して 1 で終える。
 * --only は、名前での絞り込みの意味がテストランナーごとに違うので、node --test のテストだけを扱う。
 * --with-existing-tests は、web/ の既存テストが全件とビルドになり、前景に収まる見込みを立てられないので、同じく扱わない
 */
async function exitIfWebTestUnsupported() {
  const option =
    onlyPattern !== null
      ? '--only'
      : withExistingTests
        ? '--with-existing-tests'
        : null;
  if (option === null) return;
  try {
    if (isNodeTest(lintTestFiles())) return;
  } catch (err) {
    console.error(`Error: ${err.message}`);
    await exit(1);
  }
  console.error(
    `Error: ${option} supports only the tests that node --test runs, and ${testArg} is a Playwright or vitest test in web/; no mutant was applied and no test was run`,
  );
  await exit(1);
}

/**
 * --with-existing-tests の実行。変異体を 1 つも当てずに、関係する既存テスト（suite.final に、新しいテストの代わりに headTest を渡したもの）を変異体なしで 1 回実行し、
 * すべて通れば真を返す（規則は FIRST_CHECK_USAGE）。落ちたテストがあれば、理由を出して偽を返す。
 * HEAD の版の --test のファイルのテストは、変異体なしで落ちれば、変異体の確認でも判定に使わない（knownFailures）ので、失敗に数えない。
 * 作業ツリーの写しの中で実行し、既存テストの通過結果は保存も再利用もしない。--test のファイルが node --test のテストであることを確かめてから呼ぶ
 */
async function checkExistingTests() {
  const existingTests = lintTestFiles().filter((f) => f !== newTest);
  await createWorkCopies(1);
  const suite = nodeSuite(existingTests);
  let all;
  let scope;
  let headFile = null;
  try {
    writeHeadTest(readHeadVersion());
    headFile = headTest && path.relative(realRoot, headTest);
    const tests = suite.final(
      mutants.map(({ file }) => file),
      headTest ? [headTest] : [],
    );
    scope = tests.scope;
    all = await tests.run();
  } finally {
    removeHeadTest();
  }
  // 読み込めない headTest の失敗は head が偽なので、headTest のテストは写しのパスで見分ける
  const isKnown = ({ file }) => headFile !== null && file === headFile;
  const known = {
    failures: all.failures.filter(isKnown),
    crashed: all.crashed.filter(isKnown),
  };
  const knownCount = known.failures.length + known.crashed.length;
  const failed = [...all.failures, ...all.crashed].filter((f) => !isKnown(f));
  const pass = failed.length === 0 && (all.success || knownCount > 0);
  if (pass) {
    // skip・todo と、テストに属さない失敗を数えないよう、実行されて通ったテストを数える
    console.log(
      `ok: ${all.passed.length} existing tests ${inFiles(scope)}pass without the mutant${took(all.seconds)}`,
    );
  }
  // 既存テストの失敗で終えるときも、数えなかった失敗を読めるようにする
  if (knownCount > 0) {
    console.log(
      `note: ${knownCount} tests in the ${baseName} version of ${testArg} fail without the mutant (changed or removed in the working tree?) and are not counted as failures of the existing tests\n${listFailures(known)}`,
    );
  }
  if (!pass) console.error(`Error: ${brokenExistingReason(failed)}`);
  return pass;
}

/**
 * テストの実行の回数を数えられるようにする。どの変異体も既存テストを通るものとして数える。
 * 既存テストの通過結果を再利用する変異体は、省く実行を数えない。
 * 並行に確かめる変異体の実行は、同時に進む分を 1 回と数える: 変異体を指定の順に、回数の最も少ない場所へ
 * 割り当てたときの、最も多い場所の回数（場所が 1 つなら、すべての変異体の回数の合計）。
 * headTest の有無で回数が変わるので、writeHeadTest の後に呼ぶ
 */
function planRemaining(suite) {
  const total = () => {
    const runs = places().map(() => 0);
    for (const { file } of mutants) {
      // 再利用する変異体では、新しいテストの実行だけを行う
      runs[runs.indexOf(Math.min(...runs))] += passed.reusable.has(file)
        ? 1
        : suite.runs(file);
    }
    return Math.max(...runs) + (headTest ? 1 : 0) + (skipFinalCheck ? 0 : 2);
  };
  remaining = { total, first: null, hold: false };
}

/**
 * headTest があれば、変異体なしで実行して knownFailures を決める。
 * headTest は、変異体を確かめ終えたら removeHeadTest で消す
 */
async function prepareHeadTest(suite) {
  if (!headTest) return;
  // knownFailures で変異体ごとの実行の回数が変わるので、残りの見込みはそれが決まってから出す
  remaining.hold = true;
  const head = await suite.head();
  knownFailures = new Set(
    [...head.failures, ...head.crashed].map(({ id }) => id),
  );
  noteRemaining();
  console.log(
    `ok: ${head.total} tests in the ${baseName} version of ${testArg} run as existing tests${took(head.seconds)}`,
  );
  if (knownFailures.size > 0) {
    console.log(
      `note: ${knownFailures.size} of them fail without the mutant (changed or removed in the working tree?) and are not used to judge the mutants\n${listFailures(head)}`,
    );
  }
}

/** scope があれば、実行したテストファイルの数と総数の表示（後ろに空白がつく）を、なければ空文字列を返す */
function inFiles(scope) {
  return scope
    ? `in ${scope.ran} of ${scope.ran + scope.skipped.length} files `
    : '';
}

// この実行で全件を出した、実行しなかったテストファイルの一覧（表示の文字列）から、それを出した回の呼び名を引く
const shownNotRun = new Map();

/**
 * scope に実行しなかったテストファイルがあれば、その一覧の表示を text に入れて返す。なければ null。changer は変異体の数に合わせた文言。
 * この実行ですでに出した一覧と同じなら、全件の代わりに、先に出した回の呼び名を指す 1 行を text に入れ、repeated を真にする。
 * shownAs は、後の回がこの回を指すのに使う呼び名
 */
function notRunNote(scope, changer, shownAs) {
  if (!scope || scope.skipped.length === 0) return null;
  const list = scope.skipped
    .map((file) => path.relative(realRoot, file))
    .join(', ');
  const shownBy = shownNotRun.get(list);
  if (shownBy) {
    return {
      repeated: true,
      text: `note: skipped the same ${scope.skipped.length} unrelated test files as ${shownBy}`,
    };
  }
  shownNotRun.set(list, shownAs);
  return {
    repeated: false,
    text: `note: not run because they are unrelated to the files ${changer}: ${list}`,
  };
}

/** uncaught（uncaughtByWorkingTree が既存テストが捕まえた理由にしなかった失敗）があれば、それを伝える表示を返す。なければ null */
function uncaughtByWorkingTreeNote(uncaught) {
  if (uncaught.length === 0) return null;
  return `note: ${uncaught.length} tests in the ${baseName} version of ${testArg} fail with the mutant applied, but the tests of the same names in the working tree version pass with it, so they are not counted as existing tests catching the mutant\n${listFailures({ failures: uncaught, crashed: [] })}`;
}

/**
 * patch の変異体を当てた place で、既存テストと新しいテストを実行する（suite.split）。
 * 再利用する通過結果があれば、既存テストは実行せず、それを実行した結果と同じ形にし（実行していないので seconds は null）、
 * 再利用したことを伝える行を reusedNote に入れる（再利用しなければ null）。
 * 既存テストを実行して（seconds が null でない）すべて通ったら、その結果を保存するものに足す。
 * 作業ツリーの版と照合して理由にしない失敗（uncaught）があるときも success は偽なので、保存しない
 */
async function splitOrReuse(suite, patch, place) {
  const reused = passed.reusable.get(patch);
  if (reused) {
    const existing = {
      success: true,
      total: reused.total,
      failures: [],
      crashed: [],
      seconds: null,
    };
    const reusedNote = `note: reused: ${reused.total} existing tests ${reused.inFiles}passed with the mutant applied in an earlier run under the same conditions and were not run again`;
    return { existing, reusedNote, ...(await suite.addedOnly(patch, place)) };
  }
  const result = { ...(await suite.split(patch, place)), reusedNote: null };
  const { existing, errors, scope } = result;
  if (
    passed.tree !== null &&
    errors.length === 0 &&
    existing.success &&
    existing.seconds !== null
  ) {
    passed.toSave.set(patch, {
      total: existing.total,
      inFiles: inFiles(scope),
      tests: suite.selection(patch),
    });
  }
  return result;
}

/** shownAs の変異体が kill されたことと、落ちた新しいテストの表示。秒数は、既存テストと新しいテストの実行の合計 */
function killedLine(shownAs, existing, killed) {
  // 既存テストを実行しなかった（seconds が null）なら、新しいテストの実行の秒数だけになる
  const seconds = (existing.seconds ?? 0) + killed.seconds;
  return `ok: ${shownAs} killed${took(seconds)}\n${listFailures(killed)}`;
}

/** 変異体を当てた新しいテストの結果 killed が、変異体を kill していなければその理由を、kill していれば null を返す */
function notKilledReason(killed) {
  if (killed.success) {
    return `the mutant is not killed: all ${killed.total} tests in the new test file pass with it applied`;
  }
  if (killed.failures.length === 0) {
    return `the mutant is not killed: no test in the new test file fails with it applied; only the file, a describe block or a hook fails\n${listFailures(killed)}`;
  }
  return null;
}

/**
 * 変異体を 1 つ place に当てて確かめ、戻す。満たさないものがあればその理由を、kill されれば null を返す。
 * shownAs は、実行しなかったテストファイルの一覧を後の回が指すのに使う、この回の呼び名。
 * 表示する行は、出さずに out に足す（例外で終えても、そこまでの行を呼び出し元が出せる）。
 * out.lines は経過をすべて伝える行、out.killed は kill されたときにだけ足す、結果をまとめた行（規則は --help-full）。
 * 実行しなかったテストファイルの一覧の行は、行の代わりに notRunNote を呼ぶ関数を足し、shownLines が結果を出すときに呼ぶ。
 * 一覧をすでに出したかどうかが、並行に確かめ終えた順ではなく、結果を出す順で決まるようにするため
 */
async function checkMutant(place, patch, suite, shownAs, out) {
  const targets = syntaxTargets(place, patch);
  const failure = applyFailure(place, patch);
  if (failure) return failure;
  place.applied = patch;

  try {
    return (
      syntaxFailure(place, targets) ??
      (await (onlyPattern
        ? checkMatchingTests(place, shownAs, out)
        : checkApplied(place, patch, suite, shownAs, out)))
    );
  } finally {
    await revertMutant(place);
  }
}

// 既存テストを変異体なしで実行した結果（suite.withoutMutant の値から、落ちたテスト failed、テストの外で落ちたものがあれば真の crashed、
// 実行されて通ったテストの名前 passed）の Promise。
// 最初に既存テストが落ちた変異体で 1 回だけ実行し、残りの変異体の判定にも使う。まだ実行していなければ null
let resultWithoutMutant = null;
// 落ちた既存テストがすべて変異体なしでも落ちる変異体があれば、変異体なしで落ちたテスト。なければ null。
// 既存テストを直すまで変異体を判定できないので、残りの変異体は確かめない
let brokenExistingTests = null;

/**
 * 変異体を当てて落ちた既存テスト failed を、変異体なしの結果 without（resultWithoutMutant の値）と照合し、
 * 変異体なしでは通るもの（catching）と、変異体なしでも落ちるか、通ると確かめられないもの（broken）に分ける。
 * 同じ id のテスト（ループで登録した同じ名前のテストなど）は件数で照合する。変異体なしで落ちた件数のほうが少なければ、
 * 表示（文言と値）まで同じ失敗を先に broken とし、残りはどれが変異体なしでも落ちるのかを決められないので、
 * その旨を表示に添えて catching とする
 */
function splitByWithoutMutant(failed, without) {
  const left = Map.groupBy(without.failed, ({ id }) => id);
  const take = (failure, isSame) => {
    const list = left.get(failure.id) ?? [];
    const i = list.findIndex(isSame);
    return i !== -1 && list.splice(i, 1).length > 0;
  };
  const same = failed.filter((f) => take(f, ({ text }) => text === f.text));
  const rest = failed.filter((f) => !same.includes(f));
  const [catching, broken] = [[], [...same]];
  for (const failure of rest) {
    const peers = rest.filter(({ id }) => id === failure.id).length;
    const more = left.get(failure.id)?.length ?? 0;
    // 変異体なしではテストの外で落ちた実行（読み込めないファイル、フックなど）があれば、実行されて通ったと確かめられたテストだけを理由にする
    // HEAD の版のテストは、変異体なしで通ることを prepareHeadTest で確かめてある（落ちるものは knownFailures で除いてある）
    const confirmed =
      failure.head || !without.crashed || without.passed.has(failure.name);
    if (more >= peers || !confirmed) {
      broken.push(failure);
    } else if (more > 0) {
      catching.push({
        ...failure,
        text: `${failure.text} [${more} of the ${peers} failed tests of this name and position fail without the mutant too; which of them cannot be told]`,
      });
    } else {
      catching.push(failure);
    }
  }
  return { catching, broken };
}

// テストファイル（リポジトリのルートからのパス）から、作業ツリーで変わっていれば（HEAD の版にないか、内容が HEAD の版と違う）真を引く
const changedTestFiles = new Map();

function isChangedTestFile(file) {
  if (!changedTestFiles.has(file)) {
    changedTestFiles.set(
      file,
      readHeadVersion(path.resolve(realRoot, file))?.changed ?? true,
    );
  }
  return changedTestFiles.get(file);
}

/**
 * 変異体を捕まえた既存テスト catching のテストファイルが、どれも作業ツリーで変わっていれば、それを伝える表示を返す（規則は --help-full）。
 * そうでなければ null。今回の変更で足したテストが捕まえたのなら、「別の変異体を作る」という案内は当てはまらないため
 */
function changedTestFilesNote(catching) {
  // 読み込めない headTest の失敗は head が偽なので、headTest のテストは写しのパスで見分ける
  const headFile = headTest && path.relative(realRoot, headTest);
  if (catching.some((f) => f.file === null || f.file === headFile)) return null;
  const files = [...new Set(catching.map(({ file }) => file))];
  if (!files.every(isChangedTestFile)) return null;
  return `note: all catching tests are in test files changed in the working tree: ${files.join(', ')}; they may be tests added in this change, so check each of those files with --test too instead of making another mutant`;
}

/**
 * 変異体を当てた place で既存テスト failed が落ちたときの、checkApplied の戻り値。place の変異体は戻す。
 * failed を、変異体なしでは通るもの（変異体を捕まえた理由にする）と、変異体なしでも落ちるもの（理由にせず、その旨の行を out に足す）に分ける。
 * failed がどれも変異体なしでも落ちるなら、変異体を捕まえたのかを判定できないので、brokenExistingTests を決めて null を返す
 * （呼び出し元が残りの変異体を確かめずに伝える）。
 * failed が空（一覧に出せる失敗のない不合格）なら、変異体なしでは実行せず、これまでどおり既存テストが捕まえたものとする
 */
async function caughtReason(failed, suite, place, out) {
  const caught = (failures) =>
    `existing tests already catch the mutant; make another one\n${listFailures({ failures, crashed: [] })}`;
  if (failed.length === 0) return caught([]);
  await revertMutant(place);
  // 既存テストの通過結果を再利用する変異体は、既存テストを実行しないので、この結果を使わない
  resultWithoutMutant ??= suite
    .withoutMutant(
      mutants.map(({ file }) => file).filter((f) => !passed.reusable.has(f)),
      place,
    )
    .then(({ failures, crashed, passed: passedNames }) => ({
      failed: [...failures, ...crashed],
      crashed: crashed.length > 0,
      passed: new Set(passedNames),
    }));
  const { catching, broken } = splitByWithoutMutant(
    failed,
    await resultWithoutMutant,
  );
  if (catching.length === 0) {
    brokenExistingTests = (await resultWithoutMutant).failed;
    return null;
  }
  if (broken.length > 0) {
    out.lines.push(
      `note: ${broken.length} of the failed existing tests fail or cannot run without the mutant too and are not counted as existing tests catching the mutant\n${listFailures({ failures: broken, crashed: [] })}`,
    );
  }
  const note = changedTestFilesNote(catching);
  return `${caught(catching)}${note ? `\n${note}` : ''}`;
}

/** place に当たっている変異体 patch を、ビルドとテストで確かめる。戻り値と引数は checkMutant と同じ */
async function checkApplied(place, patch, suite, shownAs, out) {
  const buildFailure = await buildIfNeeded(suite);
  if (buildFailure) {
    return `the build fails with the mutant applied\n${buildFailure}`;
  }
  const {
    existing,
    added: killed,
    errors,
    scope,
    reusedNote,
  } = await splitOrReuse(suite, patch, place);
  if (errors.length > 0) {
    return `the test run fails outside the tests with the mutant applied\n${listFailures({ failures: [], crashed: errors })}`;
  }
  // 既存テストが変異体を捕まえたときも、どのテストファイルで判定したのかを読めるようにする
  const notRun = () => notRunNote(scope, 'the mutant changes', shownAs);
  const { caught, uncaught } = uncaughtByWorkingTree(existing.failures, killed);
  const uncaughtNote = uncaughtByWorkingTreeNote(uncaught);
  if (uncaughtNote) out.lines.push(uncaughtNote);
  // 理由にしない失敗がなければ、一覧に出せる失敗がなくても、これまでどおり合否で止める
  if (
    !existing.success &&
    (caught.length + existing.crashed.length > 0 || uncaught.length === 0)
  ) {
    out.lines.push(notRun);
    return caughtReason([...caught, ...existing.crashed], suite, place, out);
  }
  out.lines.push(
    reusedNote ??
      `ok: ${existing.total - uncaught.length} existing tests ${inFiles(scope)}pass with the mutant applied${took(existing.seconds)}`,
  );
  out.lines.push(notRun);

  const notKilled = notKilledReason(killed);
  if (notKilled) return notKilled;
  out.lines.push(
    `ok: the new test file fails with the mutant applied${took(killed.seconds)}\n${listFailures(killed)}`,
  );
  out.killed = [
    uncaughtNote,
    reusedNote,
    killedLine(shownAs, existing, killed),
    notRun,
  ];
  return null;
}

/** 変異体なしで落ちた既存テスト failed があって、変異体を確かめられないことを伝える理由 */
function brokenExistingReason(failed) {
  return `${failed.length} existing tests fail without the mutant; fix them before checking mutants\n${listFailures({ failures: failed, crashed: [] })}`;
}

// --only の実行で、名前がパターンに合うテストが 1 つもないと分かったら真
let noMatchingTest = false;

/**
 * --only の実行で、place に当たっている変異体を、--test のファイルのうち名前がパターンに合うテストだけで確かめる。
 * 落ちたテストがなければその理由を、あれば null を返す。shownAs と out は checkMutant と同じ。
 * 合うテストが 1 つもなければ、noMatchingTest を真にして null を返す（どの変異体でも同じなので、呼び出し元が 1 回だけ伝える）
 */
async function checkMatchingTests(place, shownAs, out) {
  const { matched, failures, crashed, seconds } = await runTests(
    [newTest],
    place,
    onlyPattern,
  );
  if (matched === 0 && crashed.length === 0) {
    noMatchingTest = true;
    return null;
  }
  if (failures.length === 0) {
    return crashed.length === 0
      ? `none of the ${matched} tests matching --only fail with the mutant applied`
      : `no test matching --only fails with the mutant applied; only the file, a describe block or a hook fails\n${listFailures({ failures, crashed })}`;
  }
  const line = (subject) =>
    `ok: ${subject}${failures.length} of ${matched} tests matching --only fail with the mutant applied${took(seconds)}\n${listFailures({ failures, crashed })}`;
  out.lines.push(line(''));
  out.killed = [line(`${shownAs}: `)];
  return null;
}

/** 変異体なしで最後の確認のテスト（suite.final）が 2 回続けて通れば null を、そうでなければ理由を返す */
async function testWithoutMutants(suite) {
  const { scope, run } = suite.final(mutants.map(({ file }) => file));
  const notRun = notRunNote(
    scope,
    mutants.length > 1 ? 'the mutants change' : 'the mutant changes',
    'above',
  );
  let seconds = 0;
  for (const round of [1, 2]) {
    const all = await run();
    seconds += all.seconds;
    if (!all.success) {
      if (notRun) console.log(notRun.text);
      return `tests fail without the mutant (run ${round} of 2)\n${listFailures(all)}`;
    }
  }
  console.log(
    `ok: ${scope ? 'tests' : 'all tests'} ${inFiles(scope)}pass twice without the mutant${took(seconds)}`,
  );
  if (notRun) console.log(notRun.text);
  return null;
}

/** 作業ツリーが before と同じなら null を、そうでなければ理由を返す */
function compareTree(before) {
  if (snapshotTree() !== before) {
    return `the working tree differs from before the check\n${mustGit(['status', '--short'])}\n${editedNote(workCopies.length > 0)}`;
  }
  console.log('ok: the working tree is the same as before the check');
  return null;
}

/** arg の変異体を確かめた結果（checkMutant の戻り値 failure と out）のうち、標準出力に出す行（規則は --help-full） */
function shownLines(arg, failure, out) {
  const many = mutants.length > 1;
  // kill された変異体の結果をまとめた行だけを出す回
  const summary = many && !failure;
  const shown = (summary ? out.killed : out.lines)
    .map((line) => {
      if (typeof line !== 'function') return line;
      const note = line();
      // まとめた行には、すでに出した一覧を指す 1 行は出さない
      return summary && note?.repeated ? null : note?.text;
    })
    .filter(Boolean);
  return many && failure ? [`Mutant ${arg}:`, ...shown] : shown;
}

/**
 * すべての変異体を確かめ、満たさないものがあればその理由を出す。満たさなかった変異体の引数を返す。
 * places のそれぞれで、まだ確かめていない変異体を指定の順に 1 つずつ取って確かめる（場所が 2 つ以上なら並行になる）。
 * 結果は、確かめ終えた順ではなく指定の順に、変異体ごとにまとめて出す。
 * 変異体が 1 つのときの出力は、複数指定できるようになる前と同じにする（どの変異体の結果かの表示は複数のときだけ出す）。
 * 複数のときは、kill された変異体の結果をまとめた行だけにし、失敗した変異体は経過をすべて出す（規則は --help-full）
 */
async function checkMutants(suite) {
  const many = mutants.length > 1;
  const notKilled = [];
  // まだ確かめ始めていない変異体。places のそれぞれが、ここから次の変異体を取る
  const queue = mutants.entries();
  // 確かめ終えた変異体の結果（mutants と同じ順）と、そのうち結果を出した数
  const results = [];
  let shown = 0;
  /** 指定の順で、結果をまだ出していない先頭の変異体から、確かめ終えたものが続くかぎり結果を出す */
  const showFinished = () => {
    for (; results[shown]; shown += 1) {
      const { arg } = mutants[shown];
      const { failure, out } = results[shown];
      for (const line of shownLines(arg, failure, out)) console.log(line);
      if (failure) {
        notKilled.push(arg);
        console.error(`Error: ${many ? `${arg}: ` : ''}${failure}`);
      }
    }
  };
  const checkIn = async (place) => {
    for (const [i, { arg, file }] of queue) {
      // シグナルのハンドラーが変異体を戻した後、書き込みを待って終えるまでの間に、次の変異体を当てない
      await exiting;
      // どの変異体でも同じ結果になるので、残りは確かめない
      if (noMatchingTest || brokenExistingTests) return;
      const out = { lines: [], killed: [] };
      // 例外（レポートを判定に使えない実行など）もその変異体の結果とし、残りの変異体を確かめる
      const failure = await checkMutant(
        place,
        file,
        suite,
        many ? arg : 'above',
        out,
      ).catch((err) => err.message);
      results[i] = { failure, out };
      showFinished();
    }
  };
  try {
    await Promise.all(places().map(checkIn));
  } finally {
    // 失敗した変異体があり変異体なしのテストを実行しないときも、変異体入りの成果物を残さない
    rebuildWithoutMutant();
  }
  if (many && notKilled.length > 0) {
    console.error(
      `Error: ${notKilled.length} of ${mutants.length} mutants did not pass the check: ${notKilled.join(', ')}`,
    );
  }
  if (brokenExistingTests) {
    console.error(`Error: ${brokenExistingReason(brokenExistingTests)}`);
  }
  return notKilled;
}

/**
 * すべての変異体が kill され、最後の確認も通れば真を返す。
 * 失敗した変異体があれば直して実行し直すことになるので、最後の確認のうち時間のかかる変異体なしのテストは行わず、作業ツリーだけを比べる。
 * --skip-final-check のときは最後の確認をどちらも行わず、すべての変異体が kill されれば真を返す
 */
async function check() {
  // テストランナーにテストの一覧を出させるだけでテストファイルが読み込まれるので、その前の状態と比べる。
  // 写しの中で確かめるときも、比べるのはもとの作業ツリー。
  // 比べるのは最後の確認だけなので、省くときは状態も取らない
  const before = skipFinalCheck ? null : snapshotTree();
  const head = readHeadVersion();
  loadPassed(head);
  const suite = await selectSuite();
  dropReusableWithOtherTests(suite);
  let notKilled;
  try {
    // HEAD の版のテストは既存テストの判定にだけ使うので、どの変異体でも通過結果を再利用するなら置かない
    if (mutants.some(({ file }) => !passed.reusable.has(file))) {
      writeHeadTest(head);
    }
    planRemaining(suite);
    await prepareHeadTest(suite);
    notKilled = await checkMutants(suite);
  } finally {
    // 変異体なしのテストと作業ツリーの比較の前に消す
    removeHeadTest();
  }
  savePassed();
  // 変異体なしでも落ちる既存テストで止めた実行も、失敗した変異体のある実行と同じに扱う
  const allKilled = notKilled.length === 0 && !brokenExistingTests;
  if (skipFinalCheck) return allKilled;

  const failure =
    (allKilled ? await testWithoutMutants(suite) : null) ?? compareTree(before);
  if (failure) console.error(`Error: ${failure}`);
  return allKilled && !failure;
}

/**
 * --only の実行。すべての変異体で、名前がパターンに合うテストが 1 つ以上落ちれば真を返す。
 * 既存テストの実行と判定、通過結果の保存と再利用、最後の確認は行わない（規則は --help-full）
 */
async function checkOnlyMatchingTests() {
  await createWorkCopies();
  const notFailed = await checkMutants(null);
  if (noMatchingTest) {
    console.error(
      `Error: no test in ${testArg} has a name matching --only '${onlyArg}' (a pattern as for node --test --test-name-pattern)`,
    );
  }
  return notFailed.length === 0 && !noMatchingTest;
}

// --only の実行が 0 で終えるときの最後の行。kill の確認の代わりにならないことを伝える
const ONLY_PASSED = `Tests matching --only fail with ${mutants.length > 1 ? `each of the ${mutants.length} mutants` : 'the mutant'}, but this is not a kill check: the existing tests and the final check were not run; run again without --only before finishing`;

// git の失敗などの例外も、理由を出して 1 で終える
const ok = await (onlyPattern ? checkOnlyMatchingTests() : check()).catch(
  (err) => {
    console.error(`Error: ${err.message}`);
    return false;
  },
);
if (!ok) await exit(1);
noteTotal();
console.log(
  onlyPattern
    ? ONLY_PASSED
    : skipFinalCheck
      ? 'Mutants killed, but the final check was skipped; run again without --skip-final-check before finishing'
      : `${mutants.length > 1 ? `All ${mutants.length} mutants killed` : 'Mutant killed'}. Confirm by reading the failures above that each test fails on the intended assertion.`,
);
await exit(0);
