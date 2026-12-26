// data/cheatsheet.json のスキーマ検証とリングスリーブ判定の解決を行う。
// PWA（web/src/lib/cheatsheet.ts）と CLI（scripts/lint_cheatsheet.mjs）の両方から使うため、
// Node の型注釈の除去でそのまま実行できる構文だけを使う。
import {
  formatRingSleeveCombinations,
  judgeRingSleeveCombinations,
  type RingSleeveCombination,
  type RingSleeveVerdictPair,
} from './ringSleeve.ts';

type BranchHighlight = 'none' | 'amber' | 'crimson';

interface InsulationRow {
  voltage: string;
  minValue: string;
}

interface GroundingClass {
  type: string;
  voltage: string;
  resistance: string;
  withElcb: string;
  minWire: string;
}

interface AmpacityItem {
  diameter: string;
  current: string;
  mnemonic: string;
}

interface DeratingItem {
  wires: string;
  factor: string;
  hint: string;
}

interface BranchCircuitRow {
  breaker: string;
  minWire: string;
  outlet: string;
  highlight: BranchHighlight;
}

interface RingSleeveRow extends RingSleeveVerdictPair {
  wires: string;
  combinations: RingSleeveCombination[];
  markNote?: string;
  highlight: boolean;
}

export interface CheatsheetData {
  insulation: {
    title: string;
    direction: string;
    rows: InsulationRow[];
  };
  grounding: {
    title: string;
    direction: string;
    scopeNote: string;
    elcbCondition: string;
    minWireLabel: string;
    classes: GroundingClass[];
  };
  ampacity: {
    scopeNote: string;
    rows: AmpacityItem[];
  };
  derating: DeratingItem[];
  branchCircuit: {
    minWireLabel: string;
    rows: BranchCircuitRow[];
    notes: string[];
  };
  ringSleeve: {
    scopeNote: string;
    rows: RingSleeveRow[];
    notes: string[];
    pointRuleSummary: string;
    pointRules: string[];
  };
}

const BRANCH_HIGHLIGHTS = new Set<string>(['none', 'amber', 'crimson']);

function expectRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function expectNonEmptyString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${path} must be a non-empty string`);
  }
  return value;
}

function expectOptionalString(
  value: unknown,
  path: string,
): string | undefined {
  if (value === undefined) return undefined;
  return expectNonEmptyString(value, path);
}

function expectNonEmptyArray<T>(
  value: unknown,
  path: string,
  parseItem: (item: unknown, itemPath: string) => T,
): T[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${path} must be a non-empty array`);
  }
  return value.map((item, i) => parseItem(item, `${path}[${i}]`));
}

function expectNonEmptyStringArray(value: unknown, path: string): string[] {
  return expectNonEmptyArray(value, path, expectNonEmptyString);
}

function expectNonNegativeInt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`${path} must be a non-negative integer`);
  }
  return value;
}

function parseInsulation(raw: unknown): CheatsheetData['insulation'] {
  const obj = expectRecord(raw, 'insulation');
  return {
    title: expectNonEmptyString(obj.title, 'insulation.title'),
    direction: expectNonEmptyString(obj.direction, 'insulation.direction'),
    rows: expectNonEmptyArray(obj.rows, 'insulation.rows', (item, p) => {
      const row = expectRecord(item, p);
      return {
        voltage: expectNonEmptyString(row.voltage, `${p}.voltage`),
        minValue: expectNonEmptyString(row.minValue, `${p}.minValue`),
      };
    }),
  };
}

function parseGrounding(raw: unknown): CheatsheetData['grounding'] {
  const obj = expectRecord(raw, 'grounding');
  return {
    title: expectNonEmptyString(obj.title, 'grounding.title'),
    direction: expectNonEmptyString(obj.direction, 'grounding.direction'),
    scopeNote: expectNonEmptyString(obj.scopeNote, 'grounding.scopeNote'),
    elcbCondition: expectNonEmptyString(
      obj.elcbCondition,
      'grounding.elcbCondition',
    ),
    minWireLabel: expectNonEmptyString(
      obj.minWireLabel,
      'grounding.minWireLabel',
    ),
    classes: expectNonEmptyArray(
      obj.classes,
      'grounding.classes',
      (item, p) => {
        const cls = expectRecord(item, p);
        return {
          type: expectNonEmptyString(cls.type, `${p}.type`),
          voltage: expectNonEmptyString(cls.voltage, `${p}.voltage`),
          resistance: expectNonEmptyString(cls.resistance, `${p}.resistance`),
          withElcb: expectNonEmptyString(cls.withElcb, `${p}.withElcb`),
          minWire: expectNonEmptyString(cls.minWire, `${p}.minWire`),
        };
      },
    ),
  };
}

