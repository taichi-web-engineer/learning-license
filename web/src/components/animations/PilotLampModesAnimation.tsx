import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

/** パイロットランプの比較パネルで、スイッチに連動して点く照明 */
function PilotLoadLamp({ x, swOn }: { x: string; swOn: boolean }) {
  return (
    <>
      <circle
        cx={x}
        cy="84"
        r="16"
        fill={swOn ? '#fde047' : '#e2e8f0'}
        stroke={SVG_COLORS.amberStroke}
        strokeWidth="2"
      />
      <text
        x={x}
        y="88"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="9.5"
        fontWeight="800"
      >
        照明
      </text>
    </>
  );
}

/** パイロットランプ（「PL」背景円は不透明のまま保ち、点灯時は外周リングを点滅させる） */
function PilotIndicatorLamp({
  cx,
  lit,
  fill,
  stroke,
}: {
  cx: string;
  lit: boolean;
  fill: string;
  stroke: string;
}) {
  return (
    <>
      {lit && (
        <circle
          cx={cx}
          cy="84"
          r="20"
          fill={fill}
          className="animate-pulse-glow"
        />
      )}
      <circle
        cx={cx}
        cy="84"
        r="16"
        fill={lit ? fill : '#e2e8f0'}
        stroke={lit ? stroke : SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x={cx}
        y="88"
        textAnchor="middle"
        fill={lit ? '#ffffff' : SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="800"
      >
        PL
      </text>
    </>
  );
}

function SimultaneousPanel({ swOn }: { swOn: boolean }) {
  return (
    <>
      {/* Left: Simultaneous */}
      <rect
        x="16"
        y="20"
        width="156"
        height="114"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={swOn ? SVG_COLORS.amberStroke : SVG_COLORS.boxBorder}
        strokeWidth="1.5"
      />
      <text
        x="94"
        y="40"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="11"
        fontWeight="800"
      >
        同時点滅（スイッチ先）
      </text>
      <PilotIndicatorLamp cx="62" lit={swOn} fill="#b91c1c" stroke="#991b1b" />
      <PilotLoadLamp x="126" swOn={swOn} />
      <text
        x="94"
        y="122"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
      >
        照明と並列（一緒にON/OFF）
      </text>
    </>
  );
}

function AlwaysOnPanel({ swOn }: { swOn: boolean }) {
  return (
    <>
      {/* Right: Always ON */}
      <rect
        x="188"
        y="20"
        width="156"
        height="114"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="1.5"
      />
      <text
        x="266"
        y="40"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="800"
      >
        常時点灯（電源直結）
      </text>
      <PilotIndicatorLamp cx="234" lit fill="#065f46" stroke="#064e3b" />
      <PilotLoadLamp x="298" swOn={swOn} />
      <text
        x="266"
        y="122"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
      >
        電源黒・白に直結（常に点灯）
      </text>
    </>
  );
}

export function PilotLampModesAnimation() {
  const [swOn, setSwOn] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>スイッチ連動の違いを一発比較</span>
        <button
          type="button"
          onClick={() => setSwOn((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
            swOn ? ANIM_BTN_AMBER : ANIM_BTN_IDLE
          }`}
        >
          スイッチ: {swOn ? 'ON' : 'OFF'}
        </button>
      </div>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="パイロットランプ同時点滅と常時点灯の比較"
      >
        <SimultaneousPanel swOn={swOn} />

        <AlwaysOnPanel swOn={swOn} />

        <text
          x="180"
          y="153"
          textAnchor="middle"
          fill={SVG_COLORS.inkMuted}
          fontSize="10"
          fontWeight="700"
        >
          同時点滅＝負荷と同じ場所、常時点灯＝コンセントと同じ電源直結！
        </text>
      </svg>
    </div>
  );
}
