import { useState } from 'react';
import {
  IndicatorSwitchPlate,
  LoadLamp,
  PowerSource100V,
  SwitchCaption,
  SwitchLoopWires,
  ToggleHeader,
} from './AnimationParts';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_EMERALD,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

export function HotaruSwitchAnimation() {
  const [lampOn, setLampOn] = useState(false);

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="タップして部屋の状態を切替"
        onClick={() => setLampOn((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${
          lampOn ? ANIM_BTN_AMBER : ANIM_BTN_EMERALD
        }`}
      >
        {lampOn ? '照明 ON（部屋が明るい）' : '照明 OFF（部屋が暗い）'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="ホタルスイッチの動作アニメーション"
      >
        <HotaruWires lampOn={lampOn} />
        <PowerSource100V />
        <LoadLamp on={lampOn} glowRadius="30" fontSize="10">
          {lampOn ? '点灯' : '消灯'}
        </LoadLamp>
        <IndicatorSwitchPlate
          closed={lampOn}
          frameStroke={lampOn ? SVG_COLORS.amberStroke : '#34d399'}
          indicatorFill={lampOn ? '#cbd5e1' : '#065f46'}
          indicatorClassName={!lampOn ? 'animate-pulse-glow' : ''}
          closedStroke={SVG_COLORS.amberStroke}
        />
        <SwitchCaption y="166" fill={lampOn ? SVG_COLORS.ink : '#f8fafc'}>
          {lampOn
            ? '照明ON → ホタル消灯（確認表示灯Lと逆！）'
            : '照明OFF → 緑ホタル点灯で暗闇でも場所がわかる'}
        </SwitchCaption>
      </svg>
    </div>
  );
}

// ホタルスイッチの図の背景と配線（消灯中は暗闇の部屋でホタルランプへ微小電流が流れる）
function HotaruWires({ lampOn }: { lampOn: boolean }) {
  return (
    <>
      <rect
        x="8"
        y="8"
        width="344"
        height="163"
        rx="12"
        fill={lampOn ? '#fffbeb' : '#1e293b'}
      />
      <SwitchLoopWires
        on={lampOn}
        stroke={SVG_COLORS.amberStroke}
        flowStroke={SVG_COLORS.amberFlow}
        idleStroke="#94a3b8"
      />
      {!lampOn && (
        <path
          d="M 135 135 L 150 112 L 210 112 L 225 135"
          fill="none"
          stroke="#34d399"
          strokeWidth="2.5"
          className="animate-current-flow"
        />
      )}
    </>
  );
}
