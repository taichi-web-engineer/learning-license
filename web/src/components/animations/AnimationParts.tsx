import type { ReactNode } from 'react';
import { ANIM_LABEL_CLASS, SVG_COLORS } from './animationTheme';

// ホタルスイッチ・確認表示灯付きスイッチの図で共通の、左端の電源記号
export function PowerSource100V() {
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

// スイッチの図で共通の、上側中央の負荷ランプ（点いているときは周りが光る）
export function LoadLamp({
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

// ホタルスイッチ・確認表示灯付きスイッチの図で共通の、電源からランプを通ってスイッチへ戻る配線（負荷が動くと電流が流れる）
export function SwitchLoopWires({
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
export function IndicatorSwitchPlate({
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
    />
  );
}
