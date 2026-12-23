import { useState } from 'react';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_BTN_ROSE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 中性線断線：説明と「正常時／断線」の切替ボタン
function NeutralBreakHeader({
  broken,
  onSelect,
}: {
  broken: boolean;
  onSelect: (broken: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>
        単相3線式（上10Ω・下30Ω）の電圧変化
      </span>
      <div className="flex gap-1.5">
        <button
          type="button"
          aria-pressed={!broken}
          onClick={() => onSelect(false)}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${!broken ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE}`}
        >
          正常時
        </button>
        <button
          type="button"
          aria-pressed={broken}
          onClick={() => onSelect(true)}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${broken ? ANIM_BTN_ROSE : ANIM_BTN_IDLE}`}
        >
          中性線断線！
        </button>
      </div>
    </div>
  );
}

// 中性線断線：電圧側の電線（下地の線の上を電流が流れる）
function LiveWire({
  y,
  stroke,
  flowStroke,
  flowClassName,
}: {
  y: string;
  stroke: string;
  flowStroke: string;
  flowClassName: string;
}) {
  return (
    <>
      <line x1="42" y1={y} x2="262" y2={y} stroke={stroke} strokeWidth="3.5" />
      <line
        x1="42"
        y1={y}
        x2="262"
        y2={y}
        stroke={flowStroke}
        strokeWidth="2"
        className={flowClassName}
      />
    </>
  );
}

// 中性線の1区間（白線を濃グレーの縁取りで表現）
function NeutralWireSegment({
  x1,
  x2,
  outerWidth,
  innerWidth,
}: {
  x1: string;
  x2: string;
  outerWidth: string;
  innerWidth: string;
}) {
  return (
    <>
      <line
        x1={x1}
        y1="88"
        x2={x2}
        y2="88"
        stroke="#475569"
        strokeWidth={outerWidth}
      />
      <line
        x1={x1}
        y1="88"
        x2={x2}
        y2="88"
        stroke="#ffffff"
        strokeWidth={innerWidth}
      />
    </>
  );
}

// 中性線断線：中性線（断線中は途中が切れ、正常時は不平衡電流約6.67Aが流れる）
function NeutralWire({ broken }: { broken: boolean }) {
  return (
    <>
      {broken ? (
        <>
          <NeutralWireSegment
            x1="42"
            x2="122"
            outerWidth="5"
            innerWidth="2.5"
          />
          <NeutralWireSegment
            x1="186"
            x2="262"
            outerWidth="5"
            innerWidth="2.5"
          />
          <text
            x="154"
            y="93"
            textAnchor="middle"
            fill={SVG_COLORS.roseText}
            fontSize="14"
            fontWeight="900"
          >
            ✕ 断線
          </text>
        </>
      ) : (
        <>
          <NeutralWireSegment
            x1="42"
            x2="262"
            outerWidth="5.5"
            innerWidth="3"
          />
          <text
            x="136"
            y="78"
            textAnchor="middle"
            fill={SVG_COLORS.ink}
            fontSize="9.5"
            fontWeight="800"
          >
            中性線 約6.67A ↔
          </text>
        </>
      )}
      {/* 外線と反転タイミングを一致させるため、断線中も常時マウントして opacity で切り替える */}
      <line
        x1="42"
        y1="88"
        x2="262"
        y2="88"
        stroke="#475569"
        strokeWidth="2"
        opacity={broken ? 0 : 1}
        className="animate-current-ac-reverse"
      />
    </>
  );
}

// 中性線断線：電源側の上下 100V の表示
function SupplyVoltageLabels() {
  return (
    <>
      <text
        x="26"
        y="66"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        100V
      </text>
      <text
        x="26"
        y="118"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        100V
      </text>
      <line
        x1="42"
        y1="36"
        x2="42"
        y2="140"
        stroke="#64748b"
        strokeWidth="2"
        strokeDasharray="3 3"
      />
    </>
  );
}

// 中性線断線：上側の負荷（10Ω）とかかる電圧
function UpperLoad({ broken }: { broken: boolean }) {
  return (
    <>
      <line
        x1="262"
        y1="36"
        x2="262"
        y2="88"
        stroke="#64748b"
        strokeWidth="2.5"
      />
      <rect
        x="230"
        y="44"
        width="112"
        height="36"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={broken ? SVG_COLORS.skyStroke : SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
      <text
        x="286"
        y="57"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="600"
      >
        上側 10Ω
      </text>
      <text
        x="286"
        y="74"
        textAnchor="middle"
        fill={broken ? SVG_COLORS.skyText : SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="900"
      >
        {broken ? '50V（低電圧）' : '100V（正常）'}
      </text>
    </>
  );
}

// 中性線断線：下側の負荷（30Ω）とかかる電圧（断線中は過電圧で光る）
function LowerLoad({ broken }: { broken: boolean }) {
  return (
    <>
      <line
        x1="262"
        y1="88"
        x2="262"
        y2="140"
        stroke="#64748b"
        strokeWidth="2.5"
      />
      {/* 負荷の箱は不透明のまま保ち、過電圧のときは外周リングを点滅させる */}
      {broken && (
        <rect
          x="226"
          y="92"
          width="120"
          height="44"
          rx="12"
          fill={SVG_COLORS.roseStroke}
          className="animate-pulse-glow"
        />
      )}
      <rect
        x="230"
        y="96"
        width="112"
        height="36"
        rx="8"
        fill={broken ? SVG_COLORS.roseFill : SVG_COLORS.boxFill}
        stroke={broken ? SVG_COLORS.roseStroke : SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
      <text
        x="286"
        y="109"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="600"
      >
        下側 30Ω
      </text>
      <text
        x="286"
        y="126"
        textAnchor="middle"
        fill={broken ? SVG_COLORS.roseText : SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="900"
      >
        {broken ? '150V（過電圧！）' : '100V（正常）'}
      </text>
    </>
  );
}

export function SinglePhase3WireBreakAnimation() {
  const [broken, setBroken] = useState(true);

  return (
    <div className="space-y-2.5">
      <NeutralBreakHeader broken={broken} onSelect={setBroken} />

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="単相3線式の中性線断線による電圧不平衡アニメーション"
      >
        <LiveWire
          y="36"
          stroke={SVG_COLORS.roseStroke}
          flowStroke="#fecdd3"
          flowClassName="animate-current-ac"
        />
        <NeutralWire broken={broken} />
        <LiveWire
          y="140"
          stroke={SVG_COLORS.ink}
          flowStroke="#cbd5e1"
          flowClassName="animate-current-ac-reverse"
        />
        <SupplyVoltageLabels />
        <UpperLoad broken={broken} />
        <LowerLoad broken={broken} />
        <text
          x="180"
          y="164"
          textAnchor="middle"
          fill={broken ? SVG_COLORS.roseText : SVG_COLORS.emeraldText}
          fontSize="10"
          fontWeight="800"
        >
          {broken
            ? '200Vを 10Ω : 30Ω（1 : 3）で分圧 → 抵抗大の側に150V！'
            : '中性線に約6.67Aが流れ、上下とも100V（電線抵抗は無視）'}
        </text>
      </svg>
    </div>
  );
}
