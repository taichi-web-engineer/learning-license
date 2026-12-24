import { useState } from 'react';
import { DiagramNote } from './AnimationParts';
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
        三相誘導電動機：3本のうち任意の2本を入替で逆転
      </span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          swapped ? ANIM_BTN_VIOLET : ANIM_BTN_SKY
        }`}
      >
        {swapped ? 'R-T-S（逆回転 ↺）' : 'R-S-T（基準の回転 ↻）'}
      </button>
    </div>
  );
}

// モーター逆転：S相・T相の電線（入れ替え中は途中で交差する。白相は濃グレー枠で視認性を保つ）
function MotorStLines({ swapped }: { swapped: boolean }) {
  const sPath = swapped
    ? 'M 36 80 L 105 80 L 155 116 L 222 116'
    : 'M 36 80 L 222 80';
  const tPath = swapped
    ? 'M 36 116 L 105 116 L 155 80 L 222 80'
    : 'M 36 116 L 222 116';

  return (
    <>
      <path d={sPath} fill="none" stroke="#475569" strokeWidth="5.5" />
      <path d={sPath} fill="none" stroke="#ffffff" strokeWidth="3" />
      <path
        d={tPath}
        fill="none"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="3.5"
      />
    </>
  );
}

const MOTOR_TERMINALS = [
  { label: 'U', y: 44, labelY: 34, motorX: 254, motorY: 56 },
  { label: 'V', y: 80, labelY: 69, motorX: 246, motorY: 80 },
  { label: 'W', y: 116, labelY: 131, motorX: 254, motorY: 104 },
] as const;

// モーター側の U・V・W 端子とモーター本体への引き込み線
function MotorUvwTerminals() {
  return (
    <>
      {MOTOR_TERMINALS.map((term) => (
        <g key={term.label}>
          <line
            x1="222"
            y1={term.y}
            x2={term.motorX}
            y2={term.motorY}
            stroke={SVG_COLORS.boxBorder}
            strokeWidth="2.5"
          />
          <circle cx="222" cy={term.y} r="3.5" fill={SVG_COLORS.ink} />
          <text
            x="222"
            y={term.labelY}
            textAnchor="middle"
            fill={SVG_COLORS.inkMuted}
            fontSize="9.5"
            fontWeight="800"
          >
            {term.label}
          </text>
        </g>
      ))}
    </>
  );
}

// モーター逆転：R・S・T 相の電線とモーター側 U・V・W 端子への接続
function MotorPhaseLines({ swapped }: { swapped: boolean }) {
  return (
    <>
      <line
        x1="36"
        y1="44"
        x2="222"
        y2="44"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="3.5"
      />
      <MotorStLines swapped={swapped} />
      <MotorUvwTerminals />
      <text
        x="22"
        y="48"
        fill={SVG_COLORS.roseText}
        fontSize="11"
        fontWeight="900"
      >
        R
      </text>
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
        cx="284"
        cy="80"
        r="38"
        fill={SVG_COLORS.boxFill}
        stroke={swapped ? SVG_COLORS.violetStroke : SVG_COLORS.skyStroke}
        strokeWidth="3"
      />
      <text
        x="284"
        y="76"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="14"
        fontWeight="900"
      >
        3φ M
      </text>
      <text
        x="284"
        y="96"
        textAnchor="middle"
        fill={swapped ? SVG_COLORS.violetText : SVG_COLORS.skyText}
        fontSize="11"
        fontWeight="900"
      >
        {swapped ? '↺ 逆回転' : '↻ 基準回転'}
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
        viewBox="0 0 360 172"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="三相誘導電動機の電源3線のうち2本を入れ替えて回転方向を逆転する模式図"
      >
        <MotorPhaseLines swapped={swapped} />
        <MotorBody swapped={swapped} />

        <text
          x="180"
          y="150"
          textAnchor="middle"
          fill={SVG_COLORS.inkSub}
          fontSize="9.5"
          fontWeight="700"
        >
          任意の2本を入替で逆転（3本順送り R-S-T→S-T-R は同じ回転）
        </text>
        <DiagramNote y="164">
          ※回転矢印・配線色は模式図の一例（S相の白は中性線ではない）
        </DiagramNote>
      </svg>
    </div>
  );
}
