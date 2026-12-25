#!/usr/bin/env bash
# PR の先頭が基点ブランチの先端を含まなければ、作業ブランチの worktree で基点ブランチを取り込み、verify を通して push する。
# 使い方: take-in-base.sh <remote> <default_branch> <ブランチ> <PR の先頭コミット>（.config/wt.toml の finish が、PR をマージする直前に呼ぶ）
# 標準出力には、マージしてよい PR の先頭コミット（取り込まなければ渡されたもの、取り込めば push したもの）だけを出す。
# 取り込んだ内容で verify を通すのは、作業ブランチの PR を CI が検査しないため（含まないと判定する条件と理由は finish.sh の stop_if_behind）。
# 取り込んだのはそれぞれの PR でレビュー済みの変更で、競合がなければ手で書いた内容は増えないので、レビューはやり直さない。
set -euo pipefail

remote=$1
base=$2
branch=$3
head=$4
root=$(git rev-parse --show-toplevel)
finish=$root/.claude/skills/finish/scripts/finish.sh

status=0
behind=$("$finish" uptodate "$head" 2>&1) || status=$?
if ((status == 0)); then
  echo "$head"
  exit 0
elif ((status != 1)); then
  # 先端を含むかを判定できないとき（fetch できない）は、worktree に触れずに止まる
  echo "$behind" >&2
  exit 1
fi
# 自動で取り込めないときは、uptodate の止めた理由と、手で進める手順を合わせて出す
stop() {
  echo "$behind" >&2
  echo "自動では取り込めない（$1）。" >&2
  exit 1
}

dir=$(git worktree list --porcelain |
  awk -v ref="refs/heads/$branch" '/^worktree / { path = substr($0, 10) } $1 == "branch" && $2 == ref { print path }')
[[ -n $dir ]] || stop "$branch の worktree がない"
cd "$dir"
# push していないコミットやコミットしていない変更は、PR に載っていない（レビューを経ていない）ので、取り込みと一緒に push しない
[[ $(git rev-parse HEAD) == "$head" ]] || stop "$dir の HEAD が PR の先頭と違う"
[[ -z $(git status --porcelain) ]] || stop "$dir にコミットしていない変更がある"

echo "PR の先頭が $remote/$base の先端を含まないので、$dir で取り込んで verify を通す。" >&2
if ! git merge --no-edit "$remote/$base" >&2; then
  git merge --abort
  stop "$remote/$base と競合する"
fi
merged=$(git rev-parse HEAD)
"$finish" uptodate "$merged"
# 取り込んだ mise.toml と web/pnpm-lock.yaml に合うツールと依存で検査する
"$root/.config/wt/install-deps.sh" >&2
unverified() {
  echo "$remote/$base を取り込んだ内容で verify が通らなかった（$1）。$dir で直し、finish スキルを scope からやり直す（取り込みのコミットは push していない）。" >&2
  exit 1
}
mise run verify >&2 || unverified "検査が失敗"
# verify は、検査中に内容が変わると記録せずに成功で終わる。検査したのが取り込んだコミットそのもの（ステージした変更もない）だと確かめてから push する
"$finish" verified && [[ $(git rev-parse HEAD) == "$merged" && -z $(git status --porcelain) ]] || unverified "検査中に内容が変わった"
git push --quiet "$remote" "$merged:refs/heads/$branch" >&2
# verify のあいだに基点ブランチが進んでいれば、その変更との組み合わせは検査していないので止まる（実行し直せば、続きから取り込む）
"$finish" uptodate "$merged"
echo "$merged"
