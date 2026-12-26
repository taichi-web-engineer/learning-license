import { useState } from 'react';
import { DiagramNote } from './AnimationParts';
import {
  ANIM_BTN_IDLE,
  ANIM_BTN_SKY,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type BranchCount = 1 | 2 | 3;

// 並列抵抗：説明と並列の本数の切替ボタン
function ParallelHeader({
  branches,
  onSelect,
}: {
  branches: BranchCount;
  onSelect: (branches: BranchCount) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>
        同じ水圧差で並列の管を増やすと全体の水量が増える！
      </span>
      <div className="flex gap-1">
        {([1, 2, 3] as const).map((b) => (
          <button
            key={b}
            type="button"
            aria-pressed={branches === b}
            onClick={() => onSelect(b)}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${branches === b ? ANIM_BTN_SKY : ANIM_BTN_IDLE}`}
          >
            6Ω×{b}本
          </button>
        ))}
      </div>
    </div>
  );
}

// 並列抵抗：左右の本管と分岐の縦管
function ParallelMainPipes() {
  return (
    <>
      <line
        x1="20"
        y1="78"
        x2="72"
        y2="78"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="5"
        className="animate-current-flow-fast"
      />
      <line
        x1="268"
        y1="78"
        x2="340"
        y2="78"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="5"
        className="animate-current-flow-fast"
      />
      <line
        x1="72"
        y1="34"
        x2="72"
        y2="122"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="3"
      />
      <line
        x1="268"
        y1="34"
        x2="268"
        y2="122"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="3"
      />
    </>
  );
}

// 並列抵抗：並列に並ぶ 6Ω の枝
function ParallelBranches({ branches }: { branches: BranchCount }) {
  return (
    <>
      {[34, 78, 122].slice(0, branches).map((y, idx) => (
        <g key={y}>
          <line
            x1="72"
            y1={y}
            x2="268"
            y2={y}
            stroke={SVG_COLORS.skyStroke}
            strokeWidth="3.5"
            className="animate-current-flow-fast"
          />
          <rect
            x="135"
            y={y - 12}
            width="70"
            height="24"
            rx="6"
            fill={SVG_COLORS.boxFill}
            stroke={SVG_COLORS.amberStroke}
            strokeWidth="2"
          />
          <text
            x="170"
            y={y + 4}
            textAnchor="middle"
            fill={SVG_COLORS.amberText}
            fontSize="11"
            fontWeight="800"
          >
            {idx === 0 ? '6 Ω' : '6 Ω'}
          </text>
        </g>
      ))}
    </>
  );
}

export function ParallelResistanceAnimation() {
  const [branches, setBranches] = useState<BranchCount>(2);
  const rTotal =
    branches === 1 ? '6 Ω' : branches === 2 ? '3 Ω（半分！）' : '2 Ω（1/3！）';

  return (
    <div className="space-y-2.5">
      <ParallelHeader branches={branches} onSelect={setBranches} />

      <svg
        viewBox="0 0 360 188"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label={`6Ωの抵抗を${branches}本並列に接続したときの合成抵抗は${6 / branches}Ω。同じ抵抗をn本並列にすると合成抵抗はR÷n。2本なら和分の積`}
      >
        <ParallelMainPipes />
        <ParallelBranches branches={branches} />

        <text
          x="180"
          y="151"
          textAnchor="middle"
          fill={SVG_COLORS.emeraldText}
          fontSize="11"
          fontWeight="900"
        >
          合成抵抗 ＝ {rTotal}
        </text>
        <text
          x="180"
          y="167"
          textAnchor="middle"
          fill={SVG_COLORS.emeraldText}
          fontSize="9.5"
          fontWeight="700"
        >
          同じ抵抗をn本並列 → R ÷ n ｜ 2本なら和分の積
        </text>
        <DiagramNote y="181">
          ※水流アナロジーの模式表示（点線の速さは電流値に比例しない）
        </DiagramNote>
      </svg>
    </div>
  );
}
