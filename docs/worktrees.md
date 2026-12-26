# Git worktree 運用

## ブランチの役割

- `develop`（既定ブランチ）: 作業ブランチの基点であり、スマホ PWA（[web/src/lib/githubSync.ts](../web/src/lib/githubSync.ts)）と PC 間で `progress/` を双方向同期する対象。
- `main`: GitHub Pages 公開用（[.github/workflows/deploy-pages.yml](../.github/workflows/deploy-pages.yml) が push で本番デプロイする）。`develop` からまとめてマージする。

開発・コンテンツ変更（`web/`、`data/cards/`、`scripts/`、スキル・文書・設定）は 1 タスクにつき 1 ブランチ・1 worktree とし、`develop` を基点に作成して `develop` へ PR マージする。`progress/` と `knowledge/error_notebook.md` のみ更新する学習セッションはメイン worktree の `develop` 上で直接同期する。

worktree の作成と削除は [Worktrunk](https://worktrunk.dev)（`wt`）で行う。`wt` は [mise.toml](../mise.toml) で導入する。

## 作成

```sh
wt switch --create <task-name>
```

`develop` から `<task-name>` ブランチを作り、`../learning-license.<task-name>` に worktree を置く。作成後のフック（[.config/wt.toml](../.config/wt.toml) の `pre-start`）が `mise` ツール導入、`web/` の依存導入、コミット前フックの導入、`.env.local` のリンク作成まで済ませる。シェル統合（`wt config shell install`）のある環境ではそのまま作成先へ移動し、ない環境では作成だけされるので自分で移動する。

- リモートにだけあるブランチは `wt switch <task-name>` で追跡する worktree になる
- PR から作るときは `wt switch pr:<番号>`

完了条件: `wt list` に worktree が出て、`web/node_modules` が存在し、メイン worktree に `.env.local` があればそのリンクがある。

## git 管理外のファイルの共有

git 管理外で共有するパス（現状は `.env.local`）は、実体をメイン worktree に 1 つだけ置き、各 worktree からはシンボリックリンクにする。リンクは作成時のフックが張る（対象のパスは [.config/wt.toml](../.config/wt.toml) の `pre-start`）。

Claude Code が自分で作る worktree（`.claude/worktrees/` 配下）は `wt` のフックを通らないため、Claude Code の `SessionStart` フックがセッション開始時に、リンクのない worktree すべてに同じリンクを張る（[.claude/settings.json](../.claude/settings.json)）。

共有するパスを増やすときは、`.config/wt.toml` のフック、`.claude/settings.json` のフック、[.gitignore](../.gitignore) の 3 か所に足す。完了条件: 新しく作った worktree でそのパスがメイン worktree へのリンクになっていて、`git status` に出ない。

## 削除

```sh
wt finish <task-name>
```

`wt finish` はこのリポジトリのエイリアスで、開いている PR のマージ、ローカルの `develop` の更新（メイン worktree が `develop` にあればツールと `web/` 依存の導入まで）、worktree とブランチの削除を順に行う。`develop` と `main` は対象外。PR の先頭が `origin/develop` に後から入った変更を含まなければ、その worktree で `origin/develop` を取り込み、`mise run verify` を通して push してからマージする（作業ブランチの PR は CI が検査しないので、取り込んだ内容を検査してからマージするため。取り込まずに進める変更は [finish.sh](../.claude/skills/finish/scripts/finish.sh) の `stop_if_behind` にある）。競合する・verify が通らない・worktree がない・worktree に PR へ載せていない変更がある、のどれかならマージせずに止まる（verify のあいだに `origin/develop` へ取り込みの要る変更がさらに入ったときも止まるので、`wt finish` を実行し直す）。止まったら、その worktree で `git merge origin/develop` を実行し、finish スキルを `scope` からやり直して push してから `wt finish` を実行し直す。手順の詳細と止まる条件は定義（[.config/wt.toml](../.config/wt.toml) の `aliases`）にある。

最後の削除に使う `wt remove` は worktree を削除し、ブランチは `develop` に取り込み済み（squash マージを含む）のときだけ削除する。未コミットの変更があれば止まる。マージ済みの worktree をまとめて片付けるときは `wt step prune`（`--dry-run` で対象を確認できる）。

リモートブランチは GitHub の「マージ後に head ブランチを自動削除」が消す。リモートブランチが残るときは、この設定を有効にする。

```sh
gh repo edit --delete-branch-on-merge
```

完了条件: `wt list` から worktree が消えている。削除はバックグラウンドで進むので、コマンドが戻った直後に残っていれば少し待って確かめ直す。

## 破棄

マージせずに作業を捨てるときは `wt remove` を直接使う。開いている PR は別に閉じる。未コミット・未マージの変更を失ってよいかをユーザーに確かめてから強制削除する（未コミットの変更は `refs/wt-backup/<task-name>` に退避される）。

```sh
wt remove --force --force-delete <task-name>
```

完了条件: `wt list` と `git branch` の両方から `<task-name>` が消えている。
