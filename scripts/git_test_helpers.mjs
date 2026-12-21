// 一時リポジトリを相手にするテストが共有する、git の実行と環境変数
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// 引き継がない環境変数。git がコミット前フックに渡す変数は、一時リポジトリではなくこのリポジトリを操作させる。
// NODE_TEST_CONTEXT があると、スクリプトの中の node:test の run() が入れ子と見なして何も実行しない
const DROPPED_ENV_VARS = [
  ...spawnSync('git', ['rev-parse', '--local-env-vars'], {
    encoding: 'utf8',
  }).stdout.split('\n'),
  'NODE_TEST_CONTEXT',
];

/** git とテスト対象のスクリプトに渡す環境変数 */
export const GIT_TEST_ENV = {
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

/** cwd で git を実行して結果を返す。失敗したらテストを落とす */
export function runGit(cwd, args) {
  const res = spawnSync('git', args, {
    cwd,
    env: GIT_TEST_ENV,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  return res;
}
