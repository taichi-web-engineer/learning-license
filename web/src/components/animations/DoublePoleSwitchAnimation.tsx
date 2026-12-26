import { useState } from 'react';
import { SwitchCaption, ToggleHeader } from './AnimationParts';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_EMERALD,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 両切スイッチの図の、単相3線式100/200V の片側1本（スイッチの左は常に充電、右は閉じたときだけ通電）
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
      <text
        x="80"
        y={labelY}
        textAnchor="middle"
        fill={labelFill}
        fontSize="10"
        fontWeight="700"
      >
        {label}
      </text>
    </>
  );
}

// 2本の接点を点線で連動させた両切スイッチの接点部
function DoublePoleContacts({ closed }: { closed: boolean }) {
  return (
    <>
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
    <>
      <circle cx="145" cy={y} r="3" fill={SVG_COLORS.ink} />
      <circle cx="205" cy={y} r="3" fill={SVG_COLORS.ink} />
      <line
        x1="145"
        y1={y}
        x2={closed ? '205' : '195'}
        y2={closed ? y : y - 14}
        stroke={SVG_COLORS.ink}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </>
  );
}

export function DoublePoleSwitchAnimation() {
  const [closed, setClosed] = useState(false);

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="単相3線式100/200V回路の200Vは2本とも対地100V"
        onClick={() => setClosed((v) => !v)}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          closed ? ANIM_BTN_AMBER : ANIM_BTN_EMERALD
        }`}
      >
        {closed ? '通電中（ON）' : '2本同時遮断（OFF）'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="単相3線式100/200V回路で両切スイッチが負荷側の2極を同時遮断する図解"
      >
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
        <DoublePoleLine
          closed={closed}
          y="54"
          color={SVG_COLORS.roseStroke}
          flowStroke="#fecdd3"
          flowClassName="animate-current-ac"
          labelY="42"
          labelFill={SVG_COLORS.roseText}
          label="赤線（対地100V）"
        />
        <DoublePoleLine
          closed={closed}
          y="106"
          color={SVG_COLORS.ink}
          flowStroke="#fde68a"
          flowClassName="animate-current-ac-reverse"
          labelY="124"
          labelFill={SVG_COLORS.ink}
          label="黒線（対地100V）"
        />
        <DoublePoleContacts closed={closed} />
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
        {closed ? '200V機器 運転' : '負荷側の両極を遮断'}
      </text>
      <SwitchCaption y="152">
        2P（両切）は負荷側の2極を同時遮断（OFFでも電源側は対地100V）
      </SwitchCaption>
    </>
  );
}
