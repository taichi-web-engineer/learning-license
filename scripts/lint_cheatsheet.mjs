#!/usr/bin/env node
// data/cheatsheet.json（単一参照元）の検証と、knowledge/pareto_cheatsheet.md の生成ブロックとの同期を検査する。
// `--write` を付けると knowledge/pareto_cheatsheet.md の生成ブロックを上書き更新する。
// 引数でリポジトリルートの代わりに検査するディレクトリを渡せる（テスト用）。
// 違反があれば終了コード 1、検査自体の失敗は 2 で終わる。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  findUnverifiedEtymologyClaims,
  formatEtymologyError,
} from './card_etymology.mjs';
import { executeLint } from './lint_cli.mjs';
import { ROOT } from './paths.mjs';

const { parseCheatsheet } = await import('../web/src/lib/cheatsheetSchema.ts');

const CHEATSHEET_JSON_REL = 'data/cheatsheet.json';
const CHEATSHEET_MD_REL = 'knowledge/pareto_cheatsheet.md';
const BEGIN_MARKER = '<!-- BEGIN GENERATED: data/cheatsheet.json -->';
const END_MARKER = '<!-- END GENERATED: data/cheatsheet.json -->';

function escapePipe(text) {
  return text.replaceAll('|', '\\|');
}

function renderTable(headers, rows) {
  const headerLine = `| ${headers.map(escapePipe).join(' | ')} |`;
  const sepLine = `| ${headers.map(() => ':---').join(' | ')} |`;
  const bodyLines = rows.map(
    (cells) => `| ${cells.map(escapePipe).join(' | ')} |`,
  );
  return [headerLine, sepLine, ...bodyLines].join('\n');
}

function renderInsulationSection(insulation) {
  const table = renderTable(
    ['電路の使用電圧', '最小値'],
    insulation.rows.map((row) => [row.voltage, `**${row.minValue}**`]),
  );
  return `### ${insulation.title}（${insulation.direction}）\n\n${table}`;
}

function renderGroundingSection(grounding) {
  const table = renderTable(
    [
      '種類',
      '使用電圧',
      '接地抵抗値',
      grounding.elcbCondition,
      '接地線の最小太さ（原則）',
    ],
    grounding.classes.map((cls) => [
      `**${cls.type}**`,
      cls.voltage,
      `**${cls.resistance}**`,
      `**${cls.withElcb}**`,
      `**${cls.minWire}**`,
    ]),
  );
  return `### ${grounding.title}（${grounding.direction}）\n\n${grounding.scopeNote}\n\n${table}`;
}

function renderAmpacitySection(ampacity) {
  const mnemonics = ampacity.rows.map((item) => item.mnemonic).join('・');
  const table = renderTable(
    ['直径', ...ampacity.rows.map((item) => item.diameter)],
    [['**許容電流**', ...ampacity.rows.map((item) => `**${item.current}**`)]],
  );
  return `### IV電線（単線）の許容電流（語呂：「${mnemonics}」）\n\n${ampacity.scopeNote}\n\n${table}`;
}

function renderDeratingSection(derating) {
  const table = renderTable(
    ['電線数', ...derating.map((item) => item.wires)],
    [['**減少係数**', ...derating.map((item) => `**${item.factor}**`)]],
  );
  return `### 電線管内の電流減少係数（管に詰めるほど熱がこもる）\n\n${table}`;
}

function renderBranchCircuitSection(branchCircuit) {
  const table = renderTable(
    [
      '過電流遮断器の定格',
      '軟銅線の最小太さ（原則）※1',
      '使えるコンセント定格',
    ],
    branchCircuit.rows.map((row) => [row.breaker, row.minWire, row.outlet]),
  );
  const notes = branchCircuit.notes.map((note) => `- ${note}`).join('\n');
  return `### 分岐回路の過電流遮断器・電線・コンセントの対応\n\n${table}\n\n${notes}`;
}

function renderRingSleeveSection(ringSleeve) {
  const table = renderTable(
    [
      '電線の組み合わせ（1.6mm・2.0mm 単線のみ）',
      'スリーブサイズ',
      '圧着マーク（刻印）',
    ],
    ringSleeve.rows.map((row) => [
      row.wires,
      `**${row.sleeve}**`,
      `**${row.mark}**${row.markNote ?? ''}`,
    ]),
  );
  const notes = ringSleeve.notes.map((note) => `- ${note}`).join('\n');
  const tipLines = [
    `> ${ringSleeve.pointRuleSummary}`,
    '>',
    ...ringSleeve.pointRules.map((rule) => `> - ${rule}`),
  ].join('\n');
  return [
    '## 2. リングスリーブ圧着（学科＆技能の両方で必須）',
    `以下は **${ringSleeve.scopeNote}** を対象にした早見表です。※1`,
    table,
    notes,
    tipLines,
  ].join('\n\n');
}

