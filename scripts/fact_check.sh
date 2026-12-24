#!/usr/bin/env bash
# 第二種電気工事士試験の最新一次情報に基づき、Codex サブエージェントでファクトチェックを実行する。
# 使い方・引数は `--help` を参照する。実行ログは tmp/fact-check/ に、成功したレポートは tmp/fact-check/cache/ に残す（git 管理外）。
set -euo pipefail

usage() {
  cat <<EOF
usage: $(basename "$0") [-i|--image <file>]... [--] [prompt]

第二種電気工事士試験の最新一次情報に基づき、Codex サブエージェント（--search / read-only / ephemeral）でファクトチェックを実行する。
プロンプトは引数または標準入力（引数なし、または "-"）から渡す。

options:
  -i, --image <file>  確認対象の画像ファイルを添付する（複数指定可）
  -h, --help          このヘルプを表示する

environment:
  FACT_CHECK_REUSE_CACHE=1  現在の内容（未コミットの変更を含む）で 24 時間以内に成功したレポートがあれば、Codex を起動せずにそれを出力する。
                            プロンプトと画像が違っても、同じ内容のレポートはすべて再利用する
EOF
}

fail() {
  echo "$1" >&2
  exit 1
}

resolve_file() {
  local path=$1 dir base
  [[ -f $path ]] || fail "画像ファイルが見つからない: $path"
  dir=$(cd "$(dirname "$path")" && pwd) || exit 1
  base=$(basename "$path") || exit 1
  printf '%s/%s\n' "$dir" "$base"
}

# 現在の内容（未追跡のファイルを含む）を表す tree を返す。
# 実際の index の複写から作るので、追跡をやめて無視対象にしたファイルは入らない
snapshot() (
  # コマンド置換の中では set -e が及ばないので、各ステップの失敗を && / || exit 1 で呼び出し元へ伝える
  dir=$(mktemp -d) || exit 1
  trap 'rm -r "$dir"' EXIT
  index=$(git rev-parse --git-path index) || exit 1
  if [[ -e $index ]]; then
    cp -p "$index" "$dir/index" || exit 1
  fi
  export GIT_INDEX_FILE=$dir/index &&
    git add --all &&
    git write-tree
)

codex_args=(--search exec -s read-only --ephemeral)
positional=()

while (($# > 0)); do
  case $1 in
    -h | --help)
      usage
      exit 0
      ;;
    -i | --image)
      (($# >= 2)) || fail "$1 にはファイルパスが必要。"
      abs_img=$(resolve_file "$2")
      codex_args+=(-i "$abs_img")
      shift 2
      ;;
    --image=*)
      val=${1#--image=}
      [[ -n $val ]] || fail "--image= にはファイルパスが必要。"
      abs_img=$(resolve_file "$val")
      codex_args+=(-i "$abs_img")
      shift
      ;;
    --)
      shift
      positional+=("$@")
      break
      ;;
    -)
      positional+=("$1")
      shift
      ;;
    -*)
      fail "不明なオプション: $1（--help を参照）"
      ;;
    *)
      positional+=("$1")
      shift
      ;;
  esac
done

