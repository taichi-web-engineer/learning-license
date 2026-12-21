import { useState } from 'react';
import { LoadLamp } from './AnimationParts';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_SKY,
  ANIM_BTN_VIOLET,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 4路スイッチの図の、1組の渡り線（つながった側を点灯中だけ光らせる）
function FourWayTravelers({
  x1,
  x2,
  up,
  isLit,
}: {
  x1: number;
  x2: number;
  up: boolean;
  isLit: boolean;
}) {
  return (
    <>
      <line
        x1={x1}
        y1="84"
        x2={x2}
        y2="84"
        stroke={isLit && up ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="2.5"
      />
      <line
        x1={x1}
        y1="126"
        x2={x2}
        y2="126"
        stroke={isLit && !up ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="2.5"
      />
    </>
  );
}

// 4路スイッチの図の配線（左右の渡り線のうち、つながった側と点灯中の電流を光らせる）
function FourWayWires({
  sw1Up,
  afterMidUp,
  isLit,
}: {
  sw1Up: boolean;
  afterMidUp: boolean;
  isLit: boolean;
}) {
  return (
    <>
      <path
        d="M 28 105 L 28 32 L 332 32 L 332 105 L 308 105"
        fill="none"
        stroke={isLit ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="2.5"
      />
      <line
        x1="28"
        y1="105"
        x2="52"
        y2="105"
        stroke={isLit ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="2.5"
      />
      <FourWayTravelers x1={92} x2={148} up={sw1Up} isLit={isLit} />
      <FourWayTravelers x1={212} x2={268} up={afterMidUp} isLit={isLit} />

      {isLit && (
        <path
          d={`M 28 105 L 52 105 L 92 ${sw1Up ? 84 : 126} L 148 ${sw1Up ? 84 : 126} L 212 ${afterMidUp ? 84 : 126} L 268 ${afterMidUp ? 84 : 126} L 308 105 L 332 105 L 332 32 L 28 32 L 28 105`}
          fill="none"
          stroke={SVG_COLORS.amberFlow}
          strokeWidth="2.5"
          className="animate-current-flow-fast"
        />
      )}
    </>
  );
}

function FourWayHeader({
  sw4Cross,
  onToggle1,
  onToggle4,
  onToggle3,
}: {
  sw4Cross: boolean;
  onToggle1: () => void;
  onToggle4: () => void;
  onToggle3: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <span className={ANIM_LABEL_CLASS}>3路 − 4路 − 3路で3箇所点滅！</span>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={onToggle1}
          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${ANIM_BTN_SKY}`}
        >
          1階(3路)
        </button>
        <button
          type="button"
          onClick={onToggle4}
          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${ANIM_BTN_AMBER}`}
        >
          2階(4路:{sw4Cross ? '交差' : '平行'})
        </button>
        <button
          type="button"
          onClick={onToggle3}
          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${ANIM_BTN_VIOLET}`}
        >
          3階(3路)
        </button>
      </div>
    </div>
  );
}

// 4路スイッチの図の、両端の3路スイッチ1台分
function FourWayEndSwitch({
  rectX,
  commonX,
  termX,
  labelX,
  color,
  labelFill,
  label,
  up,
}: {
  rectX: number;
  commonX: number;
  termX: number;
  labelX: number;
  color: string;
  labelFill: string;
  label: string;
  up: boolean;
}) {
  return (
    <>
      <rect
        x={rectX}
        y="70"
        width="60"
        height="70"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={color}
        strokeWidth="2"
      />
      <line
        x1={commonX}
        y1="105"
        x2={termX}
        y2={up ? 84 : 126}
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <text
        x={labelX}
        y="154"
        textAnchor="middle"
        fill={labelFill}
        fontSize="9.5"
        fontWeight="700"
      >
        {label}
      </text>
    </>
  );
}

// 4路スイッチ本体の内部接点の1本
function FourWayContact({ y1, y2 }: { y1: string; y2: string }) {
  return (
    <line
      x1="148"
      y1={y1}
      x2="212"
      y2={y2}
      stroke={SVG_COLORS.amberStroke}
      strokeWidth="3"
      strokeLinecap="round"
    />
  );
}

// 真ん中の4路スイッチ（平行と交差を切り替える）
function FourWayCenterSwitch({ cross }: { cross: boolean }) {
  return (
    <>
      <rect
        x="140"
        y="68"
        width="80"
        height="74"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.amberStroke}
        strokeWidth="2"
      />
      {cross ? (
        <>
          <FourWayContact y1="84" y2="126" />
          <FourWayContact y1="126" y2="84" />
        </>
      ) : (
        <>
          <FourWayContact y1="84" y2="84" />
          <FourWayContact y1="126" y2="126" />
        </>
      )}
      <text
        x="180"
        y="155"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="10"
        fontWeight="800"
      >
        真ん中 4路（交差切替）
      </text>
    </>
  );
}

export function FourWaySwitchAnimation() {
  const [sw1Up, setSw1Up] = useState(true);
  const [sw4Cross, setSw4Cross] = useState(false);
  const [sw3Up, setSw3Up] = useState(true);

  const afterMidUp = sw4Cross ? !sw1Up : sw1Up;
  const isLit = afterMidUp === sw3Up;

  return (
    <div className="space-y-2.5">
      <FourWayHeader
        sw4Cross={sw4Cross}
        onToggle1={() => setSw1Up((v) => !v)}
        onToggle4={() => setSw4Cross((v) => !v)}
        onToggle3={() => setSw3Up((v) => !v)}
      />

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="4路スイッチを挟んだ3箇所点滅アニメーション"
      >
        <FourWayWires sw1Up={sw1Up} afterMidUp={afterMidUp} isLit={isLit} />
        <LoadLamp on={isLit} cy={32} radius={14} glowRadius="24" fontSize="9.5">
          {isLit ? 'ON' : 'OFF'}
        </LoadLamp>
        <FourWayEndSwitch
          rectX={42}
          commonX={52}
          termX={92}
          labelX={72}
          color={SVG_COLORS.skyStroke}
          labelFill={SVG_COLORS.skyText}
          label="1階 3路"
          up={sw1Up}
        />
        <FourWayCenterSwitch cross={sw4Cross} />
        <FourWayEndSwitch
          rectX={258}
          commonX={308}
          termX={268}
          labelX={288}
          color={SVG_COLORS.violetStroke}
          labelFill={SVG_COLORS.violetText}
          label="3階 3路"
          up={sw3Up}
        />
      </svg>
    </div>
  );
}
