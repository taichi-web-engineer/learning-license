import { useState } from 'react';
import {
  ANIM_BTN_SKY,
  ANIM_BTN_VIOLET,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// モーター逆転：説明と接続の切替ボタン
function MotorReverseHeader({
  swapped,
  onToggle,
}: {
  swapped: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>
        3本のうち「2本」を入れ替えると逆転！
      </span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          swapped ? ANIM_BTN_VIOLET : ANIM_BTN_SKY
        }`}
      >
        {swapped ? 'SとTを入れ替え中（逆転 ↺）' : '通常接続 R-S-T（正転 ↻）'}
      </button>
    </div>
  );
}

// モーター逆転：S相・T相の電線（入れ替え中は途中で交差する。白相は濃グレー枠で視認性を保つ）
function MotorStLines({ swapped }: { swapped: boolean }) {
  const sPath = swapped
    ? 'M 36 80 L 105 80 L 155 116 L 215 116'
    : 'M 36 80 L 215 80';
  const tPath = swapped
    ? 'M 36 116 L 105 116 L 155 80 L 215 80'
    : 'M 36 116 L 215 116';

  return (
    <>
      <path d={sPath} fill="none" stroke="#475569" strokeWidth="5.5" />
      <path
        d={sPath}
        fill="none"
        stroke="#ffffff"
        strokeWidth="3"
        className="animate-current-flow-fast"
      />
      <path
        d={tPath}
        fill="none"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="3.5"
        className="animate-current-flow-fast"
      />
    </>
  );
}

// モーター逆転：R・S・T 相の電線と相の名前
function MotorPhaseLines({ swapped }: { swapped: boolean }) {
  return (
    <>
      <line
        x1="36"
        y1="44"
        x2="215"
        y2="44"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="3.5"
        className="animate-current-flow-fast"
      />
      <text
        x="22"
        y="48"
        fill={SVG_COLORS.roseText}
        fontSize="11"
        fontWeight="900"
      >
        R
      </text>
      <MotorStLines swapped={swapped} />
      <text x="22" y="84" fill={SVG_COLORS.ink} fontSize="11" fontWeight="900">
        S
      </text>
      <text
        x="22"
        y="120"
        fill={SVG_COLORS.skyText}
        fontSize="11"
        fontWeight="900"
      >
        T
      </text>
    </>
  );
}

// モーター逆転：三相モーター本体と回転方向
function MotorBody({ swapped }: { swapped: boolean }) {
  return (
    <>
      <circle
        cx="272"
        cy="80"
        r="42"
        fill={SVG_COLORS.boxFill}
        stroke={swapped ? SVG_COLORS.violetStroke : SVG_COLORS.skyStroke}
        strokeWidth="3"
      />
      <text
        x="272"
        y="76"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="14"
        fontWeight="900"
      >
        3φ M
      </text>
      <text
        x="272"
        y="96"
        textAnchor="middle"
        fill={swapped ? SVG_COLORS.violetText : SVG_COLORS.skyText}
        fontSize="12"
        fontWeight="900"
      >
        {swapped ? '↺ 逆転' : '↻ 正転'}
      </text>
    </>
  );
}

export function MotorReverseAnimation() {
  const [swapped, setSwapped] = useState(false);

  return (
    <div className="space-y-2.5">
      <MotorReverseHeader
        swapped={swapped}
        onToggle={() => setSwapped((v) => !v)}
      />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="三相モーターの2本入替による逆転アニメーション"
      >
        <MotorPhaseLines swapped={swapped} />
        <MotorBody swapped={swapped} />

        <text
          x="180"
          y="150"
          textAnchor="middle"
          fill={SVG_COLORS.inkSub}
          fontSize="10"
          fontWeight="700"
        >
          任意の2本を入れ替えるだけ！（3本全部ずらすと元の回転方向のまま）
        </text>
      </svg>
    </div>
  );
}
