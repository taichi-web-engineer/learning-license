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
  ANIM_BTN_IDLE,
  ANIM_BTN_ROSE,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

export function KakuninSwitchAnimation() {
  const [loadOn, setLoadOn] = useState(true);

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="確認表示灯内蔵スイッチ（●L）：消し忘れ防止"
        onClick={() => setLoadOn((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${
          loadOn ? ANIM_BTN_ROSE : ANIM_BTN_IDLE
        }`}
      >
        {loadOn ? '換気扇・外灯 ON' : '換気扇・外灯 OFF'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 186"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="確認表示灯内蔵スイッチの交流回路動作アニメーション"
      >
        {loadOn && <LampGlow r="28" />}
        <SwitchLoopWires
          on={loadOn}
          stroke={SVG_COLORS.roseStroke}
          flowStroke="#fecdd3"
        />
        <PowerSource100V />
        <LoadLamp on={loadOn} fontSize="9.5">
          {loadOn ? '運転中' : '停止'}
        </LoadLamp>
        <IndicatorSwitchPlate
          closed={loadOn}
          frameStroke={loadOn ? SVG_COLORS.roseStroke : SVG_COLORS.boxBorder}
          indicatorFill={loadOn ? '#b91c1c' : '#cbd5e1'}
          indicatorClassName={loadOn ? 'animate-pulse-glow' : ''}
          closedStroke={SVG_COLORS.roseStroke}
          flowStroke="#fecdd3"
        />
        <SwitchCaption y="166">
          {loadOn
            ? '負荷ON → 内蔵の赤ランプ点灯（●L：別置表示灯○とは別）'
            : '負荷OFF → 赤ランプ消灯（位置表示灯 ●H の真逆）'}
        </SwitchCaption>
        <DiagramNote y="179">
          ※点線は交流電流の往復を模式表示（赤は製品の一例）
        </DiagramNote>
      </svg>
    </div>
  );
}
