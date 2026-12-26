/**
 * カードの各フィールドの型（web/src/types.ts の CardItem・AnswerMedia）を確かめる検査。
 * PWA はカードの JSON を型検査なしで取り込む（web/src/lib/decks.ts）ので、型の食い違いはここで止める。
 * フィールドがあるときの型だけを見る（必須かどうかは coach_cli.mjs の validateCard が見る）
 */

const STRING_FIELDS = [
  'id',
  'category',
  'priority',
  'type',
  'question',
  'svg',
  'answer',
  'explanation',
  'analogy',
];
const STRING_ARRAY_FIELDS = ['choices', 'tags'];
const MEDIA_STRING_FIELDS = ['image', 'alt', 'caption', 'animation', 'credit'];
const MEDIA_STRING_ARRAY_FIELDS = ['callouts'];

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function checkFields(target, label, { strings, stringArrays }, errors) {
  for (const field of strings) {
    if (target[field] !== undefined && typeof target[field] !== 'string') {
      errors.push(`${label}${field} must be a string`);
    }
  }
  for (const field of stringArrays) {
    const value = target[field];
    if (
      value !== undefined &&
      !(Array.isArray(value) && value.every((v) => typeof v === 'string'))
    ) {
      errors.push(`${label}${field} must be an array of strings`);
    }
  }
}

/** カード 1 枚のフィールドの型の不備を errors に積む */
export function validateCardFieldTypes(card, errors) {
  checkFields(
    card,
    `${card.id}: `,
    { strings: STRING_FIELDS, stringArrays: STRING_ARRAY_FIELDS },
    errors,
  );
  if (card.answerIndex !== undefined && !Number.isInteger(card.answerIndex)) {
    errors.push(`${card.id}: answerIndex must be an integer`);
  }
  if (isRecord(card.answerMedia)) {
    checkFields(
      card.answerMedia,
      `${card.id}: answerMedia.`,
      { strings: MEDIA_STRING_FIELDS, stringArrays: MEDIA_STRING_ARRAY_FIELDS },
      errors,
    );
  }
}
