/**
 * カードの学習者向けテキストフィールドの走査。
 * カード本文を検査するスクリプト（card_etymology.mjs・card_choice_position.mjs・lint_exam_terms.mjs）がこの走査を使う。
 * 一部のフィールドを対象から外す検査は、その検査の側で外す。
 */

const CARD_SCALAR_FIELDS = ['question', 'answer', 'explanation', 'analogy'];

const ANSWER_MEDIA_SCALAR_FIELDS = ['caption', 'alt'];

function* iterScalarFields(record, fields, prefix = '') {
  for (const field of fields) {
    if (typeof record[field] === 'string') {
      yield [`${prefix}${field}`, record[field]];
    }
  }
}

function* iterStringList(prefix, items) {
  if (!Array.isArray(items)) return;
  for (const [index, item] of items.entries()) {
    if (typeof item === 'string') {
      yield [`${prefix}[${index}]`, item];
    }
  }
}

/**
 * カード 1 枚の学習者向けテキストフィールド（question・choices[]・answer・explanation・analogy・
 * answerMedia.caption・answerMedia.alt・answerMedia.callouts[]）を [フィールド名, 文字列] の組で順に返す。
 * 文字列でない値は読み飛ばす。
 */
export function* iterCardTextFields(card) {
  yield* iterScalarFields(card, CARD_SCALAR_FIELDS);
  yield* iterStringList('choices', card.choices);
  const media = card.answerMedia;
  if (media && typeof media === 'object' && !Array.isArray(media)) {
    yield* iterScalarFields(media, ANSWER_MEDIA_SCALAR_FIELDS, 'answerMedia.');
    yield* iterStringList('answerMedia.callouts', media.callouts);
  }
}
