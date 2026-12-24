import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

// scripts/render_animation.mjs が --config で渡す設定。配信・フォント・ロケールは E2E と同じにし、
// 検査（*.spec.ts）の代わりに図解の PNG の書き出しだけを実行する
export default defineConfig({
  ...baseConfig,
  testMatch: 'render-animation.capture.ts',
  // E2E の失敗記録（test-results/）を、書き出しの開始時に消さないよう分ける
  outputDir: '../tmp/render_animation/test-results',
});
