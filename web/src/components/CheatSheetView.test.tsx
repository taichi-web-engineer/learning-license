import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CHEATSHEET } from '../lib/cheatsheet';
import { CheatSheetView } from './CheatSheetView';

function renderCheatSheetHtml(): string {
  return renderToStaticMarkup(createElement(CheatSheetView));
}

describe('CheatSheetView (data/cheatsheet.json との同期)', () => {
  it('絶縁抵抗・接地工事のすべての行と共通最小太さを単一参照元から描画する', () => {
    const html = renderCheatSheetHtml();
    for (const row of CHEATSHEET.insulation.rows) {
      expect(html).toContain(row.voltage);
      expect(html).toContain(row.minValue);
    }
    expect(html).toContain(CHEATSHEET.grounding.scopeNote);
    for (const cls of CHEATSHEET.grounding.classes) {
      expect(html).toContain(`${cls.type}（${cls.voltage}）`);
      expect(html).toContain(cls.resistance);
      expect(html).toContain(
        `${CHEATSHEET.grounding.elcbCondition} → ${cls.withElcb}`,
      );
      expect(html).toContain(cls.minWire);
    }
  });

  it('許容電流・減少係数の前提注記・すべての項目・語呂・計算ヒントを単一参照元から描画する', () => {
    const html = renderCheatSheetHtml();
    expect(html).toContain(CHEATSHEET.ampacity.scopeNote);
    for (const item of CHEATSHEET.ampacity.rows) {
      expect(html).toContain(item.diameter);
      expect(html).toContain(item.current);
      expect(html).toContain(item.mnemonic);
    }
    for (const item of CHEATSHEET.derating) {
      expect(html).toContain(item.wires);
      expect(html).toContain(`× ${item.factor}`);
      expect(html).toContain(item.hint);
    }
  });

  it('分岐回路のすべての行と注記（※1・※2）を単一参照元から描画する', () => {
    const html = renderCheatSheetHtml();
    for (const row of CHEATSHEET.branchCircuit.rows) {
      expect(html).toContain(row.breaker);
      expect(html).toContain(`最小 ${row.minWire}`);
      expect(html).toContain(row.outlet);
    }
    for (const note of CHEATSHEET.branchCircuit.notes) {
      expect(html).toContain(note);
    }
  });

  it('リングスリーブ早見表のすべての行・解決済み刻印・注記を単一参照元から描画する', () => {
    const html = renderCheatSheetHtml();
    for (const row of CHEATSHEET.ringSleeve.rows) {
      expect(html).toContain(row.wires);
      expect(html).toContain(`>${row.sleeve}<`);
      const markCell = row.mark === '○' ? `${row.mark} ※2` : row.mark;
      expect(html).toContain(`>${markCell}<`);
    }
    expect(html).toContain(CHEATSHEET.ringSleeve.pointRuleSummary);
    for (const rule of CHEATSHEET.ringSleeve.pointRules) {
      expect(html).toContain(rule);
    }
    for (const note of CHEATSHEET.ringSleeve.notes) {
      expect(html).toContain(note);
    }
  });
});
