#!/usr/bin/env bash
# finish スキルの、機械的に決められる部分。
#   scope  … まだレビューしていない変更の差分を書き出す（初回は基点ブランチとの分岐点から。大きい差分はファイル別にも分ける）。
#            基点ブランチを fetch し、現在の内容が競合するか、HEAD が基点ブランチの先端を含まなければ、差分を書き出さずに止まる
#   review … その変更を Codex 組み込みのレビュー（codex review）にかけ、レビュー済みとして記録する
#            review --extra は、巡の上限に達した後にユーザーが指示した追加のレビューを、同じ検査と記録を通して行う
#   ready  … HEAD が基点ブランチの先端を含み、レビューと HTML が済み、控えた指摘の番号がすべて HTML にあり、
#            verify（コミット後は履歴の機密検査）が通ることを確かめる（push の前）
#            ready・done・verify は、最後の行に成否を出す（finish.sh ready: OK / finish.sh ready: NG（理由））
#   verify   … 検査一式（mise.toml の tasks.verify-checks）を実行し、通った内容を verify 済みとして記録する（tasks.verify の本体）。
#              手で実行した mise run verify の通過も、ready が同じ内容で verify を飛ばすのに使う。
#              検査は通ったが記録しなかったときは、最後の行を finish.sh verify: 記録なし（理由）にする（終了コードは 0）
#   verified … ステージ済み・作業ツリー・HEAD が直前の verify 済み記録と一致すれば 0、それ以外は 1 を返す（lefthook.yml の lint 再実行スキップ判定）
#   uptodate <コミット> … 基点ブランチを fetch し、<コミット> がその先端を含めば 0、含まなければ 1、fetch できず判定できなければ 2 を、理由を出して返す
#              （.config/wt/take-in-base.sh が、wt finish で PR をマージする直前に使う）
#   done   … ready に加えて PR が対象を載せていることを確かめ、完了を記録する
#   note   … タスクと無関係な指摘（AGENTS.md）を、標準入力の 1 行を 1 件として tmp/finish/findings.txt に書き足す（note <<'EOF'）。
#            控えの番号は行番号で、[F<行番号>] と書く。控えは消さない（worktree を消すまで、Issue にするときに読み直せる）
#   hook   … Stop フック（Claude Code: .claude/settings.json、Antigravity: .agents/hooks.json）。完了を記録していない変更があれば停止を差し戻す
# 状態は tmp/finish/ に置く（worktree ごと、git 管理外）。
set -euo pipefail

# レビューの巡の上限（初回と、修正後の再検査3回）
max_rounds=4
# 差分がこの行数を超えたら、ファイル別の差分にも分けて書き出す（読み手が巨大な単一の差分を読み込まずに済むように）
split_lines=400
state=tmp/finish
html=tmp/changes.html
# タスクと無関係な指摘の控え（1 行 1 件。番号は行番号）
findings=$state/findings.txt
# 学習セッションが既定ブランチ（develop）上で直接更新するパス（docs/worktrees.md）。
# これらだけが変わっている間は、既定ブランチ上の Stop フックを差し戻さない
learning_paths=(progress knowledge/error_notebook.md)

# 現在の内容（未追跡のファイルを含む）を表す tree を返す。
# 実際の index の複写から作るので、追跡をやめて無視対象にしたファイルは入らない
snapshot() (
  dir=$(mktemp -d)
  trap 'rm -r "$dir"' EXIT
  # コマンド置換の中には set -e が及ばないので、失敗を && でつないで呼び出し元へ伝える
  # -p: index の更新時刻を保つ（同じ時刻に書かれたファイルを git が読み直す判定に使う）
  cp -p "$(git rev-parse --git-path index)" "$dir/index" &&
    export GIT_INDEX_FILE=$dir/index &&
    git add --all &&
    git write-tree
)

recorded() {
  cat "$state/$1" 2>/dev/null || true
}

