import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, 'lint_ui_etymology.mjs');

const ANIMATION = 'src/components/animations/LockOutletAnimation.tsx';
const CHEAT_SHEET = 'src/components/CheatSheetView.tsx';
const CLEAN = 'export const Clean = () => <p>LK＝抜け止め形</p>;\n';

// web/ の代わりに検査させるディレクトリを dir に作る。files は「dir からのパス: 中身」で、
// 検査対象の 2 か所（図解・早見表）は、渡されなければ違反のない中身で置く
function makeWeb(dir, files) {
  const all = { [ANIMATION]: CLEAN, [CHEAT_SHEET]: CLEAN, ...files };
  for (const [file, content] of Object.entries(all)) {
    if (content === undefined) continue;
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
}

function run(dir) {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
}

describe('lint_ui_etymology.mjs', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-ui-etymology-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // 違反の行（stderr の 1 行 1 件）を、dir からのパスに直して返す
  function violations(result) {
    const prefix = `${path.relative(path.resolve(import.meta.dirname, '..'), dir)}/`;
    return result.stderr
      .split('\n')
      .filter(Boolean)
      .map((line) => line.replace(prefix, ''));
  }

  it('図解の JSX テキスト・文字列リテラル・テンプレートリテラルの静的部にある未確認英語語源を、ファイルパス・行番号・一致箇所・案内付きで止める', () => {
    makeWeb(dir, {
      [ANIMATION]: [
        'const count = 1;',
        'const note = `接地 $' + '{count} は',
        '  E＝Earth`;',
        'export const Lock = () => (',
        '  <text x="180" aria-label="B＝Breaker">',
        '    抜け止め形',
        '    LK＝Lock',
        '  </text>',
        ');',
        '',
      ].join('\n'),
    });

    const result = run(dir);

    assert.equal(result.status, 1, result.stderr);
    const lines = violations(result);
    assert.equal(lines.length, 3, result.stderr);
    for (const [line, raw] of [
      [3, 'E＝Earth'],
      [5, 'B＝Breaker'],
      [7, 'LK＝Lock'],
    ]) {
      assert.ok(
        lines.some(
          (text) =>
            text.startsWith(`${ANIMATION}:${line} `) &&
            text.includes(`"${raw}"`) &&
            text.includes('日本語の意味表記') &&
            text.includes('ALLOWED_ETYMOLOGY_CLAIMS'),
        ),
        `missing ${ANIMATION}:${line} ${raw}: ${result.stderr}`,
      );
    }
  });

  it('図解の下位ディレクトリの TSX と早見表も検査する', () => {
    const nested = 'src/components/animations/three/Label.tsx';
    makeWeb(dir, {
      [nested]: 'export const Label = () => <p>N＝Neutral</p>;\n',
      [CHEAT_SHEET]:
        "export const rows = ['安全な行', 'VE＝Vinyl Electric'];\n",
    });

    const result = run(dir);

    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(
      violations(result).map((line) => line.split(' contains ')[0]),
      [`${CHEAT_SHEET}:1`, `${nested}:1`],
    );
  });

  it('コードの代入・比較・props 渡し、日本語の意味表記、電気計算式、許可リストの展開、テストファイルは止めない', () => {
    makeWeb(dir, {
      [ANIMATION]: [
        "import { useState } from './react.js?mode=inline';",
        'const locked = true;',
        'let LK = locked;',
        'const E = LK === locked ? `v = Ir、P=VIcosθ` : "CD＝Combined Duct";',
        'export const Lock = () => (',
        '  <svg aria-hidden className="a b">',
        '    <path d="M 0 0" x={E} />',
        '    <text x="180">LK＝抜け止め形、E＝接地極付、v = Ir、2.0mm＝35A</text>',
        '  </svg>',
        ');',
        'void useState;',
        "export * from './icon.svg?mode=inline';",
        "void import('./icon.svg?mode=inline');",
        'void import(`./icon.svg?mode=inline`);',
        '',
      ].join('\n'),
      'src/components/animations/LockOutletAnimation.test.tsx':
        "export const sample = 'LK＝Lock';\n",
    });

    const result = run(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
  });

  it('エスケープや JSX の折り返しがあっても、表示される文面で判定し、違反のある行を出す', () => {
    makeWeb(dir, {
      [ANIMATION]: [
        'export const escaped = `LK\\uFF1DLock`;',
        'export const allowed = `\\nCD＝Combined Duct',
        '  T\\u003dTerminal と',
        '  E=Earth と',
        '  T=Terminal`;',
        'export const Lock = () => (',
        '  <p',
        '    title="接地',
        '      E=Earth"',
        '  >',
        '    PF=Plastic',
        '    Flexible Conduit',
        '    と',
        '    WP＝Weather',
        '    Proof',
        '  </p>',
        ');',
        'export const tagged = String.raw`\\u{110000}',
        '  M=Motor`;',
        '',
      ].join('\n'),
    });

    const result = run(dir);

    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(
      violations(result).map((line) => line.split(' (')[0]),
      [
        `${ANIMATION}:1 contains unverified English etymology "LK＝Lock"`,
        `${ANIMATION}:3 contains unverified English etymology "T=Terminal"`,
        `${ANIMATION}:4 contains unverified English etymology "E=Earth"`,
        `${ANIMATION}:5 contains unverified English etymology "T=Terminal"`,
        `${ANIMATION}:9 contains unverified English etymology "E=Earth"`,
        `${ANIMATION}:14 contains unverified English etymology "WP＝Weather Proof"`,
        `${ANIMATION}:19 contains unverified English etymology "M=Motor"`,
      ],
    );
  });

  it('検査対象のファイルが見つからなければ、通さずに検査の失敗（終了コード 2）にする', () => {
    makeWeb(dir, { [CHEAT_SHEET]: undefined });

    const result = run(dir);

    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /CheatSheetView\.tsx に当たるファイルがない/);
  });
});
