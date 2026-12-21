import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_EMERALD,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 漏電遮断器：説明と遮断の切替ボタン
function ElcbHeader({
  tripped,
  onToggle,
}: {
  tripped: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>「0.5秒以内のELCB → 500Ω以下」</span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          tripped ? ANIM_BTN_EMERALD : ANIM_BTN_AMBER
        }`}
      >
        {tripped ? '0.5秒以内に遮断完了！' : '漏電を発生させる'}
      </button>
    </div>
  );
}

// 漏電遮断器：本体と ON/OFF の表示
function ElcbBreaker({ tripped }: { tripped: boolean }) {
  return (
    <>
      <rect
        x="24"
        y="30"
        width="112"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={tripped ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
        strokeWidth="2"
      />
      <text
        x="80"
        y="54"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="11"
        fontWeight="800"
      >
        漏電遮断器
      </text>
      <rect
        x="40"
        y="66"
        width="80"
        height="24"
        rx="6"
        fill={tripped ? SVG_COLORS.emeraldFill : SVG_COLORS.amberFill}
        stroke={tripped ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
        strokeWidth="1.5"
      />
      <text
        x="80"
        y="82"
        textAnchor="middle"
        fill={tripped ? SVG_COLORS.emeraldText : SVG_COLORS.amberText}
        fontSize="11"
        fontWeight="900"
      >
        {tripped ? 'OFF (遮断)' : 'ON (通電)'}
      </text>
      <text
        x="80"
        y="110"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
      >
        動作時間 0.5秒以内
      </text>
    </>
  );
}

// 漏電遮断器：緩和された接地抵抗の基準値
function ElcbRelaxedLimit() {
  return (
    <>
      <rect
        x="216"
        y="30"
        width="120"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="276"
        y="56"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10.5"
        fontWeight="800"
      >
        C種・D種とも緩和
      </text>
      <text
        x="276"
        y="86"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="20"
        fontWeight="900"
      >
        500 Ω以下
      </text>
      <text
        x="276"
        y="108"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
      >
        水気ある電動機は必須!
      </text>
    </>
  );
}

export function ElcbTripAnimation() {
  const [tripped, setTripped] = useState(true);

  return (
    <div className="space-y-2.5">
      <ElcbHeader tripped={tripped} onToggle={() => setTripped((v) => !v)} />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="漏電遮断器の0.5秒遮断と500Ω緩和"
      >
        <ElcbBreaker tripped={tripped} />

        <line
          x1="136"
          y1="76"
          x2="216"
          y2="76"
          stroke={tripped ? SVG_COLORS.wireIdle : SVG_COLORS.amberStroke}
          strokeWidth="3.5"
          className={!tripped ? 'animate-current-flow-fast' : ''}
        />

        <ElcbRelaxedLimit />

        <text
          x="180"
          y="148"
          textAnchor="middle"
          fill={SVG_COLORS.emeraldText}
          fontSize="10"
          fontWeight="800"
        >
          「0.5秒で500Ω」！即遮断できるから接地抵抗の基準が緩くなる
        </text>
      </svg>
    </div>
  );
}