# ready・done・verify が止まった理由。fail のほか、set -e で止まり得るタスクの実行前にも入れておく
reason=
# $2 は終了コード（省けば 1）
fail() {
  reason=$1
  # ready・done・verify では、理由をまとめの行（summarize）に書く
  [[ -n $summary ]] || echo "$1" >&2
  exit "${2:-1}"
}
# 出力を tail で絞って読んでも成否が分かるよう、最後の行に結果を出す（終了コードは変えない）。
# OK は最後まで進んだ（completed）ときだけ出す。シグナルで中断されると、EXIT トラップの中の $? は 0 のことがあるため
completed=
# verify の検査は通ったが、verify 済みとして記録しなかった理由
unrecorded=
summarize() {
  local status=$?
  if [[ -n $completed ]]; then
    echo "finish.sh $command: OK"
  elif [[ -n $unrecorded ]]; then
    echo "finish.sh $command: 記録なし（$unrecorded）" >&2
  else
    echo "finish.sh $command: NG（${reason:-途中で終了（終了コード $status）}）" >&2
  fi
}

command=${1:-}
usage="usage: $(basename "$0") scope|review [--extra]|ready|done|note <<'EOF'|verify|verified|uptodate <コミット>|hook"
summary=
if [[ $command == ready || $command == 'done' || $command == verify ]]; then
  summary=1
  trap summarize EXIT
