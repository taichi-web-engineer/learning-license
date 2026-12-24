import { useEffect, useState } from 'react';
import { DiagramNote } from './AnimationParts';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type ElcbMode = 'normal' | 'tripping' | 'tripped';

// 漏電遮断器：説明と漏電発生／リセットボタン
function ElcbHeader({
  mode,
  onAction,
}: {
  mode: ElcbMode;
  onAction: () => void;
}) {
  const buttonStyle =
    mode === 'tripped'
      ? ANIM_BTN_EMERALD
      : mode === 'tripping'
        ? ANIM_BTN_IDLE
        : ANIM_BTN_AMBER;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>「0.5秒以内のELCB → 500Ω以下」</span>
      <button
        type="button"
        disabled={mode === 'tripping'}
        onClick={onAction}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition disabled:cursor-not-allowed ${buttonStyle}`}
      >
        {mode === 'tripped'
          ? 'リセット（通電状態へ）'
          : mode === 'tripping'
            ? '地絡検知…自動遮断中'
            : '漏電を発生させる'}
      </button>
    </div>
  );
}

// 漏電遮断器：本体と ON/OFF の表示
function ElcbBreaker({ mode }: { mode: ElcbMode }) {
  const tripped = mode === 'tripped';
  const stroke = tripped ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke;
  const fill = tripped ? SVG_COLORS.emeraldFill : SVG_COLORS.amberFill;
  const textFill = tripped ? SVG_COLORS.emeraldText : SVG_COLORS.amberText;

  return (
    <>
      <rect
        x="20"
        y="28"
        width="124"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={stroke}
        strokeWidth="2"
      />
      <text
        x="82"
        y="52"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="11"
        fontWeight="800"
      >
        漏電遮断器
      </text>
      <rect
        x="34"
        y="64"
        width="96"
        height="24"
        rx="6"
        fill={fill}
        stroke={stroke}
        strokeWidth="1.5"
      />
      <text
        x="82"
        y="80"
        textAnchor="middle"
        fill={textFill}
        fontSize="10.5"
        fontWeight="900"
      >
        {tripped
          ? 'OFF (自動遮断)'
          : mode === 'tripping'
            ? '地絡検知中…'
            : 'ON (通電中)'}
      </text>
      <text
        x="82"
        y="108"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
      >
        動作時間 0.5秒以内
      </text>
    </>
  );
}

// 漏電遮断器と緩和基準を結ぶ静的な説明用矢印（回路配線ではなく条件→基準の対応）
function ElcbRelationArrow() {
  return (
    <>
      <line
        x1="152"
        y1="74"
        x2="196"
        y2="74"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2.5"
      />
      <polyline
        points="190,68 198,74 190,80"
        fill="none"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="175"
        y="64"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="9"
        fontWeight="800"
      >
        緩和条件
      </text>
    </>
  );
}

// 漏電遮断器：緩和された接地抵抗の基準値
function ElcbRelaxedLimit() {
  return (
    <>
      <rect
        x="206"
        y="28"
        width="134"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="273"
        y="52"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10.5"
        fontWeight="800"
      >
        C種・D種とも緩和
      </text>
      <text
        x="273"
        y="83"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="20"
        fontWeight="900"
      >
        500 Ω以下
      </text>
      <text
        x="273"
        y="108"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
      >
        原則：C種10Ω／D種100Ω
      </text>
    </>
  );
}

export function ElcbTripAnimation() {
  const [mode, setMode] = useState<ElcbMode>('normal');

  useEffect(() => {
    if (mode !== 'tripping') return;
    const timer = window.setTimeout(() => setMode('tripped'), 300);
    return () => window.clearTimeout(timer);
  }, [mode]);

  const handleAction = () => {
    if (mode === 'normal') {
      setMode('tripping');
    } else if (mode === 'tripped') {
      setMode('normal');
    }
  };

  return (
    <div className="space-y-2.5">
      <ElcbHeader mode={mode} onAction={handleAction} />

      <svg
        viewBox="0 0 360 176"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="低圧電路で地絡時に0.5秒以内に自動遮断する装置を設置すると、接地抵抗は原則C種10Ω以下・D種100Ω以下から、いずれも500Ω以下に緩和される"
      >
        <ElcbBreaker mode={mode} />
        <ElcbRelationArrow />
        <ElcbRelaxedLimit />

        <text
          x="180"
          y="146"
          textAnchor="middle"
          fill={SVG_COLORS.emeraldText}
          fontSize="9.5"
          fontWeight="800"
        >
          低圧電路で地絡時に0.5秒以内で自動遮断 → C種・D種とも500Ω以下
        </text>
        <DiagramNote y="162">
          「0.5秒で500Ω」短時間で自動遮断できるため基準が緩和される
        </DiagramNote>
      </svg>
    </div>
  );
}
