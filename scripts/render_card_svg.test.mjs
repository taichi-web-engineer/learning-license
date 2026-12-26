import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  buildPreviewHtml,
  extractSvgCards,
  parseArgs,
  renderCardsToPng,
} from './render_card_svg.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'render_card_svg.mjs');

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
  });
}

function createFakeChromium(onScreenshot) {
  const calls = {
    contextOpts: null,
    html: null,
    screenshotOpts: null,
    closed: false,
  };
  const chromium = {
    async launch() {
      return {
        async newContext(opts) {
          calls.contextOpts = opts;
          return {
            async newPage() {
              return {
                async setContent(html) {
                  calls.html = html;
                },
                locator(selector) {
                  assert.equal(selector, '#preview-root');
                  return {
                    async screenshot(opts) {
                      calls.screenshotOpts = opts;
                      await onScreenshot(opts);
                    },
                  };
                },
              };
            },
          };
        },
        async close() {
          calls.closed = true;
        },
      };
    },
  };
  return { chromium, calls };
}

function writeDeck(cardsDir, filename, cards) {
  fs.writeFileSync(
    path.join(cardsDir, filename),
    JSON.stringify({ deckId: 'test', cards }, null, 2),
  );
}

describe('render_card_svg.mjs の CLI 引数と異常系', () => {
  let tmp;
  let outFile;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(tmpdir(), 'render-card-svg-cli-'));
    outFile = path.join(tmp, 'nested', 'preview.png');
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  for (const flag of ['--help', '-h']) {
    it(`${flag} は必須オプションなしでも使い方を出して 0 で終わり、出力を作らない`, () => {
      const res = runCli([flag]);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /^Usage: /);
      assert.match(res.stdout, /^ {2}--cards <id,\.\.\.> +\S/m);
      assert.match(res.stdout, /^ {2}--out <file> +\S/m);
      assert.match(res.stdout, /^ {2}-h, --help +\S/m);
      assert.equal(fs.existsSync(outFile), false);
    });
  }

  it('--cards が欠けているときはエラーと使い方を出して 1 で終わり、出力を作らない', () => {
    const res = runCli(['--out', outFile]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*--cards/);
    assert.match(res.stderr, /Usage: /);
    assert.equal(fs.existsSync(outFile), false);
  });

  it('--out が欠けているときはエラーと使い方を出して 1 で終わる', () => {
    const res = runCli(['--cards', 'sym-010']);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*--out/);
    assert.match(res.stderr, /Usage: /);
  });

  it('--cards に空のカード ID が混ざるときはエラーを出して 1 で終わり、出力を作らない', () => {
    const res = runCli(['--cards', 'sym-010,,sym-011', '--out', outFile]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*--cards/);
    assert.equal(fs.existsSync(outFile), false);
  });

  it('--out が空白だけのときはエラーを出して 1 で終わる', () => {
    assert.throws(
      () => parseArgs(['--cards', 'sym-010', '--out', '   ']),
      /--out.*empty/,
    );
  });

  it('正常な引数はカード ID 配列と解決済み出力パスを返す', () => {
    const opts = parseArgs([
      '--cards',
      ' sym-010 , sym-011 ',
      '--out',
      outFile,
    ]);
    assert.deepEqual(opts, {
      help: false,
      cards: ['sym-010', 'sym-011'],
      out: path.resolve(outFile),
    });
  });

  it('存在しないカード ID を渡すとファイルを書き出さずに 1 で終わる', () => {
    const res = runCli(['--cards', 'sym-010,no-such-999', '--out', outFile]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*Unknown card ID.*no-such-999/);
    assert.equal(fs.existsSync(outFile), false);
    assert.equal(fs.existsSync(path.dirname(outFile)), false);
  });

  it('svg を持たないカード ID を渡すとファイルを書き出さずに 1 で終わる', () => {
    const res = runCli(['--cards', 'calc-001', '--out', outFile]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /^Error: .*no inline SVG.*calc-001/);
    assert.equal(fs.existsSync(outFile), false);
    assert.equal(fs.existsSync(path.dirname(outFile)), false);
  });
});

