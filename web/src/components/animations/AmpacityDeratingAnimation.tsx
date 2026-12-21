import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type WireCount = 3 | 4 | 5;

// 電流減少係数：説明と管に入れる本数の切替ボタン
function AmpacityHeader({
  wires,
  onSelect,
}: {
  wires: WireCount;
  onSelect: (wires: WireCount) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <span className={ANIM_LABEL_CLASS}>管に詰め込むほど熱がこもる！</span>
      <div className="flex gap-1">
        {([3, 4, 5] as const).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={wires === n}
            onClick={() => onSelect(n)}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${wires === n ? ANIM_BTN_AMBER : ANIM_BTN_IDLE}`}
          >
            {n === 5 ? '5〜6本' : `${n}本`}
          </button>
        ))}
      </div>
    </div>
  );
}

// 電流減少係数：電線管の断面（本数が多いほど赤く熱を持つ）
function ConduitCrossSection({ wires }: { wires: WireCount }) {
  return (
    <>
      <circle
        cx="96"
        cy="78"
        r="46"
        fill={
          wires === 5
            ? SVG_COLORS.roseFill
            : wires === 4
              ? SVG_COLORS.amberFill
              : SVG_COLORS.skyFill
        }
        stroke={
          wires === 5
            ? SVG_COLORS.roseStroke
            : wires === 4
              ? SVG_COLORS.amberStroke
              : SVG_COLORS.skyStroke
        }
        strokeWidth="4"
      />
      {Array.from({ length: wires }).map((_, idx) => {
        const angle = (idx / wires) * Math.PI * 2 - Math.PI / 2;
        const cx = 96 + Math.cos(angle) * 20;
        const cy = 78 + Math.sin(angle) * 20;
        return (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: 本数ぶんの固定の図形で、並べ替えや途中の増減がない
            key={idx}
            cx={cx}
            cy={cy}
            r="10"
            fill="#d97706"
            stroke="#78350f"
            strokeWidth="2"
          />
        );
      })}
      <text
        x="96"
        y="142"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        電線管断面（{wires === 5 ? '5〜6本' : `${wires}本`}）
      </text>
    </>
  );
}

// 電流減少係数：係数の枠と見出し・係数
function DeratingCoefficient({ coef }: { coef: number }) {
  return (
    <>
      <rect
        x="160"
        y="24"
        width="188"
        height="106"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="1.5"
      />
      <text
        x="254"
        y="46"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="10"
        fontWeight="700"
      >
        減少係数（7→63→56）
      </text>
      <text
        x="254"
        y="74"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="22"
        fontWeight="900"
      >
        × {coef.toFixed(2)}
      </text>
    </>
  );
}

// 電流減少係数：2.0mm を例にした計算と切り捨て後の許容電流
function DeratingExample({
  coef,
  baseA,
  resultA,
}: {
  coef: number;
  baseA: number;
  resultA: number;
}) {
  return (
    <>
      <text
        x="254"
        y="98"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10.5"
        fontWeight="800"
      >
        例) 2.0mm(35A) × {coef.toFixed(2)} = {(baseA * coef).toFixed(2)}
      </text>
      <text
        x="254"
        y="118"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="11.5"
        fontWeight="900"
      >
        → 切捨て {resultA} A（安全側！）
      </text>
    </>
  );
}

export function AmpacityDeratingAnimation() {
  const [wires, setWires] = useState<WireCount>(3);
  const coef = wires === 3 ? 0.7 : wires === 4 ? 0.63 : 0.56;
  const baseA = 35; // 2.0mm IV
  const resultA = Math.floor(baseA * coef);

  return (
    <div className="space-y-2.5">
      <AmpacityHeader wires={wires} onSelect={setWires} />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="電線管の本数による電流減少係数シミュレータ"
      >
        <ConduitCrossSection wires={wires} />
        <DeratingCoefficient coef={coef} />
        <DeratingExample coef={coef} baseA={baseA} resultA={resultA} />

        <text
          x="180"
          y="156"
          textAnchor="middle"
          fill={SVG_COLORS.inkMuted}
          fontSize="9.5"
          fontWeight="700"
        >
          単線許容電流：1.6mm=27A / 2.0mm=35A / 2.6mm=48A
        </text>
      </svg>
    </div>
  );
}
