import { useState } from 'react';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_BTN_ROSE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// 金属管の渦電流：説明と「同一管／別々の管」の切替ボタン
function MetalConduitHeader({
  samePipe,
  onSelect,
}: {
  samePipe: boolean;
  onSelect: (samePipe: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>交流＋金属管の重要ルール</span>
      <div className="flex gap-1.5">
        <button
          type="button"
          aria-pressed={samePipe}
          onClick={() => onSelect(true)}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${samePipe ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE}`}
        >
          同一管（OK）
        </button>
        <button
          type="button"
          aria-pressed={!samePipe}
          onClick={() => onSelect(false)}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${!samePipe ? ANIM_BTN_ROSE : ANIM_BTN_IDLE}`}
        >
          別々の管（NG・発熱のおそれ）
        </button>
      </div>
    </div>
  );
}

// 金属管の渦電流：往復2本を同じ1本の管に通した場合
function SamePipeConduit() {
  return (
    <>
      <rect
        x="65"
        y="42"
        width="230"
        height="68"
        rx="18"
        fill={SVG_COLORS.emeraldFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="3"
      />
      <line
        x1="25"
        y1="64"
        x2="335"
        y2="64"
        stroke={SVG_COLORS.amberStroke}
        strokeWidth="4"
        className="animate-current-ac"
      />
      <line
        x1="25"
        y1="88"
        x2="335"
        y2="88"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="4"
        className="animate-current-ac-reverse"
      />
      <text
        x="180"
        y="32"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="800"
      >
        往復の磁界が打ち消し合い、金属管の発熱を抑える
      </text>
    </>
  );
}

// 金属管の渦電流：1本だけを通して発熱している管
function HeatedConduit({
  pipeY,
  wireY,
  wireStroke,
  wireClassName,
}: {
  pipeY: string;
  wireY: string;
  wireStroke: string;
  wireClassName: string;
}) {
  return (
    <>
      {/* 管の内側は不透明のまま保ち、輪郭（発熱を示す赤枠）だけを点滅させる。2本の管の間にある説明文に重ならないよう、赤枠は幅 3 にとどめる */}
      <rect
        x="63.5"
        y={Number(pipeY) - 1.5}
        width="233"
        height="43"
        rx="15.5"
        fill={SVG_COLORS.roseStroke}
        className="animate-pulse-glow"
      />
      <rect
        x="66.5"
        y={Number(pipeY) + 1.5}
        width="227"
        height="37"
        rx="12.5"
        fill={SVG_COLORS.roseFill}
      />
      <line
        x1="25"
        y1={wireY}
        x2="335"
        y2={wireY}
        stroke={wireStroke}
        strokeWidth="4"
        className={wireClassName}
      />
    </>
  );
}

// 金属管の渦電流：往復を別々の管に通した場合
function SeparatePipeConduits() {
  return (
    <>
      <HeatedConduit
        pipeY="24"
        wireY="44"
        wireStroke={SVG_COLORS.amberStroke}
        wireClassName="animate-current-ac"
      />
      <HeatedConduit
        pipeY="86"
        wireY="106"
        wireStroke={SVG_COLORS.skyStroke}
        wireClassName="animate-current-ac-reverse"
      />
      <text
        x="180"
        y="80"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="10.5"
        fontWeight="900"
      >
        IH調理器と同じ原理で、渦電流により金属管が発熱するおそれ
      </text>
    </>
  );
}

export function MetalConduitEddyAnimation() {
  const [samePipe, setSamePipe] = useState(true);

  return (
    <div className="space-y-2.5">
      <MetalConduitHeader samePipe={samePipe} onSelect={setSamePipe} />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="金属管に同一回路の往復電線を収める理由"
      >
        {samePipe ? <SamePipeConduit /> : <SeparatePipeConduits />}
        <text
          x="180"
          y="150"
          textAnchor="middle"
          fill={SVG_COLORS.inkSub}
          fontSize="10"
          fontWeight="700"
        >
          交流の同一回路の電線は同じ鋼製電線管へ（単相2線式2本・三相3線式3本等）
        </text>
      </svg>
    </div>
  );
}
