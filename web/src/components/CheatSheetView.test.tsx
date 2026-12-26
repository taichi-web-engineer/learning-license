import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CHEATSHEET } from '../lib/cheatsheet';
import type { CheatsheetData } from '../lib/cheatsheetSchema';
import { CheatSheetView } from './CheatSheetView';

function renderCheatSheetHtml(cheatsheet?: CheatsheetData): string {
  return renderToStaticMarkup(createElement(CheatSheetView, { cheatsheet }));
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

describe('CheatSheetView (minWireLabel の SSoT 反映)', () => {
  it('既定データの grounding.minWireLabel と branchCircuit.minWireLabel を描画する', () => {
    const html = renderCheatSheetHtml();

    expect(html).toContain(`<span>${CHEATSHEET.grounding.minWireLabel}</span>`);
    expect(html).toContain(
      `過電流遮断器の定格 ／ ${CHEATSHEET.branchCircuit.minWireLabel} ／ 使えるコンセント定格`,
    );
  });

  it('grounding.minWireLabel と branchCircuit.minWireLabel の変更が描画に反映される', () => {
    const custom = structuredClone(CHEATSHEET);
    custom.grounding.minWireLabel = '接地線の最小太さ（テスト検証用）';
    custom.branchCircuit.minWireLabel = '軟銅線の最小太さ（テスト検証用）※1';

    const html = renderCheatSheetHtml(custom);

    expect(html).toContain(`<span>${custom.grounding.minWireLabel}</span>`);
    expect(html).toContain(
      `過電流遮断器の定格 ／ ${custom.branchCircuit.minWireLabel} ／ 使えるコンセント定格`,
    );
  });

  it('接地種別ごとに最小太さが異なる場合も grounding.minWireLabel を用いて各行へ描画する', () => {
    const custom = structuredClone(CHEATSHEET);
    custom.grounding.minWireLabel = '接地線の最小太さ（種別別検証）';
    custom.grounding.classes[1].minWire = '軟銅線 直径 2.0 mm 以上';

    const html = renderCheatSheetHtml(custom);

    for (const cls of custom.grounding.classes) {
      expect(html).toContain(
        ` / ${custom.grounding.minWireLabel}：${cls.minWire}`,
      );
    }
  });
});
