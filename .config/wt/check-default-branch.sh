#!/usr/bin/env bash
# wt の既定ブランチの記録が、GitHub の既定ブランチを映す origin/HEAD と食い違えば止める。
# 使い方: check-default-branch.sh <remote> <default_branch>（.config/wt.toml のテンプレート変数を渡す）
# 記録は wt が clone ごとに origin/HEAD から検出して .git/config に置くもので、リポジトリ側で固定する設定がなく、後からの変更に追従しない。
# wt のフックは承認を拒否すると飛ばされるため、検査は .config/wt.toml の pre-switch と finish からこのスクリプトを直接呼ぶ。
set -euo pipefail

remote=$1
ref=refs/remotes/$remote/$2
# origin/HEAD が記録と同じブランチを指し、そのブランチが prune されずに残っていること
if [[ $(git symbolic-ref "refs/remotes/$remote/HEAD" 2>/dev/null) != "$ref" ]] || ! git show-ref --verify --quiet "$ref"; then
  echo "wt の既定ブランチの記録（$2）が $remote/HEAD と違う。git fetch $remote && git remote set-head $remote --auto && wt config state default-branch clear で検出し直す。" >&2
  exit 1
fi
