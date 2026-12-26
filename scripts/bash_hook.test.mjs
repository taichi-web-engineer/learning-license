import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { denyReason, denyReasonAsync } from './bash_hook_test_helpers.mjs';
import { ROOT } from './paths.mjs';

// bash_hook.mjs の commandCalls を使うフックと、その検査の名前・検査に届くコマンドの書き出し
const HOOKS = [
  {
    script: 'block_pushed_amend.mjs',
    check: 'git commit --amend',
    command: 'git commit --amend',
  },
  {
    script: 'block_foreground_check_mutant.mjs',
    check: 'check_mutant.mjs の前景での実行',
    command: 'node scripts/check_mutant.mjs --mutants m.json',
  },
].map((hook) => ({
  ...hook,
  script: path.resolve(import.meta.dirname, hook.script),
}));

describe('bash_hook.mjs の commandCalls を使うフック', () => {
  let dir;
  // 終了しない偽の shfmt だけを置いたディレクトリと、何も置かないディレクトリ
  let hangingBin;
  let emptyBin;

  const input = (command) => ({ cwd: ROOT, tool_input: { command } });

  before(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'bash-hook-'));
    hangingBin = path.join(dir, 'hanging');
    emptyBin = path.join(dir, 'empty');
    mkdirSync(hangingBin);
    mkdirSync(emptyBin);
    // フックの上限より長く、上限がなくてもテストが終わる時間だけ待つ
    writeFileSync(
      path.join(hangingBin, 'shfmt'),
      '#!/bin/sh\nexec sleep 20\n',
      { mode: 0o755 },
    );
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('shfmt が解析に失敗するコマンドを、shfmt のエラーと直し方を示して拒否する', () => {
    for (const { script, check, command } of HOOKS) {
      const reason = denyReason(script, input(`${command} -m "閉じていない`));
      assert.match(
        reason ?? '',
        /の検査がコマンドを読めなかった（shfmt: .*reached EOF without closing quote `"`）。shfmt が読める書き方に直して実行し直す$/,
        script,
      );
      assert.ok(reason.startsWith(`${check} の検査が`), reason);
    }
  });

  it('shfmt を起動できないとき、原因と mise install を示して拒否する', () => {
    for (const { script, check, command } of HOOKS) {
      const reason = denyReason(script, input(command), {
        env: { ...process.env, PATH: emptyBin },
      });
      assert.match(
        reason ?? '',
        /の検査がコマンドを読めなかった（shfmt を起動できない: .*ENOENT.*）。mise install を実行してから、同じコマンドを実行し直す$/,
        script,
      );
      assert.ok(reason.startsWith(`${check} の検査が`), reason);
    }
  });

  it('構文木が 1 MiB を超える長いコマンドも、読めないものとして拒否せずに判定する', () => {
    const [amend, foreground] = HOOKS.map(({ script, command }) =>
      denyReason(script, input(`${command} ${'a '.repeat(2000)}`)),
    );
    // HEAD が push 済みかはこのリポジトリの状態によるので、読めた（読めない理由では拒否していない）ことだけを確かめる
    assert.doesNotMatch(amend ?? '', /読めなかった/);
    assert.match(foreground ?? '', /^scripts\/check_mutant\.mjs は 10 分/);
  });

  it('shfmt が終了しないとき、上限の時間で抜け、実行し直しを求めて拒否する', async () => {
    const reasons = await Promise.all(
      HOOKS.map(({ script, command }) =>
        denyReasonAsync(script, input(command), {
          env: {
            ...process.env,
            PATH: `${hangingBin}${path.delimiter}${process.env.PATH}`,
          },
        }),
      ),
    );
    for (const [i, { check }] of HOOKS.entries()) {
      assert.equal(
        reasons[i],
        `${check} の検査がコマンドを読めなかった（shfmt が 5 秒で終わらなかった）。同じコマンドをそのまま実行し直す`,
      );
    }
  });
});
