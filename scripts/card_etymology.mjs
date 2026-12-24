/**
 * 試験知識の文面内の未確認の英語語源・略語展開（記号＝英単語）を検出する検査。
 * カード（coach_cli.mjs の validate）と、図解・早見表の UI 文面（lint_ui_etymology.mjs）が同じ判定を使う。
 */

/**
 * 一次情報（JIS 規格・法令・所管省庁・業界団体・メーカー公式資料）で
 * 正式な由来・略語展開が確認できた「記号=英語展開」の許可リスト。
 *
 * 1 文字記号（例: E=Earth）は配線図記号（JIS C 0303 等）など別分野で
 * 語源の裏付けがない箇所と衝突するためここへ登録せず、日本語の意味表記や括弧併記を使う。
 */
export const ALLOWED_ETYMOLOGY_CLAIMS = new Set([
  // 合成樹脂製可とう電線管工業会「どんな種類があるの？・用語の解説」「法規・規格について」
  // (https://www.pf-cd.gr.jp/about/kind.php, https://www.pf-cd.gr.jp/faq/regulation.php)
  'PF=Plastic Flexible Conduit',
  // 合成樹脂製可とう電線管工業会「どんな種類があるの？・用語の解説」「法規・規格について」
  // (https://www.pf-cd.gr.jp/about/kind.php, https://www.pf-cd.gr.jp/faq/regulation.php)
  'CD=Combined Duct',
]);

// 英数字記号（1〜5文字）と小文字を含む英単語（複数語・ハイフン・& 連結、半角/全角空白区切りを含む）を等号で結ぶ形式。
// 後続の「記号＝...」を吸い込まないよう 2 語目以降の前に否定先読みを置く。
const ETYMOLOGY_CLAIM_RE =
  /(?<![A-Za-z0-9])([A-Za-z0-9]{1,5})\s*[＝=]\s*([A-Za-z]*[a-z][A-Za-z]*(?:(?:[ \t\u3000]+(?:&[ \t\u3000]+)?|-)(?![A-Za-z0-9]+\s*[＝=])[A-Za-z]+)*)(?![A-Za-z0-9])/g;

// 右辺が 1〜2 文字の電気変数（例: R=r×2 の "r"、I=Ir + Im の "Ir"）や
// それらの減算（例: V=Va-Vb、V=Va-V）のみで構成される場合は電気計算式として許容する。
// "NFB=No Fuse Breaker" や "CD=CombinedDucts"・"Wh=watt-hour" は除外しない。
const FORMULA_EXPR_RE = /^[A-Z]?[a-z](?:-(?:[A-Z]?[a-z]|[A-Z]))*$/;
// 三角関数＋角度（例: P=VIcosθ、P=VIcos(θ)、pf=cos θ、pf=cos( 60° )、v=Vsin(2πft)、v=Vmsin(ωt)）も計算式として許容する。
// 係数は 1〜2 文字の電気変数列に、括弧内は角度記号（θ/φ/ω/π、および °C/°F を除く °）を含む数式に限定し、"Resin (100V用)"・"Resin (90°C)" 等の見逃しを防ぐ。
const TRIG_TERM_RE = /^(?:[A-Z][a-z]?)*(?:sin|cos|tan)$/;
const TRIG_ANGLE_FOLLOW_RE =
  /^[ \t\u3000]*(?:[θφω]|\([^)\u3040-\u9FFF]*(?:[θφωπ]|°(?![CF]))[^)\u3040-\u9FFF]*\))/;

const SCALAR_FIELDS = ['question', 'answer', 'explanation', 'analogy'];

function pushStringList(fields, prefix, items) {
  if (!Array.isArray(items)) return;
  for (let i = 0; i < items.length; i++) {
    if (typeof items[i] === 'string')
      fields.push([`${prefix}[${i}]`, items[i]]);
  }
}

/**
 * カード 1 枚の、学習者に見せる文面のフィールドを、フィールド名と文面の組で返す。
 */
export function collectCardTextFields(card) {
  const fields = [];
  for (const name of SCALAR_FIELDS) {
    if (typeof card[name] === 'string') fields.push([name, card[name]]);
  }
  pushStringList(fields, 'choices', card.choices);
  const media = card.answerMedia;
  if (media && typeof media === 'object' && !Array.isArray(media)) {
    if (typeof media.caption === 'string') {
      fields.push(['answerMedia.caption', media.caption]);
    }
    pushStringList(fields, 'answerMedia.callouts', media.callouts);
  }
  return fields;
}

function normalizeClaim(symbol, expansion) {
  return `${symbol}=${expansion.replace(/[ \t\u3000]+/g, ' ')}`;
}

function isFormulaClaim(expansion, afterMatch) {
  return (
    FORMULA_EXPR_RE.test(expansion) ||
    (TRIG_TERM_RE.test(expansion) && TRIG_ANGLE_FOLLOW_RE.test(afterMatch))
  );
}

/**
 * text 内の未確認の英語語源・略語展開を、一致箇所 raw と text 内の位置 index の組で返す。
 */
export function findUnverifiedEtymologyClaims(text) {
  const claims = [];
  for (const match of text.matchAll(ETYMOLOGY_CLAIM_RE)) {
    const [raw, symbol, expansion] = match;
    const afterMatch = text.slice(match.index + raw.length);
    if (isFormulaClaim(expansion, afterMatch)) continue;
    if (ALLOWED_ETYMOLOGY_CLAIMS.has(normalizeClaim(symbol, expansion)))
      continue;
    claims.push({ raw, index: match.index });
  }
  return claims;
}

/**
 * 検出した一致箇所 raw を、場所 location と直し方の案内を添えたエラー文にする。
 */
export function formatEtymologyError(location, raw) {
  return `${location} contains unverified English etymology "${raw}" (日本語の意味表記へ書き換えるか、一次情報で根拠を確認して scripts/card_etymology.mjs の ALLOWED_ETYMOLOGY_CLAIMS に登録してください)`;
}

/**
 * カード 1 枚の対象フィールドから未確認の英語語源・略語展開を検出し、errors に積む。
 */
export function validateCardEtymology(card, errors) {
  for (const [field, text] of collectCardTextFields(card)) {
    for (const { raw } of findUnverifiedEtymologyClaims(text)) {
      errors.push(formatEtymologyError(`${card.id}: ${field}`, raw));
    }
  }
}
