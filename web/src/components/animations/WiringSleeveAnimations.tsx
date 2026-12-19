import { useState } from 'react';
import { RotateCw } from 'lucide-react';

export function RingSleeveCrimpAnimation() {
  const [crimped, setCrimped] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">1.6mm(約2mm²) × 2本 ＝ 約4mm²</span>
        <button
          type="button"
          onClick={() => setCrimped((v) => !v)}
          className="rounded-xl bg-sol-yellow/18 px-3 py-1 text-xs font-bold text-sol-yellow-ink ring-1 ring-sol-yellow/40 transition hover:bg-sol-yellow/25 active:scale-95"
        >
          {crimped ? '圧着前を見る' : '黄色ペンチで圧着！'}
        </button>
      </div>

      <svg viewBox="0 0 360 175" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="リングスリーブ小・刻印○の圧着図解">
        <rect x="20" y="64" width="90" height="12" rx="4" fill="#073642" stroke="#586e75" strokeWidth="1.5" />
        <text x="65" y="57" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">黒 1.6mm</text>
        <rect x="20" y="96" width="90" height="12" rx="4" fill="#fdf6e3" stroke="#657b83" strokeWidth="1.5" />
        <text x="65" y="123" textAnchor="middle" fill="#586e75" fontSize="10" fontWeight="700">白 1.6mm</text>
        <path d="M 110 70 C 130 70, 130 82, 152 82 L 222 82" fill="none" stroke="#cb4b16" strokeWidth="5" strokeLinecap="round" />
        <path d="M 110 102 C 130 102, 130 90, 152 90 L 222 90" fill="none" stroke="#b58900" strokeWidth="5" strokeLinecap="round" />
        <rect x="150" y={crimped ? 71 : 67} width="58" height={crimped ? 30 : 38} rx="6" fill="#d8d0ba" stroke="#657b83" strokeWidth="2" style={{ transition: 'all 260ms ease' }} />
        <g style={{ transform: `translateY(${crimped ? '0px' : '-18px'})`, transition: 'transform 260ms ease' }}>
          <path d="M 164 26 L 194 26 L 188 68 L 170 68 Z" fill="#e5b82e" stroke="#8a6600" strokeWidth="2" />
          <text x="179" y="47" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="900">○</text>
        </g>
        <g style={{ transform: `translateY(${crimped ? '0px' : '18px'})`, transition: 'transform 260ms ease' }}>
          <path d="M 170 104 L 188 104 L 194 146 L 164 146 Z" fill="#e5b82e" stroke="#8a6600" strokeWidth="2" />
        </g>
        {crimped && (
          <g className="animate-pulse-glow">
            <circle cx="179" cy="86" r="8" fill="none" stroke="#073642" strokeWidth="2.5" />
          </g>
        )}
        <rect x="236" y="34" width="108" height="106" rx="12" fill="#fdf6e3" stroke="#d8d0ba" strokeWidth="1.5" />
        <text x="290" y="56" textAnchor="middle" fill="#657b83" fontSize="10" fontWeight="700">唯一の例外ルール</text>
        <text x="290" y="79" textAnchor="middle" fill="#8a6600" fontSize="14" fontWeight="900">小スリーブ</text>
        <text x="290" y="102" textAnchor="middle" fill="#5d6e00" fontSize="16" fontWeight="900">刻印「○」</text>
        <text x="290" y="126" textAnchor="middle" fill="#586e75" fontSize="9.5">1.6×2本だけ極小○！</text>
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

export function RingSleeveMatrixAnimation({ cardId }: { cardId?: string }) {
  const initial = (cardId && PRESETS[cardId]) || { w16: 3, w20: 0 };
  const [w16, setW16] = useState(initial.w16);
  const [w20, setW20] = useState(initial.w20);

  const area = w16 * 2.0 + w20 * 3.14;
  const points = w16 * 1 + w20 * 2;
  const isTwo20 = w20 === 2 && w16 === 0;
  const isSpecialCircle = w16 === 2 && w20 === 0;
  const isMedium = isTwo20 || points >= 5 || area > 8;
  const sleeve = isMedium ? '中スリーブ' : '小スリーブ';
  const mark = isSpecialCircle ? '○' : isMedium ? '中' : '小';

  const totalWires = w16 + w20;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">本数を変えて点数法を体感！</span>
        <div className="flex gap-1.5 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setW16((n) => (n >= 6 ? 0 : n + 1))}
            className="rounded-lg bg-sol-blue/12 px-2 py-1 text-sol-blue-ink ring-1 ring-sol-blue/35"
          >
            1.6mm: {w16}本 (+1)
          </button>
          <button
            type="button"
            onClick={() => setW20((n) => (n >= 2 ? 0 : n + 1))}
            className="rounded-lg bg-sol-yellow/18 px-2 py-1 text-sol-yellow-ink ring-1 ring-sol-yellow/40"
          >
            2.0mm: {w20}本 (+1)
          </button>
        </div>
      </div>

      <svg viewBox="0 0 360 175" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="リングスリーブ点数法インタラクティブ判定">
        {Array.from({ length: Math.min(totalWires, 6) }).map((_, i) => {
          const isThick = i < w20;
          const y = 42 + i * 18;
          return (
            <g key={i}>
              <rect x="24" y={y} width="78" height={isThick ? 10 : 7} rx="3" fill={isThick ? '#cb4b16' : '#268bd2'} />
              <line x1="102" y1={y + (isThick ? 5 : 3.5)} x2="178" y2={88} stroke={isThick ? '#cb4b16' : '#268bd2'} strokeWidth={isThick ? 4.5 : 3} />
            </g>
          );
        })}

        <rect
          x="160"
          y={isMedium ? 58 : 66}
          width={isMedium ? 56 : 48}
          height={isMedium ? 60 : 44}
          rx="8"
          fill="#d8d0ba"
          stroke={isMedium ? '#cb4b16' : '#859900'}
          strokeWidth="2.5"
        />
        <text x={isMedium ? 188 : 184} y="95" textAnchor="middle" fill="#073642" fontSize="20" fontWeight="900">
          {mark}
        </text>

        <rect x="232" y="24" width="114" height="128" rx="12" fill="#fdf6e3" stroke="#d8d0ba" strokeWidth="1.5" />
        <text x="289" y="45" textAnchor="middle" fill="#657b83" fontSize="10" fontWeight="700">
          点数: {points}点（約{area.toFixed(1)}mm²）
        </text>
        <text x="289" y="72" textAnchor="middle" fill="#8a6600" fontSize="14" fontWeight="900">
          {sleeve}
        </text>
        <text x="289" y="100" textAnchor="middle" fill="#5d6e00" fontSize="18" fontWeight="900">
          刻印「{mark}」
        </text>
        <text x="289" y="122" textAnchor="middle" fill="#073642" fontSize="9">
          {isTwo20 ? '特例：2.0×2は中・中！' : isSpecialCircle ? '特例：1.6×2だけ○！' : isMedium ? '5点以上 → 中・中' : '3〜4点 → 小・小'}
        </text>
        <text x="289" y="138" textAnchor="middle" fill="#657b83" fontSize="8.5">
          1.6mm=1点 / 2.0mm=2点
        </text>
      </svg>
    </div>
  );
}

