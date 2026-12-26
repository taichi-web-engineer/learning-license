import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALLOWED_ETYMOLOGY_CLAIMS,
  validateCardEtymology,
} from './card_etymology.mjs';

function runValidation(card) {
  const errors = [];
  validateCardEtymology({ id: 'test-001', ...card }, errors);
  return errors;
}

describe('validateCardEtymology', () => {
  it('未登録の「記号＝英単語」（全角・半角・複数語・短い先頭語・複合語）をカード ID・フィールド名・一致箇所・案内付きでエラーにする', () => {
    const errors = runValidation({
      explanation:
        'E＝Earth（接地極付）、LK = Lock（抜け止め形）、VE＝Vinyl Electric、B＝Breaker、NFB=No Fuse Breaker、CD=CombinedDucts、Wh=watt-hour、R=Resin (100V用)、S=Resin (90°C)',
    });

    assert.equal(errors.length, 9);
    for (const expected of [
      'E＝Earth',
      'LK = Lock',
      'VE＝Vinyl Electric',
      'B＝Breaker',
      'NFB=No Fuse Breaker',
      'CD=CombinedDucts',
      'Wh=watt-hour',
      'R=Resin',
      'S=Resin',
    ]) {
      assert.ok(
        errors.some(
          (err) =>
            err.includes('test-001') &&
            err.includes('explanation') &&
            err.includes(`"${expected}"`) &&
            err.includes('日本語の意味表記') &&
            err.includes('ALLOWED_ETYMOLOGY_CLAIMS'),
        ),
        `missing expected error for ${expected}: ${errors.join('\n')}`,
      );
    }
  });

  it('スペース区切りで複数の記号（複数文字記号を含む）が並んでも、後ろの記号を吸い込まず個別に判定する', () => {
    const errors = runValidation({
      explanation: 'L = Line LK = Lock',
    });

    assert.equal(errors.length, 2);
    assert.match(errors[0], /"L = Line"/);
    assert.match(errors[1], /"LK = Lock"/);

    assert.deepEqual(
      runValidation({
        explanation: 'CD = Combined Duct PF = Plastic Flexible Conduit',
      }),
      [],
    );
  });

  it('対象 8 フィールド（question・choices[]・answer・explanation・analogy・answerMedia.caption・answerMedia.callouts[]・answerMedia.alt）すべてを検査する', () => {
    const errors = runValidation({
      question: 'Q＝Question とは？',
      choices: ['正しい選択肢', 'T＝Terminal 端子'],
      answer: 'A＝Answer です',
      explanation: 'E＝Earth は未確認',
      analogy: 'WP＝Weather Proof のように覚える',
      answerMedia: {
        caption: 'H＝Hotaru スイッチ',
        callouts: ['安全な記述', 'M＝Motor 負荷'],
        alt: 'N＝Neutral 端子の写真',
      },
    });

    const expectedByField = [
      ['question', 'Q＝Question'],
      ['choices[1]', 'T＝Terminal'],
      ['answer', 'A＝Answer'],
      ['explanation', 'E＝Earth'],
      ['analogy', 'WP＝Weather Proof'],
      ['answerMedia.caption', 'H＝Hotaru'],
      ['answerMedia.callouts[1]', 'M＝Motor'],
      ['answerMedia.alt', 'N＝Neutral'],
    ];

    assert.equal(errors.length, expectedByField.length);
    for (const [field, matched] of expectedByField) {
      assert.ok(
        errors.some(
          (err) =>
            err.startsWith(`test-001: ${field} `) &&
            err.includes(`"${matched}"`),
        ),
        `missing error for ${field}: ${errors.join('\n')}`,
      );
    }
  });

  it('対象 8 フィールド以外（tags・category・type・svg・answerMedia.image・answerMedia.animation）の「記号＝英単語」は通す', () => {
    const errors = runValidation({
      tags: ['E＝Earth'],
      category: 'B＝Breaker',
      type: 'L＝Line',
      svg: '<text>N＝Neutral</text>',
      answerMedia: {
        image: 'media/cards/T＝Terminal.webp',
        animation: 'M＝Motor',
      },
    });

    assert.deepEqual(errors, []);
  });

  it('一次情報確認済みとして許可リストに登録された「記号＝英語展開」は全角・半角・空白差（全角空白含む）を含め通す', () => {
    assert.ok(ALLOWED_ETYMOLOGY_CLAIMS.has('PF=Plastic Flexible Conduit'));
    assert.ok(ALLOWED_ETYMOLOGY_CLAIMS.has('CD=Combined Duct'));

    const errors = runValidation({
      explanation:
        'CD = Combined  Duct（埋設）。CD＝Combined\u3000Duct。PF＝Plastic Flexible Conduit（自己消火性あり）。',
    });

    assert.deepEqual(errors, []);
  });

  it('許可リスト登録済み記号でも、綴り誤り・不完全な展開・全角空白後の余剰語は止める', () => {
    const errors = runValidation({
      explanation:
        'CD＝Combined Ducts。PF＝Plastic Flexible。CD＝Combined Duct\u3000Cable。',
    });

    assert.equal(errors.length, 3);
    assert.match(errors[0], /"CD＝Combined Ducts"/);
    assert.match(errors[1], /"PF＝Plastic Flexible"/);
    assert.match(errors[2], /"CD＝Combined Duct\u3000Cable"/);
  });

  it('右辺が日本語の意味表記、または大文字記号・数値・電気計算式（小文字添字・三角関数を含む）は通す', () => {
    const errors = runValidation({
      question:
        '丸形PSE＝VE/PF管、2.0mm＝35A、I＝V/R、P = V × I、v = 2Ir、P=VIcosθ、P=VIcos(θ)、pf=cos θ、pf=cos( 60° )、v=Vsin(2πft)、pf=cos(2θ)、v=Vmsin(ωt)、I=Ir + Im、pf=cosθ、v = Ir、R=r×2、V=Va-Vb、V=Va-V',
      explanation:
        'E＝接地極付、ET＝接地端子付、LK＝抜け止め形、VE＝硬質ポリ塩化ビニル電線管、r = 0.1Ω、1.6mm＝27A',
    });

    assert.deepEqual(errors, []);
  });

  it('記号を等号で英語語源に展開していない記述（括弧内単位名・語呂・6文字以上の英単語左辺）は通す', () => {
    const errors = runValidation({
      explanation:
        'IH（Induction Heating＝電磁誘導加熱）、Wh（watt-hour＝ワット時）、L（Line・線路側）とE（Earth・接地側）、Hはホタル（Hotaru）のHと覚える、Heating＝electric',
    });

    assert.deepEqual(errors, []);
  });
});
