---
name: active-quiz
description: 学習者にクイズ・弱点演習・ファインマン対話を行い、回答結果からFSRS復習スケジュールと弱点ノートを更新する。
---

# Active Quiz（適応型検索練習）

## 手順
1. `node scripts/coach_cli.mjs next --limit 5`（単元指定があれば `--deck <deckId>`）で優先出題カードを取得する。
2. **1問ずつ出題する**（答えやヒントを先に出さない）。選択肢はシャッフルして提示する。
3. 学習者が回答したら即座にフィードバックする：
   - 正誤と正解の根拠を**中学理科・水道管・家庭のコンセントの例え**で簡潔に説明
   - 誤答の場合は「なぜその選択肢が間違いか」と「安全上の理由」を1行添える
   - 誤答または自信が曖昧な概念には、必要に応じて「自分の言葉で1文で説明してみて」とファインマン確認を挟む
4. 回答結果に応じて FSRS 評価（`again`=1, `hard`=2, `good`=3, `easy`=4）を決め、以下を実行する：
   ```bash
   node scripts/coach_cli.mjs review --card <cardId> --rating <1|2|3|4> --source ai-chat
   ```
5. `again`（1）だった場合、`knowledge/error_notebook.md` に日付・カードID・原因タグ（知識不足 / 引っかけ / 計算ミス / 図記号混同）・再発防止の1行を追記する。
6. 指定問題数（デフォルト5問）が終わったら正答率と次回復習日をまとめて報告する。

## 完了基準
- 出題した全カードのレビュー結果が `progress/fsrs_state.json` と `progress/study_log.jsonl` に記録され、誤答があれば `knowledge/error_notebook.md` に反映されていること。
