import { type Dispatch, type SetStateAction, useState } from 'react';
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

/** 1.6mm・2.0mm の本数から、点数法で使うリングスリーブと刻印、その根拠を決める */
function judgeRingSleeve(w16: number, w20: number) {
  const area = w16 * 2.0 + w20 * 3.14;
  const points = w16 * 1 + w20 * 2;
  const isTwo20 = w20 === 2 && w16 === 0;
  const isSpecialCircle = w16 === 2 && w20 === 0;
  const isMedium = isTwo20 || points >= 5 || area > 8;
  const sleeve = isMedium ? '中スリーブ' : '小スリーブ';
  let mark = isMedium ? '中' : '小';
  let rule = isMedium ? '5点以上 → 中・中' : '3〜4点 → 小・小';
  if (isTwo20) {
    rule = '特例：2.0×2は中・中！';
  } else if (isSpecialCircle) {
    mark = '○';
    rule = '特例：1.6×2だけ○！';
  }
  return { area, points, isMedium, sleeve, mark, rule };
}

type RingSleeveVerdict = ReturnType<typeof judgeRingSleeve>;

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

function WireBundle({ w16, w20 }: { w16: number; w20: number }) {
  const totalWires = w16 + w20;
  return Array.from({ length: Math.min(totalWires, 6) }).map((_, i) => {
    const isThick = i < w20;
    const y = 42 + i * 18;
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: 本数ぶんの固定の図形で、並べ替えや途中の増減がない
      <g key={i}>
        <rect
          x="24"
          y={y}
          width="78"
          height={isThick ? 10 : 7}
          rx="3"
          fill={isThick ? SVG_COLORS.amberStroke : SVG_COLORS.skyStroke}
        />
        <line
          x1="102"
          y1={y + (isThick ? 5 : 3.5)}
          x2="178"
          y2={88}
          stroke={isThick ? SVG_COLORS.amberStroke : SVG_COLORS.skyStroke}
          strokeWidth={isThick ? 4.5 : 3}
        />
      </g>
    );
  });
}

function SleeveStamp({ isMedium, mark }: { isMedium: boolean; mark: string }) {
  return (
    <>
      <rect
        x="160"
        y={isMedium ? 58 : 66}
        width={isMedium ? 56 : 48}
        height={isMedium ? 60 : 44}
        rx="8"
        fill="#e2e8f0"
        stroke={isMedium ? SVG_COLORS.amberStroke : SVG_COLORS.emeraldStroke}
        strokeWidth="2.5"
      />
      <text
        x={isMedium ? 188 : 184}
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
      <InfoCard x="224" y="24" width="128" height="128" />
      <text
        x="288"
        y="45"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
        fontWeight="700"
      >
        点数: {verdict.points}点（約{verdict.area.toFixed(1)}mm²）
      </text>
      <text
        x="288"
        y="72"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="14"
        fontWeight="900"
      >
        {verdict.sleeve}
      </text>
      <text
        x="288"
        y="100"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="18"
        fontWeight="900"
      >
        刻印「{verdict.mark}」
      </text>
      <text
        x="288"
        y="122"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9"
        fontWeight="600"
      >
        {verdict.rule}
      </text>
      <text
        x="288"
        y="138"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="8.5"
      >
        1.6mm=1点 / 2.0mm=2点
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
        <span className={ANIM_LABEL_CLASS}>本数を変えて点数法を体感！</span>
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
        <SleeveStamp isMedium={verdict.isMedium} mark={verdict.mark} />
        <SleeveVerdictPanel verdict={verdict} />
      </svg>
    </div>
  );
}
