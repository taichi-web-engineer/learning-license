import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  diagramFileName,
  parseArgs,
  parseClicks,
  RENDER_ENV,
  renderAnimation,
  resolveRepresentativeCard,
  stateFileName,
} from './render_animation.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'render_animation.mjs');

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

describe('render_animation.mjs の CLI 引数と異常系', () => {
  let tmp;
  let outDir;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(tmpdir(), 'render-animation-cli-'));
    outDir = path.join(tmp, 'out');
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  for (const flag of ['--help', '-h']) {
    it(`${flag} は必須オプションなしでも使い方を出して 0 で終わる`, () => {
      const res = runCli([flag]);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /^Usage: /);
      assert.match(res.stdout, /^ {2}--id <animationId> +\S/m);
      assert.match(res.stdout, /^Usage: .* \[--out <dir>\] /);
      assert.match(
        res.stdout,
        /^ {2}--out <dir> +\S.*（既定: tmp\/anim-preview）$/m,
      );
      assert.match(res.stdout, /^ {2}--width <px> +\S.*（既定: 375）$/m);
      assert.match(res.stdout, /^ {2}--clicks <操作列> +\S/m);
    });
  }

  for (const [name, option, args] of [
    ['--id が欠けている', '--id', ['--out', 'out']],
    ['--out が空文字', '--out', ['--id', 'single-phase-2vs3', '--out', '']],
    ['--out が空白だけ', '--out', ['--id', 'single-phase-2vs3', '--out', '  ']],
  ]) {
    it(`${name}ときはエラーと使い方を出して 1 で終わる`, () => {
      const res = runCli(args);
      assert.equal(res.status, 1);
      assert.match(res.stderr, new RegExp(`^Error: .*${option}`));
      assert.match(res.stderr, /Usage: /);
    });
  }

  it('--out を省くと、出力先を tmp/anim-preview の絶対パスにする', () => {
    assert.equal(
      parseArgs(['--id', 'single-phase-2vs3']).out,
      path.resolve('tmp/anim-preview'),
    );
  });

  it('--id や --out が空白だけのときは例外を投げる', () => {
    assert.throws(
      () => parseArgs(['--id', '  ', '--out', outDir]),
      /--id.*empty/,
    );
    assert.throws(
      () => parseArgs(['--id', 'single-phase-2vs3', '--out', '  ']),
      /--out.*empty/,
    );
  });

  it('省略したオプションは既定値にし、--out を絶対パスにする', () => {
    assert.deepEqual(
      parseArgs(['--id', ' single-phase-2vs3 ', '--out', outDir]),
      {
        help: false,
        id: 'single-phase-2vs3',
        out: path.resolve(outDir),
        width: 375,
        clicks: [],
        diagramOnly: false,
        skipBuild: false,
      },
    );
  });

  it('--clicks は指定ごとに 1 つの操作列にし、回数を省いた要素は 1 回にする', () => {
    const { clicks } = parseArgs([
      '--id',
      'x',
      '--out',
      outDir,
      '--clicks',
      '1.6mm:3, 2.0mm',
      '--clicks',
      '2.0mm : 2',
    ]);
    assert.deepEqual(clicks, [
      [
        { name: '1.6mm', count: 3 },
        { name: '2.0mm', count: 1 },
      ],
      [{ name: '2.0mm', count: 2 }],
    ]);
  });

  it('--clicks の不正な操作列は、図解を開く前の引数の解釈で例外を投げる', () => {
    const parse = (clicks) =>
      parseArgs(['--id', 'x', '--out', outDir, '--clicks', clicks]);
    for (const clicks of ['1.6mm:0', '1.6mm:1.5', '1.6mm:-1', '1.6mm:']) {
      assert.throws(() => parse(clicks), /--clicks.*integer >= 1/, clicks);
    }
    for (const clicks of ['1.6mm:3,,2.0mm:1', '1.6mm:3,', ' ', ':3']) {
      assert.throws(() => parse(clicks), /--clicks.*button name/, clicks);
    }
  });

  it('--width は 320〜1920 の整数だけを受け付ける', () => {
    const parse = (width) =>
      parseArgs(['--id', 'x', '--out', outDir, '--width', width]);
    assert.equal(parse('320').width, 320);
    assert.equal(parse('1920').width, 1920);
    for (const width of ['319', '1921', '375px']) {
      assert.throws(() => parse(width), /--width.*320 to 1920/);
    }
  });

  it('図解のない ID では、使える ID を出して 1 で終わり、出力先を作らない', () => {
    const res = runCli(['--id', 'no-such-animation', '--out', outDir]);
    assert.equal(res.status, 1);
    assert.match(
      res.stderr,
      /^Error: Unknown animation ID: no-such-animation \(available: .*single-phase-2vs3/,
    );
    assert.equal(fs.existsSync(outDir), false);
  });
});