describe('extractSvgCards', () => {
  let cardsDir;
  beforeEach(() => {
    cardsDir = fs.mkdtempSync(path.join(tmpdir(), 'render-card-svg-cards-'));
    writeDeck(cardsDir, 'a.json', [
      {
        id: 'sym-010',
        question: '接地極付コンセントは？',
        svg: "<svg viewBox='0 0 120 80'><circle cx='60' cy='40' r='10'/></svg>",
      },
      {
        id: 'sym-011',
        question: 'ET と EET の組み合わせは？',
        svg: "<svg viewBox='0 0 120 80'><rect x='10' y='10' width='20' height='20'/></svg>",
      },
      {
        id: 'no-svg-001',
        question: 'SVG のないカード',
      },
      {
        id: 'blank-svg-001',
        question: '空白 SVG のカード',
        svg: '   \n\t  ',
      },
    ]);
    // .json 以外のファイルが混ざっていても無視すること
    fs.writeFileSync(path.join(cardsDir, 'README.txt'), 'not json');
  });
  afterEach(() => fs.rmSync(cardsDir, { recursive: true, force: true }));

  it('指定順に id・question・svg を抽出し、非 JSON ファイルを無視する', () => {
    const cards = extractSvgCards(['sym-011', 'sym-010'], cardsDir);
    assert.deepEqual(cards, [
      {
        id: 'sym-011',
        question: 'ET と EET の組み合わせは？',
        svg: "<svg viewBox='0 0 120 80'><rect x='10' y='10' width='20' height='20'/></svg>",
      },
      {
        id: 'sym-010',
        question: '接地極付コンセントは？',
        svg: "<svg viewBox='0 0 120 80'><circle cx='60' cy='40' r='10'/></svg>",
      },
    ]);
  });

  it('未知のカード ID を含むとエラーを投げる', () => {
    assert.throws(
      () => extractSvgCards(['sym-010', 'missing-001'], cardsDir),
      /Unknown card ID\(s\): missing-001/,
    );
  });

  it('svg がないカードと空白だけの svg カードをどちらも拒む', () => {
    assert.throws(
      () => extractSvgCards(['no-svg-001'], cardsDir),
      /Card\(s\) have no inline SVG: no-svg-001/,
    );
    assert.throws(
      () => extractSvgCards(['blank-svg-001'], cardsDir),
      /Card\(s\) have no inline SVG: blank-svg-001/,
    );
  });
});

describe('buildPreviewHtml', () => {
  const sampleSvg =
    "<svg viewBox='0 0 120 80'><circle cx='60' cy='40' r='10' fill='currentColor'/></svg>";

  it('StudyView.tsx と同じ文字色（#0f172a）と SVG 高さ（128px）を含み、1 枚時は 1 列にする', () => {
    const html = buildPreviewHtml([
      { id: 'sym-010', question: '100V < 200V の記号は？', svg: sampleSvg },
    ]);
    assert.match(html, /color:\s*#0f172a;/);
    assert.match(html, /\.svg-stage > svg \{[\s\S]*?height:\s*128px;/);
    assert.match(
      html,
      /grid-template-columns:\s*repeat\(1,\s*minmax\(0,\s*1fr\)\)/,
    );
    assert.ok(html.includes('100V &lt; 200V の記号は？'));
    assert.equal(html.includes('100V < 200V'), false);
    assert.ok(html.includes(sampleSvg));
  });

  it('2 枚以上のときは 2 列レイアウトにする', () => {
    const html = buildPreviewHtml([
      { id: 'sym-010', question: '問1', svg: sampleSvg },
      { id: 'sym-011', question: '問2', svg: sampleSvg },
    ]);
    assert.match(
      html,
      /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    );
  });
});

describe('renderCardsToPng', () => {
  let tmp;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(tmpdir(), 'render-card-svg-png-'));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('deviceScaleFactor: 2 で描画し、親ディレクトリを自動作成して PNG を保存し、ブラウザを閉じる', async () => {
    const outPath = path.join(tmp, 'deep', 'dir', 'preview.png');
    const { chromium, calls } = createFakeChromium((opts) => {
      assert.equal(fs.existsSync(path.dirname(opts.path)), true);
      fs.writeFileSync(opts.path, 'fake-png');
    });

    await renderCardsToPng(
      [{ id: 'sym-010', question: '設問', svg: '<svg></svg>' }],
      outPath,
      { chromium },
    );

    assert.equal(calls.contextOpts.deviceScaleFactor, 2);
    assert.equal(calls.screenshotOpts.path, outPath);
    assert.equal(calls.screenshotOpts.type, 'png');
    assert.equal(fs.readFileSync(outPath, 'utf8'), 'fake-png');
    assert.equal(calls.closed, true);
  });

  it('スクリーンショット取得で失敗してもブラウザを必ず閉じる', async () => {
    const outPath = path.join(tmp, 'fail.png');
    const { chromium, calls } = createFakeChromium(() => {
      throw new Error('screenshot failed');
    });

    await assert.rejects(
      () =>
        renderCardsToPng(
          [{ id: 'sym-010', question: '設問', svg: '<svg></svg>' }],
          outPath,
          { chromium },
        ),
      /screenshot failed/,
    );
    assert.equal(calls.closed, true);
  });
});