prompt=
if ((${#positional[@]} == 0)) || { ((${#positional[@]} == 1)) && [[ ${positional[0]} == - ]]; }; then
  if [[ -t 0 ]]; then
    usage >&2
    fail "プロンプトを引数または標準入力で渡す。"
  fi
  prompt=$(cat)
elif ((${#positional[@]} == 1)); then
  prompt=${positional[0]}
else
  usage >&2
  fail "プロンプトは 1 つだけ渡す。"
fi

[[ -n ${prompt//[[:space:]]/} ]] || fail "プロンプトが空。"

root=$(git rev-parse --show-toplevel 2>/dev/null) || root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

log_dir=$root/tmp/fact-check
# 成功したレポートの置き場所。内容（tree）ごとのディレクトリに、実行ログと同じ名前で置く
cache_dir=$log_dir/cache
# 再利用するレポートの新しさの上限（分）。一次情報（法令・候補問題の公表）の更新をまたいだレポートを使い続けない
cache_max_age_min=1440

# 外部送信前の機密検査（プロンプトと、git 管理下の未コミット差分）
tree=
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  tree=$(snapshot)
  # finish.sh review の中の codex review が呼ぶときは、同じ内容で検証済みのレポートを返し、Codex と Web 検索を繰り返さない。
  # 外部へ何も送らないので、機密検査もしない
  if [[ ${FACT_CHECK_REUSE_CACHE:-} == 1 ]]; then
    reused=
    while IFS= read -r report; do
      if [[ -z $reused ]]; then
        echo "この内容（tree $tree）で検証済みのレポートを再利用する（Codex は起動していない）。"
        echo "下のレポートにない対象・観点・画像を検証するときは、FACT_CHECK_REUSE_CACHE=0 をつけて実行し直す。"
        reused=1
      fi
      echo "--- 検証済みのレポート（Codex の実行ログ: $log_dir/$(basename "$report")） ---"
      cat "$report"
    done < <(find "$cache_dir/$tree" -maxdepth 1 -type f -name 'run-*' -mmin "-$cache_max_age_min" 2>/dev/null | sort)
    [[ -z $reused ]] || exit 0
  fi
  if git rev-parse --verify HEAD >/dev/null 2>&1; then
    diff_base=HEAD
  else
    diff_base=4b825dc642cb6eb9a060e54bf8d69288fbee4904
  fi
  {
    printf '%s\n' "$prompt"
    git diff "$diff_base" "$tree"
  } | mise run leaks
else
  printf '%s\n' "$prompt" | mise run leaks
fi

mkdir -p "$log_dir"
log=$(mktemp "$log_dir/run-XXXXXX")
report=$log.report

preamble=$(
  cat <<'EOF'
あなたは日本の第二種電気工事士試験の厳密なファクトチェッカー（読み取り専用サブエージェント）です。
提示された問題・解答・選択肢・解説・教材・図解・画像を「正しい前提」にせず、独立して最新の一次情報と照合してください。
あなた自身がファクトチェック用サブエージェントなので、`scripts/fact_check.sh` を再呼び出しせず、自身でライブ Web 検索とファイル閲覧を行って照合してください。

## 検証手順
1. `profile.yaml` の `target_exam.term` で対象試験年度を確認する。
2. ライブ Web 検索を使い、対象試験年度時点で有効な最新の一次情報を確認する。
   - 一般財団法人 電気技術者試験センター（shiken.or.jp）: 最新の試験制度・CBT方式・過去問と正答・技能試験の公表候補問題および欠陥の判断基準
   - e-Gov 法令検索（laws.e-gov.go.jp）・経済産業省: 電気事業法・電気工事士法・電気用品安全法・電気設備に関する技術基準を定める省令および同解釈の現行条文
   - JIS 規格（JIS C 0303 構内電気設備の配線用図記号、JIS C 2806 銅線用裸圧着スリーブ、JIS C 8305 等）
3. 次を漏れなく検証する。
   - 正解の正しさと、誤答選択肢に別解・曖昧さがないか
   - 法令用語・数値・境界値・緩和規定・例外条件が現行法令と一致しているか
   - 図記号・JIS 規格・略語展開が正確か（規格に英語語源の規定がない記号に推測の展開を当てていないか）
   - 解説・日常アナロジー・添付画像が試験上の正確さを損ねていないか

## 出力形式
項目ごとに以下を簡潔に出力してください。
- **対象**: カード ID・ファイル・論点など
- **判定**: `確認済み` / `誤り・修正要` / `要確認`
- **一次情報の根拠**: 機関名・法令名/条文または規格番号・確認した URL
- **指摘と修正案**: `誤り・修正要` または `要確認` の場合、何がどう誤り（または未到達・未公表）かと具体的な修正案

## 検証対象
EOF
)

codex_args+=(--)
codex_args+=(-)

# codex exec は最終の応答を標準出力に、実行ログを標準エラー出力に出す。
# 呼び出し元のコンテキストを汚さないよう、ログはファイルに残す
if ! printf '%s\n%s\n' "$preamble" "$prompt" |
  mise exec -- codex "${codex_args[@]}" 2>"$log" |
  tee "$report"; then
  rm -f "$report"
  tail -n 20 "$log" >&2
  fail "codex exec が失敗した。実行ログ: $log"
fi

# 検証の途中で内容が変わったら、どちらの内容を検証したレポートか分からないので残さない
if [[ -n $tree && $(snapshot) == "$tree" ]]; then
  mkdir -p "$cache_dir/$tree"
  mv "$report" "$cache_dir/$tree/$(basename "$log")"
else
  rm -f "$report"
fi

echo "Codex の実行ログ: $log" >&2
