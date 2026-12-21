import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type FukusenzuStep = 1 | 2 | 3;

function FukusenzuStepTabs({
  step,
  onSelect,
}: {
  step: FukusenzuStep;
  onSelect: (s: FukusenzuStep) => void;
}) {
  return (
    <div className="flex gap-1">
      {([1, 2, 3] as const).map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={step === s}
          onClick={() => onSelect(s)}
          className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
            step === s ? ANIM_BTN_AMBER : ANIM_BTN_IDLE
          }`}
        >
          Step {s}
        </button>
      ))}
    </div>
  );
}

function FukusenzuPower() {
  return (
    <>
      <rect
        x="18"
        y="64"
        width="54"
        height="44"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="45"
        y="83"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="9.5"
        fontWeight="800"
      >
        電源
      </text>
      <text
        x="45"
        y="99"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="8.5"
      >
        白(N) / 黒(L)
      </text>
    </>
  );
}

function FukusenzuLamp({ step }: { step: FukusenzuStep }) {
  return (
    <>
      <circle
        cx="290"
        cy="44"
        r="20"
        fill={step >= 3 ? '#fde047' : SVG_COLORS.boxFill}
        stroke={step >= 3 ? SVG_COLORS.amberStroke : SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x="290"
        y="48"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        照明
      </text>
    </>
  );
}

function FukusenzuSwitchOutletBox() {
  return (
    <>
      <rect
        x="235"
        y="98"
        width="106"
        height="48"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="1.5"
      />
      <text
        x="264"
        y="126"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="9.5"
        fontWeight="700"
      >
        スイッチ
      </text>
      <text
        x="312"
        y="126"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9.5"
        fontWeight="700"
      >
        コンセント
      </text>
    </>
  );
}

/** Step 1: 白線を照明とコンセントへ（スイッチには行かない）。ライト背景で見えるよう濃グレーの縁取りを敷く */
function FukusenzuWhiteWires({ step }: { step: FukusenzuStep }) {
  const pathUpper = 'M 72 76 L 160 76 L 160 44 L 270 44';
  const pathLower = 'M 160 76 L 160 132 L 312 132 L 312 128';
  return (
    <>
      <path d={pathUpper} fill="none" stroke="#475569" strokeWidth="5.5" />
      <path d={pathLower} fill="none" stroke="#475569" strokeWidth="5.5" />
      <path
        d={pathUpper}
        fill="none"
        stroke="#ffffff"
        strokeWidth="3"
        className={step === 1 ? 'animate-current-flow' : ''}
      />
      <path
        d={pathLower}
        fill="none"
        stroke="#ffffff"
        strokeWidth="3"
        className={step === 1 ? 'animate-current-flow' : ''}
      />
    </>
  );
}

function FukusenzuWires({ step }: { step: FukusenzuStep }) {
  return (
    <>
      {step >= 1 && <FukusenzuWhiteWires step={step} />}

      {/* Step 2: Black wire to Switch & Outlet (shared jumper) */}
      {step >= 2 && (
        <path
          d="M 72 96 L 264 96 L 264 114 M 264 96 L 312 96 L 312 114"
          fill="none"
          stroke={SVG_COLORS.ink}
          strokeWidth="3"
          className={step === 2 ? 'animate-current-flow-fast' : ''}
        />
      )}

      {/* Step 3: Return wire from Switch to Lamp */}
      {step >= 3 && (
        <path
          d="M 264 114 L 210 114 L 210 56 L 274 56"
          fill="none"
          stroke={SVG_COLORS.roseStroke}
          strokeWidth="3"
          className="animate-current-flow-fast"
        />
      )}
    </>
  );
}

function FukusenzuCaption({ step }: { step: FukusenzuStep }) {
  return (
    <text
      x="180"
      y="164"
      textAnchor="middle"
      fill={SVG_COLORS.amberText}
      fontSize="10"
      fontWeight="800"
    >
      {step === 1 &&
        '① 白(接地側) → スイッチ以外の「照明・コンセント」へ全部つなぐ'}
      {step === 2 &&
        '② 黒(非接地側) → 「スイッチとコンセント」へつなぐ（黒は共有！）'}
      {step === 3 &&
        '③ 返り線(赤) → スイッチから照明へ！これでスイッチ+コンセントは計3本'}
    </text>
  );
}

export function FukusenzuStepsAnimation({ cardId }: { cardId?: string }) {
  const initialStep: FukusenzuStep =
    cardId === 'rs-009' ? 1 : cardId === 'rs-010' ? 2 : 3;
  const [step, setStep] = useState<FukusenzuStep>(initialStep);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>複線図の絶対3ステップ</span>
        <FukusenzuStepTabs step={step} onSelect={setStep} />
      </div>

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="複線図の3ステップ配線アニメーション"
      >
        <FukusenzuPower />
        <FukusenzuLamp step={step} />
        <FukusenzuSwitchOutletBox />
        <FukusenzuWires step={step} />
        <FukusenzuCaption step={step} />
      </svg>
    </div>
  );
}
