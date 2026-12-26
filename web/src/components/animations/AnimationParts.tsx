import type { ReactNode } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  SVG_COLORS,
} from './animationTheme';

/** 図解の枠。上から、見出しと操作ボタン、図、説明文を並べる */
export function DiagramFrame({
  title,
  controls,
  caption,
  children,
}: {
  title: string;
  /** DiagramTabs や、入／切などの切り替えのボタン */
  controls: ReactNode;
  caption: string;
  children: ReactNode;
}) {
  return (
    <figure className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>{title}</span>
        <div className="flex flex-wrap gap-1">{controls}</div>
      </div>
      {children}
      <figcaption className="text-xs leading-relaxed text-slate-800">
        {caption}
      </figcaption>
    </figure>
  );
}

/** 図解のタブごとの、ボタンの文と説明文。3D を描けない端末には説明文だけが出るので、どのタブにも書く */
export type DiagramTabTexts<View extends string> = Record<
  View,
  { label: string; caption: string }
>;

/** 図解の絵と説明文を選ぶボタンの並び */
export function DiagramTabs<View extends string>({
  tabs,
  view,
  onSelect,
}: {
  tabs: DiagramTabTexts<View>;
  view: View;
  onSelect: (view: View) => void;
}) {
  return (Object.keys(tabs) as View[]).map((key) => (
    <button
      type="button"
      key={key}
      className={`rounded-lg px-2 py-1 text-[11px] font-bold ${view === key ? ANIM_BTN_AMBER : ANIM_BTN_IDLE}`}
      aria-pressed={view === key}
      onClick={() => onSelect(key)}
    >
      {tabs[key].label}
    </button>
  ));
}

// ホタルスイッチ・確認表示灯付きスイッチの図で共通の、左端の電源記号
export function PowerSource100V() {
  return (
    <>
      <circle
        cx="48"
        cy="90"
        r="18"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="48"
        y="93.5"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="8.5"
        fontWeight="700"
      >
        AC100V
      </text>
    </>
  );
}

// 点いているランプの周りの光。配線と電流点線を覆わないよう、配線より先（背面）に描く
export function LampGlow({
  cx = 180,
  cy = 45,
  r,
  fill = '#f59e0b',
  opacity = '0.24',
}: {
  cx?: number;
  cy?: number;
  r: string;
  fill?: string;
  opacity?: string;
}) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      fill={fill}
      opacity={opacity}
      data-decorative="true"
      className="animate-pulse-glow"
    />
  );
}

