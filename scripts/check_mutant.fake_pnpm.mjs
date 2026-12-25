#!/usr/bin/env node

/**
 * check_mutant_test_helpers.mjs の createFixture が PATH に置く偽の pnpm。`pnpm --dir <web> run <script> [args]`、`pnpm --dir <web> exec vitest run [args]`（run test と同じに扱う）、
 * `pnpm --dir <web> exec jscpd [args]`、`pnpm --dir <web> exec tsc [args]` だけを受け、
 * web/package.json の scripts の test:e2e（Playwright）・test（vitest）・build のうち、check_mutant.mjs が使う部分をまねる。
 *
 * - テストファイルは `{ テスト名: 通れば真を返す関数 }` を default export する ES モジュール。
 *   関数が文字列を返せば、それを失敗の文言（複数行にできる）として落ちたものとする。
 *   test:e2e は e2e/ の *.spec.ts を、test は src/ の *.test.ts を実行し、本物と同じ形の JSON のレポートを書く。
 *   本物と同じく、test:e2e は --list でもテストファイルを読み込み（テストは実行しない）、
 *   test は `--exclude <file>`（複数回指定できる）のファイルを実行せず、実行するファイルがなければ --passWithNoTests がない限り失敗する。
 *   本物と同じく、絞り込みの引数（- で始まらず、--exclude の値でもない引数）があれば、test:e2e はそれを正規表現として絶対パスに当て、
 *   test はそれを web/ からの相対パスが含むかを見て、どれかに当たるファイルだけを実行する
 *   （run test は、本物の scripts の test と同じく絞り込みの src を先に持つので、絞り込みを足しても全テストを実行する）。
 * - src/ のテストファイルが `unhandled`（真を返す関数）を export していれば、test はレポートに失敗を載せずに 1 で終える
 *   （本物の vitest が、テストに属さない未処理の例外を扱う形）。
 * - src/ のテストファイルが `fileError`（エラーの文言か空文字列を返す関数）を export していて、文言が返れば、test はテストの結果に加えて
 *   そのファイルを失敗とし、文言を message に載せる（本物の vitest が、ファイル直下のフックの失敗を扱う形）。
 * - build は src/calc.mjs を読み込めることを確かめて dist/ に写す。e2e/ のテストは dist/ を読む。
 *   test:e2e は、本物（web/playwright.config.ts）と同じく、PLAYWRIGHT_SKIP_BUILD が 1 でなければテストの前に build と同じことを行う
 *   （--list では行わない）。1 なら、ビルドし直すまでソースの変更がテストに反映されない。
 * - exec jscpd は、scripts/ に `// duplicated` を含む .mjs が 2 つ以上あれば、渡された引数とそのファイルを出して 1 で終える（FAKE_PNPM_LOG には残さない）。
 * - exec tsc は、引数に tsconfig.e2e.json があれば e2e/ の、なければ src/ の .ts・.tsx のうち `// type error` を含むものがあれば、
 *   渡された引数とそのファイルを出して 2 で終える（FAKE_PNPM_LOG には残さない）。
 * - FAKE_PNPM_LOG のファイルに、呼ばれた script と LOGGED_FLAGS の引数を呼ばれた順に残す。絞り込みの引数があれば `only=<引数>` も残す。
 *   exec vitest run は、script を `exec-vitest` として残す。
 *   test:e2e の行には、PLAYWRIGHT_SKIP_BUILD があれば `PLAYWRIGHT_SKIP_BUILD=<値>` も残す。
 * - FAKE_PNPM_EXIT_ZERO の script は、テストが落ちても 0 で終える（レポートと終了コードが食い違う実行をまねる）。
 * - FAKE_PNPM_SILENT があれば、失敗しても何も出力しない。
 * - FAKE_PNPM_IGNORE_EXCLUDE があれば、test は --exclude のファイルも実行する（glob が当たらなかった実行をまねる）。
 * - FAKE_PNPM_LOG に残す行が FAKE_PNPM_SIGTERM と同じ実行は、始める前に呼び出し元（check_mutant.mjs）へ SIGTERM を送る。
 */

