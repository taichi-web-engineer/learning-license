// scripts/ の CLI が読み書きするリポジトリ内のパス
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
// データ（data/・progress/・profile.yaml・カードの画像・tmp/raw_images/）の置き場のルート。
// 実データを書き換えずに CLI を試せるよう、環境変数 COACH_ROOT で差し替えられる
export const DATA_ROOT = process.env.COACH_ROOT
  ? path.resolve(process.env.COACH_ROOT)
  : ROOT;
export const DATA_DIR = path.join(DATA_ROOT, 'data');
export const CARDS_DIR = path.join(DATA_DIR, 'cards');
// PWA がビルドに取り込むカード。COACH_ROOT では動かない
export const BUNDLED_CARDS_DIR = path.join(ROOT, 'data', 'cards');
export const MEDIA_PROMPTS_DIR = path.join(DATA_DIR, 'media_prompts');
export const PROGRESS_DIR = path.join(DATA_ROOT, 'progress');
// PWA のプロジェクト。scripts/ が読む依存（node_modules）もここにあるので、COACH_ROOT では動かさない
export const WEB_DIR = path.join(ROOT, 'web');
// カードの answerMedia.image が指すファイルの基準。画像は apply_media.mjs がカードの answerMedia と
// 対で書き込み、validate がその対を確かめるので、カードと同じ DATA_ROOT の側に置く
export const WEB_PUBLIC_DIR = path.join(DATA_ROOT, 'web', 'public');
// カードの answerMedia が指す WebP 画像の置き場
export const CARD_MEDIA_DIR = path.join(WEB_PUBLIC_DIR, 'media', 'cards');
