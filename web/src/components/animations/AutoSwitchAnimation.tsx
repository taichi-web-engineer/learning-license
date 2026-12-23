import { useState } from 'react';
import { SwitchCaption, ToggleHeader } from './AnimationParts';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_INDIGO,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 自動点滅器の図の、空の背景と太陽／月
function AutoSwitchSky({ isNight }: { isNight: boolean }) {
  return (
    <>
      <rect
        x="8"
        y="8"
        width="344"
        height="149"
        rx="12"
        fill={isNight ? '#1e293b' : '#eff6ff'}
      />
      <circle cx="66" cy="56" r="20" fill={isNight ? '#fde047' : '#f59e0b'} />
      <text
        x="66"
        y="96"
        textAnchor="middle"
        fill={isNight ? '#f8fafc' : SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        {isNight ? '暗くなった' : '昼間（明るい）'}
      </text>
    </>
  );
}

// 明るさセンサー（暗いと ON になり、街灯へ電気を送る）
function AutoSwitchSensor({ isNight }: { isNight: boolean }) {
  return (
    <>
      <rect
        x="136"
        y="42"
        width="88"
        height="62"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={isNight ? SVG_COLORS.amberStroke : SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="180"
        y="68"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="12"
        fontWeight="900"
      >
        ●A(3A)
      </text>
      <text
        x="180"
        y="88"
        textAnchor="middle"
        fill={isNight ? SVG_COLORS.amberText : SVG_COLORS.inkMuted}
        fontSize="10"
        fontWeight="700"
      >
        {isNight ? 'センサーON' : '待機OFF'}
      </text>
    </>
  );
}

// 自動点滅器につながる街灯（夜だけ点いて周りが光る）
function StreetLamp({ isNight }: { isNight: boolean }) {
  return (
    <>
      {isNight && (
        <circle
          cx="298"
          cy="73"
          r="30"
          fill="#fbbf24"
          opacity="0.28"
          data-decorative="true"
          className="animate-pulse-glow"
        />
      )}
      <circle
        cx="298"
        cy="73"
        r="18"
        fill={isNight ? '#fde047' : '#e2e8f0'}
        stroke={isNight ? SVG_COLORS.amberStroke : SVG_COLORS.boxBorder}
        strokeWidth="2.5"
      />
      <text
        x="298"
        y="77"
        textAnchor="middle"
        fill={isNight ? SVG_COLORS.ink : SVG_COLORS.inkSub}
        fontSize="10"
        fontWeight="800"
      >
        {isNight ? '点灯' : '消灯'}
      </text>
    </>
  );
}

export function AutoSwitchAnimation() {
  const [isNight, setIsNight] = useState(true);

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="明るさセンサーで自動ON/OFF"
        onClick={() => setIsNight((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          isNight ? ANIM_BTN_INDIGO : ANIM_BTN_AMBER
        }`}
      >
        {isNight ? '夜間（暗い → 自動ON）' : '昼間（明るい → 自動OFF）'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="自動点滅器の昼夜動作アニメーション"
      >
        <AutoSwitchSky isNight={isNight} />
        <AutoSwitchSensor isNight={isNight} />
        <line
          x1="224"
          y1="73"
          x2="270"
          y2="73"
          stroke={isNight ? '#fbbf24' : SVG_COLORS.wireIdle}
          strokeWidth="3.5"
          className={isNight ? 'animate-current-flow-fast' : ''}
        />
        <StreetLamp isNight={isNight} />
        <SwitchCaption y="144" fill={isNight ? '#f8fafc' : SVG_COLORS.ink}>
          街灯や門灯を暗くなったら自動点灯・朝に自動消灯（EEスイッチ）
        </SwitchCaption>
      </svg>
    </div>
  );
}
