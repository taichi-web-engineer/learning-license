import { Zap } from 'lucide-react';
import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_BTN_ROSE,
  ANIM_BTN_SKY,
  ANIM_BTN_VIOLET,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type ClampMode = 'load' | 'leak';

// クランプメータ：説明と「1本挟み／2本挟み」の切替ボタン
function ClampMeterHeader({
  mode,
  onSelect,
}: {
  mode: ClampMode;
  onSelect: (mode: ClampMode) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>挟む本数で測れるものが変わる！</span>
      <div className="flex gap-1.5">
        <button
          type="button"
          aria-pressed={mode === 'load'}
          onClick={() => onSelect('load')}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${mode === 'load' ? ANIM_BTN_AMBER : ANIM_BTN_IDLE}`}
        >
          1本挟み（負荷電流）
        </button>
        <button
          type="button"
          aria-pressed={mode === 'leak'}
          onClick={() => onSelect('leak')}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${mode === 'leak' ? ANIM_BTN_ROSE : ANIM_BTN_IDLE}`}
        >
          2本挟み（漏れ電流）
        </button>
      </div>
    </div>
  );
}

// クランプメータ：行き（上）と帰り（下）の電線と電流値
function ClampWires({ mode }: { mode: ClampMode }) {
  return (
    <>
      <line x1="25" y1="58" x2="335" y2="58" stroke="#334155" strokeWidth="6" />
      <line
        x1="25"
        y1="58"
        x2="335"
        y2="58"
        stroke="#fbbf24"
        strokeWidth="3"
        className="animate-current-flow-fast"
      />
      <text
        x="58"
        y="45"
        fill={SVG_COLORS.amberText}
        fontSize="10"
        fontWeight="800"
      >
        行き 10.0A →
      </text>
      <line
        x1="25"
        y1="102"
        x2="335"
        y2="102"
        stroke="#475569"
        strokeWidth="6"
      />
      <line
        x1="25"
        y1="102"
        x2="335"
        y2="102"
        stroke="#38bdf8"
        strokeWidth="3"
        className="animate-current-flow-reverse"
      />
      <text
        x="58"
        y="124"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        {mode === 'load' ? '← 帰り 10.0A' : '← 帰り 9.985A（漏電で差分発生）'}
      </text>
    </>
  );
}

