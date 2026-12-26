import { useState } from 'react';
import { DiagramNote } from './AnimationParts';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 接地抵抗計：説明と測定の切替ボタン
function EarthTesterHeader({
  testing,
  onToggle,
}: {
  testing: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>E − P − C を一直線に約10mずつ！</span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${testing ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE}`}
      >
        {testing ? '交流測定中 (AC)' : '測定開始'}
      </button>
    </div>
  );
}

// 接地抵抗計：地面と測定器本体
function EarthGroundAndMeter() {
  return (
    <>
      <line
        x1="18"
        y1="112"
        x2="342"
        y2="112"
        stroke="#475569"
        strokeWidth="2"
      />
      <rect
        x="18"
        y="112"
        width="324"
        height="24"
        fill="#e2e8f0"
        opacity="0.7"
      />
      <rect
        x="104"
        y="14"
        width="152"
        height="36"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="180"
        y="36"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        アーステスタ（交流で測定）
      </text>
    </>
  );
}

// 接地抵抗計：本体から E・P・C の各極へのリード（測定中は E−C 間に交流電流が往復し、P は電位測定用）
function EarthTesterLeads({ testing }: { testing: boolean }) {
  return (
    <>
      <path
        d="M 136 50 L 58 96"
        fill="none"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="2.5"
        className={testing ? 'animate-current-ac' : ''}
      />
      <path
        d="M 180 50 L 180 96"
        fill="none"
        stroke={SVG_COLORS.yellowOutline}
        strokeWidth="5"
      />
      <path
        d="M 180 50 L 180 96"
        fill="none"
        stroke={SVG_COLORS.yellowStroke}
        strokeWidth="2.5"
      />
      <path
        d="M 224 50 L 302 96"
        fill="none"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="2.5"
        className={testing ? 'animate-current-ac-reverse' : ''}
      />
    </>
  );
}

// 接地抵抗計：地面に打ち込む1本の接地極とその名前
function EarthRod({
  x,
  stroke,
  outlineStroke,
  labelFill,
  label,
}: {
  x: string;
  stroke: string;
  outlineStroke?: string;
  labelFill: string;
  label: string;
}) {
  return (
    <>
      {outlineStroke && (
        <line
          x1={x}
          y1="92"
          x2={x}
          y2="132"
          stroke={outlineStroke}
          strokeWidth="8"
          strokeLinecap="round"
        />
      )}
      <line
        x1={x}
        y1="92"
        x2={x}
        y2="132"
        stroke={stroke}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <rect
        x={Number(x) - 28}
        y="71"
        width="56"
        height="17"
        rx="4"
        fill="#f8fafc"
      />
      <text
        x={x}
        y="84"
        textAnchor="middle"
        fill={labelFill}
        fontSize="11"
        fontWeight="900"
      >
        {label}
      </text>
    </>
  );
}

// 接地抵抗計：極どうしの間隔と図の下の解説
function EarthTesterDistances() {
  return (
    <>
      <text
        x="119"
        y="128"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        ← 約10m →
      </text>
      <text
        x="241"
        y="128"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        ← 約10m →
      </text>

      <text
        x="180"
        y="153"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="700"
      >
        被測定極Eから一直線に約10m間隔で補助極P・Cを打つ（色は一例）
      </text>
      <DiagramNote y="168">
        交流測定電流はE−C間を往復（Pは電位測定用で電流はほとんど流れない）
      </DiagramNote>
    </>
  );
}

export function EarthTesterEpcAnimation() {
  const [testing, setTesting] = useState(true);

  return (
    <div className="space-y-2.5">
      <EarthTesterHeader
        testing={testing}
        onToggle={() => setTesting((v) => !v)}
      />

      <svg
        viewBox="0 0 360 180"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="接地抵抗計の被測定極Eと補助接地極P・Cを一直線に約10m間隔で配置し、E・C間の交流測定電流を示す図解"
      >
        <EarthGroundAndMeter />
        <EarthTesterLeads testing={testing} />
        <EarthRod
          x="58"
          stroke={SVG_COLORS.emeraldStroke}
          labelFill={SVG_COLORS.emeraldText}
          label="E (対象)"
        />
        <EarthRod
          x="180"
          stroke={SVG_COLORS.yellowStroke}
          outlineStroke={SVG_COLORS.yellowOutline}
          labelFill={SVG_COLORS.yellowText}
          label="P (電位)"
        />
        <EarthRod
          x="302"
          stroke={SVG_COLORS.roseStroke}
          labelFill={SVG_COLORS.roseText}
          label="C (電流)"
        />
        <EarthTesterDistances />
      </svg>
    </div>
  );
}
