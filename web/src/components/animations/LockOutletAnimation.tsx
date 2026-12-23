import { useState } from 'react';
import { ToggleHeader } from './AnimationParts';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 左端の回転方向ガイド（上向き：はめる、下向き：はずす）
function LockDirectionGuide({ locked }: { locked: boolean }) {
  const stroke = locked ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke;
  return (
    <>
      <path
        d="M 134 90 A 48 48 0 0 1 134 54 M 130 58 L 134 52 L 138 58 M 130 86 L 134 92 L 138 86"
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="134"
        y="45"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="8.5"
        fontWeight="700"
      >
        はめる
      </text>
      <text
        x="134"
        y="104"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="8.5"
        fontWeight="700"
      >
        はずす
      </text>
    </>
  );
}

// 抜け止め形コンセントの差込口（平行刃を斜めに差し込んで右へ回す湾曲した開口部）
function LockOutletFace({ locked }: { locked: boolean }) {
  return (
    <>
      <rect
        x="114"
        y="24"
        width="132"
        height="96"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={locked ? SVG_COLORS.emeraldStroke : SVG_COLORS.boxBorder}
        strokeWidth="2.5"
      />
      <path
        d="M 169.2 100.0 A 30 30 0 0 1 156.7 53.1 L 167.9 62.2 A 15.5 15.5 0 0 0 174.4 86.5 Z"
        fill={SVG_COLORS.boxSubtle}
        stroke={SVG_COLORS.inkMuted}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M 190.8 44.0 A 30 30 0 0 1 203.3 90.9 L 192.1 81.8 A 15.5 15.5 0 0 0 185.6 57.5 Z"
        fill={SVG_COLORS.boxSubtle}
        stroke={SVG_COLORS.inkMuted}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <LockDirectionGuide locked={locked} />
    </>
  );
}

// 平行刃の電源プラグの刃（差し込み位置から時計回りに回すと垂直の抜け止め状態になる）
function LockPlugBlades({ locked }: { locked: boolean }) {
  return (
    <g
      className="transition-transform duration-[280ms] ease-in-out motion-reduce:transition-none"
      style={{
        transformOrigin: '180px 72px',
        transform: `rotate(${locked ? '0deg' : '-30deg'})`,
      }}
    >
      <rect
        x="156"
        y="59"
        width="6"
        height="26"
        rx="1.5"
        fill={locked ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
      />
      <rect
        x="198"
        y="59"
        width="6"
        height="26"
        rx="1.5"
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
        label="差して右に回すと抜けにくくなる"
        onClick={() => setLocked((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          locked ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE
        }`}
      >
        {locked ? '右に回して抜け止め中（LK）' : '差し込み直後（まだ抜ける）'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="抜け止め形コンセントの動作"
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
            ? '抜け止め状態になり抜けにくくなる（LK＝抜け止め形）'
            : '平行刃プラグを差し込み、時計回りに回して抜け止め状態にする'}
        </text>
      </svg>
    </div>
  );
}
