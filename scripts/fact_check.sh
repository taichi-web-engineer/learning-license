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
  FACT_CHECK_REUSE_CACHE=1  同じ内容で 24 時間以内に成功したレポートがあれば、Codex を起動せずにそれを出力する。
                            未コミット差分があれば、差分（各ファイルのパス・モード・変更前後の内容）と profile.yaml が同じなら同じ内容とみなす
                            （差分にも profile.yaml にも触れないコミットを HEAD へ取り込んだ後も再利用する）。
                            未コミット差分がなければ、リポジトリ全体が同じなら同じ内容とみなす。
                            プロンプトと画像が違っても、同じ内容のレポートはすべて再利用する。
                            未コミット差分があるときは、差分の外のファイル（profile.yaml を除く）が変わっても再利用するので、
                            差分の外の対象を検証し直すときは FACT_CHECK_REUSE_CACHE=0 をつけて実行する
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
# 成功したレポートの置き場所。内容を表すキー（cache_key）ごとのディレクトリに、実行ログと同じ名前で置く
cache_dir=$log_dir/cache
# 再利用するレポートの新しさの上限（分）。一次情報（法令・候補問題の公表）の更新をまたいだレポートを使い続けない
cache_max_age_min=1440

# 外部送信前の機密検査（プロンプトと、git 管理下の未コミット差分）
tree=
cache_key=
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  tree=$(snapshot)
  if git rev-parse --verify HEAD >/dev/null 2>&1; then
    diff_base=HEAD
  else
    diff_base=4b825dc642cb6eb9a060e54bf8d69288fbee4904
  fi
  # 未コミット差分があれば、差分（各ファイルのパス・モード・変更前後の blob）と profile.yaml（対象試験年度）からキーを作る。
  # リポジトリ全体の tree をキーにすると、差分と無関係なコミットを取り込んだだけで検証済みのレポートを使えなくなる。
  # blob の省略形の長さはリポジトリの大きさで変わるので、省略させない
  raw_diff=$(git diff --raw --no-abbrev --no-renames "$diff_base" "$tree")
  if [[ -n $raw_diff ]]; then
    profile_blob=$(git rev-parse --verify --quiet "$tree:profile.yaml" || true)
    cache_key=$(printf '%s\n%s\n' "$raw_diff" "$profile_blob" | git hash-object --stdin)
  else
    cache_key=$tree
  fi
  # finish.sh review の中の codex review が呼ぶときは、同じ内容で検証済みのレポートを返し、Codex と Web 検索を繰り返さない。
  # 外部へ何も送らないので、機密検査もしない
  if [[ ${FACT_CHECK_REUSE_CACHE:-} == 1 ]]; then
    reused=
    while IFS= read -r report; do
      if [[ -z $reused ]]; then
        echo "この内容（キャッシュキー $cache_key）で検証済みのレポートを再利用する（Codex は起動していない）。"
        echo "下のレポートにない対象・観点・画像を検証するときは、FACT_CHECK_REUSE_CACHE=0 をつけて実行し直す。"
        reused=1
      fi
      echo "--- 検証済みのレポート（Codex の実行ログ: $log_dir/$(basename "$report")） ---"
      cat "$report"
    done < <(find "$cache_dir/$cache_key" -maxdepth 1 -type f -name 'run-*' -mmin "-$cache_max_age_min" 2>/dev/null | sort)
    [[ -z $reused ]] || exit 0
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
# 実行中に進み具合を確かめられるよう、ログの場所は codex の起動前に知らせる
echo "Codex の実行ログ: $log" >&2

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

## 判定対象と対象外
判定と総合判定は「判定対象」にだけつけ、それ以外で見つけた疑義は「対象外の参考指摘」に分けてください。
- 下の「未コミット差分のあるファイル」にファイルが並んでいる場合（変更の検証）: 判定対象は、その差分が変更した箇所（同じ節のコマンドで確かめる）のうち「検証対象」が担当する範囲（ファイル・デッキ・論点の指定がなければ差分すべて）と、「検証対象」が検証を求めると明示した箇所。影響確認・文脈確認のために読んだ未変更の既存記述と周辺ファイル（「検証対象」が影響確認・参考として挙げたものを含む）と、担当する範囲の外の差分は対象外とする。ただし、今回の変更が原因で未変更の箇所と食い違う場合は、変更した箇所の誤りとして判定対象に含める。
- 「なし」の場合（既存教材の監査・質問への回答・新規問題の作成など）: 「検証対象」が検証を求めた対象すべてを判定対象とする。

## 出力形式
次の 3 節をこの順に、簡潔に出力してください。

### 総合判定
判定対象の判定だけで決める。`誤り・修正要` が 1 件でもあれば `誤り・修正要`、それがなく `要確認` があれば `要確認`、すべて `確認済み` なら `確認済み`。対象外の参考指摘は総合判定に影響させない。

### 判定対象
項目ごとに以下を出力する。
- **対象**: カード ID・ファイル・論点など
- **判定**: `確認済み` / `誤り・修正要` / `要確認`
- **一次情報の根拠**: 機関名・法令名/条文または規格番号・確認した URL
- **指摘と修正案**: `誤り・修正要` または `要確認` の場合、何がどう誤り（または未到達・未公表）かと具体的な修正案

### 対象外の参考指摘
判定をつけず、項目ごとにファイル・箇所・疑義の内容・一次情報の根拠・修正案を出力する。なければ「なし」と出力する。
EOF
)

# 判定対象を決める材料として、未コミット差分のあるファイルと、差分の内容を見るコマンドを渡す。
# 作業ツリーではなく snapshot の tree と比べさせるので、未追跡のファイルも、移動したファイルの変更箇所も差分に出る
changes=なし
if [[ -n $tree ]]; then
  changed_files=$(git -c core.quotePath=false diff --name-only "$diff_base" "$tree")
  if [[ -n $changed_files ]]; then
    # shellcheck disable=SC2016 # バッククォートはコマンドの表記で、展開させない
    changes=$(printf '%s\n\n変更した箇所は `git diff -M %s %s` で確かめる（パスで絞るときは、移動したファイルの移動元も指定する）。' \
      "$changed_files" "$diff_base" "$tree")
  fi
fi

codex_args+=(--)
codex_args+=(-)

# codex exec は最終の応答を標準出力に、実行ログを標準エラー出力に出す。
# 呼び出し元のコンテキストを汚さないよう、ログはファイルに残す
if ! printf '%s\n\n## 未コミット差分のあるファイル\n%s\n\n## 検証対象\n%s\n' \
  "$preamble" "$changes" "$prompt" |
  mise exec -- codex "${codex_args[@]}" 2>"$log" |
  tee "$report"; then
  rm -f "$report"
  tail -n 20 "$log" >&2
  fail "codex exec が失敗した。実行ログ: $log"
fi

# 検証の途中で内容が変わったら、どちらの内容を検証したレポートか分からないので残さない
if [[ -n $tree && $(snapshot) == "$tree" ]]; then
  mkdir -p "$cache_dir/$cache_key"
  mv "$report" "$cache_dir/$cache_key/$(basename "$log")"
else
  rm -f "$report"
fi