function parseAmpacity(raw: unknown): CheatsheetData['ampacity'] {
  const obj = expectRecord(raw, 'ampacity');
  return {
    scopeNote: expectNonEmptyString(obj.scopeNote, 'ampacity.scopeNote'),
    rows: expectNonEmptyArray(obj.rows, 'ampacity.rows', (item, p) => {
      const row = expectRecord(item, p);
      return {
        diameter: expectNonEmptyString(row.diameter, `${p}.diameter`),
        current: expectNonEmptyString(row.current, `${p}.current`),
        mnemonic: expectNonEmptyString(row.mnemonic, `${p}.mnemonic`),
      };
    }),
  };
}

function parseDerating(raw: unknown): DeratingItem[] {
  return expectNonEmptyArray(raw, 'derating', (item, p) => {
    const obj = expectRecord(item, p);
    return {
      wires: expectNonEmptyString(obj.wires, `${p}.wires`),
      factor: expectNonEmptyString(obj.factor, `${p}.factor`),
      hint: expectNonEmptyString(obj.hint, `${p}.hint`),
    };
  });
}

function parseBranchCircuit(raw: unknown): CheatsheetData['branchCircuit'] {
  const obj = expectRecord(raw, 'branchCircuit');
  return {
    minWireLabel: expectNonEmptyString(
      obj.minWireLabel,
      'branchCircuit.minWireLabel',
    ),
    rows: expectNonEmptyArray(obj.rows, 'branchCircuit.rows', (item, p) => {
      const row = expectRecord(item, p);
      const highlight = expectNonEmptyString(row.highlight, `${p}.highlight`);
      if (!BRANCH_HIGHLIGHTS.has(highlight)) {
        throw new Error(
          `${p}.highlight must be one of none, amber, crimson (got "${highlight}")`,
        );
      }
      return {
        breaker: expectNonEmptyString(row.breaker, `${p}.breaker`),
        minWire: expectNonEmptyString(row.minWire, `${p}.minWire`),
        outlet: expectNonEmptyString(row.outlet, `${p}.outlet`),
        highlight: highlight as BranchHighlight,
      };
    }),
    notes: expectNonEmptyStringArray(obj.notes, 'branchCircuit.notes'),
  };
}

function parseRingSleeveRow(item: unknown, p: string): RingSleeveRow {
  const row = expectRecord(item, p);
  const combinations = expectNonEmptyArray(
    row.combinations,
    `${p}.combinations`,
    (combo, cp) => {
      const c = expectRecord(combo, cp);
      return {
        count16: expectNonNegativeInt(c.count16, `${cp}.count16`),
        count20: expectNonNegativeInt(c.count20, `${cp}.count20`),
      };
    },
  );
  if (row.wires !== undefined) {
    throw new Error(
      `${p}.wires must not be specified directly (derived from combinations)`,
    );
  }
  if (row.highlight !== undefined && typeof row.highlight !== 'boolean') {
    throw new Error(`${p}.highlight must be a boolean`);
  }
  const { sleeve, mark } = judgeRingSleeveCombinations(combinations);
  return {
    wires: formatRingSleeveCombinations(combinations),
    combinations,
    sleeve,
    mark,
    markNote: expectOptionalString(row.markNote, `${p}.markNote`),
    highlight: row.highlight ?? false,
  };
}

function parseRingSleeve(raw: unknown): CheatsheetData['ringSleeve'] {
  const obj = expectRecord(raw, 'ringSleeve');
  return {
    scopeNote: expectNonEmptyString(obj.scopeNote, 'ringSleeve.scopeNote'),
    rows: expectNonEmptyArray(obj.rows, 'ringSleeve.rows', parseRingSleeveRow),
    notes: expectNonEmptyStringArray(obj.notes, 'ringSleeve.notes'),
    pointRuleSummary: expectNonEmptyString(
      obj.pointRuleSummary,
      'ringSleeve.pointRuleSummary',
    ),
    pointRules: expectNonEmptyStringArray(
      obj.pointRules,
      'ringSleeve.pointRules',
    ),
  };
}

/** data/cheatsheet.json の内容を検証し、リングスリーブ判定を解決した構造を返す */
export function parseCheatsheet(raw: unknown): CheatsheetData {
  const root = expectRecord(raw, 'cheatsheet');
  return {
    insulation: parseInsulation(root.insulation),
    grounding: parseGrounding(root.grounding),
    ampacity: parseAmpacity(root.ampacity),
    derating: parseDerating(root.derating),
    branchCircuit: parseBranchCircuit(root.branchCircuit),
    ringSleeve: parseRingSleeve(root.ringSleeve),
  };
}
