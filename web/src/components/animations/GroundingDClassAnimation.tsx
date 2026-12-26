import { Zap } from 'lucide-react';
import { useState } from 'react';
import { DiagramNote } from './AnimationParts';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

// D種接地：説明と漏電の切替ボタン
function GroundingHeader({
  leaking,
  onToggle,
}: {
  leaking: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={`inline-flex items-center gap-1 ${ANIM_LABEL_CLASS}`}>
        <Zap className="size-3.5 text-emerald-700" />
        D種接地で感電の危険を減らす仕組み
      </span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
          leaking ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE
        }`}
      >
        {leaking ? '漏電発生中（触らない！）' : '通常時（漏電なし）'}
      </button>
    </div>
  );
}

// D種接地：金属外箱の電気機器（漏電中は外箱が光る）
function GroundedAppliance({ leaking }: { leaking: boolean }) {
  return (
    <>
      <rect
        x="30"
        y="32"
        width="110"
        height="82"
        rx="12"
        fill={leaking ? SVG_COLORS.amberFill : SVG_COLORS.boxFill}
        stroke={leaking ? SVG_COLORS.amberStroke : SVG_COLORS.boxBorder}
        strokeWidth="2.5"
      />
      <circle
        cx="85"
        cy="73"
        r="24"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="85"
        y="25"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        洗濯機などの金属外箱
      </text>
      {leaking && (
        <text
          x="85"
          y="77"
          textAnchor="middle"
          fill={SVG_COLORS.roseText}
          fontSize="10"
          fontWeight="900"
        >
          漏電！
        </text>
      )}
    </>
  );
}

// D種接地：外箱から大地へのアース線（漏電中は交流の地絡電流が往復する）
function GroundWire({ leaking }: { leaking: boolean }) {
  return (
    <>
      <path
        d="M 85 114 L 85 142 L 185 142"
        fill="none"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="5"
        strokeLinecap="round"
      />
      {leaking && (
        <path
          d="M 85 114 L 85 142 L 185 142"
          fill="none"
          stroke="#a7f3d0"
          strokeWidth="3"
          className="animate-current-ac"
        />
      )}
      {/* 縦のアース線と接地極の記号に文字が重ならないよう、横のアース線の下に置く */}
      <text
        x="90"
        y="160"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9.5"
        fontWeight="800"
      >
        D種接地：原則100Ω以下
      </text>
    </>
  );
}

// D種接地：接地極の記号
function EarthSymbol() {
  return (
    <>
      <line
        x1="185"
        y1="130"
        x2="185"
        y2="146"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="3"
      />
      <line
        x1="171"
        y1="146"
        x2="199"
        y2="146"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="3"
      />
      <line
        x1="176"
        y1="152"
        x2="194"
        y2="152"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="2.5"
      />
      <line
        x1="181"
        y1="158"
        x2="189"
        y2="158"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
    </>
  );
}

// D種接地：外箱に触れている人（接地があっても漏電中は感電の危険がある）
function HumanTouch() {
  return (
    <>
      <line
        x1="140"
        y1="73"
        x2="248"
        y2="73"
        stroke="#64748b"
        strokeWidth="2"
        strokeDasharray="4 4"
      />
      <circle
        cx="274"
        cy="54"
        r="12"
        fill="#e2e8f0"
        stroke="#475569"
        strokeWidth="2"
      />
      <path
        d="M 274 66 L 274 108 M 252 80 L 296 80 M 274 108 L 260 132 M 274 108 L 288 132"
        stroke="#475569"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <text
        x="274"
        y="148"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="9.5"
        fontWeight="700"
      >
        人体（濡れると抵抗が下がる）
      </text>
      <text
        x="274"
        y="162"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="9.5"
        fontWeight="800"
      >
        接地していても感電に注意！
      </text>
    </>
  );
}

export function GroundingDClassAnimation() {
  const [leaking, setLeaking] = useState(true);

  return (
    <div className="space-y-2.5">
      <GroundingHeader
        leaking={leaking}
        onToggle={() => setLeaking((v) => !v)}
      />

      <svg
        viewBox="0 0 360 192"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="D種接地の接地抵抗は原則100Ω以下。漏電時には接地線に交流の地絡電流が流れる。接地していても感電の危険があり、人体は濡れると抵抗が下がる。電源側への戻り経路は省略"
      >
        <GroundedAppliance leaking={leaking} />
        <GroundWire leaking={leaking} />
        <EarthSymbol />
        <HumanTouch />
        <DiagramNote y="181">
          ※交流の地絡電流は往復（電源側接地への戻り経路は省略）
        </DiagramNote>
      </svg>
    </div>
  );
}
