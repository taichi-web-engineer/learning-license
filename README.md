# 第二種電気工事士 最短合格 学習OS（2027年度上期）

学習科学（**Active Recall** × **FSRS間隔反復** × **パレート60点戦略** × **意図的練習**）と **AIエージェント専属コーチ** を1つのリポジトリに統合した学習システムです。

## 全体構成

| パス | 役割 |
| :--- | :--- |
| `ROADMAP.md` | **2027上期 合格までの全体ロードマップ＆完了チェックリスト** |
| `AGENTS.md` / `.agents/skills/` | AIエージェント用の専属コーチ規約・スキル（今日のメニュー・クイズ・カード追加・技能写真欠陥チェック） |
| `profile.yaml` | 2027上期CBT・技能の目標日、義務教育レベル前提の解説方針 |
| `curriculum/` | 学科シラバス（優先度S/A/B/C）、技能13候補問題、重大欠陥チェックリスト |
| `knowledge/` | 中学理科ブリッジ解説、パレート暗記チートシート、AI自動更新の誤答原因ノート |
| `data/cards/` | 初期厳選90問の暗記・4択ドリル（配線図SVG・法令数値・リングスリーブ・工具施工・厳選計算）＋自分専用追加カード |
| `progress/` | スマホPWAとAIエージェントが双方向同期する FSRS状態（`fsrs_state.json`）と履歴（`study_log.jsonl`） |
| `scripts/coach_cli.mjs` | AIエージェント＆ローカル用の集計・FSRSレビュー・カード検証CLI |
| `web/` | スマホ対応のオフラインFSRS暗記＆CBTドリルPWA（GitHub Pages自動デプロイ対応） |

---

## 初回セットアップ（3分）

### 1. GitHub Pages を有効化する（スマホPWA公開）

1. このリポジトリを `main` にプッシュする
2. GitHub のリポジトリページ → **Settings** → **Pages**
3. **Build and deployment → Source** を **`GitHub Actions`** に変更する
4. Actions が完了すると `https://taichi-web-engineer.github.io/learning-license/` でPWAが開きます
5. スマホのSafari/Chromeで開き、**「ホーム画面に追加」**するとアプリのように1タップで起動できます

### 2. スマホ ↔ GitHub 自動同期を設定する（Fine-Grained PAT）

1. GitHub → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
2. **Repository access**: `Only select repositories` → `learning-license` のみ選択
3. **Repository permissions**: **Contents** を `Read and write` に設定して生成
4. スマホPWAの「同期・設定」タブを開き、トークンを貼り付けて「設定を保存」→「今すぐ同期」
   - トークンはスマホのブラウザ内（`localStorage`）のみに保存され、リポジトリには一切含まれません。
   - 同期先ブランチの既定値は `develop` です（GitHub Pages 本番公開は `main` へのマージ時に自動実行されます）。
   - `progress/**` への同期コミットではGitHub Pagesの再ビルドはスキップされる設計です。

---

## 毎日の学習ループ（最低30分〜）

1. **スキマ時間（15分・スマホPWA）**
   - ホーム画面の「電工2種FSRS」をタップ → 「今日の最短ドリル」を4択CBTモードまたは1問1答で消化
   - セッション終了時に自動でGitHubの `progress/` へマージ同期
2. **集中時間（15分〜・PCでAIエージェント）**
   - エージェントに以下のように話しかけるだけ：
     - 「**今日の勉強メニューを教えて**」（`daily-coach`）
     - 「**5問だけ弱点クイズ出して**」（`active-quiz`）
     - 「**過去問でこれを間違えたからカード化して：[内容]**」（`add-card`）
     - 「**技能No.1を作ったよ、写真で欠陥チェックして**」（`ginou-review`）
3. **市販教材との併用（最短ルート）**
   - 学科の写真鑑別や本番過去問演習は過去問道場/過去問アプリ＋『すい〜っと合格』を辞書代わりに併用し、間違えた論点だけAIに投げて `data/cards/custom.json` へ蓄積します。
   - 技能試験は HOZAN DK-28 ＋ 合格クリップ ＋ 13問材料セットで実技練習し、完成写真をAIに監査させます。

---

## ローカル開発・CLIコマンド

```bash
# 依存関係インストール（初回のみ）
pnpm --dir web install

# カードデータ整合性チェック
node scripts/coach_cli.mjs validate

# 学習サマリー表示
node scripts/coach_cli.mjs summary

# ローカルPWA起動
pnpm --dir web dev

# テスト & ビルド
pnpm --dir web test
pnpm --dir web build

# 検査（lint）・整形（format）
mise run lint
mise run format
```