describe('parseClicks', () => {
  it('最後の : より後ろを回数として読み、: を含むボタン名を指定できる', () => {
    assert.deepEqual(parseClicks('1.6mm: 0本:2'), [
      { name: '1.6mm: 0本', count: 2 },
    ]);
  });
});

describe('resolveRepresentativeCard', () => {
  let cardsDir;
  const writeDeck = (filename, cards) =>
    fs.writeFileSync(path.join(cardsDir, filename), JSON.stringify({ cards }));
  beforeEach(() => {
    cardsDir = fs.mkdtempSync(path.join(tmpdir(), 'render-animation-cards-'));
    // ファイル名順で先のデッキを後から書き、ディレクトリの列挙順ではなく名前順で選ぶことを確かめる
    writeDeck('b.json', [
      { id: 'b-001', question: 'Q', answerMedia: { animation: 'elcb-trip' } },
    ]);
    writeDeck('a.json', [
      { id: 'a-001', question: 'Q' },
      { id: 'a-002', question: 'Q', answerMedia: { animation: 'elcb-trip' } },
      { id: 'a-003', question: 'Q', answerMedia: { animation: 'elcb-trip' } },
      { id: 'a-004', question: 'Q', answerMedia: { image: 'x.webp' } },
    ]);
    fs.writeFileSync(path.join(cardsDir, 'README.txt'), 'not json');
  });
  afterEach(() => fs.rmSync(cardsDir, { recursive: true, force: true }));

  it('その図解を最初に使っているカード（ファイル名順、デッキ内の並び順）を返す', () => {
    assert.equal(resolveRepresentativeCard('elcb-trip', cardsDir).id, 'a-002');
  });

  it('どのカードも使っていない図解では、使える ID を添えた例外を投げる', () => {
    assert.throws(
      () => resolveRepresentativeCard('megger-test', cardsDir),
      /Unknown animation ID: megger-test \(available: elcb-trip\)/,
    );
  });
});

describe('stateFileName', () => {
  it('連番を 2 桁にそろえ、ラベルの記号と空白をハイフンにまとめる', () => {
    assert.equal(
      stateFileName('single-phase-2vs3', 1, '単相2線式 (×2)'),
      'single-phase-2vs3-01-単相2線式-2.png',
    );
    assert.equal(stateFileName('x', 12, 'a/b'), 'x-12-a-b.png');
  });

  it('長い操作列のラベルは切り、ファイル名をファイルシステムの上限（255 バイト）に収める', () => {
    const name = stateFileName('x', 3, '本-x1-'.repeat(60));
    assert.match(name, /^x-03-本-x1-.*[^-]\.png$/);
    assert.equal(Buffer.byteLength(name) <= 255, true, name);
  });

  it('文字も数字もないラベルは state にする', () => {
    assert.equal(stateFileName('x', 3, ' ▶ '), 'x-03-state.png');
  });
});