// スイッチの図で共通の、上側中央の負荷ランプ（点灯中の周りの光は LampGlow で別に描く）
export function LoadLamp({
  on,
  cy = 45,
  radius = 18,
  fontSize,
  children,
}: {
  on: boolean;
  cy?: number;
  radius?: number;
  fontSize: string;
  children: ReactNode;
}) {
  return (
    <>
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
export function ToggleHeader({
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
export function SwitchCaption({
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

// 図解の下端に添える補足注記（交流模式表示や条件の断り書きなど）
export function DiagramNote({
  y,
  fill = SVG_COLORS.inkMuted,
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
      fontSize="9"
      fontWeight="600"
    >
      {children}
    </text>
  );
}

const SWITCH_LOOP_PATH = 'M 48 135 L 48 45 L 305 45 L 305 135 L 48 135';
const SWITCH_BYPASS_PATHS = [
  'M 230 135 L 212 135 L 212 110.5 L 198 110.5',
  'M 162 110.5 L 148 110.5 L 148 135 L 130 135',
] as const;

// ホタルスイッチ・確認表示灯付きスイッチの図で共通の、電源・負荷・スイッチを結ぶ閉ループ配線
export function SwitchLoopWires({
  on,
  stroke,
  flowStroke,
  idleStroke = SVG_COLORS.wireIdle,
  microFlowStroke,
}: {
  on: boolean;
  stroke: string;
  flowStroke: string;
  idleStroke?: string;
  microFlowStroke?: string;
}) {
  return (
    <>
      <path
        d={SWITCH_LOOP_PATH}
        fill="none"
        stroke={on ? stroke : idleStroke}
        strokeWidth="3"
      />
      {on && (
        <path
          d={SWITCH_LOOP_PATH}
          fill="none"
          stroke={flowStroke}
          strokeWidth="3"
          className="animate-current-ac"
        />
      )}
      {!on && microFlowStroke && (
        <path
          d={SWITCH_LOOP_PATH}
          fill="none"
          stroke={microFlowStroke}
          strokeWidth="2"
          className="animate-current-ac"
        />
      )}
    </>
  );
}

// 同じ図で共通の、表示灯の窓が付いたスイッチ本体（内部配線と表示灯バイパスを枠より手前に描く）
export function IndicatorSwitchPlate({
  closed,
  frameStroke,
  indicatorFill,
  indicatorClassName,
  closedStroke,
  flowStroke,
  bypassFlowStroke,
}: {
  closed: boolean;
  frameStroke: string;
  indicatorFill: string;
  indicatorClassName: string;
  closedStroke: string;
  flowStroke?: string;
  bypassFlowStroke?: string;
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
      <SwitchInternalWiring
        closed={closed}
        closedStroke={closedStroke}
        bypassFlowStroke={bypassFlowStroke}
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
      <SwitchContacts
        closed={closed}
        closedStroke={closedStroke}
        flowStroke={flowStroke}
      />
    </>
  );
}

// スイッチ本体枠から左右接点への内部配線と、OFF 時の表示灯バイパス経路
function SwitchInternalWiring({
  closed,
  closedStroke,
  bypassFlowStroke,
}: {
  closed: boolean;
  closedStroke: string;
  bypassFlowStroke?: string;
}) {
  const leadStroke = closed ? closedStroke : SVG_COLORS.wireIdle;

  return (
    <>
      <line
        x1="130"
        y1="135"
        x2="148"
        y2="135"
        stroke={leadStroke}
        strokeWidth="3"
      />
      <line
        x1="212"
        y1="135"
        x2="230"
        y2="135"
        stroke={leadStroke}
        strokeWidth="3"
      />
      {!closed &&
        bypassFlowStroke &&
        SWITCH_BYPASS_PATHS.map((d) => (
          <g key={d}>
            <path d={d} fill="none" stroke="#065f46" strokeWidth="2.5" />
            <path
              d={d}
              fill="none"
              stroke={bypassFlowStroke}
              strokeWidth="2"
              className="animate-current-ac"
            />
          </g>
        ))}
    </>
  );
}

// 同じ図で共通の、下側のスイッチ接点（閉じると右の端子へ倒れて closedStroke で光る）
function SwitchContacts({
  closed,
  closedStroke,
  flowStroke,
}: {
  closed: boolean;
  closedStroke: string;
  flowStroke?: string;
}) {
  return (
    <>
      <line
        x1="148"
        y1="135"
        x2={closed ? '212' : '206'}
        y2={closed ? '135' : '123'}
        stroke={closed ? closedStroke : SVG_COLORS.boxBorder}
        strokeWidth="3"
        strokeLinecap="round"
      />
      {closed && flowStroke && (
        <path
          d="M 230 135 L 130 135"
          fill="none"
          stroke={flowStroke}
          strokeWidth="2.5"
          className="animate-current-ac"
        />
      )}
      <circle cx="148" cy="135" r="3.5" fill={SVG_COLORS.ink} />
      <circle cx="212" cy="135" r="3.5" fill={SVG_COLORS.ink} />
    </>
  );
}

/** 図の右側に置く、判定結果を載せる白い枠 */
export function InfoCard({
  x,
  y,
  width,
  height,
}: {
  x: string;
  y: string;
  width: string;
  height: string;
}) {
  return (
    <rect
      x={x}
      y={y}
      width={width}
      height={height}
      rx="12"
      fill={SVG_COLORS.boxFill}
      stroke={SVG_COLORS.boxBorder}
      strokeWidth="1.5"
      data-text-container="true"
    />
  );
}
