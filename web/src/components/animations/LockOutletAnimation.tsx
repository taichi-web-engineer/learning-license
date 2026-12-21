import { useState } from 'react';
import { ToggleHeader } from './AnimationParts';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 抜け止めコンセントの差込口（L字に曲がった刃受け）
function LockOutletFace({ locked }: { locked: boolean }) {
  return (
    <>
      <circle
        cx="180"
        cy="76"
        r="46"
        fill={SVG_COLORS.boxFill}
        stroke={locked ? SVG_COLORS.emeraldStroke : SVG_COLORS.boxBorder}
        strokeWidth="2.5"
      />
      <path
        d="M 156 56 A 26 26 0 0 1 178 48"
        fill="none"
        stroke="#475569"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M 204 96 A 26 26 0 0 1 182 104"
        fill="none"
        stroke="#475569"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </>
  );
}

// 差し込んだプラグの刃（ロックすると右へ回る）
function LockPlugBlades({ locked }: { locked: boolean }) {
  return (
    <g
      style={{
        transformOrigin: '180px 76px',
        transform: `rotate(${locked ? '28deg' : '0deg'})`,
        transition: 'transform 280ms ease',
      }}
    >
      <rect
        x="153"
        y="54"
        width="8"
        height="22"
        rx="2"
        fill={locked ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
      />
      <rect
        x="199"
        y="76"
        width="8"
        height="22"
        rx="2"
        fill={locked ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
      />
    </g>
  );
}

export function LockOutletAnimation() {
  const [locked, setLocked] = useState(true);

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="差して右にひねると抜けない！"
        onClick={() => setLocked((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          locked ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE
        }`}
      >
        {locked ? '右にひねってロック中（LK）' : '差し込み直後（まだ抜ける）'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="抜け止めコンセントのロック動作"
      >
        <LockOutletFace locked={locked} />
        <LockPlugBlades locked={locked} />
        <text
          x="180"
          y="146"
          textAnchor="middle"
          fill={locked ? SVG_COLORS.emeraldText : SVG_COLORS.amberText}
          fontSize="10.5"
          fontWeight="800"
        >
          {locked
            ? 'ロック完了！引っ張っても抜けない（LK＝Lock）'
            : '差し込んだ後、時計回りに少し回してロックする'}
        </text>
      </svg>
    </div>
  );
}