// クランプメータ：挟む部分（1本なら短く、2本なら長く伸びる）と本体の表示窓
function ClampJawAndMeter({ mode }: { mode: ClampMode }) {
  return (
    <>
      <rect
        x="164"
        y="38"
        width="42"
        height={mode === 'load' ? 40 : 84}
        rx="16"
        fill="none"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="6"
        style={{ transition: 'height 260ms ease' }}
      />
      <rect
        x="235"
        y="34"
        width="106"
        height="96"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <rect
        x="247"
        y="46"
        width="82"
        height="36"
        rx="6"
        fill={SVG_COLORS.emeraldFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="1.5"
      />
      <text
        x="288"
        y="70"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="16"
        fontFamily="monospace"
        fontWeight="800"
      >
        {mode === 'load' ? '10.0 A' : '15 mA'}
      </text>
    </>
  );
}

// クランプメータ：本体の説明と図の下の解説
function ClampMeterCaptions({ mode }: { mode: ClampMode }) {
  return (
    <>
      <text
        x="288"
        y="102"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        {mode === 'load' ? '負荷電流を表示' : '漏れ電流を検出！'}
      </text>
      <text
        x="288"
        y="118"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9"
      >
        {mode === 'load' ? '電線を切らずに測定' : '行き帰りの差分だけ測る'}
      </text>
      <text
        x="180"
        y="160"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="10.5"
        fontWeight="700"
      >
        {mode === 'load'
          ? '1本だけ挟む → その電線に流れる電流がそのまま読める'
          : '往復2本をまとめて挟む → 正常なら0mA、漏電があると差分が出る'}
      </text>
    </>
  );
}

export function ClampMeterAnimation() {
  const [mode, setMode] = useState<ClampMode>('load');

  return (
    <div className="space-y-2.5">
      <ClampMeterHeader mode={mode} onSelect={setMode} />

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="クランプメータの1本挟みと2本挟みの比較"
      >
        <ClampWires mode={mode} />
        <ClampJawAndMeter mode={mode} />
        <ClampMeterCaptions mode={mode} />
      </svg>
    </div>
  );
}

type MeggerCaseIdx = 0 | 1 | 2;

const MEGGER_CASES = [
  {
    label: '家庭100V',
    testV: 'DC 125V',
    limit: '0.1 MΩ 以上',
    cond: '対地150V以下',
  },
  {
    label: '三相200V',
    testV: 'DC 250V',
    limit: '0.2 MΩ 以上',
    cond: '300V以下・対地150V超',
  },
  {
    label: '低圧400V',
    testV: 'DC 500V',
    limit: '0.4 MΩ 以上',
    cond: '300V超',
  },
];

// メガー：説明と電圧区分の切替ボタン
function MeggerHeader({
  voltageIdx,
  onSelect,
}: {
  voltageIdx: MeggerCaseIdx;
  onSelect: (idx: MeggerCaseIdx) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <span className={ANIM_LABEL_CLASS}>
        必ず停電（ブレーカーOFF）→直流印加！
      </span>
      <div className="flex gap-1">
        {MEGGER_CASES.map((c, idx) => (
          <button
            key={c.label}
            type="button"
            aria-pressed={voltageIdx === idx}
            onClick={() => onSelect(idx as MeggerCaseIdx)}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
              voltageIdx === idx ? ANIM_BTN_AMBER : ANIM_BTN_IDLE
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// メガー：手順1の「元栓（ブレーカー）OFF」
function MeggerBreakerOff() {
  return (
    <>
      <rect
        x="20"
        y="30"
        width="76"
        height="86"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="2"
      />
      <text
        x="58"
        y="54"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="10"
        fontWeight="800"
      >
        1. 元栓OFF
      </text>
      <rect
        x="38"
        y="64"
        width="40"
        height="22"
        rx="5"
        fill={SVG_COLORS.roseFill}
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="1.5"
      />
      <text
        x="58"
        y="79"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="10"
        fontWeight="900"
      >
        OFF
      </text>
      <text
        x="58"
        y="106"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9"
      >
        無電圧確認
      </text>
    </>
  );
}

// メガー：本体（基準値と測定電圧の表示）
function MeggerUnit({ limit, testV }: { limit: string; testV: string }) {
  return (
    <>
      <rect
        x="122"
        y="24"
        width="110"
        height="98"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="177"
        y="45"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10.5"
        fontWeight="800"
      >
        メガー（直流）
      </text>
      <rect
        x="136"
        y="54"
        width="82"
        height="32"
        rx="6"
        fill={SVG_COLORS.emeraldFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="1.5"
      />
      <text
        x="177"
        y="75"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="13"
        fontWeight="900"
      >
        {limit}
      </text>
      <text
        x="177"
        y="104"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="10"
        fontWeight="800"
      >
        測定圧: {testV}
      </text>
    </>
  );
}

// メガー：L・E の測定リード
function MeggerLeads() {
  return (
    <>
      <path
        d="M 232 62 L 288 62"
        fill="none"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="3"
        className="animate-current-flow"
      />
      <path
        d="M 232 94 L 288 94"
        fill="none"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="3"
      />
      <text
        x="260"
        y="55"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="9"
        fontWeight="700"
      >
        L(電線)
      </text>
      <text
        x="260"
        y="109"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9"
        fontWeight="700"
      >
        E(アース)
      </text>
    </>
  );
}

// メガー：測定対象の絶縁壁
function MeggerInsulationWall() {
  return (
    <>
      <rect
        x="288"
        y="34"
        width="54"
        height="82"
        rx="10"
        fill={SVG_COLORS.emeraldFill}
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
      <text
        x="315"
        y="68"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        絶縁壁
      </text>
      <text
        x="315"
        y="88"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="9.5"
        fontWeight="800"
      >
        漏れなし!
      </text>
    </>
  );
}

export function MeggerTestAnimation({ cardId }: { cardId?: string }) {
  const initialIdx: MeggerCaseIdx = cardId === 'law-002' ? 1 : 0;
  const [voltageIdx, setVoltageIdx] = useState<MeggerCaseIdx>(initialIdx);
  const cur = MEGGER_CASES[voltageIdx];

  return (
    <div className="space-y-2.5">
      <MeggerHeader voltageIdx={voltageIdx} onSelect={setVoltageIdx} />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="絶縁抵抗計メガーの測定手順と基準値"
      >
        <MeggerBreakerOff />
        <MeggerUnit limit={cur.limit} testV={cur.testV} />
        <MeggerLeads />
        <MeggerInsulationWall />

        <text
          x="180"
          y="148"
          textAnchor="middle"
          fill={SVG_COLORS.inkSub}
          fontSize="10"
          fontWeight="700"
        >
          {cur.cond} → {cur.limit}（0.1 → 0.2 → 0.4 と倍々で暗記！）
        </text>
      </svg>
    </div>
  );
}

// 接地抵抗計：説明と測定の切替ボタン
function EarthTesterHeader({
  testing,
  onToggle,
}: {
  testing: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>E − P − C を一直線に約10mずつ！</span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${testing ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE}`}
      >
        {testing ? '交流測定中 (AC)' : '測定開始'}
      </button>
    </div>
  );
}

// 接地抵抗計：地面と測定器本体
function EarthGroundAndMeter() {
  return (
    <>
      <line
        x1="18"
        y1="112"
        x2="342"
        y2="112"
        stroke="#475569"
        strokeWidth="2"
      />
      <rect
        x="18"
        y="112"
        width="324"
        height="24"
        fill="#e2e8f0"
        opacity="0.7"
      />
      <rect
        x="130"
        y="14"
        width="100"
        height="36"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="180"
        y="36"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10.5"
        fontWeight="800"
      >
        アーステスタ(AC)
      </text>
    </>
  );
}

// 接地抵抗計：本体から E・P・C の各極へのリード（測定中は電流が流れる）
function EarthTesterLeads({ testing }: { testing: boolean }) {
  return (
    <>
      <path
        d="M 145 50 L 58 96"
        fill="none"
        stroke={SVG_COLORS.emeraldStroke}
        strokeWidth="2.5"
        className={testing ? 'animate-current-flow' : ''}
      />
      <path
        d="M 180 50 L 180 96"
        fill="none"
        stroke={SVG_COLORS.yellowOutline}
        strokeWidth="5"
      />
      <path
        d="M 180 50 L 180 96"
        fill="none"
        stroke={SVG_COLORS.yellowStroke}
        strokeWidth="2.5"
        className={testing ? 'animate-current-flow' : ''}
      />
      <path
        d="M 215 50 L 302 96"
        fill="none"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="2.5"
        className={testing ? 'animate-current-flow' : ''}
      />
    </>
  );
}

// 接地抵抗計：地面に打ち込む1本の接地極とその名前
function EarthRod({
  x,
  stroke,
  outlineStroke,
  labelFill,
  label,
}: {
  x: string;
  stroke: string;
  outlineStroke?: string;
  labelFill: string;
  label: string;
}) {
  return (
    <>
      {outlineStroke && (
        <line
          x1={x}
          y1="92"
          x2={x}
          y2="132"
          stroke={outlineStroke}
          strokeWidth="8"
          strokeLinecap="round"
        />
      )}
      <line
        x1={x}
        y1="92"
        x2={x}
        y2="132"
        stroke={stroke}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <rect
        x={Number(x) - 28}
        y="71"
        width="56"
        height="17"
        rx="4"
        fill="#f8fafc"
      />
      <text
        x={x}
        y="84"
        textAnchor="middle"
        fill={labelFill}
        fontSize="11"
        fontWeight="900"
      >
        {label}
      </text>
    </>
  );
}

// 接地抵抗計：極どうしの間隔と図の下の解説
function EarthTesterDistances() {
  return (
    <>
      <text
        x="119"
        y="128"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        ← 約10m →
      </text>
      <text
        x="241"
        y="128"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        ← 約10m →
      </text>

      <text
        x="180"
        y="154"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="10"
        fontWeight="700"
      >
        被測定極Eから一直線に約10m間隔で「E(緑) − P(黄) − C(赤)」を打つ！
      </text>
    </>
  );
}

export function EarthTesterEpcAnimation() {
  const [testing, setTesting] = useState(true);

  return (
    <div className="space-y-2.5">
      <EarthTesterHeader
        testing={testing}
        onToggle={() => setTesting((v) => !v)}
      />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="接地抵抗計のE・P・C補助接地極10m配置"
      >
        <EarthGroundAndMeter />
        <EarthTesterLeads testing={testing} />
        <EarthRod
          x="58"
          stroke={SVG_COLORS.emeraldStroke}
          labelFill={SVG_COLORS.emeraldText}
          label="E (対象)"
        />
        <EarthRod
          x="180"
          stroke={SVG_COLORS.yellowStroke}
          outlineStroke={SVG_COLORS.yellowOutline}
          labelFill={SVG_COLORS.yellowText}
          label="P (電位)"
        />
        <EarthRod
          x="302"
          stroke={SVG_COLORS.roseStroke}
          labelFill={SVG_COLORS.roseText}
          label="C (電流)"
        />
        <EarthTesterDistances />
      </svg>
    </div>
  );
}

// モーター逆転：説明と接続の切替ボタン
function MotorReverseHeader({
  swapped,
  onToggle,
}: {
  swapped: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>
        3本のうち「2本」を入れ替えると逆転！
      </span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          swapped ? ANIM_BTN_VIOLET : ANIM_BTN_SKY
        }`}
      >
        {swapped ? 'SとTを入れ替え中（逆転 ↺）' : '通常接続 R-S-T（正転 ↻）'}
      </button>
    </div>
  );
}

// モーター逆転：S相・T相の電線（入れ替え中は途中で交差する。白相は濃グレー枠で視認性を保つ）
function MotorStLines({ swapped }: { swapped: boolean }) {
  const sPath = swapped
    ? 'M 36 80 L 105 80 L 155 116 L 215 116'
    : 'M 36 80 L 215 80';
  const tPath = swapped
    ? 'M 36 116 L 105 116 L 155 80 L 215 80'
    : 'M 36 116 L 215 116';

  return (
    <>
      <path d={sPath} fill="none" stroke="#475569" strokeWidth="5.5" />
      <path
        d={sPath}
        fill="none"
        stroke="#ffffff"
        strokeWidth="3"
        className="animate-current-flow-fast"
      />
      <path
        d={tPath}
        fill="none"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="3.5"
        className="animate-current-flow-fast"
      />
    </>
  );
}

// モーター逆転：R・S・T 相の電線と相の名前
function MotorPhaseLines({ swapped }: { swapped: boolean }) {
  return (
    <>
      <line
        x1="36"
        y1="44"
        x2="215"
        y2="44"
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="3.5"
        className="animate-current-flow-fast"
      />
      <text
        x="22"
        y="48"
        fill={SVG_COLORS.roseText}
        fontSize="11"
        fontWeight="900"
      >
        R
      </text>
      <MotorStLines swapped={swapped} />
      <text x="22" y="84" fill={SVG_COLORS.ink} fontSize="11" fontWeight="900">
        S
      </text>
      <text
        x="22"
        y="120"
        fill={SVG_COLORS.skyText}
        fontSize="11"
        fontWeight="900"
      >
        T
      </text>
    </>
  );
}

// モーター逆転：三相モーター本体と回転方向
function MotorBody({ swapped }: { swapped: boolean }) {
  return (
    <>
      <circle
        cx="272"
        cy="80"
        r="42"
        fill={SVG_COLORS.boxFill}
        stroke={swapped ? SVG_COLORS.violetStroke : SVG_COLORS.skyStroke}
        strokeWidth="3"
      />
      <text
        x="272"
        y="76"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="14"
        fontWeight="900"
      >
        3φ M
      </text>
      <text
        x="272"
        y="96"
        textAnchor="middle"
        fill={swapped ? SVG_COLORS.violetText : SVG_COLORS.skyText}
        fontSize="12"
        fontWeight="900"
      >
        {swapped ? '↺ 逆転' : '↻ 正転'}
      </text>
    </>
  );
}

export function MotorReverseAnimation() {
  const [swapped, setSwapped] = useState(false);

  return (
    <div className="space-y-2.5">
      <MotorReverseHeader
        swapped={swapped}
        onToggle={() => setSwapped((v) => !v)}
      />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="三相モーターの2本入替による逆転アニメーション"
      >
        <MotorPhaseLines swapped={swapped} />
        <MotorBody swapped={swapped} />

        <text
          x="180"
          y="150"
          textAnchor="middle"
          fill={SVG_COLORS.inkSub}
          fontSize="10"
          fontWeight="700"
        >
          任意の2本を入れ替えるだけ！（3本全部ずらすと元の回転方向のまま）
        </text>
      </svg>
    </div>
  );
}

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
          別々の管（NG・発熱！）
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
        className="animate-current-flow-fast"
      />
      <line
        x1="25"
        y1="88"
        x2="335"
        y2="88"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="4"
        className="animate-current-flow-reverse"
      />
      <text
        x="180"
        y="32"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="800"
      >
        行きと帰りの磁界が打ち消し合う → 発熱ゼロ！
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
        wireClassName="animate-current-flow-fast"
      />
      <HeatedConduit
        pipeY="82"
        wireY="102"
        wireStroke={SVG_COLORS.skyStroke}
        wireClassName="animate-current-flow-reverse"
      />
      <text
        x="180"
        y="77"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="11"
        fontWeight="900"
      >
        IH調理器のように電磁誘導（渦電流）で金属管が発熱！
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
          同一回路の全電線（往復2本・三相3本）は必ず同じ1本の金属管へ！
        </text>
      </svg>
    </div>
  );
}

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
        アース線（100Ω以下）が感電を防ぐ仕組み
      </span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
          leaking ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE
        }`}
      >
        {leaking ? '漏電発生中（アースで保護）' : '通常時（漏電なし）'}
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

// D種接地：外箱から大地へのアース線（漏電中は電流が流れる）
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
          className="animate-current-flow-fast"
        />
      )}
      {/* 縦のアース線と接地極の記号に文字が重ならないよう、横のアース線の下に置く */}
      <text
        x="112"
        y="158"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="10"
        fontWeight="800"
      >
        アース線（100Ω以下）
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

// D種接地：外箱に触れている人（抵抗が大きいのでほぼ流れない）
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
        fontSize="10"
        fontWeight="700"
      >
        人体（数千Ω）
      </text>
      <text
        x="274"
        y="162"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="10"
        fontWeight="800"
      >
        抵抗が大きいのでほぼ流れない！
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
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="D種接地工事で漏電電流を大地へ逃がすアニメーション"
      >
        <GroundedAppliance leaking={leaking} />
        <GroundWire leaking={leaking} />
        <EarthSymbol />
        <HumanTouch />
      </svg>
    </div>
  );
}

// 漏電遮断器：説明と遮断の切替ボタン
function ElcbHeader({
  tripped,
  onToggle,
}: {
  tripped: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>「0.5秒以内のELCB → 500Ω以下」</span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
          tripped ? ANIM_BTN_EMERALD : ANIM_BTN_AMBER
        }`}
      >
        {tripped ? '0.5秒以内に遮断完了！' : '漏電を発生させる'}
      </button>
    </div>
  );
}

