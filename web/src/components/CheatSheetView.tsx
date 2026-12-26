import {
  AlertTriangle,
  Cable,
  Gauge,
  Minus,
  Plus,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { CHEATSHEET } from '../lib/cheatsheet';
import type { CheatsheetData } from '../lib/cheatsheetSchema';
import { judgeRingSleeve, RING_SLEEVE_MAX_WIRE_COUNT } from '../lib/ringSleeve';
import { SpotlightPanel } from './ui/Instruments';

type SheetFilter =
  'all' | 'sleeve' | 'resistance' | 'ampacity' | 'branch' | 'defect';

const FILTERS: Array<{ id: SheetFilter; label: string }> = [
  { id: 'all', label: 'すべて' },
  { id: 'sleeve', label: 'リングスリーブ' },
  { id: 'resistance', label: '絶縁・接地' },
  { id: 'ampacity', label: '許容電流' },
  { id: 'branch', label: '分岐回路' },
  { id: 'defect', label: '欠陥' },
];

interface SleeveResult {
  points: number;
  sleeve: string;
  mark: string;
  tone: 'amber' | 'emerald' | 'cyan' | 'slate';
  note: string;
}

function evaluateRingSleeve(count16: number, count20: number): SleeveResult {
  const verdict = judgeRingSleeve(count16, count20);
  const areaText = verdict.area.toFixed(1);
  const base = {
    points: verdict.points,
    sleeve: verdict.sleeve,
    mark: verdict.mark,
  };

  if (verdict.size === 'none') {
    return {
      ...base,
      tone: 'slate',
      note: '電線を合計2本以上セットするとスリーブと刻印を自動判定します。',
    };
  }
  if (verdict.mark === '○') {
    return {
      ...base,
      tone: 'amber',
      note: '1.6mm・2.0mm単線だけの組合せでは、1.6mm×2本（2点・換算4.0mm²）だけ正式刻印が「○」（通称「極小」）。小刻印にすると欠陥（不合格）！',
    };
  }
  if (verdict.size === 'small') {
    return {
      ...base,
      tone: 'emerald',
      note: `合計 ${verdict.points} 点（換算 ${areaText}mm² ≦ 8mm²）→ 小スリーブ・刻印「小」。`,
    };
  }
  if (verdict.size === 'medium') {
    return {
      ...base,
      tone: 'cyan',
      note: `合計 ${verdict.points} 点（換算 ${areaText}mm²：8mm²超〜14mm²以下）→ 中スリーブ・刻印「中」。`,
    };
  }
  if (verdict.size === 'out_of_range') {
    return {
      ...base,
      tone: 'slate',
      note: `合計 ${verdict.points} 点（換算 ${areaText}mm²：${verdict.rule}）。JIS C 2806 の E形リングスリーブの適用組合せ外です。`,
    };
  }
  return {
    ...base,
    tone: 'slate',
    note: `合計 ${verdict.points} 点（換算 ${areaText}mm²：${verdict.rule}）。`,
  };
}

function WireStepper({
  diameter,
  pointsLabel,
  value,
  max,
  accentClass,
  onChange,
}: {
  diameter: string;
  pointsLabel: string;
  value: number;
  max: number;
  accentClass: string;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-1">
        <div className={`font-mono-tech text-xs font-bold ${accentClass}`}>
          {diameter}
        </div>
        <div className="font-mono-tech text-[10px] text-slate-600">
          {pointsLabel}
        </div>
      </div>
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          aria-label={`${diameter}を減らす`}
          onClick={() => onChange(Math.max(0, value - 1))}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-500 bg-slate-50 text-slate-800 transition hover:border-amber-700 hover:bg-amber-50 hover:text-slate-950 active:scale-90"
        >
          <Minus className="size-3.5" />
        </button>
        <span className="font-display min-w-5 text-center text-sm font-bold text-slate-900">
          {value}
        </span>
        <button
          type="button"
          aria-label={`${diameter}を増やす`}
          onClick={() => onChange(Math.min(max, value + 1))}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-500 bg-slate-50 text-slate-800 transition hover:border-amber-700 hover:bg-amber-50 hover:text-slate-950 active:scale-90"
        >
          <Plus className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

function RingSleeveSimulator() {
  const [count16, setCount16] = useState(2);
  const [count20, setCount20] = useState(0);
  const result = evaluateRingSleeve(count16, count20);

  const badgeTone: Record<SleeveResult['tone'], string> = {
    amber: 'border-amber-700/50 bg-amber-50 text-amber-950',
    emerald: 'border-emerald-700/50 bg-emerald-50 text-emerald-950',
    cyan: 'border-sky-700/50 bg-sky-50 text-sky-950',
    slate: 'border-slate-400 bg-white text-slate-800',
  };

  return (
    <div className="instrument-inset mt-3.5 space-y-3 rounded-2xl p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-amber-900">
          圧着シミュレーター（1.6mm・2.0mm単線）
        </span>
        <span className="font-mono-tech rounded-md border border-slate-400 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-800">
          合計 {result.points} 点
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <WireStepper
          diameter="1.6mm"
          pointsLabel="1点 / 本"
          value={count16}
          max={RING_SLEEVE_MAX_WIRE_COUNT.count16}
          accentClass="text-slate-900"
          onChange={setCount16}
        />
        <WireStepper
          diameter="2.0mm"
          pointsLabel="2点 / 本"
          value={count20}
          max={RING_SLEEVE_MAX_WIRE_COUNT.count20}
          accentClass="text-amber-900"
          onChange={setCount20}
        />
      </div>

      <div
        className={`rounded-xl border px-3.5 py-2.5 transition-colors ${badgeTone[result.tone]}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div>
              <div className="text-[11px] font-semibold">スリーブ</div>
              <div className="font-display text-lg leading-tight font-black">
                {result.sleeve}
              </div>
            </div>
            <span className="h-6 w-px bg-current opacity-25" />
            <div>
              <div className="text-[11px] font-semibold">刻印</div>
              <div className="font-display text-lg leading-tight font-black">
                {result.mark}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: '1.6×2', c16: 2, c20: 0 },
              { label: '2.0×2', c16: 0, c20: 2 },
              { label: '2.0+1.6×2', c16: 2, c20: 1 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setCount16(preset.c16);
                  setCount20(preset.c20);
                }}
                className="font-mono-tech min-h-7 rounded-lg border border-slate-500 bg-white px-2 py-1 text-[10px] font-bold text-slate-900 transition hover:border-amber-700 hover:bg-amber-50"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed font-medium">
          {result.note}
        </p>
      </div>
    </div>
  );
}

function RingSleeveSection({
  ringSleeve,
}: {
  ringSleeve: CheatsheetData['ringSleeve'];
}) {
  return (
    <SpotlightPanel className="p-5">
      <h2 className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
        <Cable className="size-4 shrink-0 text-amber-700" />
        リングスリーブ圧着（1.6mm・2.0mm単線：1点 / 2点）
      </h2>

      <RingSleeveSimulator />

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-xs lg:text-sm">
          <thead>
            <tr className="border-b border-slate-300 text-[11px] font-semibold text-slate-600">
              <th className="py-2">
                電線の組み合わせ（1.6mm・2.0mm 単線のみ）※1
              </th>
              <th className="py-2 text-center">スリーブ</th>
              <th className="py-2 text-center">刻印</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-slate-800">
            {ringSleeve.rows.map((row) => (
              <tr
                key={row.wires}
                className={
                  row.highlight
                    ? 'bg-amber-100/80 font-bold text-amber-950'
                    : undefined
                }
              >
                <td
                  className={
                    row.highlight ? 'rounded-l-lg py-2.5 pl-2' : 'py-2.5 pl-2'
                  }
                >
                  {row.wires}
                </td>
                <td className="text-center">{row.sleeve}</td>
                <td
                  className={`font-mono-tech text-center ${
                    row.highlight ? 'rounded-r-lg text-amber-900' : ''
                  }`}
                >
                  {row.mark === '○' ? `${row.mark} ※2` : row.mark}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="instrument-inset mt-3 rounded-2xl p-3 text-[11px] leading-relaxed text-slate-700">
        <p className="font-bold text-slate-900">
          {ringSleeve.pointRuleSummary}
        </p>
        <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
          {ringSleeve.pointRules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </div>
      <ul className="mt-2.5 space-y-1 text-[11px] leading-relaxed text-slate-600">
        {ringSleeve.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </SpotlightPanel>
  );
}

function InsulationPanel({
  insulation,
}: {
  insulation: CheatsheetData['insulation'];
}) {
  return (
    <div className="instrument-inset rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-slate-900">
          絶縁抵抗（壁は厚いほど良い）
        </span>
        <span className="font-mono-tech shrink-0 rounded-md border border-emerald-700/45 bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
          以上（≥）
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {insulation.rows.map((row) => (
          <div
            key={row.voltage}
            className="flex items-center justify-between gap-2 border-t border-slate-300 pt-2 text-slate-800 first:border-t-0 first:pt-0"
          >
            <span>{row.voltage}</span>
            <strong className="font-mono-tech shrink-0 text-emerald-800">
              {row.minValue}
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function GroundingPanel({
  grounding,
}: {
  grounding: CheatsheetData['grounding'];
}) {
  const { classes, elcbCondition, minWireLabel, scopeNote } = grounding;
  const uniqueMinWires = new Set(classes.map((item) => item.minWire));
  const sharedMinWire = uniqueMinWires.size === 1 ? classes[0].minWire : null;

  return (
    <div className="instrument-inset rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-slate-900">
          接地抵抗（非常口は抵抗が小さいほど良い）
        </span>
        <span className="font-mono-tech shrink-0 rounded-md border border-sky-700/45 bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
          以下（≤）
        </span>
      </div>
      <p className="mt-1 text-[11px] text-slate-600">{scopeNote}</p>
      <div className="mt-3 space-y-2">
        {classes.map((item) => (
          <div
            key={item.type}
            className="border-t border-slate-300 pt-2 first:border-t-0 first:pt-0"
          >
            <div className="flex items-center justify-between gap-2 text-slate-800">
              <span>{`${item.type}（${item.voltage}）`}</span>
              <strong className="font-mono-tech shrink-0 text-sky-800">
                {item.resistance}
              </strong>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-600">
              {`${elcbCondition} → ${item.withElcb}`}
              {sharedMinWire === null
                ? ` / ${minWireLabel}：${item.minWire}`
                : ''}
            </div>
          </div>
        ))}
        {sharedMinWire !== null && (
          <div className="border-t border-slate-300 pt-2">
            <div className="flex items-center justify-between gap-2 text-slate-800">
              <span>{minWireLabel}</span>
              <strong className="font-mono-tech shrink-0 text-sky-800">
                {sharedMinWire}
              </strong>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-600">
              {`${classes.map((item) => item.type).join('・')}とも共通`}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function InsulationGroundingSection({
  insulation,
  grounding,
}: {
  insulation: CheatsheetData['insulation'];
  grounding: CheatsheetData['grounding'];
}) {
  return (
    <SpotlightPanel className="p-5">
      <h2 className="flex items-center gap-2 text-sm font-extrabold text-emerald-900">
        <ShieldCheck className="size-4 shrink-0 text-emerald-700" />
        絶縁抵抗（以上）と接地抵抗（以下）
      </h2>

      <div className="mt-4 space-y-3 text-xs lg:text-sm">
        <InsulationPanel insulation={insulation} />
        <GroundingPanel grounding={grounding} />
      </div>
    </SpotlightPanel>
  );
}

function AmpacitySection({
  ampacity,
  derating,
}: {
  ampacity: CheatsheetData['ampacity'];
  derating: CheatsheetData['derating'];
}) {
  return (
    <SpotlightPanel className="p-5">
      <h2 className="flex items-center gap-2 text-sm font-extrabold text-sky-900">
        <Gauge className="size-4 shrink-0 text-sky-700" />
        許容電流（IV単線）と減少係数（7の段）
      </h2>

      <div className="mt-4">
        <div className="text-[11px] font-semibold text-slate-600">
          IV単線の許容電流
        </div>
        <p className="mt-0.5 mb-2 text-[11px] text-slate-600">
          {ampacity.scopeNote}
        </p>
        <div className="grid grid-cols-4 gap-2 text-center">
          {ampacity.rows.map((item) => (
            <div
              key={item.diameter}
              className="instrument-inset rounded-2xl p-3"
            >
              <div className="font-mono-tech text-[11px] font-medium text-slate-700">
                {item.diameter}
              </div>
              <div className="font-display mt-1 text-lg font-bold text-sky-800">
                {item.current}
              </div>
              <div className="mt-1 text-[10px] text-slate-600">
                {item.mnemonic}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <div className="mb-2 text-[11px] font-semibold text-slate-600">
          電線管内の減少係数
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {derating.map((item) => (
            <div key={item.wires} className="instrument-inset rounded-2xl p-3">
              <div className="text-xs font-medium text-slate-700">
                {item.wires}
              </div>
              <div className="font-display mt-1 text-base font-bold text-amber-800">
                {`× ${item.factor}`}
              </div>
              <div className="font-mono-tech mt-0.5 text-[10px] text-slate-600">
                {item.hint}
              </div>
            </div>
          ))}
        </div>
      </div>
    </SpotlightPanel>
  );
}

const BRANCH_HIGHLIGHT_STYLE = {
  amber: {
    row: 'border-amber-700/40 bg-amber-50',
    badge: 'bg-amber-100 text-amber-900',
  },
  crimson: {
    row: 'border-rose-700/40 bg-rose-50',
    badge: 'bg-rose-100 text-rose-900',
  },
  none: {
    row: 'border-slate-300 bg-slate-50',
    badge: 'bg-slate-200 text-slate-900',
  },
} as const;

function BranchCircuitSection({
  branchCircuit,
}: {
  branchCircuit: CheatsheetData['branchCircuit'];
}) {
  return (
    <SpotlightPanel className="p-5">
      <h2 className="flex items-center gap-2 text-sm font-extrabold text-violet-900">
        <AlertTriangle className="size-4 shrink-0 text-violet-700" />
        分岐回路（過電流遮断器・電線・コンセント）
      </h2>
      <p className="mt-1.5 text-[11px] font-medium text-slate-600">
        {`過電流遮断器の定格 ／ ${branchCircuit.minWireLabel} ／ 使えるコンセント定格`}
      </p>

      <div className="mt-3 space-y-2.5 text-xs lg:text-sm">
        {branchCircuit.rows.map((row) => {
          const style = BRANCH_HIGHLIGHT_STYLE[row.highlight];
          return (
            <div
              key={row.breaker}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 ${style.row}`}
            >
              <span className="font-bold text-slate-900">{row.breaker}</span>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span
                  className={`font-mono-tech rounded-lg px-2 py-0.5 text-[11px] font-bold ${style.badge}`}
                >
                  {`最小 ${row.minWire}`}
                </span>
                <span className="text-slate-700">{row.outlet}</span>
              </div>
            </div>
          );
        })}
      </div>

      <ul className="mt-2.5 space-y-1 text-[11px] leading-relaxed text-slate-600">
        {branchCircuit.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </SpotlightPanel>
  );
}

