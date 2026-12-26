// 一時リポジトリを相手にするテストが共有する、git の実行と環境変数
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';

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

/**
 * command を非同期に実行し、終わったら spawnSync と同じ形の status・stdout・stderr を返す。
 * options は spawn のものに加えて、標準入力へ書き込む input を受け取る（渡さなければ標準入力はつながない）。
 * 一時リポジトリごとに独立したテストを並列に実行するために使う（spawnSync は、ほかのテストの進行も止める）
 */
export function spawnAsync(command, args, { input, ...options } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      ...options,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    if (input !== undefined) {
      // 標準入力を読まずに終わるコマンドへの書き込みの失敗（EPIPE）は、spawnSync と同じく結果に含めない
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
  });
}

/** runGit の非同期版 */
export async function runGitAsync(cwd, args) {
  const res = await spawnAsync('git', args, { cwd, env: GIT_TEST_ENV });
  assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  return res;
}
