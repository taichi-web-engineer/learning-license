import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { parse as parseYaml } from 'yaml';
import { type ExamTargets, extractExamTargets } from './src/lib/examTargets.ts';
import { CARD_MEDIA_URL_PATTERN } from './src/lib/mediaUrl.ts';

const base = process.env.GITHUB_ACTIONS ? '/learning-license/' : '/';

function computeCardMediaHashes(cardsDir: string): Record<string, string> {
  const hashes: Record<string, string> = {};
  if (!fs.existsSync(cardsDir)) return hashes;
  for (const file of fs.readdirSync(cardsDir).sort()) {
    const full = path.join(cardsDir, file);
    if (!fs.statSync(full).isFile()) continue;
    hashes[`media/cards/${file}`] = crypto
      .createHash('sha256')
      .update(fs.readFileSync(full))
      .digest('hex')
      .slice(0, 8);
  }
  return hashes;
}

function loadExamTargets(profilePath: string): ExamTargets {
  return extractExamTargets(parseYaml(fs.readFileSync(profilePath, 'utf8')));
}

const cardMediaHashes = computeCardMediaHashes(
  path.resolve(import.meta.dirname, 'public/media/cards'),
);
const examTargets = loadExamTargets(
  path.resolve(import.meta.dirname, '../profile.yaml'),
);

export default defineConfig({
  base,
  define: {
    __CARD_MEDIA_HASHES__: JSON.stringify(cardMediaHashes),
    __EXAM_TARGETS__: JSON.stringify(examTargets),
  },
  resolve: {
    alias: {
      '@cards': path.resolve(import.meta.dirname, '../data/cards'),
      '@data': path.resolve(import.meta.dirname, '../data'),
    },
  },
  server: {
    fs: {
      allow: [path.resolve(import.meta.dirname, '..')],
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: '第二種電気工事士 学習ドリル',
        short_name: '電工2種',
        description: '第二種電気工事士 学科・技能の暗記ドリル',
        theme_color: '#f5f7fa',
        background_color: '#f5f7fa',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base,
        scope: base,
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,json}'],
        importScripts: ['sw-cleanup.js'],
        runtimeCaching: [
          {
            urlPattern: CARD_MEDIA_URL_PATTERN,
            handler: 'CacheFirst',
            options: {
              cacheName: 'card-media-cache-v2',
              expiration: {
                maxEntries: 300,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
});
