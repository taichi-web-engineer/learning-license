import {
  AlertTriangle,
  Cable,
  Gauge,
  Minus,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { SpotlightPanel } from './ui/Instruments';

type SheetFilter =
  'all' | 'sleeve' | 'resistance' | 'ampacity' | 'branch' | 'defect';

const FILTERS: Array<{ id: SheetFilter; label: string }> = [
  { id: 'all', label: 'すべて表示' },
  { id: 'sleeve', label: 'リングスリーブ' },
  { id: 'resistance', label: '絶縁・接地' },
  { id: 'ampacity', label: '許容電流' },
  { id: 'branch', label: '分岐回路' },
  { id: 'defect', label: '重大欠陥' },
];

interface SleeveResult {
  sleeve: string;
  mark: string;
  tone: 'amber' | 'emerald' | 'crimson' | 'cyan' | 'slate';
  note: string;
}

function evaluateRingSleeve(count16: number, count20: number): SleeveResult {
  const totalWires = count16 + count20;
  const points = count16 + count20 * 2;

  if (totalWires < 2) {
    return {
      sleeve: '—',
      mark: '—',
      tone: 'slate',
      note: '電線を合計2本以上セットするとスリーブと刻印を自動判定します。',
    };
  }
  if (count16 === 2 && count20 === 0) {
    return {
      sleeve: '小',
      mark: '○',
      tone: 'amber',
      note: '最重要特例！1.6mm×2本（2点）だけ刻印は「○（極小）」。小刻印にすると一発アウト！',
    };
  }
  if (count20 === 2 && count16 === 0) {
    return {
      sleeve: '中',
      mark: '中',
      tone: 'crimson',
      note: '要注意特例！4点でも2.0mm×2本は小スリーブに入らないため「中スリーブ・中刻印」！',
    };
  }
  if (points <= 4) {
    return {
      sleeve: '小',
      mark: '小',
      tone: 'emerald',
      note: `合計 ${points} 点（2.0×2を除く3〜4点）→ 小スリーブ・刻印「小」。`,
    };
  }
  if (points <= 6) {
    return {
      sleeve: '中',
      mark: '中',
      tone: 'cyan',
      note: `合計 ${points} 点（5〜6点）→ 中スリーブ・刻印「中」。`,
    };
  }
  return {
    sleeve: '大',
    mark: '大',
    tone: 'slate',
    note: `合計 ${points} 点（7点以上）→ 大スリーブ・刻印「大」（二種技能では通常範囲外）。`,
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
  const points = count16 + count20 * 2;
  const result = evaluateRingSleeve(count16, count20);

  const badgeTone: Record<SleeveResult['tone'], string> = {
    amber: 'border-amber-700/50 bg-amber-50 text-amber-950',
    emerald: 'border-emerald-700/50 bg-emerald-50 text-emerald-950',
    crimson: 'border-rose-700/50 bg-rose-50 text-rose-950',
    cyan: 'border-sky-700/50 bg-sky-50 text-sky-950',
    slate: 'border-slate-400 bg-white text-slate-800',
  };

  return (
    <div className="instrument-inset mt-3.5 space-y-3 rounded-2xl p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-tech inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[0.16em] text-amber-800 uppercase">
          <Sliders className="size-3.5" />
          INTERACTIVE CRIMP SIMULATOR
        </span>
        <span className="font-mono-tech rounded-md border border-slate-400 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-800">
          合計 {points} 点
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <WireStepper
          diameter="1.6mm"
          pointsLabel="1点 / 本"
          value={count16}
          max={6}
          accentClass="text-slate-900"
          onChange={setCount16}
        />
        <WireStepper
          diameter="2.0mm"
          pointsLabel="2点 / 本"
          value={count20}
          max={4}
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
              <div className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] uppercase">
                SLEEVE
              </div>
              <div className="font-display text-lg leading-tight font-black">
                {result.sleeve}
              </div>
            </div>
            <span className="h-6 w-px bg-current opacity-25" />
            <div>
              <div className="font-mono-tech text-[10px] font-semibold tracking-[0.12em] uppercase">
                STAMP MARK
              </div>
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

function RingSleeveSection() {
  return (
    <SpotlightPanel className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
          <Cable className="size-4 text-amber-700" />
          1. リングスリーブ圧着（1.6mm=1点 / 2.0mm=2点）
        </h2>
        <span className="font-mono-tech shrink-0 text-[10px] font-semibold whitespace-nowrap text-slate-600">
          SPEC 01
        </span>
      </div>

      <RingSleeveSimulator />

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-xs lg:text-sm">
          <thead>
            <tr className="border-b border-slate-300 font-mono text-[10px] font-semibold tracking-[0.12em] text-slate-600 uppercase">
              <th className="py-2">電線の組み合わせ</th>
              <th className="py-2 text-center">スリーブ</th>
              <th className="py-2 text-center">刻印</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-slate-800">
            <tr className="bg-amber-100/80 font-bold text-amber-950">
              <td className="rounded-l-lg py-2.5 pl-2">
                1.6×2本（2点・特別！）
              </td>
              <td className="text-center">小</td>
              <td className="font-mono-tech rounded-r-lg text-center text-amber-900">
                ○（極小）
              </td>
            </tr>
            <tr>
              <td className="py-2.5 pl-2">1.6×3本 / 1.6×4本</td>
              <td className="text-center">小</td>
              <td className="font-mono-tech text-center">小</td>
            </tr>
            <tr>
              <td className="py-2.5 pl-2">2.0×1 ＋ 1.6×1〜2本</td>
              <td className="text-center">小</td>
              <td className="font-mono-tech text-center">小</td>
            </tr>
            <tr className="bg-rose-100/80 font-bold text-rose-950">
              <td className="rounded-l-lg py-2.5 pl-2">2.0×2本（要注意！）</td>
              <td className="text-center">中</td>
              <td className="font-mono-tech rounded-r-lg text-center text-rose-900">
                中
              </td>
            </tr>
            <tr>
              <td className="py-2.5 pl-2">2.0×1 ＋ 1.6×3本 / 1.6×5〜6本</td>
              <td className="text-center">中</td>
              <td className="font-mono-tech text-center">中</td>
            </tr>
          </tbody>
        </table>
      </div>
    </SpotlightPanel>
  );
}

function InsulationGroundingSection() {
  return (
    <SpotlightPanel className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-emerald-900">
          <ShieldCheck className="size-4 text-emerald-700" />
          2. 絶縁抵抗（以上）vs 接地抵抗（以下）
        </h2>
        <span className="font-mono-tech shrink-0 text-[10px] font-semibold whitespace-nowrap text-slate-600">
          SPEC 02
        </span>
      </div>

      <div className="mt-4 space-y-3 text-xs lg:text-sm">
        <div className="instrument-inset rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">
              絶縁抵抗（壁は厚いほど良い）
            </span>
            <span className="font-mono-tech rounded-md border border-emerald-700/45 bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
              以上（≥）
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {[
              ['100V / 単相3線（対地150V以下）', '0.1 MΩ 以上'],
              ['三相200V（300V以下・対地150V超）', '0.2 MΩ 以上'],
              ['300V超（400V等）', '0.4 MΩ 以上'],
            ].map(([desc, val]) => (
              <div
                key={desc}
                className="flex items-center justify-between gap-2 border-t border-slate-300 pt-2 text-slate-800 first:border-t-0 first:pt-0"
              >
                <span>{desc}</span>
                <strong className="font-mono-tech shrink-0 text-emerald-800">
                  {val}
                </strong>
              </div>
            ))}
          </div>
        </div>

        <div className="instrument-inset rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-900">
              接地抵抗（非常口は抵抗が小さいほど良い）
            </span>
            <span className="font-mono-tech rounded-md border border-sky-700/45 bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
              以下（≤）
            </span>
          </div>
          <div className="mt-3 space-y-2">
            {[
              [
                'D種（300V以下）',
                '100 Ω 以下',
                '0.5秒漏電遮断器あり → 500Ω以下',
              ],
              ['C種（300V超）', '10 Ω 以下', '0.5秒漏電遮断器あり → 500Ω以下'],
              ['接地線の最小太さ', '軟銅線 1.6 mm 以上', 'C種・D種とも共通'],
            ].map(([title, val, sub]) => (
              <div
                key={title}
                className="border-t border-slate-300 pt-2 first:border-t-0 first:pt-0"
              >
                <div className="flex items-center justify-between gap-2 text-slate-800">
                  <span>{title}</span>
                  <strong className="font-mono-tech shrink-0 text-sky-800">
                    {val}
                  </strong>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-600">{sub}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SpotlightPanel>
  );
}

function AmpacitySection() {
  return (
    <SpotlightPanel className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-sky-900">
          <Gauge className="size-4 text-sky-700" />
          3. 許容電流（IV単線）＆ 減少係数（7の段）
        </h2>
        <span className="font-mono-tech shrink-0 text-[10px] font-semibold whitespace-nowrap text-slate-600">
          SPEC 03
        </span>
      </div>

      <div className="mt-4">
        <div className="font-mono-tech mb-2 text-[10px] font-semibold tracking-[0.14em] text-slate-600 uppercase">
          IV SINGLE WIRE AMPACITY
        </div>
        <div className="grid grid-cols-4 gap-2 text-center">
          {[
            ['1.6mm', '27A', 'イロニーナ'],
            ['2.0mm', '35A', 'ニイサンゴ'],
            ['2.6mm', '48A', 'ニロヨンパ'],
            ['3.2mm', '62A', 'サンニロクニ'],
          ].map(([mm, amp, mnemonic]) => (
            <div key={mm} className="instrument-inset rounded-2xl p-3">
              <div className="font-mono-tech text-[11px] font-medium text-slate-700">
                {mm}
              </div>
              <div className="font-display mt-1 text-lg font-bold text-sky-800">
                {amp}
              </div>
              <div className="mt-1 text-[10px] text-slate-600">{mnemonic}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <div className="font-mono-tech mb-2 text-[10px] font-semibold tracking-[0.14em] text-slate-600 uppercase">
          CONDUIT REDUCTION FACTOR
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['3本以下', '× 0.70', '7×10'],
            ['4本', '× 0.63', '7×9'],
            ['5〜6本', '× 0.56', '7×8'],
          ].map(([cnt, coef, hint]) => (
            <div key={cnt} className="instrument-inset rounded-2xl p-3">
              <div className="text-xs font-medium text-slate-700">{cnt}</div>
              <div className="font-display mt-1 text-base font-bold text-amber-800">
                {coef}
              </div>
              <div className="font-mono-tech mt-0.5 text-[10px] text-slate-600">
                {hint}
              </div>
            </div>
          ))}
        </div>
      </div>
    </SpotlightPanel>
  );
}

function BranchCircuitSection() {
  const rows = [
    {
      breaker: '15A 配線用遮断器',
      wire: '1.6mm 以上',
      outlet: '15A 以下',
      highlight: 'none' as const,
    },
    {
      breaker: '20A 配線用遮断器',
      wire: '1.6mm 以上',
      outlet: '20A 以下（15Aも可）',
      highlight: 'amber' as const,
    },
    {
      breaker: '20A ヒューズ',
      wire: '2.0mm 以上',
      outlet: '20A 以下',
      highlight: 'crimson' as const,
    },
    {
      breaker: '30A 配線用遮断器',
      wire: '2.6mm 以上',
      outlet: '20A〜30A（15A不可）',
      highlight: 'none' as const,
    },
  ];

  return (
    <SpotlightPanel className="p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-violet-900">
          <AlertTriangle className="size-4 text-violet-700" />
          4. 分岐回路（ブレーカ・最小電線・コンセント）
        </h2>
        <span className="font-mono-tech shrink-0 text-[10px] font-semibold whitespace-nowrap text-slate-600">
          SPEC 04
        </span>
      </div>

      <div className="mt-4 space-y-2.5 text-xs lg:text-sm">
        {rows.map((row) => (
          <div
            key={row.breaker}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 ${
              row.highlight === 'amber'
                ? 'border-amber-700/40 bg-amber-50'
                : row.highlight === 'crimson'
                  ? 'border-rose-700/40 bg-rose-50'
                  : 'border-slate-300 bg-slate-50'
            }`}
          >
            <span className="font-bold text-slate-900">{row.breaker}</span>
            <div className="flex items-center gap-2">
              <span
                className={`font-mono-tech rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  row.highlight === 'crimson'
                    ? 'bg-rose-100 text-rose-900'
                    : row.highlight === 'amber'
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-slate-200 text-slate-900'
                }`}
              >
                {row.wire}
              </span>
              <span className="text-slate-700">{row.outlet}</span>
            </div>
          </div>
        ))}
      </div>
    </SpotlightPanel>
  );
}

function GinouDefectSection() {
  const defects = [
    { id: '01', text: '極性逆（白線＝コンセントW側・ランプ外側の銀ねじ）' },
    { id: '02', text: 'リングスリーブ刻印ミス（1.6×2は○、2.0×2は中）' },
    { id: '03', text: '差込コネクタ・埋込器具の心線露出（少しでもNG）' },
    { id: '04', text: 'のの字曲げが反時計回り・被覆噛み込み' },
    { id: '05', text: 'ランプレセプタクルの台座外で外装剥ぎ終わり' },
  ];

  return (
    <section className="relative overflow-hidden rounded-3xl border border-rose-700/45 bg-linear-to-br from-rose-50 via-white to-rose-50/70 p-5 shadow-xs lg:col-span-2 lg:p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-rose-900 lg:text-base">
          <ShieldAlert className="size-4 text-rose-700" />
          5. 技能試験 一発アウト（重大欠陥）TOP5
        </h2>
        <span className="font-mono-tech rounded-md border border-rose-700/45 bg-rose-100 px-2 py-0.5 text-[10px] font-bold tracking-[0.14em] text-rose-900 uppercase">
          CRITICAL FAIL
        </span>
      </div>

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

export function CheatSheetView() {
  const [filter, setFilter] = useState<SheetFilter>('all');
  const show = (section: Exclude<SheetFilter, 'all'>) =>
    filter === 'all' || filter === section;

  return (
    <div className="animate-reveal-up space-y-5 pb-28 lg:space-y-6 lg:pb-12">
      <header>
        <span className="font-mono-tech inline-flex items-center gap-1.5 rounded-full border border-amber-700/40 bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold tracking-[0.16em] text-amber-900 uppercase">
          <Zap className="size-3" />
          OFFLINE FIELD SPEC
        </span>
        <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-900 lg:text-3xl">
          電工2種 ポケット暗記チートシート
        </h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-700">
          オフラインでも即座に開ける最重要テーブル＆圧着シミュレーター。試験直前の最終確認にも最適。
        </p>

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
        {show('sleeve') && <RingSleeveSection />}
        {show('resistance') && <InsulationGroundingSection />}
        {show('ampacity') && <AmpacitySection />}
        {show('branch') && <BranchCircuitSection />}
        {show('defect') && <GinouDefectSection />}
      </div>
    </div>
  );
}