// 漏電遮断器：本体と ON/OFF の表示
function ElcbBreaker({ tripped }: { tripped: boolean }) {
  return (
    <>
      <rect
        x="24"
        y="30"
        width="112"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={tripped ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
        strokeWidth="2"
      />
      <text
        x="80"
        y="54"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="11"
        fontWeight="800"
      >
        漏電遮断器
      </text>
      <rect
        x="40"
        y="66"
        width="80"
        height="24"
        rx="6"
        fill={tripped ? SVG_COLORS.emeraldFill : SVG_COLORS.amberFill}
        stroke={tripped ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
        strokeWidth="1.5"
      />
      <text
        x="80"
        y="82"
        textAnchor="middle"
        fill={tripped ? SVG_COLORS.emeraldText : SVG_COLORS.amberText}
        fontSize="11"
        fontWeight="900"
      >
        {tripped ? 'OFF (遮断)' : 'ON (通電)'}
      </text>
      <text
        x="80"
        y="110"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
      >
        動作時間 0.5秒以内
      </text>
    </>
  );
}

// 漏電遮断器：緩和された接地抵抗の基準値
function ElcbRelaxedLimit() {
  return (
    <>
      <rect
        x="216"
        y="30"
        width="120"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="276"
        y="56"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10.5"
        fontWeight="800"
      >
        C種・D種とも緩和
      </text>
      <text
        x="276"
        y="86"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="20"
        fontWeight="900"
      >
        500 Ω以下
      </text>
      <text
        x="276"
        y="108"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
      >
        水気ある電動機は必須!
      </text>
    </>
  );
}

export function ElcbTripAnimation() {
  const [tripped, setTripped] = useState(true);

  return (
    <div className="space-y-2.5">
      <ElcbHeader tripped={tripped} onToggle={() => setTripped((v) => !v)} />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="漏電遮断器の0.5秒遮断と500Ω緩和"
      >
        <ElcbBreaker tripped={tripped} />

        <line
          x1="136"
          y1="76"
          x2="216"
          y2="76"
          stroke={tripped ? SVG_COLORS.wireIdle : SVG_COLORS.amberStroke}
          strokeWidth="3.5"
          className={!tripped ? 'animate-current-flow-fast' : ''}
        />

        <ElcbRelaxedLimit />

        <text
          x="180"
          y="148"
          textAnchor="middle"
          fill={SVG_COLORS.emeraldText}
          fontSize="10"
          fontWeight="800"
        >
          「0.5秒で500Ω」！即遮断できるから接地抵抗の基準が緩くなる
        </text>
      </svg>
    </div>
  );
}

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
        水道管を並列に増やすと流れやすい！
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
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="並列抵抗の合成抵抗が小さくなる水流アナロジー"
      >
        <ParallelMainPipes />
        <ParallelBranches branches={branches} />

        <text
          x="180"
          y="152"
          textAnchor="middle"
          fill={SVG_COLORS.emeraldText}
          fontSize="11"
          fontWeight="900"
        >
          合成抵抗 ＝ {rTotal}（同じRをn本並列 → R ÷ n！ 2本なら 和分の積）
        </text>
      </svg>
    </div>
  );
}

