#!/usr/bin/env bash
# CI と同じ Linux で e2e テスト（web/e2e）を実行する。引数はそのまま playwright test へ渡す。
#   scripts/e2e_linux.sh                    … 全件
#   scripts/e2e_linux.sh e2e/fonts.spec.ts  … そのファイルだけ
# リポジトリはマウントせず、tar で標準入力からコンテナへ渡す（マウントすると、コンテナが macOS 向けの
# web/node_modules を書き換え、web/node_modules/.vite/lock を残すため）。作業ツリーには何も書かない。
set -euo pipefail

cd "$(dirname "$0")/.."

# イメージに入っているブラウザは Playwright の版ごとに決まるので、入っている @playwright/test と同じ版のイメージを使う
playwright_version=$(node -p 'require("./web/node_modules/@playwright/test/package.json").version')
pnpm_version=$(mise current pnpm)

# COPYFILE_DISABLE・--no-xattrs: macOS の拡張属性（._* ファイル）を含めない
COPYFILE_DISABLE=1 tar --no-xattrs -cf - \
  --exclude ./.git \
  --exclude ./.claude/worktrees \
  --exclude ./web/node_modules \
  --exclude ./web/dist \
  --exclude ./web/test-results \
  . |
  # CI・GITHUB_ACTIONS: ビルドとテストの条件を CI に合わせる（base URL が /learning-license/ になり、test.only を拒む）
  docker run --rm -i -e CI=true -e GITHUB_ACTIONS=true -e PNPM_VERSION="$pnpm_version" \
    "mcr.microsoft.com/playwright:v$playwright_version-noble" \
    bash -euo pipefail -c '
      mkdir /repo
      tar -xf - -C /repo --no-same-owner
      npm install --global --silent "pnpm@$PNPM_VERSION"
      cd /repo/web
      pnpm install --frozen-lockfile
      pnpm build
      pnpm test:e2e "$@"
    ' bash "$@"
