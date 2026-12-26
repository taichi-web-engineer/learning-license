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
        単相2線式 vs 単相3線式（抵抗負荷・3線式は平衡）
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

// 実線の下地の上に交流の電流点線を重ねた水平配線
function AcWire({
  x1,
  x2,
  y,
  stroke,
  strokeWidth,
  flowStroke,
  flowClassName,
}: {
  x1: string;
  x2: string;
  y: string;
  stroke: string;
  strokeWidth: string;
  flowStroke: string;
  flowClassName: 'animate-current-ac' | 'animate-current-ac-reverse';
}) {
  return (
    <>
      <line
        x1={x1}
        y1={y}
        x2={x2}
        y2={y}
        stroke={stroke}
        strokeWidth={strokeWidth}
      />
      <line
        x1={x1}
        y1={y}
        x2={x2}
        y2={y}
        stroke={flowStroke}
        strokeWidth="2"
        className={flowClassName}
      />
    </>
  );
}

// 平衡時の中性線（電流 0A だが接続済みであることを濃グレー縁取りの白実線で示す）
function NeutralWire() {
  return (
    <>
      <line
        x1="20"
        y1="84"
        x2="298"
        y2="84"
        stroke={SVG_COLORS.inkMuted}
        strokeWidth="5.5"
      />
      <line
        x1="20"
        y1="84"
        x2="298"
        y2="84"
        stroke={SVG_COLORS.boxFill}
        strokeWidth="3"
      />
    </>
  );
}

// 単相2線式：往復2本の電線と負荷
function TwoWireCircuit() {
  return (
    <>
      <AcWire
        x1="34"
        x2="290"
        y="48"
        stroke={SVG_COLORS.amberStroke}
        strokeWidth="4"
        flowStroke={SVG_COLORS.amberFlow}
        flowClassName="animate-current-ac"
      />
      <AcWire
        x1="34"
        x2="290"
        y="102"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="4"
        flowStroke={SVG_COLORS.skyFill}
        flowClassName="animate-current-ac-reverse"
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

// 単相3線式：右端に配置する100V回路の抵抗負荷
function ThreeWireLoadBox({
  y,
  circuitLabel,
  circuitLabelFill,
}: {
  y: number;
  circuitLabel: string;
  circuitLabelFill: string;
}) {
  return (
    <>
      <rect
        x="258"
        y={y}
        width="80"
        height="36"
        rx="7"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
      <text
        x="298"
        y={y + 13}
        textAnchor="middle"
        fill={circuitLabelFill}
        fontSize="8.5"
        fontWeight="700"
      >
        {circuitLabel}
      </text>
      <text
        x="298"
        y={y + 27}
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9.5"
        fontWeight="800"
      >
        抵抗負荷
      </text>
    </>
  );
}

// 単相3線式：上・中性線・下の3本の電線と上下の抵抗負荷・中性線接続点
function ThreeWireCircuit() {
  return (
    <>
      <line
        x1="298"
        y1="32"
        x2="298"
        y2="136"
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2.5"
      />
      <AcWire
        x1="20"
        x2="298"
        y="32"
        stroke={SVG_COLORS.ink}
        strokeWidth="3.5"
        flowStroke="#cbd5e1"
        flowClassName="animate-current-ac"
      />
      <NeutralWire />
      <AcWire
        x1="20"
        x2="298"
        y="136"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="3.5"
        flowStroke="#fecdd3"
        flowClassName="animate-current-ac-reverse"
      />
      <ThreeWireLoadBox
        y={38}
        circuitLabel="上側 100V回路"
        circuitLabelFill={SVG_COLORS.ink}
      />
      <ThreeWireLoadBox
        y={94}
        circuitLabel="下側 100V回路"
        circuitLabelFill={SVG_COLORS.roseText}
      />
      <circle
        cx="298"
        cy="84"
        r="4.5"
        fill={SVG_COLORS.emeraldStroke}
        stroke={SVG_COLORS.boxFill}
        strokeWidth="1.5"
      />
    </>
  );
}

// 単相3線式：各線の電流と電圧降下の計算
function ThreeWireLabels() {
  return (
    <>
      <text
        x="134"
        y="23"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="9.5"
        fontWeight="800"
      >
        上（外線）10A ↔（抵抗 r=0.1Ω）
      </text>
      <text
        x="134"
        y="75"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9.5"
        fontWeight="900"
      >
        平衡時の中性線：10A − 10A ＝ 0A（流れない！）
      </text>
      <text
        x="134"
        y="127"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="9.5"
        fontWeight="800"
      >
        下（外線）10A ↔（抵抗 r=0.1Ω）
      </text>
      <text
        x="308"
        y="87"
        textAnchor="start"
        fill={SVG_COLORS.inkSub}
        fontSize="8.5"
        fontWeight="700"
      >
        接続点
      </text>
      <text
        x="180"
        y="161"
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
        viewBox="0 0 360 175"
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
            <ThreeWireCircuit />
            <ThreeWireLabels />
          </>
        )}
      </svg>
    </div>
  );
}