export function FukusenzuStepsAnimation({ cardId }: { cardId?: string }) {
  const initialStep: 1 | 2 | 3 = cardId === 'rs-009' ? 1 : cardId === 'rs-010' ? 2 : 3;
  const [step, setStep] = useState<1 | 2 | 3>(initialStep);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">複線図の絶対3ステップ</span>
        <div className="flex gap-1">
          {([1, 2, 3] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStep(s)}
              className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                step === s
                  ? 'bg-sol-base02 text-sol-base3'
                  : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'
              }`}
            >
              Step {s}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 360 175" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="複線図の3ステップ配線アニメーション">
        <rect x="18" y="64" width="54" height="44" rx="8" fill="#fdf6e3" stroke="#657b83" strokeWidth="2" />
        <text x="45" y="83" textAnchor="middle" fill="#073642" fontSize="9.5" fontWeight="800">電源</text>
        <text x="45" y="99" textAnchor="middle" fill="#657b83" fontSize="8.5">白(N) / 黒(L)</text>

        <circle cx="290" cy="44" r="20" fill="#fdf6e3" stroke={step >= 3 ? '#b58900' : '#93a1a1'} strokeWidth="2" />
        <text x="290" y="48" textAnchor="middle" fill="#8a6600" fontSize="10" fontWeight="800">照明</text>

        <rect x="235" y="98" width="106" height="48" rx="8" fill="#fdf6e3" stroke="#93a1a1" strokeWidth="1.5" />
        <text x="264" y="126" textAnchor="middle" fill="#1c6fa8" fontSize="9.5" fontWeight="700">スイッチ</text>
        <text x="312" y="126" textAnchor="middle" fill="#5d6e00" fontSize="9.5" fontWeight="700">コンセント</text>

        {/* Step 1: White wire (outlined for crisp visibility on light bg) */}
        {step >= 1 && (
          <>
            <path d="M 72 76 L 160 76 L 160 44 L 270 44" fill="none" stroke="#657b83" strokeWidth="5" />
            <path d="M 72 76 L 160 76 L 160 44 L 270 44" fill="none" stroke="#fdf6e3" strokeWidth="2.5" className={step === 1 ? 'animate-current-flow' : ''} />
            <path d="M 160 76 L 160 132 L 312 132 L 312 128" fill="none" stroke="#657b83" strokeWidth="5" />
            <path d="M 160 76 L 160 132 L 312 132 L 312 128" fill="none" stroke="#fdf6e3" strokeWidth="2.5" className={step === 1 ? 'animate-current-flow' : ''} />
          </>
        )}

        {/* Step 2: Black wire */}
        {step >= 2 && (
          <path d="M 72 96 L 264 96 L 264 114 M 264 96 L 312 96 L 312 114" fill="none" stroke="#073642" strokeWidth="3" className={step === 2 ? 'animate-current-flow-fast' : ''} />
        )}

        {/* Step 3: Return wire (Red) */}
        {step >= 3 && (
          <path d="M 264 114 L 210 114 L 210 56 L 274 56" fill="none" stroke="#dc322f" strokeWidth="3" className="animate-current-flow-fast" />
        )}

        <text x="180" y="164" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          {step === 1 && '① 白(接地側) → スイッチ以外の「照明・コンセント」へ全部つなぐ'}
          {step === 2 && '② 黒(非接地側) → 「スイッチとコンセント」へつなぐ（黒は共有！）'}
          {step === 3 && '③ 返り線(赤) → スイッチから照明へ！これでスイッチ+コンセントは計3本'}
        </text>
      </svg>
    </div>
  );
}

export function OutletPolarityAnimation({ cardId }: { cardId?: string }) {
  const [view, setView] = useState<'outlet' | 'lamp'>(cardId === 'rs-011' ? 'lamp' : 'outlet');

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">白線（安全な0V）の接続ルール</span>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setView('outlet')} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${view === 'outlet' ? 'bg-sol-blue/15 text-sol-blue-ink ring-1 ring-sol-blue/40' : 'bg-sol-base2 text-sol-base00 ring-1 ring-sol-border'}`}>
            コンセント(W)
          </button>
          <button type="button" onClick={() => setView('lamp')} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${view === 'lamp' ? 'bg-sol-yellow/18 text-sol-yellow-ink ring-1 ring-sol-yellow/40' : 'bg-sol-base2 text-sol-base00 ring-1 ring-sol-border'}`}>
            ランプレセプタクル
          </button>
        </div>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="コンセントとランプレセプタクルの白黒極性図解">
        {view === 'outlet' ? (
          <>
            <rect x="34" y="28" width="124" height="96" rx="12" fill="#fdf6e3" stroke="#d8d0ba" strokeWidth="1.5" />
            <text x="96" y="46" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="800">表側（正面）</text>
            <rect x="64" y="56" width="10" height="44" rx="2" fill="#268bd2" className="animate-pulse-glow" />
            <text x="69" y="114" textAnchor="middle" fill="#1c6fa8" fontSize="9.5" fontWeight="900">長い穴(9mm)</text>
            <rect x="118" y="64" width="10" height="30" rx="2" fill="#073642" />
            <text x="123" y="114" textAnchor="middle" fill="#586e75" fontSize="9" fontWeight="700">短い(7mm)</text>

            <rect x="202" y="28" width="124" height="96" rx="12" fill="#fdf6e3" stroke="#93a1a1" strokeWidth="2" />
            <text x="264" y="46" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="800">裏側（差込口）</text>
            <circle cx="294" cy="78" r="10" fill="#ffffff" stroke="#268bd2" strokeWidth="2.5" />
            <text x="294" y="82" textAnchor="middle" fill="#073642" fontSize="11" fontWeight="900">W</text>
            <text x="294" y="106" textAnchor="middle" fill="#1c6fa8" fontSize="9.5" fontWeight="800">白線(0V)</text>
            <circle cx="234" cy="78" r="10" fill="#073642" stroke="#586e75" strokeWidth="2" />
            <text x="234" y="106" textAnchor="middle" fill="#586e75" fontSize="9.5">黒線(100V)</text>
            <text x="180" y="148" textAnchor="middle" fill="#1c6fa8" fontSize="10" fontWeight="700">
              表は「左の長い穴」・裏は「W」刻印に白線（接地側）を挿す！
            </text>
          </>
        ) : (
          <>
            <circle cx="180" cy="76" r="46" fill="#fdf6e3" stroke="#93a1a1" strokeWidth="2" />
            <circle cx="180" cy="76" r="28" fill="none" stroke="#93a1a1" strokeWidth="6" strokeDasharray="6 3" />
            <circle cx="180" cy="76" r="11" fill="#b58900" />
            <circle cx="88" cy="64" r="12" fill="#fdf6e3" stroke="#268bd2" strokeWidth="3" className="animate-pulse-glow" />
            <text x="88" y="92" textAnchor="middle" fill="#1c6fa8" fontSize="10" fontWeight="800">銀ねじ＝白線</text>
            <line x1="100" y1="64" x2="150" y2="64" stroke="#657b83" strokeWidth="5" />
            <line x1="100" y1="64" x2="150" y2="64" stroke="#ffffff" strokeWidth="2.5" />
            <circle cx="272" cy="64" r="12" fill="#e5b82e" stroke="#8a6600" strokeWidth="2.5" />
            <text x="272" y="92" textAnchor="middle" fill="#8a6600" fontSize="10" fontWeight="800">金ねじ＝黒線</text>
            <line x1="260" y1="64" x2="191" y2="76" stroke="#073642" strokeWidth="3" />
            <text x="180" y="148" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
              指が触れやすい外側の受金ねじ部（銀色）を安全な0V（白線）に！
            </text>
          </>
        )}
      </svg>
    </div>
  );
}

export function PilotLampModesAnimation() {
  const [swOn, setSwOn] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">スイッチ連動の違いを一発比較</span>
        <button
          type="button"
          onClick={() => setSwOn((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
            swOn
              ? 'bg-sol-orange text-sol-base3'
              : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'
          }`}
        >
          スイッチ: {swOn ? 'ON' : 'OFF'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="パイロットランプ同時点滅と常時点灯の比較">
        <rect x="16" y="20" width="156" height="114" rx="12" fill="#fdf6e3" stroke={swOn ? '#b58900' : '#d8d0ba'} strokeWidth="1.5" />
        <text x="94" y="40" textAnchor="middle" fill="#8a6600" fontSize="11" fontWeight="800">同時点滅（スイッチ先）</text>
        <circle cx="62" cy="84" r="16" fill={swOn ? '#dc322f' : '#eee8d5'} stroke="#dc322f" strokeWidth="2" className={swOn ? 'animate-pulse-glow' : ''} />
        <text x="62" y="88" textAnchor="middle" fill={swOn ? '#fdf6e3' : '#657b83'} fontSize="9.5" fontWeight="800">PL</text>
        <circle cx="126" cy="84" r="16" fill={swOn ? '#f5d76e' : '#eee8d5'} stroke="#b58900" strokeWidth="2" />
        <text x="126" y="88" textAnchor="middle" fill={swOn ? '#073642' : '#657b83'} fontSize="9.5" fontWeight="800">照明</text>
        <text x="94" y="122" textAnchor="middle" fill="#586e75" fontSize="9.5">照明と並列（一緒にON/OFF）</text>

        <rect x="188" y="20" width="156" height="114" rx="12" fill="#fdf6e3" stroke="#859900" strokeWidth="1.5" />
        <text x="266" y="40" textAnchor="middle" fill="#5d6e00" fontSize="11" fontWeight="800">常時点灯（電源直結）</text>
        <circle cx="234" cy="84" r="16" fill="#859900" stroke="#5d6e00" strokeWidth="2" className="animate-pulse-glow" />
        <text x="234" y="88" textAnchor="middle" fill="#fdf6e3" fontSize="9.5" fontWeight="900">PL</text>
        <circle cx="298" cy="84" r="16" fill={swOn ? '#f5d76e' : '#eee8d5'} stroke="#b58900" strokeWidth="2" />
        <text x="298" y="88" textAnchor="middle" fill={swOn ? '#073642' : '#657b83'} fontSize="9.5" fontWeight="800">照明</text>
        <text x="266" y="122" textAnchor="middle" fill="#586e75" fontSize="9.5">電源黒・白に直結（常に点灯）</text>

        <text x="180" y="153" textAnchor="middle" fill="#586e75" fontSize="10" fontWeight="700">
          同時点滅＝負荷と同じ場所、常時点灯＝コンセントと同じ電源直結！
        </text>
      </svg>
    </div>
  );
}