function WireCylinder({ doubled }: { doubled: boolean }) {
  return (
    <>
      <rect
        x="40"
        y={doubled ? 42 : 58}
        width={doubled ? 220 : 110}
        height={doubled ? 52 : 26}
        rx="10"
        fill="#d97706"
        stroke="#92400e"
        strokeWidth="2.5"
        style={{ transition: 'all 300ms ease' }}
      />
      <ellipse
        cx={doubled ? 260 : 150}
        cy={doubled ? 68 : 71}
        rx={doubled ? 14 : 8}
        ry={doubled ? 26 : 13}
        fill="#f59e0b"
        stroke="#92400e"
        strokeWidth="2"
        style={{ transition: 'all 300ms ease' }}
      />
    </>
  );
}

export function WireResistanceDimAnimation() {
  const [doubled, setDoubled] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>
          長さ2倍(×2) × 直径2倍(面積4倍 → ×1/4)
        </span>
        <button
          type="button"
          onClick={() => setDoubled((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition ${ANIM_BTN_AMBER}`}
        >
          {doubled ? '長さ2倍・直径2倍（抵抗 1/2倍）' : '元の電線（抵抗 1倍）'}
        </button>
      </div>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="電線の長さと直径が抵抗に与える影響"
      >
        <WireCylinder doubled={doubled} />
        <text
          x="180"
          y="28"
          textAnchor="middle"
          fill={SVG_COLORS.ink}
          fontSize="11"
          fontWeight="800"
        >
          {doubled
            ? '長さ 2L（抵抗×2）／ 直径 2D → 断面積 4倍（抵抗×1/4）'
            : '元の長さ L・直径 D（断面積 1倍）'}
        </text>
        <text
          x="180"
          y="130"
          textAnchor="middle"
          fill={SVG_COLORS.emeraldText}
          fontSize="15"
          fontWeight="900"
        >
          {doubled ? '2 ÷ 4 ＝ 1/2 倍（0.5倍）！' : '基準抵抗 ＝ 1 倍'}
        </text>
        <text
          x="180"
          y="152"
          textAnchor="middle"
          fill={SVG_COLORS.inkMuted}
          fontSize="10"
          fontWeight="600"
        >
          公式 R ∝ L / D²（直径は2乗で効く！）
        </text>
      </svg>
    </div>
  );
}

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
        2線式(往復2本) vs 3線式(中性線0A)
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
          単相3線式 (0A)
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
        className="animate-current-flow-fast"
      />
      <line
        x1="34"
        y1="102"
        x2="290"
        y2="102"
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="4"
        className="animate-current-flow-reverse"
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
        fontSize="11"
        fontWeight="800"
      >
        負荷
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
        行き 20A →（抵抗 r=0.1Ω）
      </text>
      <text
        x="160"
        y="120"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="10"
        fontWeight="800"
      >
        ← 帰り 20A（抵抗 r=0.1Ω）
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
        stroke={SVG_COLORS.roseStroke}
        strokeWidth="3.5"
        className="animate-current-flow-fast"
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
        stroke={SVG_COLORS.ink}
        strokeWidth="3.5"
        className="animate-current-flow-reverse"
      />
    </>
  );
}

// 単相3線式：各線の電流と電圧降下の計算
function ThreeWireLabels() {
  return (
    <>
      <text
        x="155"
        y="28"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="10"
        fontWeight="800"
      >
        上 10A →
      </text>
      <text
        x="155"
        y="72"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="900"
      >
        中性線：10A − 10A ＝ 0A（流れない！）
      </text>
      <text
        x="155"
        y="112"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="800"
      >
        ← 下 10A
      </text>
      <text
        x="180"
        y="150"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="10.5"
        fontWeight="800"
      >
        平衡時は片道1本分だけ！ 電圧降下 v = Ir = 10×0.1 = 1V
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

// 中性線断線：説明と「正常時／断線」の切替ボタン
function NeutralBreakHeader({
  broken,
  onSelect,
}: {
  broken: boolean;
  onSelect: (broken: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>
        単相3線式（上10Ω・下30Ω）の電圧変化
      </span>
      <div className="flex gap-1.5">
        <button
          type="button"
          aria-pressed={!broken}
          onClick={() => onSelect(false)}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${!broken ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE}`}
        >
          正常時
        </button>
        <button
          type="button"
          aria-pressed={broken}
          onClick={() => onSelect(true)}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${broken ? ANIM_BTN_ROSE : ANIM_BTN_IDLE}`}
        >
          中性線断線！
        </button>
      </div>
    </div>
  );
}

// 中性線断線：電圧側の電線（下地の線の上を電流が流れる）
function LiveWire({
  y,
  stroke,
  flowStroke,
  flowClassName,
}: {
  y: string;
  stroke: string;
  flowStroke: string;
  flowClassName: string;
}) {
  return (
    <>
      <line x1="42" y1={y} x2="262" y2={y} stroke={stroke} strokeWidth="3.5" />
      <line
        x1="42"
        y1={y}
        x2="262"
        y2={y}
        stroke={flowStroke}
        strokeWidth="2"
        className={flowClassName}
      />
    </>
  );
}

// 中性線断線：中性線（白線を濃グレーの縁取りで表現。断線中は途中が切れる）
function NeutralWire({ broken }: { broken: boolean }) {
  return broken ? (
    <>
      <line x1="42" y1="88" x2="122" y2="88" stroke="#475569" strokeWidth="5" />
      <line
        x1="42"
        y1="88"
        x2="122"
        y2="88"
        stroke="#ffffff"
        strokeWidth="2.5"
      />
      <line
        x1="186"
        y1="88"
        x2="262"
        y2="88"
        stroke="#475569"
        strokeWidth="5"
      />
      <line
        x1="186"
        y1="88"
        x2="262"
        y2="88"
        stroke="#ffffff"
        strokeWidth="2.5"
      />
      <text
        x="154"
        y="93"
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="14"
        fontWeight="900"
      >
        ✕ 断線
      </text>
    </>
  ) : (
    <>
      <line
        x1="42"
        y1="88"
        x2="262"
        y2="88"
        stroke="#475569"
        strokeWidth="5.5"
      />
      <line x1="42" y1="88" x2="262" y2="88" stroke="#ffffff" strokeWidth="3" />
    </>
  );
}

// 中性線断線：電源側の上下 100V の表示
function SupplyVoltageLabels() {
  return (
    <>
      <text
        x="26"
        y="66"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        100V
      </text>
      <text
        x="26"
        y="118"
        textAnchor="middle"
        fill={SVG_COLORS.ink}
        fontSize="10"
        fontWeight="700"
      >
        100V
      </text>
      <line
        x1="42"
        y1="36"
        x2="42"
        y2="140"
        stroke="#64748b"
        strokeWidth="2"
        strokeDasharray="3 3"
      />
    </>
  );
}

// 中性線断線：上側の負荷（10Ω）とかかる電圧
function UpperLoad({ broken }: { broken: boolean }) {
  return (
    <>
      <line
        x1="262"
        y1="36"
        x2="262"
        y2="88"
        stroke="#64748b"
        strokeWidth="2.5"
      />
      <rect
        x="230"
        y="46"
        width="112"
        height="32"
        rx="8"
        fill={SVG_COLORS.boxFill}
        stroke={broken ? SVG_COLORS.skyStroke : SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
      <text
        x="286"
        y="61"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="600"
      >
        上側 10Ω
      </text>
      <text
        x="286"
        y="73"
        textAnchor="middle"
        fill={broken ? SVG_COLORS.skyText : SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="900"
      >
        {broken ? '50V（暗い）' : '100V（正常）'}
      </text>
    </>
  );
}

// 中性線断線：下側の負荷（30Ω）とかかる電圧（断線中は過電圧で光る）
function LowerLoad({ broken }: { broken: boolean }) {
  return (
    <>
      <line
        x1="262"
        y1="88"
        x2="262"
        y2="140"
        stroke="#64748b"
        strokeWidth="2.5"
      />
      {/* 負荷の箱は不透明のまま保ち、過電圧のときは外周リングを点滅させる */}
      {broken && (
        <rect
          x="226"
          y="94"
          width="120"
          height="40"
          rx="12"
          fill={SVG_COLORS.roseStroke}
          className="animate-pulse-glow"
        />
      )}
      <rect
        x="230"
        y="98"
        width="112"
        height="32"
        rx="8"
        fill={broken ? SVG_COLORS.roseFill : SVG_COLORS.boxFill}
        stroke={broken ? SVG_COLORS.roseStroke : SVG_COLORS.emeraldStroke}
        strokeWidth="2"
      />
      <text
        x="286"
        y="113"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="9.5"
        fontWeight="600"
      >
        下側 30Ω
      </text>
      <text
        x="286"
        y="125"
        textAnchor="middle"
        fill={broken ? SVG_COLORS.roseText : SVG_COLORS.emeraldText}
        fontSize="11"
        fontWeight="900"
      >
        {broken ? '150V（過電圧！）' : '100V（正常）'}
      </text>
    </>
  );
}

export function SinglePhase3WireBreakAnimation() {
  const [broken, setBroken] = useState(true);

  return (
    <div className="space-y-2.5">
      <NeutralBreakHeader broken={broken} onSelect={setBroken} />

      <svg
        viewBox="0 0 360 175"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="単相3線式の中性線断線による電圧不平衡アニメーション"
      >
        <LiveWire
          y="36"
          stroke={SVG_COLORS.roseStroke}
          flowStroke="#fecdd3"
          flowClassName="animate-current-flow"
        />
        <NeutralWire broken={broken} />
        <LiveWire
          y="140"
          stroke={SVG_COLORS.ink}
          flowStroke="#cbd5e1"
          flowClassName="animate-current-flow-reverse"
        />
        <SupplyVoltageLabels />
        <UpperLoad broken={broken} />
        <LowerLoad broken={broken} />
        <text
          x="180"
          y="164"
          textAnchor="middle"
          fill={broken ? SVG_COLORS.roseText : SVG_COLORS.emeraldText}
          fontSize="10"
          fontWeight="800"
        >
          {broken
            ? '200Vを 10Ω : 30Ω（1 : 3）で分圧 → 抵抗大の側に150V！'
            : '白線（中性線）があるので上下どちらも安定して100V'}
        </text>
      </svg>
    </div>
  );
}

// インピーダンス三角形：説明と力率改善の切替ボタン
function ImpedanceHeader({
  improved,
  onToggle,
}: {
  improved: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className={ANIM_LABEL_CLASS}>
        電工2種の鉄板「3 : 4 : 5」三角形！
      </span>
      <button
        type="button"
        onClick={onToggle}
        className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${improved ? ANIM_BTN_EMERALD : ANIM_BTN_IDLE}`}
      >
        {improved
          ? '進相コンデンサ並列（力率UP!）'
          : '進相コンデンサで力率改善を見る'}
      </button>
    </div>
  );
}

