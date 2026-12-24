import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type SinglePhaseSystem = '2w' | '3w';

// 単相2線式と3線式：説明と方式の切替ボタン
function SinglePhaseSystemHeader({
  system,
  onSelect,
}: {
  system: SinglePhaseSystem;
  onSelect: (system: SinglePhaseSystem) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>
        単相2線式 vs 単相3線式（平衡・抵抗負荷）
      </span>
      <div className="flex gap-1.5">
        <button
          type="button"
          aria-pressed={system === '2w'}
          onClick={() => onSelect('2w')}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${system === '2w' ? ANIM_BTN_AMBER : ANIM_BTN_IDLE}`}
        >
          単相2線式 (×2)
        </button>
        <button
          type="button"
          aria-pressed={system === '3w'}
          onClick={() => onSelect('3w')}
          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${system === '3w' ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE}`}
        >
          単相3線式（平衡時）
        </button>
      </div>
    </div>
  );
}

// 単相2線式：往復2本の電線と負荷
function TwoWireCircuit() {
  return (
    <>
      <line
        x1="34"
        y1="48"
        x2="290"
        y2="48"
        stroke={SVG_COLORS.amberStroke}
        strokeWidth="4"
        className="animate-current-ac"
      />
      <line
        x1="34"
        y1="102"
        x2="290"
        y2="102"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="4"
        className="animate-current-ac-reverse"
      />
      <rect
        x="275"
        y="42"
        width="56"
        height="66"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.amberStroke}
        strokeWidth="2"
      />
      <text
        x="303"
        y="79"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="10.5"
        fontWeight="800"
      >
        抵抗負荷
      </text>
    </>
  );
}

// 単相2線式：往復の電流と電圧降下の計算
function TwoWireLabels() {
  return (
    <>
      <text
        x="160"
        y="38"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="10"
        fontWeight="800"
      >
        上線 20A ↔（抵抗 r=0.1Ω）
      </text>
      <text
        x="160"
        y="120"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        下線 20A ↔（抵抗 r=0.1Ω）
      </text>
      <text
        x="180"
        y="148"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="10.5"
        fontWeight="800"
      >
        往復2本分！ 電圧降下 v = 2Ir = 4V ／ 電力損失 P = 2I²r = 80W
      </text>
    </>
  );
}

// 単相3線式：上・中性線・下の3本の電線
function ThreeWireLines() {
  return (
    <>
      <line
        x1="34"
        y1="36"
        x2="290"
        y2="36"
        stroke={SVG_COLORS.ink}
        strokeWidth="3.5"
        className="animate-current-ac"
      />
      <line
        x1="34"
        y1="78"
        x2="290"
        y2="78"
        stroke="#475569"
        strokeWidth="3"
        strokeDasharray="4 4"
      />
      <line
        x1="34"
        y1="120"
        x2="290"
        y2="120"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="3.5"
        className="animate-current-ac-reverse"
      />
    </>
  );
}

// 単相3線式：各線の電流と電圧降下の計算
function ThreeWireLabels() {
  return (
    <>
      <text
        x="162"
        y="28"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        上（外線）10A ↔（抵抗 r=0.1Ω）
      </text>
      <text
        x="162"
        y="72"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="10.5"
        fontWeight="900"
      >
        平衡時の中性線：10A − 10A ＝ 0A（流れない！）
      </text>
      <text
        x="162"
        y="112"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="10"
        fontWeight="800"
      >
        下（外線）10A ↔（抵抗 r=0.1Ω）
      </text>
      <text
        x="180"
        y="150"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9.5"
        fontWeight="800"
      >
        平衡時の各100V回路は外線1本分！ 電圧降下 v = Ir = 10×0.1 = 1V
      </text>
    </>
  );
}

export function SinglePhase2vs3Animation({ cardId }: { cardId?: string }) {
  const [system, setSystem] = useState<SinglePhaseSystem>(
    cardId === 'calc-006' ? '2w' : '3w',
  );

  return (
    <div className="space-y-2.5">
      <SinglePhaseSystemHeader system={system} onSelect={setSystem} />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="単相2線式と単相3線式の電圧降下比較"
      >
        {system === '2w' ? (
          <>
            <TwoWireCircuit />
            <TwoWireLabels />
          </>
        ) : (
          <>
            <ThreeWireLines />
            <ThreeWireLabels />
          </>
        )}
      </svg>
    </div>
  );
}
