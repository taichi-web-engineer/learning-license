import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_IDLE,
  ANIM_BTN_SKY,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type PolarityView = 'outlet' | 'lamp';

function PolarityViewTabs({
  view,
  onSelect,
}: {
  view: PolarityView;
  onSelect: (v: PolarityView) => void;
}) {
  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        aria-pressed={view === 'outlet'}
        onClick={() => onSelect('outlet')}
        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${view === 'outlet' ? ANIM_BTN_SKY : ANIM_BTN_IDLE}`}
      >
        コンセント(W)
      </button>
      <button
        type="button"
        aria-pressed={view === 'lamp'}
        onClick={() => onSelect('lamp')}
        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${view === 'lamp' ? ANIM_BTN_AMBER : ANIM_BTN_IDLE}`}
      >
        ランプレセプタクル
      </button>
    </div>
  );
}

function OutletSlots() {
  return (
    <>
      {/* Left LONG slot */}
      <rect
        x="56"
        y="56"
        width="10"
        height="44"
        rx="2"
        fill="#0369a1"
        className="animate-pulse-glow"
      />
      <text
        x="61"
        y="114"
        textAnchor="middle"
        fill="#075985"
        fontSize="9.5"
        fontWeight="900"
      >
        長い穴
      </text>
      {/* Right SHORT slot */}
      <rect x="126" y="64" width="10" height="30" rx="2" fill="#0f172a" />
      <text
        x="131"
        y="114"
        textAnchor="middle"
        fill="#334155"
        fontSize="9"
        fontWeight="700"
      >
        短い穴
      </text>
    </>
  );
}

function OutletFront() {
  return (
    <>
      <rect
        x="26"
        y="28"
        width="140"
        height="96"
        rx="12"
        fill="#ffffff"
        stroke="#64748b"
        strokeWidth="2"
      />
      <text
        x="96"
        y="46"
        textAnchor="middle"
        fill="#0f172a"
        fontSize="10"
        fontWeight="800"
      >
        表側（正面）
      </text>
      <OutletSlots />
    </>
  );
}

function OutletBackTerminals() {
  return (
    <>
      <circle
        cx="294"
        cy="78"
        r="12"
        fill="#ffffff"
        stroke="#0284c7"
        strokeWidth="2.5"
      />
      <text
        x="294"
        y="82"
        textAnchor="middle"
        fill="#0f172a"
        fontSize="11"
        fontWeight="900"
      >
        W
      </text>
      <text
        x="294"
        y="106"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="9.5"
        fontWeight="800"
      >
        白線(接地側)
      </text>
      <circle
        cx="234"
        cy="78"
        r="12"
        fill="#0f172a"
        stroke="#475569"
        strokeWidth="2"
      />
      <text
        x="234"
        y="106"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="9.5"
        fontWeight="700"
      >
        黒線(非接地側)
      </text>
    </>
  );
}

function OutletBack() {
  return (
    <>
      <rect
        x="194"
        y="28"
        width="140"
        height="96"
        rx="12"
        fill="#e2e8f0"
        stroke="#64748b"
        strokeWidth="2"
      />
      <text
        x="264"
        y="46"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        裏側（差込口）
      </text>
      <OutletBackTerminals />
    </>
  );
}

function OutletPolarityView() {
  return (
    <>
      <OutletFront />

      <OutletBack />
      <text
        x="180"
        y="148"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        表は「左の長い穴」・裏は「W」刻印に白線（接地側）を挿す！
      </text>
    </>
  );
}

function LampReceptacleBody() {
  return (
    <>
      <circle
        cx="180"
        cy="76"
        r="46"
        fill="#ffffff"
        stroke="#64748b"
        strokeWidth="2"
      />
      <circle
        cx="180"
        cy="76"
        r="28"
        fill="none"
        stroke="#64748b"
        strokeWidth="6"
        strokeDasharray="6 3"
      />
      <circle cx="180" cy="76" r="11" fill="#d97706" />
    </>
  );
}

function LampSilverScrew() {
  return (
    <>
      {/* Silver screw -> White（ねじ本体は不透明のまま保ち、外周リングを点滅させる） */}
      <circle
        cx="88"
        cy="64"
        r="17"
        fill="#0369a1"
        className="animate-pulse-glow"
      />
      <circle
        cx="88"
        cy="64"
        r="12"
        fill="#e2e8f0"
        stroke="#0369a1"
        strokeWidth="3"
      />
      <text
        x="82"
        y="94"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="9.5"
        fontWeight="800"
      >
        <tspan x="82" dy="0">
          受金ねじ部側
        </tspan>
        <tspan x="82" dy="13">
          ＝白線
        </tspan>
      </text>
      <line
        x1="100"
        y1="64"
        x2="150"
        y2="64"
        stroke="#475569"
        strokeWidth="5"
      />
      <line
        x1="100"
        y1="64"
        x2="150"
        y2="64"
        stroke="#ffffff"
        strokeWidth="2.5"
      />
    </>
  );
}

function LampGoldScrew() {
  return (
    <>
      {/* Gold screw -> Black */}
      <circle
        cx="272"
        cy="64"
        r="12"
        fill="#facc15"
        stroke="#a16207"
        strokeWidth="2.5"
      />
      <text
        x="278"
        y="94"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="9.5"
        fontWeight="800"
      >
        <tspan x="278" dy="0">
          中心接触片側
        </tspan>
        <tspan x="278" dy="13">
          ＝返り線
        </tspan>
      </text>
      <line
        x1="260"
        y1="64"
        x2="191"
        y2="76"
        stroke="#0f172a"
        strokeWidth="3"
      />
    </>
  );
}

function LampReceptaclePolarityView() {
  return (
    <>
      <LampReceptacleBody />
      <LampSilverScrew />
      <LampGoldScrew />
      <text
        x="180"
        y="148"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="700"
      >
        指が触れやすい外側の受金ねじ部につながる端子を接地側（白線）に！
      </text>
    </>
  );
}

export function OutletPolarityAnimation({ cardId }: { cardId?: string }) {
  const [view, setView] = useState<PolarityView>(
    cardId === 'rs-011' ? 'lamp' : 'outlet',
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>白線（接地側）の接続ルール</span>
        <PolarityViewTabs view={view} onSelect={setView} />
      </div>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="コンセントとランプレセプタクルの白黒極性図解"
      >
        {view === 'outlet' ? (
          <OutletPolarityView />
        ) : (
          <LampReceptaclePolarityView />
        )}
      </svg>
    </div>
  );
}