export function NonojiBendAnimation() {
  const [clockwise, setClockwise] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sol-base01">
          <RotateCw className="h-3.5 w-3.5 text-sol-orange" />
          ねじは右（時計回り）に締まる
        </span>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setClockwise(true)}
            className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
              clockwise
                ? 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/45'
                : 'bg-sol-base2 text-sol-base00 ring-1 ring-sol-border'
            }`}
          >
            時計回り（OK）
          </button>
          <button
            type="button"
            onClick={() => setClockwise(false)}
            className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
              !clockwise
                ? 'bg-sol-red/15 text-sol-red-ink ring-1 ring-sol-red/45'
                : 'bg-sol-base2 text-sol-base00 ring-1 ring-sol-border'
            }`}
          >
            反時計回り（NG）
          </button>
        </div>
      </div>

      <svg viewBox="0 0 360 175" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="のの字曲げの時計回りと反時計回りの比較">
        <rect x="95" y="24" width="170" height="114" rx="16" fill="#fdf6e3" stroke={clockwise ? '#859900' : '#dc322f'} strokeWidth="2" />
        {clockwise ? (
          <path d="M 122 152 L 154 114 C 138 92, 146 52, 180 52 C 214 52, 222 96, 196 112" fill="none" stroke="#cb4b16" strokeWidth="8" strokeLinecap="round" />
        ) : (
          <path d="M 238 152 L 206 114 C 226 90, 214 48, 180 48 C 142 48, 132 96, 162 118" fill="none" stroke="#dc322f" strokeWidth="8" strokeLinecap="round" />
        )}
        <circle cx="180" cy="82" r="22" fill="#d8d0ba" stroke="#657b83" strokeWidth="2" />
        <line x1="168" y1="82" x2="192" y2="82" stroke="#073642" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="180" y1="70" x2="180" y2="94" stroke="#073642" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M 150 42 A 44 44 0 0 1 215 46" fill="none" stroke="#268bd2" strokeWidth="3" className="animate-current-flow" />
        <polygon points="219,50 207,49 216,40" fill="#268bd2" />
        <text x="180" y="34" textAnchor="middle" fill="#1c6fa8" fontSize="10" fontWeight="700">ドライバー右回転 →</text>
        <text x="180" y="162" textAnchor="middle" fill={clockwise ? '#5d6e00' : '#b92724'} fontSize="11" fontWeight="800">
          {clockwise ? 'OK：ねじと一緒に巻き込まれてギュッと締まる！' : 'NG（欠陥）：ねじの回転で輪が外に押し広げられる！'}
        </text>
      </svg>
    </div>
  );
}
