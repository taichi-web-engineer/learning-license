import { RotateCw } from 'lucide-react';
import { type Dispatch, type SetStateAction, useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_BTN_ROSE,
  ANIM_BTN_SKY,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

/** 図の右側に置く、判定結果を載せる白い枠 */
function InfoCard({
  x,
  y,
  width,
  height,
}: {
  x: string;
  y: string;
  width: string;
  height: string;
}) {
  return (
    <rect
      x={x}
      y={y}
      width={width}
      height={height}
      rx="12"
      fill={SVG_COLORS.boxFill}
      stroke={SVG_COLORS.boxBorder}
      strokeWidth="1.5"
    />
  );
}

function RingSleeveCrimpHeader({
  crimped,
  onToggle,
}: {
  crimped: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>1.6mm(約2mm²) × 2本 ＝ 約4mm²</span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${ANIM_BTN_AMBER}`}
      >
        {crimped ? '圧着前を見る' : '黄色ペンチで圧着！'}
      </button>
    </div>
  );
}

function CrimpWires() {
  return (
    <>
      <rect
        x="20"
        y="64"
        width="90"
        height="12"
        rx="4"
        fill="#1e293b"
        stroke="#0f172a"
        strokeWidth="1.5"
      />
      <text
        x="65"
        y="57"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        黒 1.6mm
      </text>
      <rect
        x="20"
        y="96"
        width="90"
        height="12"
        rx="4"
        fill="#ffffff"
        stroke="#475569"
        strokeWidth="1.5"
      />
      <text
        x="65"
        y="123"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        白 1.6mm
      </text>
      <path
        d="M 110 70 C 130 70, 130 82, 152 82 L 222 82"
        fill="none"
        stroke="#d97706"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d="M 110 102 C 130 102, 130 90, 152 90 L 222 90"
        fill="none"
        stroke="#b45309"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </>
  );
}

function CrimpSleeve({ crimped }: { crimped: boolean }) {
  return (
    <rect
      x="150"
      y={crimped ? 71 : 67}
      width="58"
      height={crimped ? 30 : 38}
      rx="6"
      fill="#e2e8f0"
      stroke="#475569"
      strokeWidth="2"
      style={{ transition: 'all 260ms ease' }}
    />
  );
}

function CrimpJaws({ crimped }: { crimped: boolean }) {
  return (
    <>
      <g
        style={{
          transform: `translateY(${crimped ? '0px' : '-18px'})`,
          transition: 'transform 260ms ease',
        }}
      >
        <path
          d="M 164 26 L 194 26 L 188 68 L 170 68 Z"
          fill="#facc15"
          stroke="#a16207"
          strokeWidth="2"
        />
        <text
          x="179"
          y="47"
          textAnchor="middle"
          fill="#0f172a"
          fontSize="10"
          fontWeight="900"
        >
          ○
        </text>
      </g>
      <g
        style={{
          transform: `translateY(${crimped ? '0px' : '18px'})`,
          transition: 'transform 260ms ease',
        }}
      >
        <path
          d="M 170 104 L 188 104 L 194 146 L 164 146 Z"
          fill="#facc15"
          stroke="#a16207"
          strokeWidth="2"
        />
      </g>
    </>
  );
}

function CrimpRulePanel() {
  return (
    <>
      <InfoCard x="236" y="34" width="108" height="106" />
      <text
        x="290"
        y="56"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="10"
        fontWeight="700"
      >
        唯一の例外ルール
      </text>
      <text
        x="290"
        y="79"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="14"
        fontWeight="900"
      >
        小スリーブ
      </text>
      <text
        x="290"
        y="102"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="16"
        fontWeight="900"
      >
        刻印「○」
      </text>
      <text
        x="290"
        y="126"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="600"
      >
        1.6×2本だけ極小○！
      </text>
    </>
  );
}

export function RingSleeveCrimpAnimation() {
  const [crimped, setCrimped] = useState(true);

  return (
    <div className="space-y-2.5">
      <RingSleeveCrimpHeader
        crimped={crimped}
        onToggle={() => setCrimped((v) => !v)}
      />

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="リングスリーブ小・刻印○の圧着図解"
      >
        <CrimpWires />
        <CrimpSleeve crimped={crimped} />
        <CrimpJaws crimped={crimped} />
        {crimped && (
          <g className="animate-pulse-glow">
            <circle
              cx="179"
              cy="86"
              r="8"
              fill="none"
              stroke="#0f172a"
              strokeWidth="2.5"
            />
          </g>
        )}
        <CrimpRulePanel />
      </svg>
    </div>
  );
}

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

type PolarityView = 'outlet' | 'lamp';

function PolarityViewTabs({
  view,
  onSelect,
}: {
  view: PolarityView;
  onSelect: (v: PolarityView) => void;
}) {
  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        aria-pressed={view === 'outlet'}
        onClick={() => onSelect('outlet')}
        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${view === 'outlet' ? ANIM_BTN_SKY : ANIM_BTN_IDLE}`}
      >
        コンセント(W)
      </button>
      <button
        type="button"
        aria-pressed={view === 'lamp'}
        onClick={() => onSelect('lamp')}
        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${view === 'lamp' ? ANIM_BTN_AMBER : ANIM_BTN_IDLE}`}
      >
        ランプレセプタクル
      </button>
    </div>
  );
}

function OutletSlots() {
  return (
    <>
      {/* Left LONG slot */}
      <rect
        x="56"
        y="56"
        width="10"
        height="44"
        rx="2"
        fill="#0369a1"
        className="animate-pulse-glow"
      />
      <text
        x="61"
        y="114"
        textAnchor="middle"
        fill="#075985"
        fontSize="9.5"
        fontWeight="900"
      >
        長い穴(9mm)
      </text>
      {/* Right SHORT slot */}
      <rect x="126" y="64" width="10" height="30" rx="2" fill="#0f172a" />
      <text
        x="131"
        y="114"
        textAnchor="middle"
        fill="#334155"
        fontSize="9"
        fontWeight="700"
      >
        短い(7mm)
      </text>
    </>
  );
}

function OutletFront() {
  return (
    <>
      <rect
        x="26"
        y="28"
        width="140"
        height="96"
        rx="12"
        fill="#ffffff"
        stroke="#64748b"
        strokeWidth="2"
      />
      <text
        x="96"
        y="46"
        textAnchor="middle"
        fill="#0f172a"
        fontSize="10"
        fontWeight="800"
      >
        表側（正面）
      </text>
      <OutletSlots />
    </>
  );
}

function OutletBackTerminals() {
  return (
    <>
      <circle
        cx="294"
        cy="78"
        r="10"
        fill="#ffffff"
        stroke="#0284c7"
        strokeWidth="2.5"
      />
      <text
        x="294"
        y="82"
        textAnchor="middle"
        fill="#0f172a"
        fontSize="11"
        fontWeight="900"
      >
        W
      </text>
      <text
        x="294"
        y="106"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="9.5"
        fontWeight="800"
      >
        白線(0V)
      </text>
      <circle
        cx="234"
        cy="78"
        r="10"
        fill="#0f172a"
        stroke="#475569"
        strokeWidth="2"
      />
      <text
        x="234"
        y="106"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="9.5"
        fontWeight="700"
      >
        黒線(100V)
      </text>
    </>
  );
}

function OutletBack() {
  return (
    <>
      <rect
        x="194"
        y="28"
        width="140"
        height="96"
        rx="12"
        fill="#e2e8f0"
        stroke="#64748b"
        strokeWidth="2"
      />
      <text
        x="264"
        y="46"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        裏側（差込口）
      </text>
      <OutletBackTerminals />
    </>
  );
}

function OutletPolarityView() {
  return (
    <>
      <OutletFront />

      <OutletBack />
      <text
        x="180"
        y="148"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        表は「左の長い穴」・裏は「W」刻印に白線（接地側）を挿す！
      </text>
    </>
  );
}

function LampReceptacleBody() {
  return (
    <>
      <circle
        cx="180"
        cy="76"
        r="46"
        fill="#ffffff"
        stroke="#64748b"
        strokeWidth="2"
      />
      <circle
        cx="180"
        cy="76"
        r="28"
        fill="none"
        stroke="#64748b"
        strokeWidth="6"
        strokeDasharray="6 3"
      />
      <circle cx="180" cy="76" r="11" fill="#d97706" />
    </>
  );
}

function LampSilverScrew() {
  return (
    <>
      {/* Silver screw -> White（ねじ本体は不透明のまま保ち、外周リングを点滅させる） */}
      <circle
        cx="88"
        cy="64"
        r="17"
        fill="#0369a1"
        className="animate-pulse-glow"
      />
      <circle
        cx="88"
        cy="64"
        r="12"
        fill="#e2e8f0"
        stroke="#0369a1"
        strokeWidth="3"
      />
      <text
        x="88"
        y="92"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        銀ねじ＝白線
      </text>
      <line
        x1="100"
        y1="64"
        x2="150"
        y2="64"
        stroke="#475569"
        strokeWidth="5"
      />
      <line
        x1="100"
        y1="64"
        x2="150"
        y2="64"
        stroke="#ffffff"
        strokeWidth="2.5"
      />
    </>
  );
}

function LampGoldScrew() {
  return (
    <>
      {/* Gold screw -> Black */}
      <circle
        cx="272"
        cy="64"
        r="12"
        fill="#facc15"
        stroke="#a16207"
        strokeWidth="2.5"
      />
      <text
        x="272"
        y="92"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="10"
        fontWeight="800"
      >
        金ねじ＝黒線
      </text>
      <line
        x1="260"
        y1="64"
        x2="191"
        y2="76"
        stroke="#0f172a"
        strokeWidth="3"
      />
    </>
  );
}

function LampReceptaclePolarityView() {
  return (
    <>
      <LampReceptacleBody />
      <LampSilverScrew />
      <LampGoldScrew />
      <text
        x="180"
        y="148"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="10"
        fontWeight="700"
      >
        指が触れやすい外側の受金ねじ部（銀色）を安全な0V（白線）に！
      </text>
    </>
  );
}

export function OutletPolarityAnimation({ cardId }: { cardId?: string }) {
  const [view, setView] = useState<PolarityView>(
    cardId === 'rs-011' ? 'lamp' : 'outlet',
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>白線（安全な0V）の接続ルール</span>
        <PolarityViewTabs view={view} onSelect={setView} />
      </div>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="コンセントとランプレセプタクルの白黒極性図解"
      >
        {view === 'outlet' ? (
          <OutletPolarityView />
        ) : (
          <LampReceptaclePolarityView />
        )}
      </svg>
    </div>
  );
}

/** パイロットランプの比較パネルで、スイッチに連動して点く照明 */
function PilotLoadLamp({ x, swOn }: { x: string; swOn: boolean }) {
  return (
    <>
      <circle
        cx={x}
        cy="84"
        r="16"
        fill={swOn ? '#fde047' : '#e2e8f0'}
        stroke={SVG_COLORS.amberStroke}
        strokeWidth="2"
      />
      <text
        x={x}
        y="88"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="9.5"
        fontWeight="800"
      >
        照明
      </text>
    </>
  );
}

/** パイロットランプ（「PL」背景円は不透明のまま保ち、点灯時は外周リングを点滅させる） */
function PilotIndicatorLamp({
  cx,
  lit,
  fill,
  stroke,
}: {
  cx: string;
  lit: boolean;
  fill: string;
  stroke: string;
}) {
  return (
    <>
      {lit && (
        <circle
          cx={cx}
          cy="84"
          r="20"
          fill={fill}
          className="animate-pulse-glow"
        />
      )}
      <circle
        cx={cx}
        cy="84"
        r="16"
        fill={lit ? fill : '#e2e8f0'}
        stroke={lit ? stroke : SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <text
        x={cx}
        y="88"
        textAnchor="middle"
        fill={lit ? '#ffffff' : SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="800"
      >
        PL
      </text>
    </>
  );
}

function SimultaneousPanel({ swOn }: { swOn: boolean }) {
  return (
    <>
      {/* Left: Simultaneous */}
      <rect
        x="16"
        y="20"
        width="156"
        height="114"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={swOn ? SVG_COLORS.amberStroke : SVG_COLORS.boxBorder}
        strokeWidth="1.5"
      />
      <text
        x="94"
        y="40"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="11"
        fontWeight="800"
      >
        同時点滅（スイッチ先）
      </text>
      <PilotIndicatorLamp cx="62" lit={swOn} fill="#b91c1c" stroke="#991b1b" />
      <PilotLoadLamp x="126" swOn={swOn} />
      <text
        x="94"
        y="122"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
      >
        照明と並列（一緒にON/OFF）
      </text>
    </>
  );
}

function AlwaysOnPanel({ swOn }: { swOn: boolean }) {
  return (
    <>
      {/* Right: Always ON */}
      <rect
        x="188"
        y="20"
        width="156"
        height="114"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="1.5"
      />
      <text
        x="266"
        y="40"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="800"
      >
        常時点灯（電源直結）
      </text>
      <PilotIndicatorLamp cx="234" lit fill="#065f46" stroke="#064e3b" />
      <PilotLoadLamp x="298" swOn={swOn} />
      <text
        x="266"
        y="122"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
      >
        電源黒・白に直結（常に点灯）
      </text>
    </>
  );
}

export function PilotLampModesAnimation() {
  const [swOn, setSwOn] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>スイッチ連動の違いを一発比較</span>
        <button
          type="button"
          onClick={() => setSwOn((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
            swOn ? ANIM_BTN_AMBER : ANIM_BTN_IDLE
          }`}
        >
          スイッチ: {swOn ? 'ON' : 'OFF'}
        </button>
      </div>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="パイロットランプ同時点滅と常時点灯の比較"
      >
        <SimultaneousPanel swOn={swOn} />

        <AlwaysOnPanel swOn={swOn} />

        <text
          x="180"
          y="153"
          textAnchor="middle"
          fill={SVG_COLORS.inkMuted}
          fontSize="10"
          fontWeight="700"
        >
          同時点滅＝負荷と同じ場所、常時点灯＝コンセントと同じ電源直結！
        </text>
      </svg>
    </div>
  );
}

