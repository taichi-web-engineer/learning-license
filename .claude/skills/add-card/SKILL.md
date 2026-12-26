---
name: add-card
description: 過去問で間違えた問題や覚えにくい知識をFSRS暗記カードとして追加し、スマホPWAとAIの両方で反復できるようにする。
---

# Add Card（弱点カード自動生成）

## 手順

1. 提供された誤答内容・写真・過去問トピックを分析し、1知識＝1カードに分解する（複数論点を含む問題は2〜3枚に分ける）。完了条件: 追加するカード一覧の論点が1枚につき1つに絞られている。
2. `data/cards/` 内の既存カード（デッキの置き方は 1 ファイルの `<deck>.json` か、カード単位に分けた `<deck>/`。[scripts/decks.mjs](../../../scripts/decks.mjs) の冒頭）を確認し、既存カードと重複しない追加先デッキ（既定は [data/cards/custom.json](../../../data/cards/custom.json)）と一意な `id`（例: `custom-001`）を決める。完了条件: 論点と `id` の一意性を確認できている。
3. [web/src/types.ts](../../../web/src/types.ts) の `CardItem` / `AnswerMedia`（`deckId`・`deckTitle` はデッキ単位のためカード要素からは省く）に沿って対象デッキへ追記する（`<deck>.json` なら `cards` 配列の末尾、`<deck>/` なら `<deck>/<id>.json` を新しく作る。カードはファイル名順に並ぶ）。このリポジトリ固有の記述規約は次の通り。
   - 4択カード（`type: "choice"`）は `choices[0]` に正解を置き、`answerIndex: 0` とする（PWA 表示時にシャッフルされる）
   - `explanation` は安全上の理由・引っかけポイントを含む2〜3文とし、`EM-EEF`・`VVF`・`VE` のようなアルファベット略語を含む場合は、すべてのアルファベットが何の略かを明記する（`E` 管・`C` 管・`R`/`S`/`T` のように規格上の語源規定がない記号は、推測で英単語を当てず規格上の記号である旨を書く）。`analogy` は中学理科・日常イメージの1行とする
   - 既存の `web/public/media/` 画像が適合すれば `answerMedia` を付ける。図解（[web/src/types.ts](../../../web/src/types.ts) の `ANSWER_ANIMATION_IDS`）は、[docs/3d-diagrams.md](../../../docs/3d-diagrams.md) の「図解の基準」を満たし、設問と同じ条件を見せるものだけを付ける
   完了条件: 新規カードが対象デッキ（`<deck>.json` または `<deck>/<id>.json`）に追記されている。
4. [docs/fact-checking.md](../../../docs/fact-checking.md) に沿って、追加したカードの設問・選択肢・正解・解説・略語展開（画像があれば画像も含む）を Codex サブエージェントで最新の一次情報と照合し、誤りを修正する。完了条件: 追加した全カードについて `誤り・修正要` が 0 件になり、`要確認` があればユーザーへ明示できている。
5. [knowledge/error_notebook.md](../../../knowledge/error_notebook.md) の「誤答・弱点ログ」先頭に誤答原因と再発防止メモを追記する。完了条件: 誤答ノートに該当エントリが追加されている。
6. `node scripts/coach_cli.mjs validate` を実行する。完了条件: 終了コード 0 で `"ok": true` が出力されている。
7. 追加完了後、スマホ PWA へ反映するための `git add` / `commit` / `push` を提案し、許可があれば実行する。完了条件: ユーザーへ同期案内（または許可後のプッシュ）が完了している。