describe('renderAnimation', () => {
  let outDir;
  const opts = (overrides = {}) => ({
    id: 'elcb-trip',
    out: outDir,
    width: 375,
    clicks: [],
    diagramOnly: false,
    skipBuild: false,
    ...overrides,
  });
  const write = (name) => fs.writeFileSync(path.join(outDir, name), 'png');
  beforeEach(() => {
    outDir = path.join(
      fs.mkdtempSync(path.join(tmpdir(), 'render-animation-out-')),
      'nested',
    );
  });
  afterEach(() =>
    fs.rmSync(path.dirname(outDir), { recursive: true, force: true }),
  );

  it('出力先を作り、指定を環境変数で渡し、書き出された PNG を名前順に返す', () => {
    let env;
    const clicks = [[{ name: '1.6mm', count: 3 }]];
    const files = renderAnimation(opts({ width: 1024, clicks }), {
      capture(given) {
        env = given;
        write('elcb-trip-01-テスト.png');
        write('elcb-trip-00-initial.png');
        return 0;
      },
    });
    assert.deepEqual(env, {
      [RENDER_ENV.id]: 'elcb-trip',
      [RENDER_ENV.out]: outDir,
      [RENDER_ENV.width]: '1024',
      [RENDER_ENV.clicks]: JSON.stringify(clicks),
      [RENDER_ENV.diagramOnly]: '0',
      PLAYWRIGHT_SKIP_BUILD: '0',
    });
    assert.deepEqual(files, [
      path.join(outDir, 'elcb-trip-00-initial.png'),
      path.join(outDir, 'elcb-trip-01-テスト.png'),
    ]);
  });

  it('--skip-build のときは、Playwright の起動時のビルドを省かせる', () => {
    let env;
    renderAnimation(opts({ skipBuild: true }), {
      capture(given) {
        env = given;
        write('elcb-trip-00-initial.png');
        return 0;
      },
    });
    assert.equal(env.PLAYWRIGHT_SKIP_BUILD, '1');
  });

  it('同じ図解の前回の PNG だけを消し、ほかの図解の PNG やほかのファイルは残して結果にも含めない', () => {
    fs.mkdirSync(outDir, { recursive: true });
    for (const name of [
      'elcb-trip-00-initial.png',
      'elcb-trip-03-なくなった状態.png',
      'megger-test-00-initial.png',
      'elcb-trip-notes.txt',
    ]) {
      write(name);
    }
    const files = renderAnimation(opts(), {
      capture() {
        assert.equal(
          fs.existsSync(path.join(outDir, 'elcb-trip-00-initial.png')),
          false,
        );
        write('elcb-trip-00-initial.png');
        return 0;
      },
    });
    assert.deepEqual(files, [path.join(outDir, 'elcb-trip-00-initial.png')]);
    assert.deepEqual(fs.readdirSync(outDir).sort(), [
      'elcb-trip-00-initial.png',
      'elcb-trip-notes.txt',
      'megger-test-00-initial.png',
    ]);
  });

  it('--diagram-only のときは、図だけを書き出させ、前回の図だけの PNG を消して、書き出された PNG を名前順に返す', () => {
    const { diagramOnly } = parseArgs(['--id', 'x', '--diagram-only']);
    fs.mkdirSync(outDir, { recursive: true });
    const others = ['00.png', 'elcb-trip-00-initial.png'];
    for (const name of [...others, diagramFileName(0), diagramFileName(7)]) {
      write(name);
    }
    let env;
    const files = renderAnimation(opts({ diagramOnly }), {
      capture(given) {
        env = given;
        assert.deepEqual(fs.readdirSync(outDir).sort(), others);
        write(diagramFileName(1));
        write(diagramFileName(0));
        return 0;
      },
    });
    assert.equal(env[RENDER_ENV.diagramOnly], '1');
    assert.deepEqual(files, [
      path.join(outDir, 'diagram-00.png'),
      path.join(outDir, 'diagram-01.png'),
    ]);
  });

  it('Playwright が失敗で終わったら、PNG が書き出されていても例外を投げる', () => {
    assert.throws(
      () =>
        renderAnimation(opts(), {
          capture() {
            write('elcb-trip-00-initial.png');
            return 1;
          },
        }),
      /Capture failed \(playwright exited with 1\)/,
    );
  });

  it('PNG が 1 枚も書き出されなければ例外を投げる', () => {
    assert.throws(
      () => renderAnimation(opts(), { capture: () => 0 }),
      /No PNG was written/,
    );
  });
});
