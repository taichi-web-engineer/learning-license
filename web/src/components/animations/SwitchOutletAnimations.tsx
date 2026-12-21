import { type ReactNode, useEffect, useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_BTN_INDIGO,
  ANIM_BTN_ROSE,
  ANIM_BTN_SKY,
  ANIM_BTN_VIOLET,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// ホタルスイッチ・確認表示灯付きスイッチの図で共通の、左端の電源記号
function PowerSource100V() {
  return (
    <>
      <circle
        cx="48"
        cy="90"
        r="16"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="48"
        y="94"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        100V
      </text>
    </>
  );
}

// 同じ図で共通の、下側のスイッチ接点（閉じると右の端子へ倒れて closedStroke で光る）
function SwitchContacts({
  closed,
  closedStroke,
}: {
  closed: boolean;
  closedStroke: string;
}) {
  return (
    <>
      <circle cx="148" cy="135" r="3.5" fill={SVG_COLORS.ink} />
      <circle cx="212" cy="135" r="3.5" fill={SVG_COLORS.ink} />
      <line
        x1="148"
        y1="135"
        x2={closed ? '212' : '206'}
        y2={closed ? '135' : '123'}
        stroke={closed ? closedStroke : SVG_COLORS.boxBorder}
        strokeWidth="3"
        strokeLinecap="round"
      />
    </>
  );
}

// スイッチの図で共通の、上側中央の負荷ランプ（点いているときは周りが光る）
function LoadLamp({
  on,
  cy = 45,
  radius = 18,
  glowRadius,
  fontSize,
  children,
}: {
  on: boolean;
  cy?: number;
  radius?: number;
  glowRadius: string;
  fontSize: string;
  children: ReactNode;
}) {
  return (
    <>
      {on && (
        <circle
          cx="180"
          cy={cy}
          r={glowRadius}
          fill="#f59e0b"
          opacity="0.24"
          data-decorative="true"
          className="animate-pulse-glow"
        />
      )}
      <circle
        cx="180"
        cy={cy}
        r={radius}
        fill={on ? '#fde047' : '#e2e8f0'}
        stroke={on ? SVG_COLORS.amberStroke : SVG_COLORS.boxBorder}
        strokeWidth="2.5"
      />
      <text
        x="180"
        y={cy + 4}
        textAnchor="middle"
        fill={on ? SVG_COLORS.ink : SVG_COLORS.inkSub}
        fontSize={fontSize}
        fontWeight="800"
      >
        {children}
      </text>
    </>
  );
}

// 説明文と切替ボタン1つだけの、アニメーション上部のヘッダ
function ToggleHeader({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>{label}</span>
      <button type="button" onClick={onClick} className={className}>
        {children}
      </button>
    </div>
  );
}

// スイッチの図で共通の、下端中央の説明文
function SwitchCaption({
  y,
  fill = SVG_COLORS.inkSub,
  children,
}: {
  y: string;
  fill?: string;
  children: ReactNode;
}) {
  return (
    <text
      x="180"
      y={y}
      textAnchor="middle"
      fill={fill}
      fontSize="10"
      fontWeight="700"
    >
      {children}
    </text>
  );
}

// ホタルスイッチ・確認表示灯付きスイッチの図で共通の、電源からランプを通ってスイッチへ戻る配線（負荷が動くと電流が流れる）
function SwitchLoopWires({
  on,
  stroke,
  flowStroke,
  idleStroke = SVG_COLORS.wireIdle,
}: {
  on: boolean;
  stroke: string;
  flowStroke: string;
  idleStroke?: string;
}) {
  return (
    <>
      <path
        d="M 48 135 L 48 45 L 155 45"
        fill="none"
        stroke={on ? stroke : idleStroke}
        strokeWidth="3"
      />
      <path
        d="M 205 45 L 305 45 L 305 135 L 225 135"
        fill="none"
        stroke={on ? stroke : idleStroke}
        strokeWidth="3"
      />
      <path
        d="M 135 135 L 48 135"
        fill="none"
        stroke={on ? stroke : idleStroke}
        strokeWidth="3"
      />
      {on && <SwitchLoopCurrent flowStroke={flowStroke} />}
    </>
  );
}

function SwitchLoopCurrent({ flowStroke }: { flowStroke: string }) {
  return (
    <>
      <path
        d="M 48 135 L 48 45 L 155 45"
        fill="none"
        stroke={flowStroke}
        strokeWidth="3"
        className="animate-current-flow-fast"
      />
      <path
        d="M 205 45 L 305 45 L 305 135 L 225 135"
        fill="none"
        stroke={flowStroke}
        strokeWidth="3"
        className="animate-current-flow-fast"
      />
    </>
  );
}

// 同じ図で共通の、表示灯の窓が付いたスイッチ本体
function IndicatorSwitchPlate({
  closed,
  frameStroke,
  indicatorFill,
  indicatorClassName,
  closedStroke,
}: {
  closed: boolean;
  frameStroke: string;
  indicatorFill: string;
  indicatorClassName: string;
  closedStroke: string;
}) {
  return (
    <>
      <rect
        x="130"
        y="96"
        width="100"
        height="58"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={frameStroke}
        strokeWidth="2"
      />
      <rect
        x="162"
        y="106"
        width="36"
        height="9"
        rx="4.5"
        fill={indicatorFill}
        className={indicatorClassName}
      />
      <SwitchContacts closed={closed} closedStroke={closedStroke} />
    </>
  );
}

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
        <SwitchCaption y="164" fill={lampOn ? SVG_COLORS.ink : '#f8fafc'}>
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
        height="159"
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

export function KakuninSwitchAnimation() {
  const [loadOn, setLoadOn] = useState(true);

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="屋外灯・換気扇の消し忘れ防止！"
        onClick={() => setLoadOn((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${
          loadOn ? ANIM_BTN_ROSE : ANIM_BTN_IDLE
        }`}
      >
        {loadOn ? '換気扇・外灯 ON' : '換気扇・外灯 OFF'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="確認表示灯内蔵スイッチの動作アニメーション"
      >
        <SwitchLoopWires
          on={loadOn}
          stroke={SVG_COLORS.roseStroke}
          flowStroke="#fecdd3"
        />
        <PowerSource100V />
        <LoadLamp on={loadOn} glowRadius="28" fontSize="9.5">
          {loadOn ? '運転中' : '停止'}
        </LoadLamp>
        <IndicatorSwitchPlate
          closed={loadOn}
          frameStroke={loadOn ? SVG_COLORS.roseStroke : SVG_COLORS.boxBorder}
          indicatorFill={loadOn ? '#b91c1c' : '#cbd5e1'}
          indicatorClassName={loadOn ? 'animate-pulse-glow' : ''}
          closedStroke={SVG_COLORS.roseStroke}
        />
        <SwitchCaption y="166">
          {loadOn
            ? '負荷ON → 赤ランプ点灯！（「今ついてますよ！」）'
            : '負荷OFF → 赤ランプも消灯（ホタルHの真逆）'}
        </SwitchCaption>
      </svg>
    </div>
  );
}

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
          className="animate-current-flow-fast"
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

// 3路スイッチ1台分（共通端子0から、1番か3番の端子へ倒れる）
function ThreeWaySwitchBox({ box, up }: { box: ThreeWayBox; up: boolean }) {
  return (
    <>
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
      <ThreeWayTerminals box={box} />
      <line
        x1={box.commonX}
        y1="105"
        x2={box.termX}
        y2={up ? 82 : 128}
        stroke={box.color}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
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
        r="14"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="42"
        y="74"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="9"
        fontWeight="700"
      >
        電源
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
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="3路スイッチの電流経路アニメーション"
      >
        <ThreeWayWires sw1Up={sw1Up} sw2Up={sw2Up} isLit={isLit} />
        <ThreeWayPowerSource />
        <LoadLamp on={isLit} cy={35} radius={15} glowRadius="26" fontSize="10">
          {isLit ? 'ON' : 'OFF'}
        </LoadLamp>
        <ThreeWaySwitchBox box={THREE_WAY_FIRST_FLOOR} up={sw1Up} />
        <ThreeWaySwitchBox box={THREE_WAY_SECOND_FLOOR} up={sw2Up} />
        <text
          x="180"
          y="109"
          textAnchor="middle"
          fill={isLit ? SVG_COLORS.amberText : SVG_COLORS.inkMuted}
          fontSize="10"
          fontWeight="800"
        >
          {isLit ? '経路がつながった！' : '途中で切れている'}
        </text>
      </svg>
    </div>
  );
}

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

// 遅延スイッチの表示窓の数字と、その下の説明
function delayTimerReading(running: boolean, secondsLeft: number): string {
  if (running) return `0:0${secondsLeft}`;
  return secondsLeft === 0 ? 'OFF' : 'ON';
}

function delayTimerCaption(running: boolean, secondsLeft: number): string {
  if (running) return 'カウントダウン中…';
  return secondsLeft === 0 ? '自動で完全停止！' : 'OFFを押すとタイマー開始';
}

// OFF を押してから残り秒数を1つずつ減らし、0 になったら止まるタイマー
function useDelayTimer() {
  const [secondsLeft, setSecondsLeft] = useState<number>(3);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    if (secondsLeft <= 0) {
      setRunning(false);
      return;
    }
    const timer = window.setTimeout(() => setSecondsLeft((s) => s - 1), 850);
    return () => window.clearTimeout(timer);
  }, [running, secondsLeft]);

  const start = () => {
    setSecondsLeft(3);
    setRunning(true);
  };

  return { secondsLeft, running, start };
}

// 遅延スイッチ本体（残り時間の表示窓付き）
function DelaySwitchPanel({
  running,
  secondsLeft,
}: {
  running: boolean;
  secondsLeft: number;
}) {
  return (
    <>
      <rect
        x="16"
        y="34"
        width="134"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="83"
        y="64"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="11"
        fontWeight="800"
      >
        遅延スイッチ ●T
      </text>
      <text
        x="83"
        y="92"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="22"
        fontFamily="monospace"
        fontWeight="900"
      >
        {delayTimerReading(running, secondsLeft)}
      </text>
      <text
        x="83"
        y="114"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
      >
        {delayTimerCaption(running, secondsLeft)}
      </text>
    </>
  );
}

// 遅延スイッチの先につながるトイレ換気扇（残り時間があるうちは回る）
function VentilationFan({ secondsLeft }: { secondsLeft: number }) {
  return (
    <>
      <rect
        x="215"
        y="34"
        width="118"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={
          secondsLeft > 0 ? SVG_COLORS.emeraldStroke : SVG_COLORS.boxBorder
        }
        strokeWidth="2"
      />
      <circle
        cx="274"
        cy="74"
        r="24"
        fill={secondsLeft > 0 ? SVG_COLORS.emeraldFill : SVG_COLORS.boxSubtle}
        stroke={
          secondsLeft > 0 ? SVG_COLORS.emeraldStroke : SVG_COLORS.boxBorder
        }
        strokeWidth="2.5"
      />
      <text
        x="274"
        y="78"
        textAnchor="middle"
        fill={secondsLeft > 0 ? SVG_COLORS.emeraldText : SVG_COLORS.inkMuted}
        fontSize="11"
        fontWeight="800"
      >
        {secondsLeft > 0 ? '換気中' : '停止'}
      </text>
      <text
        x="274"
        y="114"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="10"
        fontWeight="700"
      >
        トイレ換気扇
      </text>
    </>
  );
}

export function DelaySwitchAnimation() {
  const { secondsLeft, running, start } = useDelayTimer();
  const fanRunning = running || secondsLeft === 3;
  const powered = fanRunning && secondsLeft > 0;

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="トイレ換気扇の遅延OFFを体験"
        onClick={start}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${ANIM_BTN_SKY}`}
      >
        {running ? `あと ${secondsLeft} 分相当…` : 'スイッチOFFを押す'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="遅延スイッチのカウントダウン動作"
      >
        <DelaySwitchPanel running={running} secondsLeft={secondsLeft} />
        <line
          x1="150"
          y1="80"
          x2="215"
          y2="80"
          stroke={powered ? SVG_COLORS.skyStroke : SVG_COLORS.wireIdle}
          strokeWidth="3.5"
          className={powered ? 'animate-current-flow-fast' : ''}
        />
        <VentilationFan secondsLeft={secondsLeft} />
        <SwitchCaption y="150">
          OFFにした後も一定時間だけ動き続けてから自動で切れる（●T）
        </SwitchCaption>
      </svg>
    </div>
  );
}

// 両切スイッチの図の、200V の片側1本（スイッチの左は常に充電、右は閉じたときだけ通電）
function DoublePoleLine({
  closed,
  y,
  color,
  flowStroke,
  flowClassName,
  labelY,
  labelFill,
  label,
}: {
  closed: boolean;
  y: string;
  color: string;
  flowStroke: string;
  flowClassName: string;
  labelY: string;
  labelFill: string;
  label: string;
}) {
  return (
    <>
      <line x1="25" y1={y} x2="145" y2={y} stroke={color} strokeWidth="4" />
      <line
        x1="205"
        y1={y}
        x2="335"
        y2={y}
        stroke={closed ? color : SVG_COLORS.wireIdle}
        strokeWidth="4"
      />
      {closed && (
        <line
          x1="25"
          y1={y}
          x2="335"
          y2={y}
          stroke={flowStroke}
          strokeWidth="2.5"
          className={flowClassName}
        />
      )}
      <text x="72" y={labelY} fill={labelFill} fontSize="10" fontWeight="700">
        {label}
      </text>
    </>
  );
}

// 2本の接点を点線で連動させた両切スイッチ本体
function DoublePoleSwitchBody({ closed }: { closed: boolean }) {
  return (
    <>
      <rect
        x="135"
        y="34"
        width="80"
        height="92"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={closed ? SVG_COLORS.amberStroke : SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
      <DoublePoleBlade closed={closed} y={54} />
      <DoublePoleBlade closed={closed} y={106} />
      <line
        x1="175"
        y1={closed ? '54' : '46'}
        x2="175"
        y2={closed ? '106' : '98'}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2.5"
        strokeDasharray="3 3"
      />
    </>
  );
}

function DoublePoleBlade({ closed, y }: { closed: boolean; y: number }) {
  return (
    <line
      x1="145"
      y1={y}
      x2={closed ? '205' : '195'}
      y2={closed ? y : y - 14}
      stroke={SVG_COLORS.ink}
      strokeWidth="3.5"
      strokeLinecap="round"
    />
  );
}

export function DoublePoleSwitchAnimation() {
  const [closed, setClosed] = useState(false);

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="200Vは2本とも対地100Vで危険！"
        onClick={() => setClosed((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          closed ? ANIM_BTN_AMBER : ANIM_BTN_EMERALD
        }`}
      >
        {closed ? '通電中（ON）' : '2本同時遮断（安全OFF）'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="両切スイッチが200Vの2本を同時遮断する図解"
      >
        <DoublePoleLine
          closed={closed}
          y="54"
          color={SVG_COLORS.roseStroke}
          flowStroke="#fecdd3"
          flowClassName="animate-current-flow-fast"
          labelY="42"
          labelFill={SVG_COLORS.roseText}
          label="赤線（対地100V）"
        />
        <DoublePoleLine
          closed={closed}
          y="106"
          color={SVG_COLORS.ink}
          flowStroke="#fde68a"
          flowClassName="animate-current-flow-reverse"
          labelY="124"
          labelFill={SVG_COLORS.ink}
          label="黒線（対地100V）"
        />
        <DoublePoleSwitchBody closed={closed} />
        <DoublePoleStatus closed={closed} />
      </svg>
    </div>
  );
}

// 両切スイッチの図の、右側の状態表示と下端の説明
function DoublePoleStatus({ closed }: { closed: boolean }) {
  return (
    <>
      <text
        x="285"
        y="84"
        textAnchor="middle"
        fill={closed ? SVG_COLORS.amberText : SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="800"
      >
        {closed ? '200V機器 運転' : '完全0V（安全！）'}
      </text>
      <SwitchCaption y="152">
        2P（両切）は点線連動で2本の活線を一発で同時遮断！
      </SwitchCaption>
    </>
  );
}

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
        □ A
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
