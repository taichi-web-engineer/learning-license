import { type AddressInfo, createServer } from 'node:net';
import { defineConfig, devices } from '@playwright/test';

/** OS に空いているポートを1つ選ばせる */
function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

// 並行する worktree の E2E がポートで衝突しないよう、PLAYWRIGHT_PORT が無ければ空いているポートを使う。
// Playwright は設定ファイルをワーカーでも読み直すので、本体で選んだポートを環境変数に入れ、
// 環境変数を引き継ぐワーカーにも同じポート（baseURL）を使わせる
process.env.PLAYWRIGHT_PORT ??= String(await findFreePort());
const port = Number(process.env.PLAYWRIGHT_PORT);
// vite.config.ts と同じ規則で base URL を決める（CI は GitHub Pages 用のサブパス）
const basePath = process.env.GITHUB_ACTIONS ? '/learning-license/' : '/';
const baseURL = `http://127.0.0.1:${port}${basePath}`;

const preview = `pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // 成功したテストの進捗行で出力が切り詰められ、失敗の詳細が埋もれないよう、1件ずつの進捗は人が端末で見ているときだけ出す。
  // エージェントのコマンド実行は PTY 付き（isTTY が true）でも TERM が dumb か未設定なので、TERM でも人の端末かを見分ける
  reporter:
    process.stdout.isTTY &&
    !process.env.CI &&
    process.env.TERM &&
    process.env.TERM !== 'dumb'
      ? 'list'
      : 'dot',
  use: {
    baseURL,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // 古い成果物を相手にテストしないよう、配信の前に毎回ビルドする。ビルドに失敗すればテストを1件も実行せずに止まる。
    // Playwright は webServer の stdout を捨てるので、tsc が stdout に書く型エラーが見えるようビルドの出力を stderr へ回し、
    // そのぶん vite build の出力は警告以上に絞る。
    // PLAYWRIGHT_SKIP_BUILD=1 は、同じソースを直前にビルドし終えた呼び出し元だけが渡し、二重のビルドを省く
    command:
      process.env.PLAYWRIGHT_SKIP_BUILD === '1'
        ? preview
        : `pnpm build --logLevel warn >&2 && ${preview}`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
