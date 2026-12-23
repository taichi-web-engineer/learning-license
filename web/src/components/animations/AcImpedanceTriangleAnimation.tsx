import { useState } from 'react';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// インピーダンス三角形：説明と力率改善の切替ボタン
function ImpedanceHeader({
  improved,
  onToggle,
}: {
  improved: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>
        電工2種の鉄板「3 : 4 : 5」三角形！
      </span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${improved ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE}`}
      >
        {improved
          ? '進相コンデンサ並列（力率UP!）'
          : '進相コンデンサで力率改善を見る'}
      </button>
    </div>
  );
}

// インピーダンス三角形：R・X・Z の直角三角形（改善するとXが縮む）
function ImpedanceTriangle({ improved }: { improved: boolean }) {
  return (
    <>
      <polygon
        points={improved ? '60,124 220,124 220,104' : '60,124 220,124 220,44'}
        fill={improved ? SVG_COLORS.emeraldFill : SVG_COLORS.amberFill}
        stroke={improved ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
        strokeWidth="3"
        className="transition-all duration-300 ease-in-out motion-reduce:transition-none"
      />
      <text
        x="140"
        y="140"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="11"
        fontWeight="800"
      >
        抵抗 R = 8 Ω（4の比）
      </text>
      <text
        x="275"
        y={improved ? 116 : 86}
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="11"
        fontWeight="800"
      >
        {improved ? 'X が縮小！' : 'X = 6 Ω（3の比）'}
      </text>
      <text
        x={improved ? 122 : 110}
        y={improved ? 105 : 66}
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="12"
        fontWeight="900"
      >
        {improved ? 'Z ≒ 8.1 Ω' : 'Z = 10 Ω（5の比）'}
      </text>
    </>
  );
}

// インピーダンス三角形：力率の表示
function PowerFactorBox({ improved }: { improved: boolean }) {
  return (
    <>
      <rect
        x="242"
        y="20"
        width="104"
        height="52"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="1.5"
      />
      <text
        x="294"
        y="40"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
        fontWeight="600"
      >
        力率 cosθ = R/Z
      </text>
      <text
        x="294"
        y="61"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="15"
        fontWeight="900"
      >
        {improved ? '98% に改善!' : '80% (0.8)'}
      </text>
    </>
  );
}

export function AcImpedanceTriangleAnimation({ cardId }: { cardId?: string }) {
  const [improved, setImproved] = useState(cardId === 'wt-015');

  return (
    <div className="space-y-2.5">
      <ImpedanceHeader
        improved={improved}
        onToggle={() => setImproved((v) => !v)}
      />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="インピーダンス3対4対5三角形と力率改善"
      >
        <ImpedanceTriangle improved={improved} />
        <PowerFactorBox improved={improved} />

        <text
          x="180"
          y="158"
          textAnchor="middle"
          fill={SVG_COLORS.inkSub}
          fontSize="10"
          fontWeight="700"
        >
          6 : 8 : 10 で即答！進相コンデンサを並列に入れるとXが打ち消され力率UP
        </text>
      </svg>
    </div>
  );
}
