# 残り78問の実物画像生成＆PWA反映 ハンドオフガイド

新しいスレッドから残りの実物画像生成・反映作業をそのまま再開するための手順書です。

## 現在の完了状況
- **一画面レイアウト（図解 → 説明 → 実物）**：完了（`web/src/components/AnswerMediaPanel.tsx` / `StudyView.tsx`）
- **インタラクティブ・SVGアニメーション**：全27種実装済み、49問に紐付け済み
- **実物画像（`web/public/media/cards/<id>.webp`）**：12枚生成済み（`sym-002, 003, 004, 005, 010, 017`, `rs-001, 016`, `wt-001, 005`, `law-003`, `calc-008`）。関連5問（`rs-011, 013`, `law-004, 020`, `calc-007`）は暫定共用中。
- **残り固有画像（78問）**：全件の日本JIS準拠プロンプト・キャプション・チェックポイントを `data/media_prompts.json` に定義済み。

## 1. 未生成カード一覧を確認する
```bash
node scripts/apply_media.mjs --status
```

## 2. 画像を生成する（2つの方法）

### 方法A：Antigravity の新規スレッドで自動生成（クォータ回復後）
新規スレッドで次のように指示するだけです：
> `data/MEDIA_HANDOFF.md` を読んで、未生成カードの画像を `data/media_prompts.json` を使って生成・検品し、`scripts/apply_media.mjs` で反映してプッシュして。

※一度に大量並列すると 429 になりやすいため、4〜5枚ずつのバッチ生成が安定します。

### 方法B：Codex で生成して取り込む
1. `data/media_prompts.json` の各 `cardId` に対応する `prompt` を使い、`<cardId>.png` または `<cardId>.jpg`（例：`sym-001.png`）として任意の作業フォルダ（例：`raw_images/`）へ保存する。
2. 次の1コマンドで 800px WebP 圧縮・`web/public/media/cards/` へ配置・`data/cards/*.json` への自動紐付け・`validate` を一括実行する：
   ```bash
   node scripts/apply_media.mjs raw_images
   ```
   ※一部デッキだけ先に生成して段階的に何度も実行できます（既存の `animation` 等は自動で保持されます）。

## 3. 反映・検証・デプロイ
```bash
node scripts/coach_cli.mjs validate
pnpm --dir web test
GITHUB_ACTIONS=true pnpm --dir web build
git add data/cards web/public/media/cards
git commit -m "feat(media): add real-world answer images"
git push
```
※ `main` にプッシュすると `.github/workflows/deploy-pages.yml` が自動で GitHub Pages PWA を再ビルド＆デプロイします。
