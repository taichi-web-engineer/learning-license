import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, 'lint_css_animations.mjs');

const INDEX_CSS = 'src/index.css';
const APP_TSX = 'src/App.tsx';

const CLEAN_CSS = [
  '@keyframes reveal-up {',
  '  from { opacity: 0; }',
  '  to { opacity: 1; }',
  '}',
  '.animate-reveal-up {',
  '  animation: reveal-up 300ms ease both;',
  '}',
  '@media (prefers-reduced-motion: reduce) {',
  '  .animate-reveal-up {',
  '    animation: none;',
  '  }',
  '}',
  '',
].join('\n');

const CLEAN_APP =
  'export const App = () => <div className="animate-reveal-up" />;\n';

function makeWeb(dir, files) {
  const all = { [INDEX_CSS]: CLEAN_CSS, [APP_TSX]: CLEAN_APP, ...files };
  for (const [file, content] of Object.entries(all)) {
    if (content === undefined) continue;
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
}

function run(dir) {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
}

describe('lint_css_animations.mjs', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-css-animations-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function violations(result) {
    const prefix = `${path.relative(path.resolve(import.meta.dirname, '..'), dir)}/`;
    return result.stderr
      .split('\n')
      .filter(Boolean)
      .map((line) => line.replace(prefix, ''));
  }

  it('未使用の .animate-* クラスを検出し、.test.tsx・コメント・import 指定子のみの参照は使用済みとみなさない', () => {
    makeWeb(dir, {
      [INDEX_CSS]: [
        '.animate-used { animation: a 1s infinite; }',
        '.animate-unused { animation: a 1s infinite; }',
        '.animate-only-in-test { animation: a 1s infinite; }',
        '.animate-only-in-import { animation: a 1s infinite; }',
        '@media (prefers-reduced-motion: reduce) {',
        '  .animate-used,',
        '  .animate-unused,',
        '  .animate-only-in-test,',
        '  .animate-only-in-import,',
        '  .animate-orphaned-reduced {',
        '    animation: none;',
        '  }',
        '}',
        '',
      ].join('\n'),
      [APP_TSX]: [
        "import './animate-only-in-import';",
        '// .animate-unused のコメント',
        'export const App = () => <div className="animate-used" />;',
        '',
      ].join('\n'),
      'src/App.test.tsx': 'export const sample = "animate-only-in-test";\n',
    });

    const result = run(dir);

    assert.equal(result.status, 1, result.stderr);
    const lines = violations(result);
    assert.equal(lines.length, 4, result.stderr);
    for (const [line, cls] of [
      [2, '.animate-unused'],
      [3, '.animate-only-in-test'],
      [4, '.animate-only-in-import'],
      [10, '.animate-orphaned-reduced'],
    ]) {
      assert.ok(
        lines.some(
          (text) =>
            text.startsWith(`${INDEX_CSS}:${line} `) &&
            text.includes(`"${cls}"`) &&
            text.includes('未使用'),
        ),
        `missing ${INDEX_CSS}:${line} ${cls}: ${result.stderr}`,
      );
    }
  });

  it('CSS のコメント・文字列・@keyframes 内の記述をクラス定義と誤認しない', () => {
    makeWeb(dir, {
      [INDEX_CSS]: [
        '/* .animate-commented { animation: a 1s; } */',
        '.note::after { content: ".animate-in-string"; }',
        '@keyframes animate-keyframe-only {',
        '  from { opacity: 0; }',
        '  to { opacity: 1; }',
        '}',
        '.animate-reveal-up { animation: animate-keyframe-only 300ms both; }',
        '@media (prefers-reduced-motion: reduce) {',
        '  .animate-reveal-up { animation: none; }',
        '}',
        '',
      ].join('\n'),
    });

    const result = run(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
  });

  it('@media (prefers-reduced-motion: reduce) での停止漏れ・無効宣言・否定メディアクエリ・部分停止・上書きを止め、有効な停止宣言は許容する', () => {
    makeWeb(dir, {
      [INDEX_CSS]: [
        '.animate-missing { animation: a 1s infinite; }',
        '.animate-noop { animation: a 1s infinite; }',
        '.animate-wrong-media { animation: a 1s infinite; }',
        '.animate-negated-media { animation: a 1s infinite; }',
        '.animate-nested-negated { animation: a 1s infinite; }',
        '.animate-partial-stop { animation: a 1s infinite; }',
        '.animate-unitless-zero { animation: a 1s infinite; }',
        '.animate-fill-none { animation: a 1s infinite; }',
        '.animate-var-func { animation: a 1s infinite; }',
        '.animate-quoted-name { animation: a 1s infinite; }',
        '.animate-shorthand-overridden { animation: a 1s infinite; }',
        '.animate-inherit-val { animation: a 1s infinite; }',
        '.animate-zero-sec { animation: a 1s infinite; }',
        '.animate-shorthand-none { animation: a 1s infinite; }',
        '.animate-important-stop { animation: a 1s infinite; }',
        '.animate-or-not-hover { animation: a 1s infinite; }',
        '@media (min-width: 768px) {',
        '  .animate-wrong-media { animation: none; }',
        '}',
        '@media not (prefers-reduced-motion: reduce) {',
        '  .animate-negated-media { animation: none; }',
        '}',
        '@media (not ((prefers-reduced-motion: reduce))) {',
        '  .animate-nested-negated { animation: none; }',
        '}',
        '@media (prefers-reduced-motion: reduce) or (not (hover: hover)) {',
        '  .animate-or-not-hover { animation: none; }',
        '}',
        '@media (prefers-reduced-motion: reduce) {',
        '  .animate-noop { opacity: 1; }',
        '  .animate-partial-stop { animation: none, pulse 1s infinite; }',
        '  .animate-unitless-zero { animation-duration: 0; }',
        '  .animate-fill-none { animation: pulse 1s none; }',
        '  .animate-var-func { animation: var(--motion) 0s; }',
        '  .animate-quoted-name { animation: "pulse" 1s infinite; }',
        '  .animate-shorthand-overridden { animation: none 1s ease; animation-name: pulse; }',
        '  .animate-inherit-val { animation: inherit; }',
        '  .animate-zero-sec { animation-duration: 0s; }',
        '  .animate-shorthand-none { animation: none 1s ease; }',
        '  .animate-important-stop { animation: none !important; animation: pulse 1s infinite; }',
        '}',
        '',
      ].join('\n'),
      [APP_TSX]:
        'export const App = () => <div className="animate-missing animate-noop animate-wrong-media animate-negated-media animate-nested-negated animate-partial-stop animate-unitless-zero animate-fill-none animate-var-func animate-quoted-name animate-shorthand-overridden animate-inherit-val animate-zero-sec animate-shorthand-none animate-important-stop animate-or-not-hover" />;\n',
    });

    const result = run(dir);

    assert.equal(result.status, 1, result.stderr);
    const lines = violations(result);
    assert.equal(lines.length, 12, result.stderr);
    for (const [line, cls] of [
      [1, '.animate-missing'],
      [2, '.animate-noop'],
      [3, '.animate-wrong-media'],
      [4, '.animate-negated-media'],
      [5, '.animate-nested-negated'],
      [6, '.animate-partial-stop'],
      [7, '.animate-unitless-zero'],
      [8, '.animate-fill-none'],
      [9, '.animate-var-func'],
      [10, '.animate-quoted-name'],
      [11, '.animate-shorthand-overridden'],
      [12, '.animate-inherit-val'],
    ]) {
      assert.ok(
        lines.some(
          (text) =>
            text.startsWith(`${INDEX_CSS}:${line} `) &&
            text.includes(`"${cls}"`) &&
            text.includes('prefers-reduced-motion: reduce'),
        ),
        `missing ${INDEX_CSS}:${line} ${cls}: ${result.stderr}`,
      );
    }
  });

  it('TSX のインライン style に書かれた禁止モーションプロパティ 11 種と条件式・型アサーション・文字列キー・スプレッド内をすべて止める', () => {
    makeWeb(dir, {
      'src/MotionStyles.tsx': [
        'import type { CSSProperties } from "react";',
        'export const MotionStyles = ({ active }: { active: boolean }) => (',
        '  <div>',
        "    <span style={{ transition: 'all 300ms' }} />",
        "    <span style={{ transitionDuration: '200ms' }} />",
        "    <span style={{ transitionProperty: 'opacity' }} />",
        "    <span style={{ transitionTimingFunction: 'ease' }} />",
        "    <span style={{ 'transitionDelay': '50ms' }} />",
        "    <span style={{ animation: 'spin 1s linear infinite' } as CSSProperties} />",
        "    <span style={{ animationDuration: '1s' }} />",
        "    <span style={{ animationName: 'reveal-up' }} />",
        "    <span style={{ animationTimingFunction: 'linear' }} />",
        "    <span style={{ [`animationDelay`]: '100ms' }} />",
        "    <span style={active ? { animationIterationCount: 'infinite' } : undefined} />",
        "    <span style={{ ...(active && { transition: 'opacity 200ms' }) }} />",
        '  </div>',
        ');',
        '',
      ].join('\n'),
    });

    const result = run(dir);

    assert.equal(result.status, 1, result.stderr);
    const lines = violations(result);
    assert.equal(lines.length, 12, result.stderr);
    const expected = [
      [4, 'transition'],
      [5, 'transitionDuration'],
      [6, 'transitionProperty'],
      [7, 'transitionTimingFunction'],
      [8, 'transitionDelay'],
      [9, 'animation'],
      [10, 'animationDuration'],
      [11, 'animationName'],
      [12, 'animationTimingFunction'],
      [13, 'animationDelay'],
      [14, 'animationIterationCount'],
      [15, 'transition'],
    ];
    for (const [line, prop] of expected) {
      assert.ok(
        lines.some(
          (text) =>
            text.startsWith(`src/MotionStyles.tsx:${line} `) &&
            text.includes(`"${prop}"`),
        ),
        `missing src/MotionStyles.tsx:${line} ${prop}: ${result.stderr}`,
      );
    }
  });

  it('index.css にない animate-*（Tailwind 標準・任意値・バリアント付き）に同じ文字列の motion-reduce:animate-none がなければ、ファイル・行・クラス名を示して止める', () => {
    makeWeb(dir, {
      'src/spinner.ts': [
        "export const SPIN = 'size-4 animate-spin';",
        "export const STOP_ELSEWHERE = 'motion-reduce:animate-none';",
        '',
      ].join('\n'),
      [APP_TSX]: [
        'export const App = ({ busy }: { busy: boolean }) => (',
        '  <div className="animate-reveal-up">',
        '    <i className="animate-ping rounded-full" />',
        '    <i className="animate-pulse motion-reduce:hidden" />',
        '    <i className="hover:animate-bounce" />',
        '    <i className="animate-[wiggle_1s_ease-in-out_infinite]" />',
        '    <i className="motion-reduce:animate-spin" />',
        '    <i className="animate-[animation:spin_1s_linear_infinite]" />',
        '    <i className="animate-spin! motion-reduce:animate-none" />',
        '    <i className="md:animate-spin motion-reduce:animate-none" />',
        '    <i className="before:animate-spin motion-reduce:animate-none!" />',
        '    <i className={`size-3 $' +
          "{busy ? 'animate-spin' : ''} motion-reduce:animate-none`} />",
        '    <i',
        '      className={`size-3',
        '        animate-(--my-animation) $' + '{busy}`}',
        '    />',
        '  </div>',
        ');',
        '',
      ].join('\n'),
    });

    const result = run(dir);

    assert.equal(result.status, 1, result.stderr);
    const lines = violations(result);
    const expected = [
      ['src/spinner.ts', 1, 'animate-spin'],
      [APP_TSX, 3, 'animate-ping'],
      [APP_TSX, 4, 'animate-pulse'],
      [APP_TSX, 5, 'hover:animate-bounce'],
      [APP_TSX, 6, 'animate-[wiggle_1s_ease-in-out_infinite]'],
      [APP_TSX, 7, 'motion-reduce:animate-spin'],
      [APP_TSX, 8, 'animate-[animation:spin_1s_linear_infinite]'],
      [APP_TSX, 9, 'animate-spin!'],
      [APP_TSX, 10, 'md:animate-spin'],
      [APP_TSX, 11, 'before:animate-spin'],
      [APP_TSX, 12, 'animate-spin'],
      [APP_TSX, 15, 'animate-(--my-animation)'],
    ];
    assert.equal(lines.length, expected.length, result.stderr);
    for (const [file, line, cls] of expected) {
      assert.ok(
        lines.some(
          (text) =>
            text.startsWith(`${file}:${line} `) &&
            text.includes(`"${cls}"`) &&
            text.includes('視差効果を減らす設定'),
        ),
        `missing ${file}:${line} ${cls}: ${result.stderr}`,
      );
    }
  });

  it('許可される形（motion-reduce:animate-none を併用した animate-*、motion-safe:animate-*、animate-none、.ts からの参照、非モーション style、計算キー、style 以外の props）は止めない', () => {
    makeWeb(dir, {
      [INDEX_CSS]: [
        '.animate-from-ts { animation: a 1s infinite; }',
        '.animate-reveal-up { animation: a 300ms both; }',
        '@media (prefers-reduced-motion: reduce) {',
        '  .animate-from-ts,',
        '  .animate-reveal-up {',
        '    animation: none;',
        '  }',
        '}',
        '',
      ].join('\n'),
      'src/theme.ts': "export const FLOW_CLASS = 'animate-from-ts';\n",
      [APP_TSX]: [
        "import { FLOW_CLASS } from './theme';",
        "const transition = '--custom-var';",
        'const Box = (_props: { config: { transition: string } }) => null;',
        'export const App = () => (',
        '  <div',
        '    className={`animate-reveal-up animate-spin motion-safe:hover:animate-ping motion-reduce:animate-none transition-all duration-300 motion-reduce:transition-none $' +
          '{FLOW_CLASS}`}',
        '    style={{ width: "50%", transform: "translateY(0px)", [transition]: "1" }}',
        '  >',
        '    <Box config={{ transition: "fade" }} />',
        '    <i className="motion-safe:animate-spin" />',
        '    <i className="animate-none sm:motion-safe:animate-[spin_2s_linear_infinite]" />',
        '    <i className="animate-bounce animate-spin! motion-reduce:animate-none!" />',
        '    <i className={`animate-spin-$' + '{FLOW_CLASS}`} />',
        '  </div>',
        ');',
        '',
      ].join('\n'),
    });

    const result = run(dir);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
  });

  it('index.css の欠落や TSX の構文エラーは通さずに検査の失敗（終了コード 2）にする', () => {
    makeWeb(dir, { [INDEX_CSS]: undefined });
    const missingCss = run(dir);
    assert.equal(missingCss.status, 2, missingCss.stderr);

    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-css-animations-'));
    try {
      makeWeb(dir2, { [APP_TSX]: 'export const Broken = () => <div ;\n' });
      const syntaxError = run(dir2);
      assert.equal(syntaxError.status, 2, syntaxError.stderr);
      assert.match(syntaxError.stderr, /解析できない/);
    } finally {
      fs.rmSync(dir2, { recursive: true, force: true });
    }
  });
});
