import { useState } from 'react';
import { DiagramNote, InfoCard } from './AnimationParts';
import {
  ANIM_BTN_AMBER,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

const WIRE_SPECS = [
  {
    id: 'top',
    insulationPath: 'M 20 68 L 96 68 C 116 68, 122 80, 143 80',
    copperY: 80,
    copperStroke: '#d97706',
    labelY: 57,
  },
  {
    id: 'bottom',
    insulationPath: 'M 20 104 L 96 104 C 116 104, 122 92, 143 92',
    copperY: 92,
    copperStroke: '#b45309',
    labelY: 123,
  },
] as const;

function CrimpWires() {
  return WIRE_SPECS.map(
    ({ id, insulationPath, copperY, copperStroke, labelY }) => (
      <g key={id}>
        <line
          x1="140"
          y1={copperY}
          x2="214"
          y2={copperY}
          stroke={copperStroke}
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <path
          d={insulationPath}
          fill="none"
          stroke="#0f172a"
          strokeWidth="10"
        />
        <path
          d={insulationPath}
          fill="none"
          stroke="#1e293b"
          strokeWidth="7.5"
        />
        <text
          x="60"
          y={labelY}
          textAnchor="middle"
          fill={SVG_COLORS.ink}
          fontSize="10"
          fontWeight="700"
        >
          黒 1.6mm
        </text>
      </g>
    ),
  );
}

function CrimpSleeve({ crimped }: { crimped: boolean }) {
  return (
    <rect
      x="150"
      y={crimped ? 71 : 67}
      width="58"
      height={crimped ? 30 : 38}
      rx="6"
      fill="#e2e8f0"
      stroke="#475569"
      strokeWidth="2"
      className="transition-all duration-[260ms] ease-in-out"
    />
  );
}

function CrimpJaws({ crimped }: { crimped: boolean }) {
  return (
    <>
      <g
        className="transition-transform duration-[260ms] ease-in-out"
        style={{
          transform: `translateY(${crimped ? '0px' : '-18px'})`,
        }}
      >
        <path
          d="M 164 29 L 194 29 L 188 71 L 170 71 Z"
          fill="#94a3b8"
          stroke="#334155"
          strokeWidth="2"
        />
        <text
          x="179"
          y="50"
          textAnchor="middle"
          fill={SVG_COLORS.ink}
          fontSize="10"
          fontWeight="900"
        >
          ○
        </text>
      </g>
      <g
        className="transition-transform duration-[260ms] ease-in-out"
        style={{
          transform: `translateY(${crimped ? '0px' : '18px'})`,
        }}
      >
        <path
          d="M 170 101 L 188 101 L 194 143 L 164 143 Z"
          fill="#94a3b8"
          stroke="#334155"
          strokeWidth="2"
        />
      </g>
    </>
  );
}

function CrimpRulePanel() {
  return (
    <>
      <InfoCard x="228" y="22" width="124" height="130" />
      <text
        x="290"
        y="42"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9"
        fontWeight="700"
      >
        1.6・2.0mm単線の特例
      </text>
      <text
        x="290"
        y="67"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="14"
        fontWeight="900"
      >
        小スリーブ
      </text>
      <text
        x="290"
        y="91"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="16"
        fontWeight="900"
      >
        刻印「○」
      </text>
      <text
        x="290"
        y="111"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="600"
      >
        （通称：極小）
      </text>
      <text
        x="290"
        y="132"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="600"
      >
        1.6×2本だけ「○」
      </text>
    </>
  );
}

export function RingSleeveCrimpAnimation() {
  const [crimped, setCrimped] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>1.6mm単線 × 2本（換算4.0mm²）</span>
        <button
          type="button"
          onClick={() => setCrimped((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${ANIM_BTN_AMBER}`}
        >
          {crimped ? '圧着前を見る' : 'リングスリーブ用圧着工具で圧着！'}
        </button>
      </div>

      <svg
        viewBox="0 0 360 190"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="リングスリーブ小・刻印○の圧着図解"
      >
        <CrimpWires />
        <CrimpSleeve crimped={crimped} />
        <CrimpJaws crimped={crimped} />
        {crimped && (
          <g className="animate-pulse-glow">
            <circle
              cx="179"
              cy="86"
              r="8"
              fill="none"
              stroke="#0f172a"
              strokeWidth="2.5"
            />
          </g>
        )}
        <CrimpRulePanel />
        <DiagramNote y="180">
          ※同じ接続点の例（線色・接続先は配線図と施工条件に従う）
        </DiagramNote>
      </svg>
    </div>
  );
}
