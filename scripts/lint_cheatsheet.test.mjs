import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { ROOT } from './paths.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'lint_cheatsheet.mjs');
const REAL_JSON = fs.readFileSync(
  path.join(ROOT, 'data/cheatsheet.json'),
  'utf8',
);
const REAL_MD = fs.readFileSync(
  path.join(ROOT, 'knowledge/pareto_cheatsheet.md'),
  'utf8',
);

function setupWorkspace(dir, { json = REAL_JSON, md = REAL_MD } = {}) {
  if (json !== null) {
    const jsonPath = path.join(dir, 'data/cheatsheet.json');
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, json);
  }
  if (md !== null) {
    const mdPath = path.join(dir, 'knowledge/pareto_cheatsheet.md');
    fs.mkdirSync(path.dirname(mdPath), { recursive: true });
    fs.writeFileSync(mdPath, md);
  }
}

function runLint(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

describe('lint_cheatsheet.mjs', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), 'lint-cheatsheet-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('data/cheatsheet.json と knowledge/pareto_cheatsheet.md が同期していれば終了コード 0 で通る', () => {
    setupWorkspace(dir);

    const res = runLint([dir]);

    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
  });

  it('Markdown 側だけを書き換えて乖離させた場合、差分行と --write の案内を出して終了コード 1 で止める', () => {
    const driftedMd = REAL_MD.replace('| 20Aのみ ※2 |', '| 20A以下 |');
    assert.notEqual(driftedMd, REAL_MD);
    setupWorkspace(dir, { md: driftedMd });

    const res = runLint([dir]);

    assert.equal(res.status, 1, res.stderr);
    assert.match(res.stderr, /pareto_cheatsheet\.md/);
    assert.match(res.stderr, /乖離しています/);
    assert.match(res.stderr, /lint_cheatsheet\.mjs --write/);
  });

  it('data/cheatsheet.json を更新した直後は検査で検知し、--write でマーカー外の記述を保ったまま同期できる', () => {
    const parsed = JSON.parse(REAL_JSON);
    parsed.branchCircuit.rows[0].outlet = '15A以下（テスト変更）';
    const customMd = REAL_MD.replace(
      '## 3. 厳選・高コスパ計算公式（これだけでOK）',
      '## 3. 独自の計算メモ',
    );
    setupWorkspace(dir, {
      json: `${JSON.stringify(parsed, null, 2)}\n`,
      md: customMd,
    });

    const before = runLint([dir]);
    assert.equal(before.status, 1, before.stderr);

    const written = runLint(['--write', dir]);
    assert.equal(written.status, 0, written.stderr);

    const updatedMd = fs.readFileSync(
      path.join(dir, 'knowledge/pareto_cheatsheet.md'),
      'utf8',
    );
    assert.ok(updatedMd.includes('15A以下（テスト変更）'));
    assert.ok(updatedMd.includes('## 3. 独自の計算メモ'));

    const after = runLint([dir]);
    assert.equal(after.status, 0, after.stderr);
  });

  it('grounding.minWireLabel を変更すると乖離を検知し、--write で Markdown ヘッダへ反映できる', () => {
    const parsed = JSON.parse(REAL_JSON);
    parsed.grounding.minWireLabel = '接地線の最小太さ（テスト検証用）';
    setupWorkspace(dir, { json: `${JSON.stringify(parsed, null, 2)}\n` });

    const before = runLint([dir]);
    assert.equal(before.status, 1, before.stderr);

    const written = runLint(['--write', dir]);
    assert.equal(written.status, 0, written.stderr);

    const updatedMd = fs.readFileSync(
      path.join(dir, 'knowledge/pareto_cheatsheet.md'),
      'utf8',
    );
    assert.equal(
      updatedMd.includes('| 接地線の最小太さ（テスト検証用） |'),
      true,
    );
  });

  it('branchCircuit.minWireLabel を変更すると乖離を検知し、--write で Markdown ヘッダへ反映できる', () => {
    const parsed = JSON.parse(REAL_JSON);
    parsed.branchCircuit.minWireLabel = '軟銅線の最小太さ（テスト検証用）※1';
    setupWorkspace(dir, { json: `${JSON.stringify(parsed, null, 2)}\n` });

    const before = runLint([dir]);
    assert.equal(before.status, 1, before.stderr);

    const written = runLint(['--write', dir]);
    assert.equal(written.status, 0, written.stderr);

    const updatedMd = fs.readFileSync(
      path.join(dir, 'knowledge/pareto_cheatsheet.md'),
      'utf8',
    );
    assert.equal(
      updatedMd.includes('| 軟銅線の最小太さ（テスト検証用）※1 |'),
      true,
    );
  });

  it('生成マーカーの欠落・重複・逆転を終了コード 1 で止め、--write でもファイルを書き換えない', () => {
    for (const [label, md, expectedPattern] of [
      ['欠落', '# マーカーなし\n', /見つかりません/],
      [
        '重複',
        `${REAL_MD}\n<!-- BEGIN GENERATED: data/cheatsheet.json -->\n`,
        /重複しています/,
      ],
      [
        '逆転',
        '<!-- END GENERATED: data/cheatsheet.json -->\n<!-- BEGIN GENERATED: data/cheatsheet.json -->\n',
        /前にあります/,
      ],
    ]) {
      const subDir = path.join(dir, label);
      setupWorkspace(subDir, { md });

      const check = runLint([subDir]);
      assert.equal(check.status, 1, `${label}: ${check.stderr}`);
      assert.match(check.stderr, expectedPattern);

      const write = runLint(['--write', subDir]);
      assert.equal(write.status, 1, `${label} --write: ${write.stderr}`);
      assert.equal(
        fs.readFileSync(
          path.join(subDir, 'knowledge/pareto_cheatsheet.md'),
          'utf8',
        ),
        md,
      );
    }
  });

  it('data/cheatsheet.json に未確認の英語語源があると終了コード 1 で止め、--write でも上書きしない', () => {
    const parsed = JSON.parse(REAL_JSON);
    parsed.branchCircuit.notes[0] = '※1 接地記号は E＝Earth を表す。';
    const driftedMd = REAL_MD.replace('| 20Aのみ ※2 |', '| 20A以下 |');
    setupWorkspace(dir, {
      json: `${JSON.stringify(parsed, null, 2)}\n`,
      md: driftedMd,
    });

    const check = runLint([dir]);
    assert.equal(check.status, 1, check.stderr);
    assert.match(check.stderr, /branchCircuit\.notes\[0\]/);
    assert.match(check.stderr, /E＝Earth/);

    const write = runLint(['--write', dir]);
    assert.equal(write.status, 1, write.stderr);
    assert.equal(
      fs.readFileSync(path.join(dir, 'knowledge/pareto_cheatsheet.md'), 'utf8'),
      driftedMd,
    );
  });

  it('data/cheatsheet.json のスキーマ違反やリングスリーブ不整合を終了コード 1 で止める', () => {
    const parsed = JSON.parse(REAL_JSON);
    parsed.ringSleeve.rows[0].combinations.push({ count16: 3, count20: 0 });
    setupWorkspace(dir, { json: `${JSON.stringify(parsed, null, 2)}\n` });

    const res = runLint([dir]);
    assert.equal(res.status, 1, res.stderr);
    assert.match(res.stderr, /data\/cheatsheet\.json/);
    assert.match(res.stderr, /Inconsistent ringSleeve combinations/);
  });

  it('未対応オプションや対象ファイル欠落は終了コード 2 で失敗する', () => {
    setupWorkspace(dir);

    const badOpt = runLint(['--unknown', dir]);
    assert.equal(badOpt.status, 2, badOpt.stderr);
    assert.match(badOpt.stderr, /未対応のオプション/);

    const missingDir = path.join(dir, 'missing');
    setupWorkspace(missingDir, { json: null });
    const missing = runLint([missingDir]);
    assert.equal(missing.status, 2, missing.stderr);
  });
});