function GinouDefectSection() {
  const defects = [
    {
      id: '01',
      text: '極性の誤り（正しくは白線をコンセントのW側・ランプの受金ねじ部側端子へ）',
    },
    {
      id: '02',
      text: 'リングスリーブ刻印ミス（1.6・2.0mm単線では1.6×2のみ刻印「○」（通称：極小）、2.0×2は小、5〜6点は中）',
    },
    {
      id: '03',
      text: '心線露出（差込形コネクタ下端は真横から見えたら欠陥、埋込連用器具は2mm以上、引掛シーリングは1mm以上）',
    },
    { id: '04', text: 'のの字曲げが反時計回り・被覆噛み込み' },
    { id: '05', text: 'ランプレセプタクルの台座外で外装剥ぎ終わり' },
  ];

  return (
    <section className="relative overflow-hidden rounded-3xl border border-rose-700/45 bg-linear-to-br from-rose-50 via-white to-rose-50/70 p-5 shadow-xs lg:col-span-2 lg:p-6">
      <h2 className="flex items-center gap-2 text-sm font-extrabold text-rose-900 lg:text-base">
        <ShieldAlert className="size-4 shrink-0 text-rose-700" />
        技能試験で注意したい主な欠陥（5選）
      </h2>

      <div className="mt-4 grid grid-cols-1 gap-2.5 text-xs text-slate-900 lg:grid-cols-2 lg:text-sm">
        {defects.map((item) => (
          <div
            key={item.id}
            className="flex items-start gap-3 rounded-2xl border border-rose-700/25 bg-white px-3.5 py-3 shadow-2xs"
          >
            <span className="font-mono-tech flex size-6 shrink-0 items-center justify-center rounded-lg border border-rose-700/40 bg-rose-100 text-[11px] font-bold text-rose-900">
              {item.id}
            </span>
            <span className="leading-snug font-medium">{item.text}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function CheatSheetView({
  cheatsheet = CHEATSHEET,
}: {
  cheatsheet?: CheatsheetData;
}) {
  const [filter, setFilter] = useState<SheetFilter>('all');
  const show = (section: Exclude<SheetFilter, 'all'>) =>
    filter === 'all' || filter === section;

  return (
    <div className="animate-reveal-up space-y-5 pb-28 lg:space-y-6 lg:pb-12">
      <header>
        <h1 className="text-xl font-black tracking-tight text-slate-900 sm:text-2xl">
          早見表
        </h1>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.id)}
                className={`min-h-9 rounded-xl border px-3 py-1.5 text-xs font-bold transition active:scale-95 ${
                  active
                    ? 'border-amber-700 bg-amber-100 text-amber-950 shadow-2xs'
                    : 'border-slate-500 bg-white text-slate-800 hover:border-amber-700 hover:bg-amber-50 hover:text-slate-950'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        {show('sleeve') && (
          <RingSleeveSection ringSleeve={cheatsheet.ringSleeve} />
        )}
        {show('resistance') && (
          <InsulationGroundingSection
            insulation={cheatsheet.insulation}
            grounding={cheatsheet.grounding}
          />
        )}
        {show('ampacity') && (
          <AmpacitySection
            ampacity={cheatsheet.ampacity}
            derating={cheatsheet.derating}
          />
        )}
        {show('branch') && (
          <BranchCircuitSection branchCircuit={cheatsheet.branchCircuit} />
        )}
        {show('defect') && <GinouDefectSection />}
      </div>
    </div>
  );
}
