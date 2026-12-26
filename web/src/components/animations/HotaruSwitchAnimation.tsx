import { useState } from 'react';
import {
  DiagramNote,
  IndicatorSwitchPlate,
  LampGlow,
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
        label="位置表示灯内蔵スイッチ（●H）の動作"
        onClick={() => setLampOn((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${
          lampOn ? ANIM_BTN_AMBER : ANIM_BTN_EMERALD
        }`}
      >
        {lampOn ? '照明 ON（部屋が明るい）' : '照明 OFF（部屋が暗い）'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 186"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="位置表示灯内蔵スイッチ（ホタルスイッチ）の交流回路動作アニメーション"
      >
        {lampOn && <LampGlow r="30" />}
        <HotaruWires lampOn={lampOn} />
        <PowerSource100V />
        <LoadLamp on={lampOn} fontSize="10">
          {lampOn ? '点灯' : '消灯'}
        </LoadLamp>
        <IndicatorSwitchPlate
          closed={lampOn}
          frameStroke={lampOn ? SVG_COLORS.amberStroke : '#34d399'}
          indicatorFill={lampOn ? '#cbd5e1' : '#065f46'}
          indicatorClassName={!lampOn ? 'animate-pulse-glow' : ''}
          closedStroke={SVG_COLORS.amberStroke}
          flowStroke={SVG_COLORS.amberFlow}
          bypassFlowStroke="#d1fae5"
        />
        <SwitchCaption y="166" fill={lampOn ? SVG_COLORS.ink : '#f8fafc'}>
          {lampOn
            ? '照明ON → 位置表示灯（●H）消灯（確認表示灯 ●L と逆）'
            : '照明OFF → 照明を通る微小電流で位置表示灯（●H）が点灯'}
        </SwitchCaption>
        <DiagramNote y="179" fill={lampOn ? SVG_COLORS.inkSub : '#e2e8f0'}>
          ※点線は交流電流の往復を模式表示（緑は製品の一例）
        </DiagramNote>
      </svg>
    </div>
  );
}

// ホタルスイッチの図の背景と配線（消灯中は電源・照明・表示灯を通る閉ループに微小な交流電流が流れる）
function HotaruWires({ lampOn }: { lampOn: boolean }) {
  return (
    <>
      <rect
        x="8"
        y="6"
        width="344"
        height="176"
        rx="12"
        fill={lampOn ? '#fffbeb' : '#1e293b'}
      />
      <SwitchLoopWires
        on={lampOn}
        stroke={SVG_COLORS.amberStroke}
        flowStroke={SVG_COLORS.amberFlow}
        idleStroke="#059669"
        microFlowStroke="#ecfdf5"
      />
    </>
  );
}
