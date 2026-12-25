import { RotateCw } from 'lucide-react';
import { useState } from 'react';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_BTN_ROSE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

function NonojiDirectionButtons({
  clockwise,
  onSelect,
}: {
  clockwise: boolean;
  onSelect: (clockwise: boolean) => void;
}) {
  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        aria-pressed={clockwise}
        onClick={() => onSelect(true)}
        className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
          clockwise ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE
        }`}
      >
        時計回り（OK）
      </button>
      <button
        type="button"
        aria-pressed={!clockwise}
        onClick={() => onSelect(false)}
        className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
          !clockwise ? ANIM_BTN_ROSE : ANIM_BTN_IDLE
        }`}
      >
        反時計回り（NG）
      </button>
    </div>
  );
}

function NonojiWireLoop({ clockwise }: { clockwise: boolean }) {
  return (
    <>
      <rect
        x="95"
        y="24"
        width="170"
        height="114"
        rx="16"
        fill={SVG_COLORS.boxFill}
        stroke={clockwise ? SVG_COLORS.emeraldStroke : SVG_COLORS.roseStroke}
        strokeWidth="2"
      />
      {clockwise ? (
        <path
          d="M 122 152 L 154 114 C 138 92, 146 52, 180 52 C 214 52, 222 96, 196 112"
          fill="none"
          stroke="#d97706"
          strokeWidth="8"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M 238 152 L 206 114 C 226 90, 214 48, 180 48 C 142 48, 132 96, 162 118"
          fill="none"
          stroke={SVG_COLORS.roseStroke}
          strokeWidth="8"
          strokeLinecap="round"
        />
      )}
    </>
  );
}

function ScrewHead() {
  return (
    <>
      <circle
        cx="180"
        cy="82"
        r="22"
        fill="#e2e8f0"
        stroke="#475569"
        strokeWidth="2"
      />
      <line
        x1="168"
        y1="82"
        x2="192"
        y2="82"
        stroke="#334155"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <line
        x1="180"
        y1="70"
        x2="180"
        y2="94"
        stroke="#334155"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </>
  );
}

function ScrewRotationArrow() {
  return (
    <>
      <path
        d="M 150 42 A 44 44 0 0 1 215 46"
        fill="none"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="3"
        className="animate-current-flow"
      />
      <polygon points="219,50 207,49 216,40" fill={SVG_COLORS.skyStroke} />
      <text
        x="180"
        y="19"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        ドライバー右回転 →
      </text>
    </>
  );
}

export function NonojiBendAnimation() {
  const [clockwise, setClockwise] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className={`inline-flex items-center gap-1 ${ANIM_LABEL_CLASS}`}>
          <RotateCw className="size-3.5 shrink-0 text-amber-700" />
          ねじは右（時計回り）に締まる
        </span>
        <NonojiDirectionButtons clockwise={clockwise} onSelect={setClockwise} />
      </div>

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="のの字曲げの時計回りと反時計回りの比較"
      >
        <NonojiWireLoop clockwise={clockwise} />
        <ScrewHead />
        <ScrewRotationArrow />
        <text
          x="180"
          y="162"
          textAnchor="middle"
          fill={clockwise ? SVG_COLORS.emeraldText : SVG_COLORS.roseText}
          fontSize="11"
          fontWeight="800"
        >
          {clockwise
            ? 'OK：ねじと一緒に巻き込まれてギュッと締まる！'
            : 'NG（欠陥）：ねじの回転で輪が外に押し広げられる！'}
        </text>
      </svg>
    </div>
  );
}