function NonojiDirectionButtons({
  clockwise,
  onSelect,
}: {
  clockwise: boolean;
  onSelect: (clockwise: boolean) => void;
}) {
  return (
    <div className="flex gap-1.5">
      <button
        type="button"
        aria-pressed={clockwise}
        onClick={() => onSelect(true)}
        className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
          clockwise ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE
        }`}
      >
        時計回り（OK）
      </button>
      <button
        type="button"
        aria-pressed={!clockwise}
        onClick={() => onSelect(false)}
        className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
          !clockwise ? ANIM_BTN_ROSE : ANIM_BTN_IDLE
        }`}
      >
        反時計回り（NG）
      </button>
    </div>
  );
}

function NonojiWireLoop({ clockwise }: { clockwise: boolean }) {
  return (
    <>
      <rect
        x="95"
        y="24"
        width="170"
        height="114"
        rx="16"
        fill={SVG_COLORS.boxFill}
        stroke={clockwise ? SVG_COLORS.emeraldStroke : SVG_COLORS.roseStroke}
        strokeWidth="2"
      />
      {clockwise ? (
        <path
          d="M 122 152 L 154 114 C 138 92, 146 52, 180 52 C 214 52, 222 96, 196 112"
          fill="none"
          stroke="#d97706"
          strokeWidth="8"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M 238 152 L 206 114 C 226 90, 214 48, 180 48 C 142 48, 132 96, 162 118"
          fill="none"
          stroke={SVG_COLORS.roseStroke}
          strokeWidth="8"
          strokeLinecap="round"
        />
      )}
    </>
  );
}