/** 検証済み CheatsheetData から knowledge/pareto_cheatsheet.md の生成ブロック本文を組み立てる */
function renderCheatsheetMarkdown(data) {
  return [
    '## 1. 最重要・暗記テーブル',
    renderInsulationSection(data.insulation),
    renderGroundingSection(data.grounding),
    renderAmpacitySection(data.ampacity),
    renderDeratingSection(data.derating),
    renderBranchCircuitSection(data.branchCircuit),
    '---',
    renderRingSleeveSection(data.ringSleeve),
  ].join('\n\n');
}

function collectStringFields(value, fieldPath, out) {
  if (typeof value === 'string') {
    out.push([fieldPath, value]);
    return;
  }
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) {
      collectStringFields(item, `${fieldPath}[${i}]`, out);
    }
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const nextPath = fieldPath ? `${fieldPath}.${key}` : key;
      collectStringFields(child, nextPath, out);
    }
  }
}

function findEtymologyViolations(location, rawJson) {
  const fields = [];
  collectStringFields(rawJson, '', fields);
  const violations = [];
  for (const [fieldPath, text] of fields) {
    for (const { raw } of findUnverifiedEtymologyClaims(text)) {
      violations.push(formatEtymologyError(`${location} ${fieldPath}`, raw));
    }
  }
  return violations;
}

function locateGeneratedBlock(markdown, mdLocation) {
  const beginIndex = markdown.indexOf(BEGIN_MARKER);
  const endIndex = markdown.indexOf(END_MARKER);
  if (beginIndex === -1 || endIndex === -1) {
    return {
      error: `${mdLocation}: 生成マーカー（${BEGIN_MARKER} / ${END_MARKER}）が見つかりません`,
    };
  }
  if (
    markdown.indexOf(BEGIN_MARKER, beginIndex + BEGIN_MARKER.length) !== -1 ||
    markdown.indexOf(END_MARKER, endIndex + END_MARKER.length) !== -1
  ) {
    return {
      error: `${mdLocation}: 生成マーカーが重複しています（各 1 つにしてください）`,
    };
  }
  if (endIndex < beginIndex) {
    return {
      error: `${mdLocation}: 終了マーカーが開始マーカーより前にあります`,
    };
  }
  return {
    contentStart: beginIndex + BEGIN_MARKER.length,
    contentEnd: endIndex,
  };
}

function firstDiffDescription(expected, actual) {
  const expectedLines = expected.split('\n');
  const actualLines = actual.split('\n');
  const maxLines = Math.max(expectedLines.length, actualLines.length);
  for (let i = 0; i < maxLines; i++) {
    if (expectedLines[i] !== actualLines[i]) {
      return `生成ブロック ${i + 1} 行目が不一致: 期待=${JSON.stringify(expectedLines[i] ?? '<EOF>')} / 実際=${JSON.stringify(actualLines[i] ?? '<EOF>')}`;
    }
  }
  return '生成ブロックが不一致';
}

function parseCliArgs(argv) {
  let write = false;
  let dirArg;
  for (const arg of argv) {
    if (arg === '--write') {
      write = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`未対応のオプションです: ${arg}`);
    } else if (dirArg === undefined) {
      dirArg = arg;
    } else {
      throw new Error(`余分な引数です: ${arg}`);
    }
  }
  return { write, directory: path.resolve(ROOT, dirArg ?? ROOT) };
}

async function run({ write, directory }) {
  const jsonPath = path.join(directory, CHEATSHEET_JSON_REL);
  const mdPath = path.join(directory, CHEATSHEET_MD_REL);
  const jsonLoc = path.relative(ROOT, jsonPath);
  const mdLoc = path.relative(ROOT, mdPath);

  const rawJsonText = await readFile(jsonPath, 'utf8');
  const mdText = await readFile(mdPath, 'utf8');

  let rawJson;
  let data;
  try {
    rawJson = JSON.parse(rawJsonText);
    data = parseCheatsheet(rawJson);
  } catch (error) {
    return [`${jsonLoc}: ${error.message}`];
  }

  const violations = findEtymologyViolations(jsonLoc, rawJson);
  const located = locateGeneratedBlock(mdText, mdLoc);
  if (located.error) {
    violations.push(located.error);
    return violations;
  }

  const rendered = renderCheatsheetMarkdown(data);
  const expectedBlock = `\n\n${rendered}\n\n`;
  const actualBlock = mdText.slice(located.contentStart, located.contentEnd);

  if (write) {
    if (violations.length > 0) return violations;
    if (actualBlock !== expectedBlock) {
      const updated =
        mdText.slice(0, located.contentStart) +
        expectedBlock +
        mdText.slice(located.contentEnd);
      await writeFile(mdPath, updated, 'utf8');
    }
    return [];
  }

  if (actualBlock !== expectedBlock) {
    const diff = firstDiffDescription(expectedBlock.trim(), actualBlock.trim());
    violations.push(
      `${mdLoc}: ${CHEATSHEET_JSON_REL} と乖離しています（${diff}）。${CHEATSHEET_JSON_REL} を更新したうえで "node scripts/lint_cheatsheet.mjs --write" を実行してください`,
    );
  }
  return violations;
}

await executeLint(() => run(parseCliArgs(process.argv.slice(2))));
