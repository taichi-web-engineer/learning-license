/**
 * 選択式カードの文面が、選択肢を位置の番号・記号で指していないかを確かめる検査。
 * PWA は出題のたびに選択肢を並べ替える（web/src/lib/fsrsEngine.ts の shuffleChoices）ので、
 * data/cards/ のカードの choices の配列順に基づく番号は、学習者の見る並びと食い違う。
 */

import { iterCardTextFields } from './card_text_fields.mjs';

const DIGIT = '[1-9１-９]';

// 番号・記号の直後に続くと、位置ではなく選択肢の内容（100V、D種接地工事、ロックナット）を指す語になる文字。
const CONTENT_FOLLOWS = '[0-9０-９A-Za-zＡ-Ｚａ-ｚァ-ヶー種Ωφ%％°]';
// 個数（4つ、2個）。序数（1つ目、2個目）は位置参照のまま検出する。
const COUNT_FOLLOWS = '[つ個](?!目)';
// 小数点（2.0mm）。文末のピリオド（選択肢1.）は位置参照のまま検出する。
const DECIMAL_FOLLOWS = '[.．][0-9０-９]';

// 「選択肢」の直後（空白を挟む場合を含む）の番号・記号、「第N選択肢」、「N番目の選択肢」。
// 番号・記号を伴わない「選択肢」の語と、選択肢以外を指す序数・条文番号（第1条、1番目）は対象にしない。
const CHOICE_POSITION_RE = new RegExp(
  `選択肢\\s*(?:${DIGIT}|[①-⑨A-Da-dＡ-Ｄａ-ｄイロハニ])(?!${CONTENT_FOLLOWS}|${COUNT_FOLLOWS}|${DECIMAL_FOLLOWS})|第${DIGIT}選択肢|${DIGIT}番目の選択肢`,
  'g',
);

// 画像の代替テキストは、図そのものの説明なので対象にしない（Issue #336）。
const UNCHECKED_FIELD = 'answerMedia.alt';

/**
 * 選択式カード 1 枚の対象フィールドから、選択肢の位置参照をすべて検出し、errors に積む。
 */
export function validateChoicePositionRefs(card, errors) {
  if (card.type !== 'choice') return;
  for (const [field, text] of iterCardTextFields(card)) {
    if (field === UNCHECKED_FIELD) continue;
    for (const [raw] of text.matchAll(CHOICE_POSITION_RE)) {
      errors.push(
        `${card.id}: ${field} contains choice position reference "${raw}" (選択肢は出題時にシャッフルされるため、番号ではなく内容で指すこと)`,
      );
    }
  }
}
