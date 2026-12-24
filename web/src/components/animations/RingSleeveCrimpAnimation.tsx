import { useState } from 'react';
import { InfoCard } from './AnimationParts';
import {
  ANIM_BTN_AMBER,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

function RingSleeveCrimpHeader({
  crimped,
  onToggle,
}: {
  crimped: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>1.6mm単線 × 2本（換算4.0mm²）</span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${ANIM_BTN_AMBER}`}
      >
        {crimped ? '圧着前を見る' : '黄色ペンチで圧着！'}
      </button>
    </div>
  );
}

function CrimpWires() {
  return (
    <>
      <rect
        x="20"
        y="64"
        width="90"
        height="12"
        rx="4"
        fill="#1e293b"
        stroke="#0f172a"
        strokeWidth="1.5"
      />
      <text
        x="65"
        y="57"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        黒 1.6mm
      </text>
      <rect
        x="20"
        y="96"
        width="90"
        height="12"
        rx="4"
        fill="#ffffff"
        stroke="#475569"
        strokeWidth="1.5"
      />
      <text
        x="65"
        y="123"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        白 1.6mm
      </text>
      <path
        d="M 110 70 C 130 70, 130 82, 152 82 L 222 82"
        fill="none"
        stroke="#d97706"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M 110 102 C 130 102, 130 90, 152 90 L 222 90"
        fill="none"
        stroke="#b45309"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </>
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
          d="M 164 26 L 194 26 L 188 68 L 170 68 Z"
          fill="#facc15"
          stroke="#a16207"
          strokeWidth="2"
        />
        <text
          x="179"
          y="47"
          textAnchor="middle"
          fill="#0f172a"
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
          d="M 170 104 L 188 104 L 194 146 L 164 146 Z"
          fill="#facc15"
          stroke="#a16207"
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
      <RingSleeveCrimpHeader
        crimped={crimped}
        onToggle={() => setCrimped((v) => !v)}
      />

      <svg
        viewBox="0 0 360 175"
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
      </svg>
    </div>
  );
}
