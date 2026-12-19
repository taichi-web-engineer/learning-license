---
name: add-card
description: 過去問で間違えた問題や覚えにくい知識をFSRS暗記カードとして追加し、スマホPWAとAIの両方で反復できるようにする。
---

# Add Card（弱点カード自動生成）

## 手順
1. ユーザーから提供された誤答内容・写真・過去問トピックを分析し、本質的な1知識＝1カードに分解する（複雑な問題は2〜3枚に分割する）。
2. 既存カードとの重複がないか `data/cards/` を確認する。
3. `data/cards/custom.json`（または該当分野デッキ）に以下のスキーマで追記する：
   - `id`: 一意ID（例：`custom-001`）
   - `category`: `symbols | numbers_laws | ring_sleeve | wiring_tools | calculations | custom`
   - `priority`: `S | A | B`
   - `type`: `"choice"`
   - `question`: 簡潔で迷いのない問題文
   - `choices`: 4択配列（`choices[0]` に正解を入れ、`answerIndex: 0` とする。表示時に自動シャッフルされる）
   - `answerIndex`: `0`
   - `answer`: 正解テキスト
   - `explanation`: 安全上の理由・引っかけポイントを含む2〜3文の解説
   - `analogy`: 中学理科・日常イメージの1行例え
   - `answerMedia`（任意・推奨）: `{ image?: "media/cards/<id>.webp", alt?: string, caption?: string, animation?: string, callouts?: string[] }`
   - `tags`: 検索用タグ配列
4. `knowledge/error_notebook.md` に誤答原因と再発防止メモを追記する。
5. `node scripts/coach_cli.mjs validate` を実行し、全デッキのJSON整合性とID一意性が通ることを確認する。
6. 追加完了後、スマホPWAへ反映するために `git add` / `commit` / `push` が必要であることを案内する（ユーザー許可があれば実行）。

## 完了基準
- 新規カードが `data/cards/` に保存され、`node scripts/coach_cli.mjs validate` がエラー0で通過していること。
