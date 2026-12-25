import rawCheatsheet from '@data/cheatsheet.json';
import { describe, expect, it } from 'vitest';
import { CHEATSHEET } from './cheatsheet';
import { parseCheatsheet } from './cheatsheetSchema';
import { judgeRingSleeve } from './ringSleeve';

function cloneRaw() {
  return structuredClone(rawCheatsheet) as Record<string, unknown>;
}

describe('cheatsheet (data/cheatsheet.json SSoT)', () => {
  it('実データの全リングスリーブ行を ringSleeve.ts の判定結果と一致させて解決する', () => {
    expect(CHEATSHEET.ringSleeve.rows.length).toBeGreaterThan(0);
    for (const row of CHEATSHEET.ringSleeve.rows) {
      for (const { count16, count20 } of row.combinations) {
        const verdict = judgeRingSleeve(count16, count20);
        expect(row.sleeve).toBe(verdict.sleeve);
        expect(row.mark).toBe(verdict.mark);
      }
    }
  });

  it('branchCircuit.rows の未定義 highlight 値を拒否する', () => {
    const data = cloneRaw();
    const branch = data.branchCircuit as {
      rows: Array<{ highlight: string }>;
    };
    branch.rows[0].highlight = 'blue';
    expect(() => parseCheatsheet(data)).toThrow(
      /branchCircuit\.rows\[0\]\.highlight must be one of none, amber, crimson/,
    );
  });

  it('ringSleeve.rows の非整数・負の電線本数を拒否する', () => {
    const fractional = cloneRaw();
    const fracRows = (
      fractional.ringSleeve as {
        rows: Array<{ combinations: Array<{ count16: number }> }>;
      }
    ).rows;
    fracRows[0].combinations[0].count16 = 2.5;
    expect(() => parseCheatsheet(fractional)).toThrow(
      /count16 must be a non-negative integer/,
    );

    const negative = cloneRaw();
    const negRows = (
      negative.ringSleeve as {
        rows: Array<{ combinations: Array<{ count20: number }> }>;
      }
    ).rows;
    negRows[0].combinations[0].count20 = -1;
    expect(() => parseCheatsheet(negative)).toThrow(
      /count20 must be a non-negative integer/,
    );
  });

  it('空白のみの文字列フィールドを拒否する', () => {
    const data = cloneRaw();
    const insulation = data.insulation as {
      rows: Array<{ minValue: string }>;
    };
    insulation.rows[0].minValue = '   ';
    expect(() => parseCheatsheet(data)).toThrow(
      /insulation\.rows\[0\]\.minValue must be a non-empty string/,
    );
  });

  it('ringSleeve.rows の非 boolean な highlight を拒否する', () => {
    const data = cloneRaw();
    const rows = (data.ringSleeve as { rows: Array<{ highlight?: unknown }> })
      .rows;
    rows[1].highlight = 'false';
    expect(() => parseCheatsheet(data)).toThrow(
      /ringSleeve\.rows\[1\]\.highlight must be a boolean/,
    );
  });

  it('ampacity.scopeNote の欠落や空白のみの値を拒否する', () => {
    const missing = cloneRaw();
    const ampacityMissing = missing.ampacity as { scopeNote?: unknown };
    delete ampacityMissing.scopeNote;
    expect(() => parseCheatsheet(missing)).toThrow(
      /ampacity\.scopeNote must be a non-empty string/,
    );

    const blank = cloneRaw();
    const ampacityBlank = blank.ampacity as { scopeNote: string };
    ampacityBlank.scopeNote = '   ';
    expect(() => parseCheatsheet(blank)).toThrow(
      /ampacity\.scopeNote must be a non-empty string/,
    );
  });

  it('grounding.minWireLabel の欠落や空白のみの値を拒否する', () => {
    const missing = cloneRaw();
    const groundingMissing = missing.grounding as { minWireLabel?: unknown };
    delete groundingMissing.minWireLabel;
    expect(() => parseCheatsheet(missing)).toThrow(
      /grounding\.minWireLabel must be a non-empty string/,
    );

    const blank = cloneRaw();
    const groundingBlank = blank.grounding as { minWireLabel: string };
    groundingBlank.minWireLabel = '   ';
    expect(() => parseCheatsheet(blank)).toThrow(
      /grounding\.minWireLabel must be a non-empty string/,
    );
  });

  it('branchCircuit.minWireLabel の欠落や空白のみの値を拒否する', () => {
    const missing = cloneRaw();
    const branchMissing = missing.branchCircuit as { minWireLabel?: unknown };
    delete branchMissing.minWireLabel;
    expect(() => parseCheatsheet(missing)).toThrow(
      /branchCircuit\.minWireLabel must be a non-empty string/,
    );

    const blank = cloneRaw();
    const branchBlank = blank.branchCircuit as { minWireLabel: string };
    branchBlank.minWireLabel = '   ';
    expect(() => parseCheatsheet(blank)).toThrow(
      /branchCircuit\.minWireLabel must be a non-empty string/,
    );
  });

  it('ringSleeve.rows に wires を手書き指定すると拒否する（combinations からの導出を強制）', () => {
    const data = cloneRaw();
    const rows = (data.ringSleeve as { rows: Array<{ wires?: unknown }> }).rows;
    rows[0].wires = '1.6mm × 7本';
    expect(() => parseCheatsheet(data)).toThrow(
      /ringSleeve\.rows\[0\]\.wires must not be specified directly/,
    );
  });
});
