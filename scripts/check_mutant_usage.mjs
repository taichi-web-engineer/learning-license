/**
 * scripts/check_mutant.mjs の使い方の文面（--help と --help-full）と、引数の定義。
 * 文面と本体の両方が使う定数と案内の文言もここに置き、文面の述べる値と本体の使う値を同じにする。
 */

import { formatOptions } from './cli_args.mjs';

// --jobs の既定の値。2 並行では、テストの実行 1 回あたりの時間が延びなかった（Issue #273 の実測）
export const DEFAULT_JOBS = 2;

// util.parseArgs の options と --help の表示を兼ねる。description は表示用
export const OPTIONS = {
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
export const BASE_AT_FORK = '--base $(git merge-base HEAD origin/HEAD)';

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
  '    既存テストの通過結果と kill の結果（tmp/check_mutant/）は保存も再利用もしない。変異体を当てた既存テストと <file> のテストは実行しないので、kill の確認の代わりにはならない。',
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
export const SHOWN_VALUE_LENGTH = 80;
// actual と expected を食い違う位置の近くから切り出すときに、食い違う位置の前に残す文字数
export const SHOWN_VALUE_CONTEXT = 20;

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
export const STALL_SECONDS =
  Number(process.env.CHECK_MUTANT_STALL_SECONDS) || 300;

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
export const NO_EDIT_NOTE =
  'note: do not edit the working tree until this run ends; the final check compares it with the tree at the start';

// 作業ツリーの写しの中で確かめた実行でだけ、editedNote の案内に入れる部分
const JUDGED_AT_START =
  'the mutants were judged against the tree at the start, so ';

/**
 * 作業ツリーが実行前と違って最後の確認が失敗したときに、理由に続けて出す案内。
 * inCopies は、作業ツリーの写しの中で確かめた実行なら真（作業ツリーの中で確かめた実行では、書き換えが判定に入りうる）
 */
export function editedNote(inCopies) {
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
  '    このディレクトリを消せば、次の実行はどの変異体でも既存テストと <file> のテストを実行する。',
  '  再利用する変異体では、変異体を当てて <file> のテストだけを実行し、落ちることを確かめる。',
  '    web/ の Playwright のテストは、scripts の test:e2e に <file> の絞り込みを渡して実行する。',
  '    web/ のそれ以外のテストは、`pnpm --dir web exec vitest run <file>` で実行する（scripts の test は、絞り込みを足しても全テストを実行するため）。',
  '    HEAD の版の <file> のテストは実行しない。すべての変異体で再利用するなら、変異体なしでの実行（下記）も行わない。',
  '    `ok: <N> existing tests ... pass with the mutant applied` の行の代わりに、`note: reused: <N> existing tests ...` の行を出す（変異体が 2 つ以上のときは、killed の行の前に出す）。',
  '    残りの見込みは、省いた実行を除いて数える。',
  '  保存した後で不安定な既存テストが変異体を捕まえることがあっても、再利用するあいだは保存した通過を正とし、止めない。',
  '  新しいテストが変異体を kill した結果（落ちたテストの行）も、既存テストの通過結果とともに保存し、次からの実行で再利用する。',
  '    変異体の一部だけを差し替えて確かめ直すときに、変えていない変異体の適用・ビルド・<file> のテストの実行を省く。',
  '    再利用するのは、既存テストの通過結果を再利用する変異体で、<file> の内容も保存したときと同じもの。',
  '      <file> の内容が違えば、既存テストの通過結果だけを再利用し、<file> のテストは上のとおり実行する。',
  '      <file> がリポジトリの外にあれば、<file> が読み込むファイルの変更を比べられないので、kill の結果は保存も再利用もしない。',
  '    保存するのは、既存テストの通過結果を保存するか再利用する変異体を、<file> のテストが kill した結果だけ（kill されなかった結果は保存しない）。',
  '      既存テストの通過結果の保存を見送る実行・変異体（上記）では、kill の結果も保存しない。',
  '      実行の終わりに <file> の内容が実行の始めと違えば、kill の結果は保存せず（既存テストの通過結果は保存する）、',
  '      `note: the kill results were not saved for reuse because <file> changed during the run` を 1 回出す。',
  '    再利用する変異体は、当てず、構文の検査も web/ のビルドもテストの実行も行わずに、kill されたものとする。',
  '      `note: reused: <N> existing tests ... passed and the new test file failed with the mutant applied in an earlier run under the same conditions; neither was run again` の行と、',
  '      保存した落ちたテストの行を、実行したときと同じ形で出す（秒数は出さない）。落ちたアサーションの確認は、この行で行う。',
  '      既存テストを実行しないので、実行しなかったテストファイルの一覧（下記）は出さない。',
  '  最後の確認は再利用せず、毎回実行する。',
];

// --help-full のうち、変異体なしでも落ちる既存テストの説明
const BROKEN_EXISTING_USAGE = [
  '  変異体を当てた既存テスト（HEAD の版の <file> のテストは下記の規則で扱う）が落ちたら、変異体を戻し、既存テストを変異体なしで実行して判定を分ける。',
  '    落ちた既存テストに、変異体なしでは通るものが 1 件でもあれば、それを `existing tests already catch the mutant; make another one` の理由に出す。',
  '      落ちた既存テストのうち変異体なしでも落ちるものは、理由に出さず、`note: <N> of the failed existing tests fail or cannot run without the mutant too ...` に続けて出す。',
  '      変異体なしではテストの外で落ちた実行（読み込めないファイル、フックなど）があれば、変異体なしで実行されて通ったと確かめられないテストも、変異体なしでも落ちるものとして扱う。',
  '      定義の位置も名前も同じテスト（ループで登録したテストなど）は件数で照合し、どれが変異体なしでも落ちるのかを決められなければ、その旨を落ちたテストの行に添えて理由に出す。',
  '      変異体なしでは通る落ちた既存テストが、すべて今回足したテストなら、既存テストが捕まえたとはせず、<file> のテストで kill を判定する（web/ の外のテストだけ）。',
  '        今回足したテストは、次の両方を満たすもの: テストファイルが作業ツリーで変わっている（基点のコミット（--base があればそのコミット、なければ HEAD）にないか、',
  '        作業ツリーの内容が基点の版と違う）。基点の版のそのテストファイルに、同じ名前のテストがない（基点にファイルがない場合を含む）。',
  '        基点の版にあるテストの名前は、基点の版の写しを変異体なしで実行して集める（テストファイルごとに 1 回）。テストの外で落ちて集めきれなければ、今回足したテストとしない。',
  '        除いたテストは、`note: <N> tests added in this change (...) fail with the mutant applied and are not counted as existing tests catching the mutant; the mutant is judged by the tests in <file>` に続けて、',
  '        `  - <テストファイル（リポジトリのルートからのパス）>: <落ちたテストの行>` の形で 1 件ずつ出す。今回足したテストと見なしたものが正しいかは、この行で確かめる。',
  '        <file> のテストが変異体で落ちなければ、kill できていない理由で 1 で終える。この変異体の既存テストの通過結果と kill の結果は、保存しない。',
  '        基点の版から変わっていないテストファイルのテスト、基点の版に同じ名前のあるテスト、HEAD の版の <file> のテスト、テストファイルを特定できない失敗、',
  '        テストに属さない失敗（読み込めないファイル、describe、フック）が 1 件でも落ちていれば、これまでどおり既存テストが捕まえた理由で止める。',
  '      理由に出したテストのテストファイルが、どれも作業ツリーで変わっていれば（基点のコミット（--base があればそのコミット、なければ HEAD）にないか、作業ツリーの内容が基点の版と違う）、',
  '        落ちたテストの行の後に `note: all catching tests are in test files changed in the working tree: <ファイル（リポジトリのルートからのパス。`, ` 区切り）>; ...` の 1 行を足す。',
  '        上の規則で除けなかったテスト（書き換えた既存のテスト、web/ のテストなど）が今回の変更で捕まえるようになったのかもしれないので、別の変異体を作る前に、そのファイルも --test に渡して確かめる。判定と終了コードは変えない。',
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
  '  省くもの: 既存テスト（HEAD の版の <file> のテストを含む）の実行と判定、既存テストの通過結果と kill の結果の保存と再利用、最後の確認（変異体なしのテストと作業ツリーの比較）、残りの見込みの表示。',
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
export const usage = (opts) => (opts?.helpFull ? fullUsage() : shortUsage());
