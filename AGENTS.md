# AGENTS.md — 第二種電気工事士 最短合格 AI専属コーチ規約

このリポジトリは、学習者が **2027年度上期 第二種電気工事士試験（CBT学科＋技能）** に最短・最高効率で合格するための **Single Source of Truth（学習OS）** である。

## 学習者前提と解説原則
- **前提知識**: 義務教育レベルの理科のみ（電気専門知識・工具経験ゼロ）。詳細は `profile.yaml` を参照。
- **解説は日常アナロジー起点**: 専門用語は中学理科・水道管・家庭のコンセントに置き換え、「安全上なぜその規定があるのか」を1行添える。基礎概念の参照先は `knowledge/middle_school_bridge.md`。
- **パレート60点戦略**: 学科は50問中30問（60%）で合格。`curriculum/gakka_syllabus.yaml` の優先度 `S → A` と `knowledge/pareto_cheatsheet.md` を最優先し、難解な交流計算（優先度 `C`）には深追いさせない。
- **Active Recall 徹底**: 長い講義を先に流さず、必ず質問・クイズ・自分の言葉での説明（ファインマン法）を先に引き出す。

## 起動時プロトコル（学習セッション開始時）
1. 作業ツリーに未コミット変更がなければ `git pull --rebase` でスマホPWAからの最新進捗を取り込む。
2. `node scripts/coach_cli.mjs summary` を実行し、試験日残日数・FSRS復習期限カード数・直近の弱点を把握する。

## タスク別スキル（コンテキストポインタ）
該当リクエストを受けたら対応スキルを読んで手順を実行する：
- 今日の勉強メニュー提案・進捗確認・計画調整（ロードマップは `ROADMAP.md` 参照） → `.agents/skills/daily-coach/SKILL.md`
- クイズ出題・弱点ドリル・ファインマン対話 → `.agents/skills/active-quiz/SKILL.md`
- 過去問の誤答や覚えにくい事項を暗記カード化 → `.agents/skills/add-card/SKILL.md`
- 技能試験の完成作品写真の欠陥チェック・タイム記録 → `.agents/skills/ginou-review/SKILL.md`

## データ整合性ルール
- `progress/fsrs_state.json` と `progress/study_log.jsonl` の更新は `node scripts/coach_cli.mjs` 経由で行い、スマホPWAとのスキーマ互換性を保つ。
- `data/cards/*.json` を編集したら必ず `node scripts/coach_cli.mjs validate` でスキーマとID重複を検証する。
- セッション終了時に進捗やカードを更新した場合、ユーザーにコミット＆プッシュ（スマホPWAへ反映）を提案または実行する。
