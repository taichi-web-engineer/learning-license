import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type MeggerCaseIdx = 0 | 1 | 2;

const MEGGER_CASES = [
  {
    label: '家庭100V',
    testV: 'DC 125V',
    limit: '0.1 MΩ 以上',
    cond: '対地150V以下',
  },
  {
    label: '三相200V',
    testV: 'DC 250V',
    limit: '0.2 MΩ 以上',
    cond: '300V以下・対地150V超',
  },
  {
    label: '低圧400V',
    testV: 'DC 500V',
    limit: '0.4 MΩ 以上',
    cond: '300V超',
  },
];

// メガー：説明と電圧区分の切替ボタン
function MeggerHeader({
  voltageIdx,
  onSelect,
}: {
  voltageIdx: MeggerCaseIdx;
  onSelect: (idx: MeggerCaseIdx) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <span className={ANIM_LABEL_CLASS}>
        必ず停電（ブレーカーOFF）→直流印加！
      </span>
      <div className="flex gap-1">
        {MEGGER_CASES.map((c, idx) => (
          <button
            key={c.label}
            type="button"
            aria-pressed={voltageIdx === idx}
            onClick={() => onSelect(idx as MeggerCaseIdx)}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
              voltageIdx === idx ? ANIM_BTN_AMBER : ANIM_BTN_IDLE
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// メガー：手順1の「元栓（ブレーカー）OFF」
function MeggerBreakerOff() {
  return (
    <>
      <rect
        x="20"
        y="30"
        width="76"
        height="86"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="2"
      />
      <text
        x="58"
        y="54"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="10"
        fontWeight="800"
      >
        1. 元栓OFF
      </text>
      <rect
        x="38"
        y="64"
        width="40"
        height="22"
        rx="5"
        fill={SVG_COLORS.roseFill}
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="1.5"
      />
      <text
        x="58"
        y="79"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="10"
        fontWeight="900"
      >
        OFF
      </text>
      <text
        x="58"
        y="106"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9"
      >
        無電圧確認
      </text>
    </>
  );
}

// メガー：本体（基準値と測定電圧の表示）
function MeggerUnit({ limit, testV }: { limit: string; testV: string }) {
  return (
    <>
      <rect
        x="122"
        y="24"
        width="110"
        height="98"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="177"
        y="45"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10.5"
        fontWeight="800"
      >
        メガー（直流）
      </text>
      <rect
        x="136"
        y="54"
        width="82"
        height="32"
        rx="6"
        fill={SVG_COLORS.emeraldFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="1.5"
      />
      <text
        x="177"
        y="75"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="13"
        fontWeight="900"
      >
        {limit}
      </text>
      <text
        x="177"
        y="104"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="10"
        fontWeight="800"
      >
        測定圧: {testV}
      </text>
    </>
  );
}

// メガー：L・E の測定リード
function MeggerLeads() {
  return (
    <>
      <path
        d="M 232 62 L 288 62"
        fill="none"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="3"
        className="animate-current-flow"
      />
      <path
        d="M 232 94 L 288 94"
        fill="none"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="3"
      />
      <text
        x="260"
        y="55"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="9"
        fontWeight="700"
      >
        L(電線)
      </text>
      <text
        x="260"
        y="109"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9"
        fontWeight="700"
      >
        E(アース)
      </text>
    </>
  );
}

// メガー：測定対象の絶縁壁
function MeggerInsulationWall() {
  return (
    <>
      <rect
        x="288"
        y="34"
        width="54"
        height="82"
        rx="10"
        fill={SVG_COLORS.emeraldFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
      <text
        x="315"
        y="68"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        絶縁壁
      </text>
      <text
        x="315"
        y="88"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9.5"
        fontWeight="800"
      >
        漏れなし!
      </text>
    </>
  );
}

export function MeggerTestAnimation({ cardId }: { cardId?: string }) {
  const initialIdx: MeggerCaseIdx = cardId === 'law-002' ? 1 : 0;
  const [voltageIdx, setVoltageIdx] = useState<MeggerCaseIdx>(initialIdx);
  const cur = MEGGER_CASES[voltageIdx];

  return (
    <div className="space-y-2.5">
      <MeggerHeader voltageIdx={voltageIdx} onSelect={setVoltageIdx} />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="絶縁抵抗計メガーの測定手順と基準値"
      >
        <MeggerBreakerOff />
        <MeggerUnit limit={cur.limit} testV={cur.testV} />
        <MeggerLeads />
        <MeggerInsulationWall />

        <text
          x="180"
          y="148"
          textAnchor="middle"
          fill={SVG_COLORS.inkSub}
          fontSize="10"
          fontWeight="700"
        >
          {cur.cond} → {cur.limit}（0.1 → 0.2 → 0.4 と倍々で暗記！）
        </text>
      </svg>
    </div>
  );
}