fi
# セッションが途中で別の worktree に移っていても、作業中の worktree を扱う（CLAUDE_PROJECT_DIR は起動元を指す）
root=$(git rev-parse --show-toplevel 2>/dev/null) || root=
# 基点ブランチとの分岐点。対象は、ここから現在までの変更
base=$(git merge-base HEAD origin/HEAD 2>/dev/null) || base=
base_branch=$(git rev-parse --abbrev-ref origin/HEAD 2>/dev/null) || base_branch=
base_branch=${base_branch#origin/}

if [[ $command == hook ]]; then
  format=${2:-claude}
  [[ $format == claude || $format == agy ]] || fail "usage: $(basename "$0") hook [claude|agy]"
  hook_allow() {
    if [[ $format == agy ]]; then
      echo '{}'
    fi
    exit 0
  }
  payload=$(cat)
  json_has() {
    grep -Eq "(^|[{,[:space:]])\"$1\"[[:space:]]*:[[:space:]]*$2" <<<"$payload"
  }
  json_str() {
    local pair
    pair=$(grep -m 1 -oE "(^|[{,[:space:]])\"$1\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" <<<"$payload") || return 0
    pair=${pair%%$'\n'*}
    pair=${pair%\"*}
    printf '%s\n' "${pair##*\"}"
  }
  if [[ $format == claude ]]; then
    # 同じ停止での差し戻しは1度だけ（繰り返しの防止）。
    # バックグラウンドのタスクが残っている停止でも差し戻さない（終われば作業が再開し、次の停止で判定する）
    if json_has stop_hook_active true || json_has background_tasks '\[[[:space:]]*\{'; then
      hook_allow
    fi
  else
    # 同じ停止での差し戻しは1度だけ。エラーやユーザー中断・バックグラウンド実行中・サブエージェントの停止でも差し戻さない
    if json_has continuationActive true || json_has fullyIdle false; then
      hook_allow
    fi
    if json_has terminationReason '' && ! json_has terminationReason '"NO_TOOL_CALL"'; then
      hook_allow
    fi
    root_id=$(json_str rootConversationId)
    if [[ -n $root_id && $root_id != "$(json_str conversationId)" ]]; then
      hook_allow
    fi
  fi
  # このスクリプトのないリポジトリ、git の外、分岐点を得られないときは調べない
  [[ -e $root/.claude/skills/finish/scripts/finish.sh && -n $base ]] || hook_allow
  cd "$root"
  mkdir -p "$state"
  tree=$(snapshot)
  # 学習セッション（既定ブランチ上で progress/ と knowledge/error_notebook.md だけを更新）は finish の対象外
  if [[ -n $base_branch && $(git branch --show-current) == "$base_branch" ]] &&
    git diff --quiet "$base" "$tree" -- . "${learning_paths[@]/#/:!}"; then
    hook_allow
  fi
  # 同じ内容での差し戻しも1度だけ（回答や結果を待つ停止が続くときと、このセッションが作っていない変更が残っているとき）
  if [[ $tree != "$(git rev-parse "$base^{tree}")" && $tree != "$(recorded 'done')" && $tree != "$(recorded hook)" ]]; then
    echo "$tree" >"$state/hook"
    msg="finish スキルを経ていない変更がある。このセッションで変更した作業が終わったなら finish スキルを実行する。"
    if [[ $format == agy ]]; then
      printf '{"decision":"continue","reason":"%s"}\n' "$msg"
      exit 0
    fi
    echo "$msg" >&2
    exit 2
  fi
  hook_allow
fi

if [[ $command == verify ]]; then
  # 引数で検査を絞り込んだ実行（mise run verify -- <引数> は引数をここへ渡す）を、検査一式の通過として記録しない
  (($# == 1)) || fail "usage: $(basename "$0") verify（引数は取らない）"
  cd "$root"
  mkdir -p "$state"
  # 前の記録は、今回の検査が通るまで消しておく（失敗・中断した内容を verify 済みのまま残さない）
  rm -f "$state/verify"
  # 後から始まった実行があれば記録を任せる（並行した実行の片方が失敗しても、もう片方の成功を記録しない）
  run_id=$$.$RANDOM
  echo "$run_id" >"$state/verify_run"
  tree=$(snapshot)
  head=$(git rev-parse HEAD)
  # タスクを飛ばした実行を検査一式の通過として記録しないよう、mise の設定や環境変数による飛ばす指定を打ち消す
  reason='検査が失敗'
  MISE_TASK_SKIP='' MISE_TASK_SKIP_DEPENDS=false mise run verify-checks
  reason=
  # 検査の途中で内容が変わったら、どちらの内容も検査し切っていないので記録しない
  if [[ $(snapshot) != "$tree" ]]; then
    unrecorded='検査は通ったが、途中で内容が変わった'
    exit 0
  fi
  # 時間のかかる snapshot の後で確かめ、後から始まった実行と記録が入れ違う間を狭める
  if [[ $(recorded verify_run) != "$run_id" ]]; then
    unrecorded='検査は通ったが、後から始まった別の verify がある'
    exit 0
  fi
  echo "$tree" >"$state/verify"
  # 検査一式はコミット履歴の機密検査（leaks-git）を含む。途中で HEAD が変わったら、どちらを調べたか分からないので記録しない
  if [[ $(git rev-parse HEAD) == "$head" ]]; then
    echo "$head" >"$state/leaks_head"
  fi
  completed=1
  exit 0
fi

if [[ $command == verified ]]; then
  (($# == 1)) || fail "usage: $(basename "$0") verified（引数は取らない）"
  [[ -n $root ]] || exit 1
  cd "$root"
  verified=$(recorded verify)
  leaks_head=$(recorded leaks_head)
  [[ -n $verified && -n $leaks_head ]] || exit 1
  head=$(git rev-parse HEAD 2>/dev/null) || exit 1
  [[ $head == "$leaks_head" ]] || exit 1
  staged=$(git write-tree 2>/dev/null) || exit 1
  [[ $staged == "$verified" ]] || exit 1
  tree=$(snapshot 2>/dev/null) || exit 1
  [[ $tree == "$verified" ]] || exit 1
  exit 0
fi

# 控えの件数（控えがなければ 0）。改行で終わらない最後の行（手で編集した控え）も、ready の検査と同じく 1 件に数える
findings_count() {
  if [[ -e $findings ]]; then
    grep -c '' "$findings" || true
  else
    echo 0
  fi
}
# 控えの番号 $1 から $2 までの表記
findings_range() {
  if (($1 == $2)); then
    echo "[F$1]"
  else
    echo "[F$1]〜[F$2]"
  fi
}

# 学習セッションでも控えられるよう、既定ブランチの上や、分岐点を得られないときも動かす
if [[ $command == note ]]; then
  # 引数では受け取らない（指摘の中の引用符やバッククォートをシェルが解釈し、中身が欠けたまま成功するため）
  note_usage="usage: $(basename "$0") note <<'EOF'
<対象>: <指摘>（1 行 1 件。空の行は飛ばす）
EOF"
  (($# == 1)) && [[ ! -t 0 ]] || fail "$note_usage"
  [[ -n $root ]] || fail "git の作業ツリーの中で実行する。"
  cd "$root"
  added=()
  while IFS= read -r line || [[ -n $line ]]; do
    [[ ! $line =~ [^[:space:]] ]] || added+=("$line")
  done
  ((${#added[@]} > 0)) || fail "$note_usage"
  mkdir -p "$state"
  # 並行した note が同じ番号を返さないよう、行数の取得から書き足しまでを 1 つずつ行う
  lock=$state/findings.lock
  tries=0
  until mkdir "$lock" 2>/dev/null; do
    ((++tries < 100)) || fail "ほかの note が終わらない。実行中の note がなければ、$root/$lock を消してから実行し直す。"
    sleep 0.1
  done
  trap 'rmdir "$lock"' EXIT
  # 最後の行が改行で終わっていなければ（手で編集した控え）、行がつながらないよう改行を足す
  [[ ! -s $findings || -z $(tail -c 1 "$findings") ]] || echo >>"$findings"
  before=$(findings_count)
  printf '%s\n' "${added[@]}" >>"$findings"
  echo "${#added[@]} 件を控えた（$(findings_range $((before + 1)) $((before + ${#added[@]})))）: $root/$findings"
  exit 0
fi

# fetch できなければ（オフラインなど）、手元の参照で確かめる
fetch_base() {
  if ! GIT_TERMINAL_PROMPT=0 git fetch --quiet origin "$base_branch" 2>/dev/null; then
    echo "origin/$base_branch を fetch できなかったので、手元の origin/$base_branch で確かめる。" >&2
  fi
}
# コミット $1 が origin/$base_branch の先端を含まなければ止める。先端を含まない内容で verify を通しても、
# 基点ブランチに後から入った変更との組み合わせは誰も検査しない（作業ブランチ → 基点ブランチの PR は CI が検査しない。.github/workflows/ci.yml）。
# 含んでいない変更が学習セッションのパスだけなら進める（スマホ PWA と学習セッションが基点ブランチへ直接 push するたびに、取り込みを求めないため）
stop_if_behind() {
  local fork how
  fork=$(git merge-base "$1" "origin/$base_branch") || fail "$1 と origin/$base_branch の分岐点を得られない。"
  how="対象をコミットし、git merge origin/$base_branch で取り込んでから、scope からやり直す。"
  # 独自コミットがなければ、途中のコミットもマージコミットも作らずに取り込める（uptodate の渡すコミットは作業ツリーと限らないので、HEAD のときだけ案内する）
  if [[ $1 == HEAD ]] && git merge-base --is-ancestor HEAD "origin/$base_branch"; then
    how="独自コミットがないため、まず git merge --ff-only origin/$base_branch で取り込んでから、scope からやり直す（未コミット変更と競合する場合は対象をコミットし、git merge origin/$base_branch で取り込む）。"
  fi
  git diff --quiet "$fork" "origin/$base_branch" -- . "${learning_paths[@]/#/:!}" ||
    fail "$1 が origin/$base_branch の先端を含まない（取り込む前の verify は、origin/$base_branch に後から入った変更との組み合わせを検査していない）。$how"
}

if [[ $command == uptodate ]]; then
  (($# == 2)) || fail "usage: $(basename "$0") uptodate <コミット>"
  [[ -n $root && -n $base_branch ]] || fail "基点ブランチを得られない。git remote set-head origin --auto で origin/HEAD を設定する。"
  cd "$root"
  # マージの直前の判定なので、古い参照では判定しない（scope と ready は、オフラインでも進められるよう手元の参照で確かめる）
  GIT_TERMINAL_PROMPT=0 git fetch --quiet origin "$base_branch" ||
    fail "origin/$base_branch を fetch できないので、$2 が先端を含むかを確かめられない。" 2
  stop_if_behind "$2"
  exit 0
fi

[[ -n $base ]] || fail "基点ブランチとの分岐点を得られない。git remote set-head origin --auto で origin/HEAD を設定する。"
cd "$root"
mkdir -p "$state"
# scripts/check_mutant.mjs は、--test のファイルが web/ にあれば、実行中だけその HEAD の版の写しを作業ツリーに置く
# （名前は同ファイルの writeHeadTest が決める。変えるときは下のパターンも合わせる）。
# 写しを変更として対象やレビューに入れないよう、tree（snapshot の結果）に写しがあれば止める
stop_on_head_test() {
  local tree=$1 path found=()
  while IFS= read -r -d '' path; do
    [[ ! $path =~ \.check-mutant-head-[0-9][^/]*$ ]] || found+=("$path")
  done < <(git ls-tree -r -z --name-only "$tree")
  ((${#found[@]} == 0)) ||
    fail "scripts/check_mutant.mjs の一時ファイルがある（${found[*]}）。check_mutant.mjs の実行が終わってから $command を実行し直す。実行中でなければ、このファイルを消してから実行し直す。"
}
if [[ $command == scope ]]; then
  # 保護ブランチ（既定ブランチと公開用 main）へ直接 push しないよう、作業ブランチでだけ進める
  branch=$(git branch --show-current)
  [[ -n $branch && $branch != "$base_branch" && $branch != main ]] ||
    fail "作業ブランチにいない（現在: ${branch:-detached HEAD}）。作業ブランチに移ってから実行する（docs/worktrees.md）。"
  # check_mutant.mjs が変異体を当てているあいだのファイルを整形しないよう、format の前にも確かめる
  tree=$(snapshot)
  stop_on_head_test "$tree"
  if ! fmt_out=$(mise run format 2>&1); then
    printf '%s\n' "$fmt_out" >&2
    exit 1
  fi
fi
tree=$(snapshot)
if [[ $command == scope || $command == review ]]; then
  stop_on_head_test "$tree"
fi
if [[ $command == scope ]]; then
  # 基点ブランチとの競合は、レビューの前に止める（PR を作った後に分かると、取り込み後の差分にレビューをやり直すため）。
  # 差分に書き出すのと同じ、整形後の内容で確かめる。
  fetch_base
  # fetch で基点ブランチが進むと分岐点が変わることがある（作業ブランチのコミットが基点ブランチに入った場合）
  base=$(git merge-base HEAD "origin/$base_branch")
  # コミットしていない変更も競合するので、現在の内容をコミットにして突き合わせる（どのブランチにも載せない）
  current=$(git commit-tree "$tree" -p HEAD -m "finish: 競合の確認")
  merge_status=0
  merged=$(git merge-tree --write-tree --name-only --no-messages "origin/$base_branch" "$current") || merge_status=$?
  if ((merge_status == 1)); then
    # 1 行目はマージ結果の tree、2 行目からが競合しているファイル
    fail "origin/$base_branch と競合するファイルがある。基点ブランチを取り込んで競合を解消してから scope をやり直す。
$(tail -n +2 <<<"$merged")"
  elif ((merge_status != 0)); then
    fail "origin/$base_branch との競合を確かめられない（git merge-tree が失敗した）。"
  fi
  # 競合しなくても、先端を含まなければレビューの前に止める（ready で止まると、取り込み後の差分にレビューをやり直すため）
  stop_if_behind HEAD
fi
# レビュー済みの記録と巡の数は、分岐点が同じ間か、分岐点が記録した分岐点の子孫へ進んだだけで（基点ブランチを取り込んだ）、
# レビュー済みの時点と新しい分岐点を競合なく合成できる間だけ使う。
# 取り込んだ基点ブランチの変更はそれぞれの PR でレビュー済みなので、合成した結果を新しいレビュー済みの時点として記録し直す。
# 取り込みの後に足した変更と、取り込みの競合を手で解消した内容は、合成した結果との差として、レビューしていない変更に残る。
# 合成が競合すれば、レビュー済みの内容がどこまで残っているかを決められないので、分岐点からの全体をレビュー対象に戻す
from=$base
rounds=0
reviewed=$(recorded reviewed)
recorded_base=$(recorded base)
if [[ -n $reviewed && -n $recorded_base ]] && git cat-file -e "$reviewed" 2>/dev/null; then
  if [[ $recorded_base == "$base" ]]; then
    from=$reviewed
    rounds=$(recorded rounds)
  elif git merge-base --is-ancestor "$recorded_base" "$base" 2>/dev/null &&
    carried=$(git merge-tree --write-tree --no-messages "$base" "$reviewed" 2>/dev/null); then
    from=$(git commit-tree "$carried" -p "$base" -m "finish: レビュー対象")
    echo "$from" >"$state/reviewed"
    echo "$base" >"$state/base"
    rounds=$(recorded rounds)
  fi
fi

pending() {
  ! git diff --quiet "$from" "$tree"
}
# $state/<name>.diff（from から現在まで）が split_lines 行を超えていれば、変更したファイルごとの差分を
# $state/<name>/<リポジトリ相対パス>.diff に書き出し、行数とパスの一覧を表示する
split_diff() {
  local name=$1 from=$2 path out
  (($(wc -l <"$state/$name.diff") > split_lines)) || return 0
  echo "ファイル別に分けた差分（行数とパス）:"
  # 移動は移動元の削除と移動先の追加に分け、どちらのパスでも差分を取れるようにする
  while IFS= read -r -d '' path; do
    out=$state/$name/$path.diff
    # 大文字・小文字を区別しないファイルシステムで、大文字・小文字だけ違うパス（移動の元と先など）の出力先が重なれば、別名にする
    while [[ -e $out ]]; do
      out=${out%.diff}~.diff
    done
    mkdir -p "$(dirname "$out")"
    # ファイルを同名のディレクトリに置き換えた変更で、配下の変更まで含めない
    git diff --no-ext-diff --no-renames "$from" "$tree" -- ":(literal)$path" ":(exclude,literal)$path/" >"$out"
    printf '%5d %s\n' "$(wc -l <"$out")" "$out"
  done < <(git diff -z --no-renames --name-only "$from" "$tree")
}
# 対象の、コミットしていない変更
uncommitted() {
  git status --porcelain --untracked-files=all
}

case $command in
  scope)
    # 前回のファイル別の差分を残さない（今回の差分にないファイルや、分けなくなった差分のもの）
    rm -rf "$state/scope" "$state/all"
    git diff --no-ext-diff "$from" "$tree" >"$state/scope.diff"
    # 内容が前回と同じなら書き直さない（ready は、HTML が all.diff より新しいことを更新時刻で確かめるため）
    git diff --no-ext-diff "$base" "$tree" | cmp -s - "$state/all.diff" ||
      git diff --no-ext-diff "$base" "$tree" >"$state/all.diff"
    if [[ ! -s $state/all.diff && -z $(uncommitted) ]]; then
      echo "対象の変更はない。何もせずに終える。"
      exit 0
    fi
    if ! pending; then
      echo "レビューしていない変更はない。"
    elif ((rounds >= max_rounds)); then
      echo "巡の上限（${max_rounds} 巡）に達したので、残りの変更（$state/scope.diff）は検査しない。処置していない指摘があれば、ユーザーに示して指示を待つ。"
    else
      git diff --stat "$from" "$tree"
      echo "レビューしていない変更: $state/scope.diff（$((rounds + 1)) 巡目）"
      split_diff scope "$from"
    fi
    echo "対象の全体: $state/all.diff / 確認用の HTML: $html"
    if (($(findings_count) > 0)); then
      echo "無関係な指摘の控え: $findings（$(findings_range 1 "$(findings_count)")）。番号を 1 つずつ [F<行番号>] の形で $html に載せる（報告しない控えは、番号と理由を並べる）。"
    fi
    split_diff all "$base"
    ;;
  review)
    extra=
    if (($# == 2)) && [[ $2 == --extra ]]; then
      extra=1
    elif (($# != 1)); then
      fail "$usage"
    fi
    pending || fail "レビューしていない変更はない。"
    [[ -n $extra ]] || ((rounds < max_rounds)) || fail "巡の上限（${max_rounds} 巡）に達した。scope を実行する。"
    # codex review が対象を取れるよう、レビュー済みの時点を親にしたコミットにする（どのブランチにも載せない）
    commit=$(git commit-tree "$tree" -p "$from" -m "finish: レビュー対象")
    # コミット前フック（lefthook.yml）を通らない未コミットの内容を外部へ送るので、同じ検査を先に行う
    git diff --no-ext-diff "$from" "$commit" | mise run leaks
    # codex review は最終の指摘を標準出力に、実行したコマンドのログ（指摘の写しを含む）を標準エラー出力に出す。
    # 読み手のコンテキストに入るのを指摘だけにするため、ログはファイルに残す
    log=$state/review.log
    # レビューの中で scripts/fact_check.sh が呼ばれたら、同じ内容で検証済みのレポートを再利用させる（仕様は同スクリプトの --help）
    if ! FACT_CHECK_REUSE_CACHE=1 mise exec -- codex review --commit "$commit" 2>"$log"; then
      tail -n 20 "$log" >&2
      fail "codex review が失敗した。実行ログ: $log"
    fi
    echo "Codex の実行ログ: $log"
    echo "$commit" >"$state/reviewed"
    echo "$base" >"$state/base"
    echo $((rounds + 1)) >"$state/rounds"
    if ((rounds + 1 >= max_rounds)); then
      echo "巡の上限（${max_rounds} 巡）に達した。この巡で指摘が出ていれば、直さずにユーザーに示して指示を待つ。"
    fi
    ;;
  ready | done)
    # レビューのあいだに基点ブランチが進むことがあるので、verify の前に確かめ直す
    fetch_base
    stop_if_behind HEAD
    if pending && ((rounds < max_rounds)); then
      fail "レビューしていない変更がある。scope を実行する。"
    fi
    git diff --no-ext-diff "$base" "$tree" | cmp -s - "$state/all.diff" || fail "最後の scope の後に変更がある。scope を実行する。"
    [[ -s $html && $html -nt $state/all.diff ]] || fail "$html を最後の scope より後に作る。"
    # 控えた指摘の載せ忘れを止める。番号は [F<行番号>] の形で探す（裸の F23 は、HTML に埋め込んだ画像の base64 に当たることがある）
    if [[ -e $findings ]]; then
      missing=()
      number=0
      while IFS= read -r line || [[ -n $line ]]; do
        number=$((number + 1))
        grep -qF "[F$number]" "$html" || missing+=("[F$number] $line")
      done <"$findings"
      if ((${#missing[@]} > 0)); then
        printf '%s\n' "${missing[@]}" >&2
        fail "控え（$findings）の ${#missing[@]} 件の番号が $html にない。上の控えを、番号を [F<行番号>] の形でつけて載せる（報告しない控えは、番号と理由を並べる）。"
      fi
    fi
    # レビューしたのは作業ツリーの内容なので、それと違う内容がステージされていればコミットの前に止める
    staged=()
    while IFS= read -r -d '' path; do
      staged+=("$path")
    done < <(git diff --cached --no-renames --name-only -z)
    if ((${#staged[@]} > 0)) && ! git --literal-pathspecs diff-index --cached --quiet "$tree" -- "${staged[@]}"; then
      fail "ステージした内容と作業ツリーが食い違うファイルがある。ステージし直す。"
    fi
    # verify の通った内容には再実行しない（手で mise run verify を通した後や、ready の後にファイルを変えずにコミットして done を実行する場合）。
    # ただしコミット履歴の機密検査（leaks-git）は HEAD が変わっていれば再実行する（CI は作業ブランチ → develop を検査しないため）
    head=$(git rev-parse HEAD)
    if [[ $tree == "$(recorded verify)" ]]; then
      echo "この内容は verify 済みなので、verify を飛ばす。"
      if [[ $head != "$(recorded leaks_head)" ]]; then
        reason='leaks-git が失敗'
        mise run leaks-git
        reason=
        echo "$head" >"$state/leaks_head"
      fi
    else
      # 通った内容の記録は tasks.verify（このスクリプトの verify）が書く
      reason='verify が失敗'
      mise run verify
      reason=
      [[ $(recorded verify) == "$tree" ]] || fail "verify の実行中に内容が変わった。scope を実行する。"
    fi
    if [[ $command == ready ]]; then
      completed=1
      exit 0
    fi
    [[ -z $(uncommitted) ]] || fail "コミットしていない変更がある。"
    [[ $(gh pr view --json state,baseRefName,headRefOid -q "select(.state == \"OPEN\" and .baseRefName == \"$base_branch\").headRefOid") == "$(git rev-parse HEAD)" ]] ||
      fail "$base_branch への開いている PR の先頭が HEAD と一致しない。push して PR を作る。"
    echo "$tree" >"$state/done"
    echo 0 >"$state/rounds"
    completed=1
    ;;
  *)
    fail "$usage"
    ;;
esac
