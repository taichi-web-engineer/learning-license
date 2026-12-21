import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PLAYWRIGHT_PORT ?? 4179);
// vite.config.ts と同じ規則で base URL を決める（CI は GitHub Pages 用のサブパス）
const basePath = process.env.GITHUB_ACTIONS ? '/learning-license/' : '/';
const baseURL = `http://127.0.0.1:${port}${basePath}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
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
    // そのぶん vite build の出力は警告以上に絞る
    command: `pnpm build --logLevel warn >&2 && pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
