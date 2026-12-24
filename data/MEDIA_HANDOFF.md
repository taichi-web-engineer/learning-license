# 全90問の実物画像生成＆PWA反映 完了ガイド

全90カードの固有実物画像（日本JIS準拠・目視検品済み）の生成・反映が完了しました。今後カードを追加した際に同じフローで画像生成・反映するための手順書として残しています。

## 現在の完了状況

- **一画面レイアウト（図解 → 説明 → 実物）**：完了（`web/src/components/AnswerMediaPanel.tsx` / `StudyView.tsx`）
- **インタラクティブ・SVGアニメーション**：全27種実装済み、49問に紐付け済み
- **実物画像（`web/public/media/cards/<id>.webp`）**：**全90問 固有画像 100% 完了（90 / 90枚）**
- **新規カード追加用の自動生成CLI**：`scripts/generate_media.mjs`（`.env.local` の `GEMINI_API_KEY` を使用して `4:3` 画像を生成、`--ref` によるリファレンス参照にも対応）

## 1. 未生成カード一覧を確認する

```bash
node scripts/apply_media.mjs --status
```

## 2. 画像を生成する（2つの方法）

### 方法A：Antigravity の新規スレッドで自動生成（クォータ回復後）

新規スレッドで次のように指示するだけです：
> `data/MEDIA_HANDOFF.md` を読んで、未生成カードの画像を `data/media_prompts/` を使って生成・検品し、`scripts/apply_media.mjs` で反映してプッシュして。

※一度に大量並列すると 429 になりやすいため、4〜5枚ずつのバッチ生成が安定します。

### 方法B：Codex で生成して取り込む

1. `node scripts/coach_cli.mjs show --ids <cardId,...>` の出力に含まれる `mediaPrompt.prompt`（共通スタイル展開済み）を使い、`<cardId>.png` または `<cardId>.jpg`（例：`sym-001.png`）として任意の作業フォルダ（例：`tmp/raw_images/`）へ保存する。

2. 次の1コマンドで 800px WebP 圧縮・`web/public/media/cards/` へ配置・`data/cards/*.json` への自動紐付け・`validate` を一括実行する：

   ```bash
   node scripts/apply_media.mjs tmp/raw_images
   ```

   ※1枚だけ差し替えるときは、フォルダの代わりに画像ファイルを直接渡せます（例：`node scripts/apply_media.mjs tmp/raw_images/law_012_1798068218991.jpg`）。同じフォルダのほかの画像は反映されません。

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
