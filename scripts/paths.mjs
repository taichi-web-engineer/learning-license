// scripts/ の CLI が読み書きするリポジトリ内のパス
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const CARDS_DIR = path.join(ROOT, 'data', 'cards');
export const MEDIA_PROMPTS_PATH = path.join(ROOT, 'data', 'media_prompts.json');
// PWA のプロジェクト。scripts/ が読む依存（node_modules）もここにある
export const WEB_DIR = path.join(ROOT, 'web');
export const WEB_PUBLIC_DIR = path.join(WEB_DIR, 'public');
// カードの answerMedia が指す WebP 画像の置き場
export const CARD_MEDIA_DIR = path.join(WEB_PUBLIC_DIR, 'media', 'cards');