import {
  appendFileSync,
  cpSync,
  globSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , dirFlag, web, runWord, ...rest] = process.argv;
// exec vitest run は、run test と同じ引数の並びにする
const execVitest =
  runWord === 'exec' && rest[0] === 'vitest' && rest[1] === 'run';
const [script, ...args] = execVitest ? ['test', ...rest.slice(2)] : rest;
if (dirFlag === '--dir' && runWord === 'exec' && script === 'jscpd') {
  jscpd();
}
if (dirFlag === '--dir' && runWord === 'exec' && script === 'tsc') {
  tsc();
}
if (dirFlag !== '--dir' || (runWord !== 'run' && !execVitest)) {
  console.error(`fake pnpm: unsupported arguments: ${process.argv.slice(2)}`);
  process.exit(2);
}
const LOGGED_FLAGS = ['--list', '--forbid-only', '--exclude'];
// 絞り込みの引数
const filters = args.filter(
  (arg, i) => !arg.startsWith('-') && args[i - 1] !== '--exclude',
);
const logLine = [
  execVitest ? 'exec-vitest' : script,
  ...filters.map((filter) => `only=${filter}`),
  ...args.filter((arg) => LOGGED_FLAGS.includes(arg)),
  ...(script === 'test:e2e' && process.env.PLAYWRIGHT_SKIP_BUILD !== undefined
    ? [`PLAYWRIGHT_SKIP_BUILD=${process.env.PLAYWRIGHT_SKIP_BUILD}`]
    : []),
].join(' ');
appendFileSync(process.env.FAKE_PNPM_LOG, `${logLine}\n`);
// bin の pnpm は sh から exec されるので、親プロセスが check_mutant.mjs
if (process.env.FAKE_PNPM_SIGTERM === logLine) {
  process.kill(process.ppid, 'SIGTERM');
}
const list = args.includes('--list');

function jscpd() {
  const root = path.dirname(web);
  const clones = globSync('scripts/*.mjs', { cwd: root })
    .filter((file) =>
      readFileSync(path.join(root, file), 'utf8').includes('// duplicated'),
    )
    .sort();
  if (clones.length < 2) process.exit(0);
  console.log(
    `${['fake jscpd', ...args].join(' ')}: clone found in ${clones.join(' ')}`,
  );
  process.exit(1);
}

function tsc() {
  const dir = args.includes('tsconfig.e2e.json') ? 'e2e' : 'src';
  const broken = globSync(`${dir}/**/*.{ts,tsx}`, { cwd: web })
    .filter((file) =>
      readFileSync(path.join(web, file), 'utf8').includes('// type error'),
    )
    .sort();
  if (broken.length === 0) process.exit(0);
  console.log(
    `${['fake tsc', ...args].join(' ')}: type error in ${broken.join(' ')}`,
  );
  process.exit(2);
}

// テストに属さない未処理の例外があったら真
let unhandledError = false;

/** file を読み込み、テストを実行する関数を返す。読み込めなければ例外を投げる */
async function loadFile(file) {
  const {
    default: tests,
    unhandled,
    fileError,
  } = await import(pathToFileURL(file));
  /** [テスト名, 失敗（文言 message と、それにフレームが続く stack。通れば null）] の並びを返す。ファイル単位のエラーの文言（なければ空文字列）を loadFile.fileError に入れる */
  return () => {
    loadFile.fileError = fileError?.() ?? '';
    if (unhandled?.()) unhandledError = true;
    return Object.entries(tests).map(([name, passes]) => {
      const passed = passes();
      if (passed && typeof passed !== 'string') return [name, null];
      const message = passed || `Error: ${name} が落ちた`;
      return [name, { message, stack: `${message}\n    at ${file}:1:1` }];
    });
  };
}

