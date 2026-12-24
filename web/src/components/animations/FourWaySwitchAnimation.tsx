import { useState } from 'react';
import { DiagramNote, LampGlow, LoadLamp } from './AnimationParts';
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

// 4路スイッチの図の外部配線（背景枠の前面に描き、端子までの線が隠れないようにする）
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
        d="M 22 105 L 22 32 L 332 32 L 332 105 L 308 105"
        fill="none"
        stroke={isLit ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="2.5"
      />
      <line
        x1="22"
        y1="105"
        x2="54"
        y2="105"
        stroke={isLit ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="2.5"
      />
      <FourWayTravelers x1={94} x2={148} up={sw1Up} isLit={isLit} />
      <FourWayTravelers x1={212} x2={268} up={afterMidUp} isLit={isLit} />
    </>
  );
}

// 4路スイッチの図の、点灯時の交流往復点線
function FourWayCurrentFlow({
  sw1Up,
  afterMidUp,
}: {
  sw1Up: boolean;
  afterMidUp: boolean;
}) {
  return (
    <path
      d={`M 22 105 L 54 105 L 94 ${sw1Up ? 84 : 126} L 148 ${sw1Up ? 84 : 126} L 212 ${afterMidUp ? 84 : 126} L 268 ${afterMidUp ? 84 : 126} L 308 105 L 332 105 L 332 32 L 22 32 L 22 105`}
      fill="none"
      stroke={SVG_COLORS.amberFlow}
      strokeWidth="2.5"
      className="animate-current-ac"
    />
  );
}

// 4路スイッチの図の、左端の電源記号
function FourWayPowerSource() {
  return (
    <>
      <circle
        cx="22"
        cy="52"
        r="15"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="22"
        y="55"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="7.5"
        fontWeight="700"
      >
        AC100V
      </text>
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

// 4路スイッチの図の、各スイッチ本体の背景枠（配線より背面へ描く）
function FourWaySwitchFrames({ isLit }: { isLit: boolean }) {
  return (
    <>
      <rect
        x="44"
        y="70"
        width="60"
        height="70"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <rect
        x="140"
        y="68"
        width="80"
        height="74"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={isLit ? SVG_COLORS.amberStroke : SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <rect
        x="258"
        y="70"
        width="60"
        height="70"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.violetStroke}
        strokeWidth="2"
      />
    </>
  );
}

// 4路スイッチの図の、両端の3路スイッチ1台分の接点とラベル
function FourWayEndSwitch({
  commonX,
  termX,
  labelX,
  color,
  labelFill,
  label,
  up,
}: {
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

// 4路スイッチ本体の内部接点の1本（通電中のみ通電色で強調し、交差時は下地で非接続を示す）
function FourWayContact({
  y1,
  y2,
  active,
  insulatedBridge = false,
}: {
  y1: string;
  y2: string;
  active: boolean;
  insulatedBridge?: boolean;
}) {
  return (
    <>
      {insulatedBridge && (
        <line
          x1="148"
          y1={y1}
          x2="212"
          y2={y2}
          stroke={SVG_COLORS.boxFill}
          strokeWidth="6.5"
        />
      )}
      <line
        x1="148"
        y1={y1}
        x2="212"
        y2={y2}
        stroke={active ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="3"
        strokeLinecap="round"
      />
    </>
  );
}

// 4路スイッチ内部の2本の接点（交差時は通電側を手前に跨がせて点線と整合させる）
function FourWayCenterContacts({
  cross,
  topLeftActive,
  bottomLeftActive,
}: {
  cross: boolean;
  topLeftActive: boolean;
  bottomLeftActive: boolean;
}) {
  if (!cross) {
    return (
      <>
        <FourWayContact y1="84" y2="84" active={topLeftActive} />
        <FourWayContact y1="126" y2="126" active={bottomLeftActive} />
      </>
    );
  }
  if (topLeftActive) {
    return (
      <>
        <FourWayContact y1="126" y2="84" active={false} />
        <FourWayContact y1="84" y2="126" active insulatedBridge />
      </>
    );
  }
  return (
    <>
      <FourWayContact y1="84" y2="126" active={false} />
      <FourWayContact
        y1="126"
        y2="84"
        active={bottomLeftActive}
        insulatedBridge
      />
    </>
  );
}

// 真ん中の4路スイッチの内部接点とラベル
function FourWayCenterSwitch({
  cross,
  isLit,
  sw1Up,
}: {
  cross: boolean;
  isLit: boolean;
  sw1Up: boolean;
}) {
  return (
    <>
      <FourWayCenterContacts
        cross={cross}
        topLeftActive={isLit && sw1Up}
        bottomLeftActive={isLit && !sw1Up}
      />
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
        viewBox="0 0 360 186"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="4路スイッチを挟んだ3箇所点滅の交流回路アニメーション"
      >
        {isLit && <LampGlow cy={32} r="24" />}
        <FourWaySwitchFrames isLit={isLit} />
        <FourWayWires sw1Up={sw1Up} afterMidUp={afterMidUp} isLit={isLit} />
        <FourWayCenterSwitch cross={sw4Cross} isLit={isLit} sw1Up={sw1Up} />
        {isLit && <FourWayCurrentFlow sw1Up={sw1Up} afterMidUp={afterMidUp} />}
        <FourWayPowerSource />
        <LoadLamp on={isLit} cy={32} radius={14} fontSize="9.5">
          {isLit ? 'ON' : 'OFF'}
        </LoadLamp>
        <FourWayEndSwitch
          commonX={54}
          termX={94}
          labelX={74}
          color={SVG_COLORS.skyStroke}
          labelFill={SVG_COLORS.skyText}
          label="1階 3路"
          up={sw1Up}
        />
        <FourWayEndSwitch
          commonX={308}
          termX={268}
          labelX={288}
          color={SVG_COLORS.violetStroke}
          labelFill={SVG_COLORS.violetText}
          label="3階 3路"
          up={sw3Up}
        />
        <DiagramNote y="174">
          どのスイッチを切り替えても反転（点線は交流電流の往復を模式表示）
        </DiagramNote>
      </svg>
    </div>
  );
}