// インピーダンス三角形：R・X・Z の直角三角形（改善するとXが縮む）
function ImpedanceTriangle({ improved }: { improved: boolean }) {
  return (
    <>
      <polygon
        points={improved ? '60,124 220,124 220,104' : '60,124 220,124 220,44'}
        fill={improved ? SVG_COLORS.emeraldFill : SVG_COLORS.amberFill}
        stroke={improved ? SVG_COLORS.emeraldStroke : SVG_COLORS.amberStroke}
        strokeWidth="3"
        style={{ transition: 'all 300ms ease' }}
      />
      <text
        x="140"
        y="140"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="11"
        fontWeight="800"
      >
        抵抗 R = 8 Ω（4の比）
      </text>
      <text
        x="275"
        y={improved ? 116 : 86}
        textAnchor="middle"
        fill={SVG_COLORS.roseText}
        fontSize="11"
        fontWeight="800"
      >
        {improved ? 'X が縮小！' : 'X = 6 Ω（3の比）'}
      </text>
      <text
        x="122"
        y={improved ? 105 : 74}
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="12"
        fontWeight="900"
      >
        {improved ? 'Z ≒ 8.1 Ω' : 'Z = 10 Ω（5の比）'}
      </text>
    </>
  );
}

// インピーダンス三角形：力率の表示
function PowerFactorBox({ improved }: { improved: boolean }) {
  return (
    <>
      <rect
        x="242"
        y="20"
        width="104"
        height="52"
        rx="10"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.boxBorder}
        strokeWidth="1.5"
      />
      <text
        x="294"
        y="40"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
        fontWeight="600"
      >
        力率 cosθ = R/Z
      </text>
      <text
        x="294"
        y="61"
        textAnchor="middle"
        fill={SVG_COLORS.emeraldText}
        fontSize="15"
        fontWeight="900"
      >
        {improved ? '98% に改善!' : '80% (0.8)'}
      </text>
    </>
  );
}

export function AcImpedanceTriangleAnimation({ cardId }: { cardId?: string }) {
  const [improved, setImproved] = useState(cardId === 'wt-015');

  return (
    <div className="space-y-2.5">
      <ImpedanceHeader
        improved={improved}
        onToggle={() => setImproved((v) => !v)}
      />

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="インピーダンス3対4対5三角形と力率改善"
      >
        <ImpedanceTriangle improved={improved} />
        <PowerFactorBox improved={improved} />

        <text
          x="180"
          y="158"
          textAnchor="middle"
          fill={SVG_COLORS.inkSub}
          fontSize="10"
          fontWeight="700"
        >
          6 : 8 : 10 で即答！進相コンデンサを並列に入れるとXが打ち消され力率UP
        </text>
      </svg>
    </div>
  );
}
