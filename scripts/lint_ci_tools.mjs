#!/usr/bin/env node
// mise.toml の [tools] と、CI（.github/workflows/ci.yml）の install_args が入れるツールを突き合わせる。
// CI は install_args に並べたツールだけを入れ、足りないツールの自動導入も止めている。作業ブランチの PR では CI が
// 動かないので、検査が使い始めたツールの入れ忘れは、develop → main の PR で初めて落ちる。
//
// - [tools] の各ツールが、install_args か、下の「CI に入れないツール」の一覧のどちらか一方にあること
// - install_args と一覧に、[tools] にない名前が残っていないこと
//
// 一覧に載っているツールを lint:* や検査が新しく使い始めた形は、どのタスクがどのツールを呼ぶかを静的に決められないため、
// この検査では止まらない（finish スキルのレビューに任せる）。
// .github/workflows/deploy-pages.yml の install_args は、ビルドに要るものだけを入れる別の用途なので対象にしない。
// 引数でリポジトリのルートの代わりに検査するディレクトリを渡せる（テスト用）。
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { runLintCli } from './lint_cli.mjs';
import { ROOT, WEB_DIR } from './paths.mjs';

// scripts/ は package.json を持たないため、依存は web/ の devDependencies から読む
const requireFromWeb = createRequire(path.join(WEB_DIR, 'package.json'));
const { parse: parseToml } = requireFromWeb('smol-toml');
const { parse: parseYaml } = requireFromWeb('yaml');

const CI_WORKFLOW = '.github/workflows/ci.yml';
const SELF = path.relative(ROOT, import.meta.filename);

// CI に入れないツール。CI が実行する検査（ci.yml の steps）から使い始めるときは、ここから消して install_args に足す
const NOT_IN_CI = [
  // finish スキルのレビュー（finish.sh の codex review）と手元のファクトチェック（scripts/fact_check.sh）でだけ使う。どちらのテストも mise をスタブにして codex を呼ばない
  'codex',
  // 手元のコミット前フック（lefthook.yml。.config/wt.toml が worktree の作成時に lefthook install する）でだけ使う
  'lefthook',
];

// ci.yml の全ジョブの step が install_args で入れるツール名（--locked などのオプションは除く）
function ciInstalledTools(workflow) {
  return Object.values(workflow.jobs ?? {})
    .flatMap((job) => job.steps ?? [])
    .flatMap((step) => step.with?.install_args?.split(/\s+/) ?? [])
    .filter((arg) => arg !== '' && !arg.startsWith('-'));
}

async function lint(directory) {
  const read = (file) => readFile(path.join(directory, file), 'utf8');
  const tools = Object.keys(parseToml(await read('mise.toml')).tools ?? {});
  const installed = ciInstalledTools(parseYaml(await read(CI_WORKFLOW)));
  const stale = (names, where) =>
    names
      .filter((name) => !tools.includes(name))
      .map(
        (name) =>
          `${where}の「${name}」が mise.toml の [tools] にない（消したツールなら、ここからも消す）`,
      );
  return [
    ...tools
      .filter((name) => !installed.includes(name) && !NOT_IN_CI.includes(name))
      .map(
        (name) =>
          `mise.toml の [tools] の「${name}」が、${CI_WORKFLOW} の install_args にも ${SELF} の NOT_IN_CI にもない（CI が実行する検査で使うなら install_args に、使わないなら理由を添えて NOT_IN_CI に足す）`,
      ),
    ...stale(installed, `${CI_WORKFLOW} の install_args `),
    ...stale(NOT_IN_CI, `${SELF} の NOT_IN_CI `),
    ...NOT_IN_CI.filter((name) => installed.includes(name)).map(
      (name) =>
        `「${name}」が ${CI_WORKFLOW} の install_args と ${SELF} の NOT_IN_CI の両方にある（CI に入れるなら NOT_IN_CI から消す）`,
    ),
  ];
}

await runLintCli(ROOT, lint);
