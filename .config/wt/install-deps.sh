#!/usr/bin/env bash
# 現在の worktree の mise.toml と web/pnpm-lock.yaml に、ツールと web/ の依存（node_modules）を合わせる。
# worktree の作成直後と、基点ブランチの変更を取り込んだ直後（どちらのファイルも変わりうる）に、.config/wt.toml と take-in-base.sh が呼ぶ。
set -euo pipefail

# mise trust は paranoid モードのために残し、信頼済みのときに出る警告を -q で抑える
mise -q trust ./mise.toml
mise install
mise exec -- pnpm --dir web install --frozen-lockfile
