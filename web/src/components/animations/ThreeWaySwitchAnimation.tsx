import { useState } from 'react';
import { DiagramNote, LampGlow, LoadLamp } from './AnimationParts';
import {
  ANIM_BTN_SKY,
  ANIM_BTN_VIOLET,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 3路スイッチの図の配線（2本の渡り線のうち、つながった側と点灯中の電流を光らせる）
function ThreeWayWires({
  sw1Up,
  sw2Up,
  isLit,
}: {
  sw1Up: boolean;
  sw2Up: boolean;
  isLit: boolean;
}) {
  return (
    <>
      <path
        d="M 42 105 L 42 35 L 318 35 L 318 105 L 286 105"
        fill="none"
        stroke={isLit ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="3"
      />
      <line
        x1="42"
        y1="105"
        x2="82"
        y2="105"
        stroke={isLit ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="3"
      />
      <line
        x1="128"
        y1="82"
        x2="232"
        y2="82"
        stroke={isLit && sw1Up ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="3"
      />
      <line
        x1="128"
        y1="128"
        x2="232"
        y2="128"
        stroke={isLit && !sw1Up ? SVG_COLORS.amberStroke : SVG_COLORS.wireIdle}
        strokeWidth="3"
      />
      {isLit && (
        <path
          d={`M 42 105 L 82 105 L 128 ${sw1Up ? 82 : 128} L 232 ${sw2Up ? 82 : 128} L 286 105 L 318 105 L 318 35 L 42 35 L 42 105`}
          fill="none"
          stroke={SVG_COLORS.amberFlow}
          strokeWidth="3"
          className="animate-current-ac"
        />
      )}
    </>
  );
}

// 3路スイッチの図の、左右のスイッチ箱の位置と色
type ThreeWayBox = {
  rectX: number;
  color: string;
  labelX: number;
  labelFill: string;
  label: string;
  commonX: number;
  zeroX: number;
  termX: number;
  termLabelX: number;
  termLabelAnchor: 'start' | 'end';
};

const THREE_WAY_FIRST_FLOOR: ThreeWayBox = {
  rectX: 68,
  color: SVG_COLORS.skyStroke,
  labelX: 104,
  labelFill: SVG_COLORS.skyText,
  label: '1階（3路）',
  commonX: 82,
  zeroX: 76,
  termX: 128,
  termLabelX: 122,
  termLabelAnchor: 'end',
};

const THREE_WAY_SECOND_FLOOR: ThreeWayBox = {
  rectX: 220,
  color: SVG_COLORS.violetStroke,
  labelX: 256,
  labelFill: SVG_COLORS.violetText,
  label: '2階（3路）',
  commonX: 286,
  zeroX: 281,
  termX: 232,
  termLabelX: 238,
  termLabelAnchor: 'start',
};

// 3路スイッチ1台分の背景枠（配線より背面へ描き、端子までの線が隠れないようにする）
function ThreeWaySwitchFrame({ box }: { box: ThreeWayBox }) {
  return (
    <rect
      x={box.rectX}
      y="68"
      width="72"
      height="74"
      rx="10"
      fill={SVG_COLORS.boxFill}
      stroke={box.color}
      strokeWidth="2"
    />
  );
}

// 3路スイッチ1台分の内部（接点・端子・ラベル）
function ThreeWaySwitchBox({ box, up }: { box: ThreeWayBox; up: boolean }) {
  return (
    <>
      <text
        x={box.labelX}
        y="155"
        textAnchor="middle"
        fill={box.labelFill}
        fontSize="10"
        fontWeight="700"
      >
        {box.label}
      </text>
      <line
        x1={box.commonX}
        y1="105"
        x2={box.termX}
        y2={up ? 82 : 128}
        stroke={box.color}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <ThreeWayTerminals box={box} />
    </>
  );
}

function ThreeWayTerminals({ box }: { box: ThreeWayBox }) {
  return (
    <>
      <circle cx={box.commonX} cy="105" r="4" fill={SVG_COLORS.ink} />
      <text
        x={box.zeroX}
        y="96"
        fill={SVG_COLORS.inkMuted}
        fontSize="9"
        fontWeight="700"
      >
        0
      </text>
      <circle cx={box.termX} cy="82" r="4" fill={box.color} />
      <text
        x={box.termLabelX}
        y="79"
        textAnchor={box.termLabelAnchor}
        fill={SVG_COLORS.inkMuted}
        fontSize="9"
        fontWeight="700"
      >
        1
      </text>
      <circle cx={box.termX} cy="128" r="4" fill={box.color} />
      <text
        x={box.termLabelX}
        y="137"
        textAnchor={box.termLabelAnchor}
        fill={SVG_COLORS.inkMuted}
        fontSize="9"
        fontWeight="700"
      >
        3
      </text>
    </>
  );
}

function ThreeWayHeader({
  sw1Up,
  sw2Up,
  onToggle1,
  onToggle2,
}: {
  sw1Up: boolean;
  sw2Up: boolean;
  onToggle1: () => void;
  onToggle2: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>1階・2階どちらを押しても反転！</span>
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={onToggle1}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition active:scale-95 ${ANIM_BTN_SKY}`}
        >
          1階切替 ({sw1Up ? '1番' : '3番'})
        </button>
        <button
          type="button"
          onClick={onToggle2}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition active:scale-95 ${ANIM_BTN_VIOLET}`}
        >
          2階切替 ({sw2Up ? '1番' : '3番'})
        </button>
      </div>
    </div>
  );
}

// 3路スイッチの図の、左端の電源記号
function ThreeWayPowerSource() {
  return (
    <>
      <circle
        cx="42"
        cy="70"
        r="16"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="42"
        y="73"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="8"
        fontWeight="700"
      >
        AC100V
      </text>
    </>
  );
}

export function ThreeWaySwitchAnimation() {
  const [sw1Up, setSw1Up] = useState(true);
  const [sw2Up, setSw2Up] = useState(true);
  const isLit = sw1Up === sw2Up;

  return (
    <div className="space-y-2.5">
      <ThreeWayHeader
        sw1Up={sw1Up}
        sw2Up={sw2Up}
        onToggle1={() => setSw1Up((v) => !v)}
        onToggle2={() => setSw2Up((v) => !v)}
      />

      <svg
        viewBox="0 0 360 186"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="3路スイッチの交流電流経路アニメーション"
      >
        {isLit && <LampGlow cy={35} r="26" />}
        <ThreeWaySwitchFrame box={THREE_WAY_FIRST_FLOOR} />
        <ThreeWaySwitchFrame box={THREE_WAY_SECOND_FLOOR} />
        <ThreeWayWires sw1Up={sw1Up} sw2Up={sw2Up} isLit={isLit} />
        <ThreeWayPowerSource />
        <LoadLamp on={isLit} cy={35} radius={15} fontSize="10">
          {isLit ? 'ON' : 'OFF'}
        </LoadLamp>
        <ThreeWaySwitchBox box={THREE_WAY_FIRST_FLOOR} up={sw1Up} />
        <ThreeWaySwitchBox box={THREE_WAY_SECOND_FLOOR} up={sw2Up} />
        <text
          x="180"
          y="109"
          textAnchor="middle"
          fill={isLit ? SVG_COLORS.amberText : SVG_COLORS.inkMuted}
          fontSize="9"
          fontWeight="800"
        >
          {isLit ? '経路がつながった' : '途中で切れている'}
        </text>
        <DiagramNote y="174">
          この配線例では同じ番号で点灯（点線は交流電流の往復を模式表示）
        </DiagramNote>
      </svg>
    </div>
  );
}
