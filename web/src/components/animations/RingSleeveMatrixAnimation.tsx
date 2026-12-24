import { type Dispatch, type SetStateAction, useState } from 'react';
import {
  judgeRingSleeve,
  type RingSleeveJudgment,
  type RingSleeveSize,
} from '../../lib/ringSleeve';
import { InfoCard } from './AnimationParts';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_SKY,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

const PRESETS: Record<string, { w16: number; w20: number }> = {
  'rs-002': { w16: 3, w20: 0 },
  'rs-003': { w16: 4, w20: 0 },
  'rs-004': { w16: 1, w20: 1 },
  'rs-005': { w16: 2, w20: 1 },
  'rs-006': { w16: 0, w20: 2 },
  'rs-007': { w16: 3, w20: 1 },
  'rs-008': { w16: 5, w20: 0 },
};

type RingSleeveVerdict = RingSleeveJudgment;

type CountSetter = Dispatch<SetStateAction<number>>;

function RingSleeveCountButtons({
  w16,
  w20,
  setW16,
  setW20,
}: {
  w16: number;
  w20: number;
  setW16: CountSetter;
  setW20: CountSetter;
}) {
  return (
    <div className="flex gap-1.5 text-[11px] font-bold">
      <button
        type="button"
        onClick={() => setW16((n) => (n >= 6 ? 0 : n + 1))}
        className={`rounded-lg px-2 py-1 transition ${ANIM_BTN_SKY}`}
      >
        1.6mm: {w16}本 (+1)
      </button>
      <button
        type="button"
        onClick={() => setW20((n) => (n >= 2 ? 0 : n + 1))}
        className={`rounded-lg px-2 py-1 transition ${ANIM_BTN_AMBER}`}
      >
        2.0mm: {w20}本 (+1)
      </button>
    </div>
  );
}

const WIRE_CENTER_Y = 88;

function WireBundle({ w16, w20 }: { w16: number; w20: number }) {
  const totalWires = w16 + w20;
  const step = totalWires > 6 ? 16 : 18;
  const startCy = WIRE_CENTER_Y - ((totalWires - 1) * step) / 2;

  return Array.from({ length: totalWires }).map((_, i) => {
    const isThick = i < w20;
    const height = isThick ? 10 : 7;
    const cy = startCy + i * step;
    const y = cy - height / 2;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: 本数ぶんの固定の図形で、並べ替えや途中の増減がない
      <g key={i}>
        <rect
          x="24"
          y={y}
          width="78"
          height={height}
          rx="3"
          fill={isThick ? SVG_COLORS.amberStroke : SVG_COLORS.skyStroke}
        />
        <line
          x1="102"
          y1={cy}
          x2="178"
          y2={WIRE_CENTER_Y}
          stroke={isThick ? SVG_COLORS.amberStroke : SVG_COLORS.skyStroke}
          strokeWidth={isThick ? 4.5 : 3}
        />
      </g>
    );
  });
}

const SLEEVE_STAMP_STYLE: Record<
  RingSleeveSize,
  { fill: string; stroke: string }
> = {
  none: { fill: SVG_COLORS.boxSubtle, stroke: SVG_COLORS.boxBorder },
  small: { fill: SVG_COLORS.emeraldFill, stroke: SVG_COLORS.emeraldStroke },
  medium: { fill: SVG_COLORS.amberFill, stroke: SVG_COLORS.amberStroke },
  large: { fill: SVG_COLORS.roseFill, stroke: SVG_COLORS.roseStroke },
  out_of_range: { fill: SVG_COLORS.boxSubtle, stroke: SVG_COLORS.boxBorder },
};

function SleeveStamp({ size, mark }: { size: RingSleeveSize; mark: string }) {
  const isLarger = size === 'medium' || size === 'large';
  const { fill, stroke } = SLEEVE_STAMP_STYLE[size];

  return (
    <>
      <rect
        x="160"
        y={isLarger ? 58 : 66}
        width={isLarger ? 56 : 48}
        height={isLarger ? 60 : 44}
        rx="8"
        fill={fill}
        stroke={stroke}
        strokeWidth="2.5"
      />
      <text
        x={isLarger ? 188 : 184}
        y="95"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="20"
        fontWeight="900"
      >
        {mark}
      </text>
    </>
  );
}

function SleeveVerdictPanel({ verdict }: { verdict: RingSleeveVerdict }) {
  return (
    <>
      <InfoCard x="220" y="24" width="134" height="128" />
      <text
        x="287"
        y="45"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
        fontWeight="700"
      >
        点数: {verdict.points}点（換算{verdict.area.toFixed(1)}mm²）
      </text>
      <text
        x="287"
        y="72"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="14"
        fontWeight="900"
      >
        {verdict.sleeve === '—' || verdict.sleeve === '範囲外'
          ? verdict.sleeve
          : `${verdict.sleeve}スリーブ`}
      </text>
      <text
        x="287"
        y="100"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="18"
        fontWeight="900"
      >
        刻印「{verdict.mark}」
      </text>
      <text
        x="287"
        y="122"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="8.5"
        fontWeight="600"
      >
        {verdict.rule}
      </text>
      <text
        x="287"
        y="138"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="8.5"
      >
        単線: 1.6mm=1点 / 2.0mm=2点
      </text>
    </>
  );
}

export function RingSleeveMatrixAnimation({ cardId }: { cardId?: string }) {
  const initial = (cardId && PRESETS[cardId]) || { w16: 3, w20: 0 };
  const [w16, setW16] = useState(initial.w16);
  const [w20, setW20] = useState(initial.w20);

  const verdict = judgeRingSleeve(w16, w20);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>1.6・2.0mm単線で点数法を体感！</span>
        <RingSleeveCountButtons
          w16={w16}
          w20={w20}
          setW16={setW16}
          setW20={setW20}
        />
      </div>

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="リングスリーブ点数法インタラクティブ判定"
      >
        <WireBundle w16={w16} w20={w20} />
        <SleeveStamp size={verdict.size} mark={verdict.mark} />
        <SleeveVerdictPanel verdict={verdict} />
      </svg>
    </div>
  );
}