async function playwright() {
  if (!list && process.env.PLAYWRIGHT_SKIP_BUILD !== '1') await build();
  const rootDir = path.join(web, 'e2e');
  const report = { config: { rootDir }, suites: [], errors: [] };
  for (const file of globSync('*.spec.ts', { cwd: rootDir })) {
    if (
      filters.length > 0 &&
      !filters.some((f) => new RegExp(f, 'gi').test(path.join(rootDir, file)))
    ) {
      continue;
    }
    let runTests;
    try {
      runTests = await loadFile(path.join(rootDir, file));
    } catch (err) {
      // 本物は、読み込めないファイルがあると suites を空にする
      report.suites = [];
      report.errors.push({ message: `Error: ${err.message}` });
      break;
    }
    // 本物と同じく、--list ではテストを読み込むだけで実行しない
    const results = list ? [] : runTests();
    const specs = results.map(([title, failure]) => ({
      title,
      ok: !failure,
      tests: [
        {
          status: failure ? 'unexpected' : 'expected',
          results: [
            failure
              ? {
                  status: 'failed',
                  // 本物と同じく、stack は文言にフレームが続く
                  error: failure,
                }
              : { status: 'passed' },
          ],
        },
      ],
    }));
    // テストは describe の中に置く（本物は describe を入れ子の suites にする）
    report.suites.push({
      title: file,
      file,
      specs: [],
      suites: [{ title: 'describe', file, specs, suites: [] }],
    });
  }
  writeFileSync(
    process.env.PLAYWRIGHT_JSON_OUTPUT_FILE,
    JSON.stringify(report),
  );
  return (
    report.errors.length === 0 &&
    report.suites.every((suite) => suite.suites[0].specs.every((s) => s.ok))
  );
}

/**
 * 本物と同じく、--exclude の値 pattern を web/ からの相対パス name に当てる glob として読む。path.matchesGlob は `\\` によるエスケープを扱わないので、
 * エスケープのある pattern は、エスケープを外した文字どおりのパスとして比べる
 */
function isExcluded(name, pattern) {
  if (process.env.FAKE_PNPM_IGNORE_EXCLUDE) return false;
  return pattern.includes('\\')
    ? name === pattern.replace(/\\(.)/g, '$1')
    : path.matchesGlob(name, pattern);
}

async function vitest() {
  const testResults = [];
  const excluded = args.filter((_, i) => args[i - 1] === '--exclude');
  // 本物の scripts の test（vitest run src）は、絞り込みの src を先に持つ
  const pathFilters = execVitest ? filters : ['src', ...filters];
  for (const file of globSync('src/**/*.test.ts', { cwd: web })) {
    const name = path.join(web, file);
    if (excluded.some((pattern) => isExcluded(file, pattern))) continue;
    if (!pathFilters.some((f) => file.includes(f))) continue;
    try {
      const results = (await loadFile(name))();
      testResults.push({
        name,
        status:
          loadFile.fileError || results.some(([, failure]) => failure)
            ? 'failed'
            : 'passed',
        message: loadFile.fileError,
        assertionResults: results.map(([fullName, failure]) => ({
          fullName,
          status: failure ? 'failed' : 'passed',
          failureMessages: failure ? [failure.stack] : [],
        })),
      });
    } catch (err) {
      testResults.push({
        name,
        status: 'failed',
        message: err.message,
        assertionResults: [],
      });
    }
  }
  const outputFile = args.find((arg) => arg.startsWith('--outputFile='));
  writeFileSync(
    outputFile.slice('--outputFile='.length),
    JSON.stringify({ testResults }),
  );
  // 本物と同じく、実行するテストファイルがなければ --passWithNoTests がない限り失敗する
  if (testResults.length === 0) return args.includes('--passWithNoTests');
  return (
    !unhandledError && testResults.every(({ status }) => status === 'passed')
  );
}

async function build() {
  await import(pathToFileURL(path.join(web, 'src/calc.mjs')));
  cpSync(path.join(web, 'src/calc.mjs'), path.join(web, 'dist/calc.mjs'));
  return true;
}

const SCRIPTS = { 'test:e2e': playwright, test: vitest, build };
if (!SCRIPTS[script]) {
  console.error(`fake pnpm: unknown script: ${script}`);
  process.exit(2);
}
const ok = await SCRIPTS[script]().catch((err) => {
  if (!process.env.FAKE_PNPM_SILENT) console.error(err.message);
  return false;
});
process.exit(ok || process.env.FAKE_PNPM_EXIT_ZERO === script ? 0 : 1);