function ScrewHead() {
  return (
    <>
      <circle
        cx="180"
        cy="82"
        r="22"
        fill="#e2e8f0"
        stroke="#475569"
        strokeWidth="2"
      />
      <line
        x1="168"
        y1="82"
        x2="192"
        y2="82"
        stroke="#334155"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <line
        x1="180"
        y1="70"
        x2="180"
        y2="94"
        stroke="#334155"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </>
  );
}

function ScrewRotationArrow() {
  return (
    <>
      <path
        d="M 150 42 A 44 44 0 0 1 215 46"
        fill="none"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="3"
        className="animate-current-flow"
      />
      <polygon points="219,50 207,49 216,40" fill={SVG_COLORS.skyStroke} />
      <text
        x="180"
        y="34"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        ドライバー右回転 →
      </text>
    </>
  );
}

export function NonojiBendAnimation() {
  const [clockwise, setClockwise] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className={`inline-flex items-center gap-1 ${ANIM_LABEL_CLASS}`}>
          <RotateCw className="size-3.5 text-amber-700" />
          ねじは右（時計回り）に締まる
        </span>
        <NonojiDirectionButtons clockwise={clockwise} onSelect={setClockwise} />
      </div>

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="のの字曲げの時計回りと反時計回りの比較"
      >
        <NonojiWireLoop clockwise={clockwise} />
        <ScrewHead />
        <ScrewRotationArrow />
        <text
          x="180"
          y="162"
          textAnchor="middle"
          fill={clockwise ? SVG_COLORS.emeraldText : SVG_COLORS.roseText}
          fontSize="11"
          fontWeight="800"
        >
          {clockwise
            ? 'OK：ねじと一緒に巻き込まれてギュッと締まる！'
            : 'NG（欠陥）：ねじの回転で輪が外に押し広げられる！'}
        </text>
      </svg>
    </div>
  );
}
