// scripts/ のファイル検査 CLI が共有する、対象ファイルの収集と実行・終了コード処理。
// 違反があれば終了コード 1、検査自体の失敗は 2 で終わる。
import { glob } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './paths.mjs';

/**
 * directory 内で pattern に一致し excludeFile に当たらないファイル一覧を返す。
 * 対象の移動や改名で何も検査しないまま通ることを防ぐため、0 件なら例外を投げる。
 */
export async function matchTargetFiles(directory, pattern, excludeFile) {
  const matched = (
    await Array.fromAsync(glob(pattern, { cwd: directory }))
  ).filter((file) => !excludeFile(file));
  if (matched.length === 0) {
    throw new Error(`${pattern} に当たるファイルがない`);
  }
  return matched;
}

/**
 * lintFn の実行結果（違反一覧）を標準エラー出力へ出し、違反ありは終了コード 1、例外は 2 にする。
 */
export async function executeLint(lintFn) {
  try {
    const violations = await lintFn();
    for (const violation of violations) {
      console.error(violation);
    }
    if (violations.length > 0) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 2;
  }
}

/**
 * 引数のディレクトリ（省略時は defaultDirectory）を lintFn で検査し、
 * 違反を標準エラー出力へ出して終了コードを設定する。
 */
export async function runLintCli(defaultDirectory, lintFn) {
  await executeLint(() => {
    const directory = path.resolve(ROOT, process.argv[2] ?? defaultDirectory);
    return lintFn(directory);
  });
}
