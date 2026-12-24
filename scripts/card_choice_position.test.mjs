import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateChoicePositionRefs } from './card_choice_position.mjs';

function runValidation(card) {
  const errors = [];
  validateChoicePositionRefs(
    { id: 'test-001', type: 'choice', ...card },
    errors,
  );
  return errors;
}

/** errors が、field と raw の組 expected をこの順にちょうど報告していることを確かめる */
function assertReported(errors, expected) {
  assert.deepEqual(
    errors,
    expected.map(
      ([field, raw]) =>
        `test-001: ${field} contains choice position reference "${raw}" (選択肢は出題時にシャッフルされるため、番号ではなく内容で指すこと)`,
    ),
  );
}

describe('validateChoicePositionRefs', () => {
  it('対象の全フィールドで、番号・記号の各表記をカード ID・フィールド名・一致箇所・案内付きでエラーにする', () => {
    const errors = runValidation({
      question: '選択肢1と同じものは？',
      choices: ['選択肢２の逆', '選択肢③と同じ'],
      answer: '選択肢Aが正しい',
      explanation: '選択肢ｂは誤り',
      analogy: '選択肢ハは水道管でいう蛇口',
      answerMedia: {
        caption: '選択肢Ｃの図',
        callouts: ['選択肢d', '選択肢ニ'],
      },
    });

    assertReported(errors, [
      ['question', '選択肢1'],
      ['answer', '選択肢A'],
      ['explanation', '選択肢ｂ'],
      ['analogy', '選択肢ハ'],
      ['choices[0]', '選択肢２'],
      ['choices[1]', '選択肢③'],
      ['answerMedia.caption', '選択肢Ｃ'],
      ['answerMedia.callouts[0]', '選択肢d'],
      ['answerMedia.callouts[1]', '選択肢ニ'],
    ]);
  });

  it('「選択肢」と番号の間に半角・全角の空白があっても検出する', () => {
    assertReported(
      runValidation({ explanation: '選択肢 2 と、選択肢　３ は誤り' }),
      [
        ['explanation', '選択肢 2'],
        ['explanation', '選択肢　３'],
      ],
    );
  });

  it('「第N選択肢」「N番目の選択肢」の語順でも検出する', () => {
    assertReported(
      runValidation({ explanation: '第2選択肢と３番目の選択肢は誤り' }),
      [
        ['explanation', '第2選択肢'],
        ['explanation', '３番目の選択肢'],
      ],
    );
  });

  it('番号・記号を伴わない「選択肢」の語と、選択肢以外を指す序数・条文番号は通す', () => {
    assert.deepEqual(
      runValidation({
        question: '各選択肢に記載した以外の例外条件はないものとする',
        explanation:
          '他の選択肢は誤り。第1歩は第36条第1項の確認。1番目に電源を切る。',
      }),
      [],
    );
  });

  it('番号・記号で始まる内容（数値・個数・種別・器具名）で選択肢を指す文面は通す', () => {
    assert.deepEqual(
      runValidation({
        question: '選択肢4つのうち正しいものは？',
        explanation:
          '選択肢100Vは誤り。選択肢 2.0mm も誤り。選択肢D種接地工事が正しい。選択肢ロックナットは金属管用。',
      }),
      [],
    );
  });

  it('番号・記号の直後が文末のピリオドなら、小数点と区別して検出する', () => {
    assertReported(
      runValidation({ explanation: '正解は選択肢1．選択肢A. これは誤り' }),
      [
        ['explanation', '選択肢1'],
        ['explanation', '選択肢A'],
      ],
    );
  });

  it('「選択肢1つ目」「選択肢２個目」の序数は、個数の表現と区別して検出する', () => {
    assertReported(
      runValidation({ explanation: '選択肢1つ目は誤り。選択肢２個目が正しい' }),
      [
        ['explanation', '選択肢1'],
        ['explanation', '選択肢２'],
      ],
    );
  });

  it('画像の代替テキスト（answerMedia.alt）は、番号付きの表記があっても通す', () => {
    assert.deepEqual(
      runValidation({ answerMedia: { alt: '選択肢4を示す図' } }),
      [],
    );
  });

  it('選択式でないカードは、番号付きの表記があっても通す', () => {
    assert.deepEqual(
      runValidation({ type: undefined, explanation: '選択肢1は誤り' }),
      [],
    );
  });
});
