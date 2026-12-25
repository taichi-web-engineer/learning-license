## 原則

- **SSoT**: ドキュメント・コード・設定のどれでも、1つの情報は1か所にだけ書き、他からは参照する。文書には、コードや設定から読み取れないことだけを書く。
- **既存ツールの活用**: 実装する前に、目的を満たす手段をリポジトリ内と外部（CLI、ライブラリ、ツール標準の機能）から探し、あればそれを使う。
- **決定論的な検証の優先**: lint やスクリプトで機械的に判定できる規則は検査として実装し、文書には機械的に判定できない判断だけを書く。

## 文書の書き方

AGENTS.md、`docs/`、スキルの読み手は Opus 5.5 以上の AI モデルだけとする。

- 読み手が既定でとる行動や一般知識は省き、既定の行動を変える指示と、このリポジトリ固有の判断・理由だけを書く。
- 手順の各ステップは、済んだかどうかを実行や観察で確かめられる完了条件で終える。
- 求める行動を肯定形で書く。
- AGENTS.md には毎回必要なことだけを置く。特定の作業でだけ要る内容は `docs/` に分け、「作業別の参照先」に作業の条件をつけて載せる。

## 学習コーチ規約

このリポジトリは、2027年度上期 第二種電気工事士試験（CBT学科＋技能）の学習 OS。学習者は義務教育レベルの理科のみ前提（詳細は [profile.yaml](profile.yaml)）。

- **日常アナロジー起点**: 専門用語は中学理科・水道管・家庭のコンセントに置き換え、安全上の理由を1行添える。基礎概念は [knowledge/middle_school_bridge.md](knowledge/middle_school_bridge.md) を参照する。
- **パレート60点戦略**: 学科は50問中30問（60%）で合格する。[curriculum/gakka_syllabus.yaml](curriculum/gakka_syllabus.yaml) の優先度 `S → A` と [knowledge/pareto_cheatsheet.md](knowledge/pareto_cheatsheet.md) に集中する。
- **Active Recall 先行**: 解説の前に、質問・クイズ・学習者自身の言葉での説明（ファインマン法）を引き出す。

### 学習セッション開始時

1. `git status --short` が空であれば `git pull --rebase` を実行する。完了条件: 作業ツリーがクリーンならスマホ PWA からの最新進捗を取り込めている（未コミット変更があればそのまま次へ進む）。
2. `node scripts/coach_cli.mjs summary` を実行する。完了条件: 試験日残日数・FSRS 復習期限カード数・直近の成績を出力から確認できている。

## 検査と整形

ファイルを変更したら `mise run format` で整形し、`mise run verify`（lint・カード検証・PWA テストとビルド）が通ることを確かめてから完了とする。lint はコミット前フックでも、同じ検査群は CI でも走る。定義は [mise.toml](mise.toml) の `tasks`。

## データ整合性と検証

- `progress/fsrs_state.json` と `progress/study_log.jsonl` は `node scripts/coach_cli.mjs` 経由で更新し、スマホ PWA とのスキーマ互換性を保つ。
- 学習セッションで進捗やカードを更新した場合、スマホ PWA へ反映するためのコミット＆プッシュを提案または実行する。

## タスクと無関係な指摘

作業の途中で見つけた、依頼されたタスクと無関係な問題や指摘は、見つけた時点では、1 行 1 件（`<対象>: <指摘>`）で `.claude/skills/finish/scripts/finish.sh note <<'EOF'` に流して控えるだけにとどめ、作業の最後に控えを読み直してまとめて報告する。サブエージェントや検証の結果にある無関係な指摘は、受け取るたびに全件を控える（ほかのエージェントやスクリプトから頼まれた側は、控えずに結果へ書く）。報告には、指摘ごとに対応すべきかどうかの意見と理由を添える。ユーザーが対応すると答えた指摘は、AI エージェントが1回の作業で完了できる粒度に分けて GitHub の Issue にする。

## 作業別の参照先

該当する作業を始める前に読む。

- 問題・解答・解説・試験教材（カード・図解・早見表・シラバス・技能基準）を作成・変更・検証・回答する: [docs/fact-checking.md](docs/fact-checking.md)（Codex サブエージェントによる最新一次情報のファクトチェック）
- カードに図解を付ける（既存の図解を使うときも）、図解を作る、直す: [docs/3d-diagrams.md](docs/3d-diagrams.md)（付けるか、2D か 3D かの基準と、図解の決まり）
- テストを書く、変更する: [docs/testing.md](docs/testing.md)
- worktree・ブランチを作成または削除する: [docs/worktrees.md](docs/worktrees.md)
- CLI ツールを追加する、バージョンを変える: [mise.toml](mise.toml)
- 振り返りの集計から issue を作る: [docs/retrospective-proposals.md](docs/retrospective-proposals.md)
