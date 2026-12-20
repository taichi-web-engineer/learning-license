import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, 'lint_pnpm_workspace.mjs');

const SCOPED = '@trickfilm400/rollup-plugin-off-main-thread';

// JSON は YAML としても読めるため、pnpm-workspace.yaml と pnpm-lock.yaml も JSON で書く
function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

// web/ の代わりに検査させるディレクトリを dir に作る。
// locked は pnpm-lock.yaml の packages の「名前@版」、installed は node_modules/.pnpm に置く依存の package.json
function makeWorkspace(
  dir,
  { workspace, locked, dependencies = {}, installed = [] },
) {
  writeJson(path.join(dir, 'pnpm-workspace.yaml'), workspace);
  writeJson(path.join(dir, 'pnpm-lock.yaml'), {
    lockfileVersion: '9.0',
    packages: Object.fromEntries(locked.map((key) => [key, {}])),
  });
  writeJson(path.join(dir, 'package.json'), { name: 'app', dependencies });
  for (const manifest of installed) {
    const entry = `${manifest.name.replace('/', '+')}@${manifest.version}`;
    writeJson(
      path.join(
        dir,
        'node_modules/.pnpm',
        entry,
        'node_modules',
        manifest.name,
        'package.json',
      ),
      manifest,
    );
  }
}

function run(dir) {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
}

describe('lint_pnpm_workspace.mjs', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'lint-pnpm-workspace-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('scope 付きでプレリリースの版も、lockfile にあれば通る', () => {
    makeWorkspace(dir, {
      workspace: {
        allowBuilds: { 'esbuild@0.25.12': true },
        trustPolicyExclude: [`${SCOPED}@3.0.0-pre1`],
      },
      locked: ['esbuild@0.25.12', `${SCOPED}@3.0.0-pre1`],
    });
    const res = run(dir);
    assert.equal(res.status, 0, res.stderr);
  });

  it('allowBuilds の版が lockfile の版と違えば失敗する', () => {
    makeWorkspace(dir, {
      workspace: { allowBuilds: { 'esbuild@0.25.11': true } },
      locked: ['esbuild@0.25.12'],
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /allowBuilds の「esbuild@0\.25\.11」/);
  });

  it('trustPolicyExclude の版が lockfile にないと失敗する', () => {
    makeWorkspace(dir, {
      workspace: { trustPolicyExclude: [`${SCOPED}@3.0.0-pre2`] },
      locked: [`${SCOPED}@3.0.0-pre1`],
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /trustPolicyExclude の「.+@3\.0\.0-pre2」/);
  });

  it('overrides の範囲の >= を親との区切りと読まない', () => {
    makeWorkspace(dir, {
      workspace: { overrides: { 'esbuild@>=0.25.0': '0.25.12' } },
      locked: ['esbuild@0.25.12'],
      dependencies: { esbuild: '^0.25.0' },
    });
    const res = run(dir);
    assert.equal(res.status, 0, res.stderr);
  });

  it('overrides の親がその依存を宣言していなければ失敗する', () => {
    makeWorkspace(dir, {
      workspace: { overrides: { 'react>esbuild': '0.25.12' } },
      locked: ['vite@6.3.2', 'react@19.1.0', 'esbuild@0.25.12'],
      installed: [
        {
          name: 'vite',
          version: '6.3.2',
          dependencies: { esbuild: '^0.25.0' },
        },
        { name: 'react', version: '19.1.0' },
      ],
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /overrides の「react>esbuild」/);
  });

  it('lockfile から外れて node_modules に残った版の宣言では overrides を通さない', () => {
    makeWorkspace(dir, {
      workspace: { overrides: { 'vite>esbuild': '0.25.12' } },
      locked: ['vite@6.3.2', 'esbuild@0.25.12'],
      installed: [
        { name: 'vite', version: '6.3.2' },
        {
          name: 'vite',
          version: '6.2.0',
          dependencies: { esbuild: '^0.25.0' },
        },
      ],
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /overrides の「vite>esbuild」/);
  });

  it('|| で並べた版のうち lockfile にない版があれば失敗する', () => {
    makeWorkspace(dir, {
      workspace: { allowBuilds: { 'esbuild@0.25.11 || 0.25.12': true } },
      locked: ['esbuild@0.25.12'],
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /の「0\.25\.11」に当たる版が/);
  });

  it('overrides のプレリリースの固定版が、それを含む宣言の範囲に当たる', () => {
    makeWorkspace(dir, {
      workspace: {
        overrides: { 'workbox-build>source-map@0.8.0-beta.0': '0.8.0-beta.0' },
      },
      locked: ['workbox-build@7.4.1', 'source-map@0.8.0-beta.0'],
      installed: [
        {
          name: 'workbox-build',
          version: '7.4.1',
          dependencies: { 'source-map': '^0.8.0-beta.0' },
        },
      ],
    });
    const res = run(dir);
    assert.equal(res.status, 0, res.stderr);
  });

  it('overrides のプレリリースの固定版が、* の宣言に当たる', () => {
    makeWorkspace(dir, {
      workspace: { overrides: { 'source-map@0.8.0-beta.0': '0.7.6' } },
      locked: ['source-map@0.7.6'],
      dependencies: { 'source-map': '*' },
    });
    const res = run(dir);
    assert.equal(res.status, 0, res.stderr);
  });

  it('末尾が @ の overrides は検査できない形として失敗する', () => {
    makeWorkspace(dir, {
      workspace: { overrides: { 'esbuild@': '0.24.0' } },
      locked: ['esbuild@0.25.12'],
      dependencies: { esbuild: '^0.25.0' },
    });
    const res = run(dir);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /overrides の「esbuild@」が検査できない形/);
  });

  it('グループの形の overrides は rules の selector を検査する', () => {
    makeWorkspace(dir, {
      workspace: {
        overrides: { rules: { esbuild: '0.25.12' }, unused: 'warn' },
      },
      locked: ['esbuild@0.25.12'],
      dependencies: { esbuild: '^0.25.0' },
    });
    const res = run(dir);
    assert.equal(res.status, 0, res.stderr);
  });
});
