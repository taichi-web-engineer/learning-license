import { useState } from 'react';
import { Zap } from 'lucide-react';

export function ClampMeterAnimation() {
  const [mode, setMode] = useState<'load' | 'leak'>('load');

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">挟む本数で測れるものが変わる！</span>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setMode('load')} className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${mode === 'load' ? 'bg-sol-orange text-sol-base3' : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'}`}>
            1本挟み（負荷電流）
          </button>
          <button type="button" onClick={() => setMode('leak')} className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${mode === 'leak' ? 'bg-sol-red/15 text-sol-red-ink ring-1 ring-sol-red/40' : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'}`}>
            2本挟み（漏れ電流）
          </button>
        </div>
      </div>

      <svg viewBox="0 0 360 175" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="クランプメータの1本挟みと2本挟みの比較">
        <line x1="25" y1="58" x2="335" y2="58" stroke="#586e75" strokeWidth="6" />
        <line x1="25" y1="58" x2="335" y2="58" stroke="#cb4b16" strokeWidth="3" className="animate-current-flow-fast" />
        <text x="58" y="45" fill="#cb4b16" fontSize="10" fontWeight="700">行き 10.0A →</text>
        <line x1="25" y1="102" x2="335" y2="102" stroke="#93a1a1" strokeWidth="6" />
        <line x1="25" y1="102" x2="335" y2="102" stroke="#268bd2" strokeWidth="3" className="animate-current-flow-reverse" />
        <text x="58" y="124" fill="#1c6fa8" fontSize="10" fontWeight="700">
          {mode === 'load' ? '← 帰り 10.0A' : '← 帰り 9.985A（漏電で差分発生）'}
        </text>
        <rect x="164" y="38" width="42" height={mode === 'load' ? 40 : 84} rx="16" fill="none" stroke="#dc322f" strokeWidth="6" style={{ transition: 'height 260ms ease' }} />
        <rect x="235" y="34" width="106" height="96" rx="12" fill="#fdf6e3" stroke="#93a1a1" strokeWidth="2" />
        <rect x="247" y="46" width="82" height="36" rx="6" fill="#e7eed0" stroke="#859900" strokeWidth="1.5" />
        <text x="288" y="70" textAnchor="middle" fill="#073642" fontSize="16" fontFamily="monospace" fontWeight="800">
          {mode === 'load' ? '10.0 A' : '15 mA'}
        </text>
        <text x="288" y="102" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">{mode === 'load' ? '負荷電流を表示' : '漏れ電流を検出！'}</text>
        <text x="288" y="118" textAnchor="middle" fill="#657b83" fontSize="9">{mode === 'load' ? '電線を切らずに測定' : '行き帰りの差分だけ測る'}</text>
        <text x="180" y="160" textAnchor="middle" fill="#073642" fontSize="10.5" fontWeight="700">
          {mode === 'load' ? '1本だけ挟む → その電線に流れる電流がそのまま読める' : '往復2本をまとめて挟む → 正常なら0mA、漏電があると差分が出る'}
        </text>
      </svg>
    </div>
  );
}

export function MeggerTestAnimation({ cardId }: { cardId?: string }) {
  const initialIdx: 0 | 1 | 2 = cardId === 'law-002' ? 1 : 0;
  const [voltageIdx, setVoltageIdx] = useState<0 | 1 | 2>(initialIdx);
  const cases = [
    { label: '家庭100V', testV: 'DC 125V', limit: '0.1 MΩ 以上', cond: '対地150V以下' },
    { label: '三相200V', testV: 'DC 250V', limit: '0.2 MΩ 以上', cond: '300V以下・対地150V超' },
    { label: '低圧400V', testV: 'DC 500V', limit: '0.4 MΩ 以上', cond: '300V超' },
  ];
  const cur = cases[voltageIdx];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[11px] font-bold text-sol-base01">必ず停電（ブレーカーOFF）→直流印加！</span>
        <div className="flex gap-1">
          {cases.map((c, idx) => (
            <button
              key={c.label}
              type="button"
              onClick={() => setVoltageIdx(idx as 0 | 1 | 2)}
              className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                voltageIdx === idx
                  ? 'bg-sol-base02 text-sol-base3'
                  : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="絶縁抵抗計メガーの測定手順と基準値">
        <rect x="20" y="30" width="76" height="86" rx="10" fill="#fdf6e3" stroke="#dc322f" strokeWidth="2" />
        <text x="58" y="54" textAnchor="middle" fill="#b92724" fontSize="10" fontWeight="800">1. 元栓OFF</text>
        <rect x="38" y="64" width="40" height="22" rx="5" fill="#fae6e5" stroke="#dc322f" strokeWidth="1.5" />
        <text x="58" y="79" textAnchor="middle" fill="#b92724" fontSize="10" fontWeight="900">OFF</text>
        <text x="58" y="106" textAnchor="middle" fill="#657b83" fontSize="9">無電圧確認</text>

        <rect x="122" y="24" width="110" height="98" rx="12" fill="#fdf6e3" stroke="#268bd2" strokeWidth="2" />
        <text x="177" y="45" textAnchor="middle" fill="#1c6fa8" fontSize="10.5" fontWeight="800">メガー（直流）</text>
        <rect x="136" y="54" width="82" height="32" rx="6" fill="#e7eed0" stroke="#859900" strokeWidth="1.5" />
        <text x="177" y="75" textAnchor="middle" fill="#5d6e00" fontSize="13" fontWeight="900">{cur.limit}</text>
        <text x="177" y="104" textAnchor="middle" fill="#8a6600" fontSize="10" fontWeight="700">測定圧: {cur.testV}</text>

        <path d="M 232 62 L 288 62" fill="none" stroke="#dc322f" strokeWidth="3" className="animate-current-flow" />
        <path d="M 232 94 L 288 94" fill="none" stroke="#859900" strokeWidth="3" />
        <text x="260" y="55" textAnchor="middle" fill="#b92724" fontSize="9">L(電線)</text>
        <text x="260" y="109" textAnchor="middle" fill="#5d6e00" fontSize="9">E(アース)</text>

        <rect x="288" y="34" width="54" height="82" rx="10" fill="#fdf6e3" stroke="#859900" strokeWidth="2" />
        <text x="315" y="68" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="800">絶縁壁</text>
        <text x="315" y="88" textAnchor="middle" fill="#5d6e00" fontSize="9.5" fontWeight="800">漏れなし!</text>

        <text x="180" y="148" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          {cur.cond} → {cur.limit}（0.1 → 0.2 → 0.4 と倍々で暗記！）
        </text>
      </svg>
    </div>
  );
}

export function EarthTesterEpcAnimation() {
  const [testing, setTesting] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">E − P − C を一直線に約10mずつ！</span>
        <button type="button" onClick={() => setTesting((v) => !v)} className="rounded-xl bg-sol-green/15 px-3 py-1 text-xs font-bold text-sol-green-ink ring-1 ring-sol-green/40">
          {testing ? '交流測定中 (AC)' : '測定開始'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="接地抵抗計のE・P・C補助接地極10m配置">
        <line x1="18" y1="112" x2="342" y2="112" stroke="#657b83" strokeWidth="2" />
        <rect x="18" y="112" width="324" height="24" fill="#d8d0ba" opacity="0.65" />

        <rect x="130" y="14" width="100" height="36" rx="8" fill="#fdf6e3" stroke="#268bd2" strokeWidth="2" />
        <text x="180" y="36" textAnchor="middle" fill="#1c6fa8" fontSize="10.5" fontWeight="800">アーステスタ(AC)</text>

        <path d="M 145 50 L 58 96" fill="none" stroke="#859900" strokeWidth="2.5" className={testing ? 'animate-current-flow' : ''} />
        <path d="M 180 50 L 180 96" fill="none" stroke="#b58900" strokeWidth="2.5" className={testing ? 'animate-current-flow' : ''} />
        <path d="M 215 50 L 302 96" fill="none" stroke="#dc322f" strokeWidth="2.5" className={testing ? 'animate-current-flow' : ''} />

        <line x1="58" y1="92" x2="58" y2="132" stroke="#859900" strokeWidth="5" strokeLinecap="round" />
        <text x="58" y="84" textAnchor="middle" fill="#5d6e00" fontSize="11" fontWeight="900">E (対象)</text>
        <line x1="180" y1="92" x2="180" y2="132" stroke="#b58900" strokeWidth="5" strokeLinecap="round" />
        <text x="180" y="84" textAnchor="middle" fill="#8a6600" fontSize="11" fontWeight="900">P (電位)</text>
        <line x1="302" y1="92" x2="302" y2="132" stroke="#dc322f" strokeWidth="5" strokeLinecap="round" />
        <text x="302" y="84" textAnchor="middle" fill="#b92724" fontSize="11" fontWeight="900">C (電流)</text>

        <text x="119" y="128" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="800">← 約10m →</text>
        <text x="241" y="128" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="800">← 約10m →</text>

        <text x="180" y="154" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          被測定極Eから一直線に約10m間隔で「E(緑) − P(黄) − C(赤)」を打つ！
        </text>
      </svg>
    </div>
  );
}

export function MotorReverseAnimation() {
  const [swapped, setSwapped] = useState(false);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">3本のうち「2本」を入れ替えると逆転！</span>
        <button
          type="button"
          onClick={() => setSwapped((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
            swapped
              ? 'bg-sol-violet/15 text-sol-violet ring-1 ring-sol-violet/45'
              : 'bg-sol-blue/12 text-sol-blue-ink ring-1 ring-sol-blue/35'
          }`}
        >
          {swapped ? 'SとTを入れ替え中（逆転 ↺）' : '通常接続 R-S-T（正転 ↻）'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="三相モーターの2本入替による逆転アニメーション">
        <line x1="36" y1="44" x2="215" y2="44" stroke="#dc322f" strokeWidth="3.5" className="animate-current-flow-fast" />
        <text x="22" y="48" fill="#b92724" fontSize="11" fontWeight="900">R</text>
        {swapped ? (
          <>
            <path d="M 36 80 L 105 80 L 155 116 L 215 116" fill="none" stroke="#586e75" strokeWidth="3.5" className="animate-current-flow-fast" />
            <path d="M 36 116 L 105 116 L 155 80 L 215 80" fill="none" stroke="#268bd2" strokeWidth="3.5" className="animate-current-flow-fast" />
          </>
        ) : (
          <>
            <line x1="36" y1="80" x2="215" y2="80" stroke="#586e75" strokeWidth="3.5" className="animate-current-flow-fast" />
            <line x1="36" y1="116" x2="215" y2="116" stroke="#268bd2" strokeWidth="3.5" className="animate-current-flow-fast" />
          </>
        )}
        <text x="22" y="84" fill="#586e75" fontSize="11" fontWeight="900">S</text>
        <text x="22" y="120" fill="#1c6fa8" fontSize="11" fontWeight="900">T</text>

        <circle cx="272" cy="80" r="42" fill="#fdf6e3" stroke={swapped ? '#6c71c4' : '#268bd2'} strokeWidth="3" />
        <text x="272" y="76" textAnchor="middle" fill="#073642" fontSize="14" fontWeight="900">3φ M</text>
        <text x="272" y="96" textAnchor="middle" fill={swapped ? '#6c71c4' : '#1c6fa8'} fontSize="12" fontWeight="900">
          {swapped ? '↺ 逆転' : '↻ 正転'}
        </text>

        <text x="180" y="150" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          任意の2本を入れ替えるだけ！（3本全部ずらすと元の回転方向のまま）
        </text>
      </svg>
    </div>
  );
}

export function MetalConduitEddyAnimation() {
  const [samePipe, setSamePipe] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">交流＋金属管の重要ルール</span>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setSamePipe(true)} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${samePipe ? 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/45' : 'bg-sol-base2 text-sol-base00 ring-1 ring-sol-border'}`}>
            同一管（OK）
          </button>
          <button type="button" onClick={() => setSamePipe(false)} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${!samePipe ? 'bg-sol-red/15 text-sol-red-ink ring-1 ring-sol-red/45' : 'bg-sol-base2 text-sol-base00 ring-1 ring-sol-border'}`}>
            別々の管（NG・発熱！）
          </button>
        </div>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="金属管に同一回路の往復電線を収める理由">
        {samePipe ? (
          <>
            <rect x="65" y="42" width="230" height="68" rx="18" fill="#fdf6e3" stroke="#859900" strokeWidth="3" />
            <line x1="25" y1="64" x2="335" y2="64" stroke="#cb4b16" strokeWidth="4" className="animate-current-flow-fast" />
            <line x1="25" y1="88" x2="335" y2="88" stroke="#268bd2" strokeWidth="4" className="animate-current-flow-reverse" />
            <text x="180" y="32" textAnchor="middle" fill="#5d6e00" fontSize="11" fontWeight="800">行きと帰りの磁界が打ち消し合う → 発熱ゼロ！</text>
          </>
        ) : (
          <>
            <rect x="65" y="24" width="230" height="40" rx="14" fill="#fae6e5" stroke="#dc322f" strokeWidth="3" className="animate-pulse-glow" />
            <line x1="25" y1="44" x2="335" y2="44" stroke="#cb4b16" strokeWidth="4" className="animate-current-flow-fast" />
            <rect x="65" y="82" width="230" height="40" rx="14" fill="#fae6e5" stroke="#dc322f" strokeWidth="3" className="animate-pulse-glow" />
            <line x1="25" y1="102" x2="335" y2="102" stroke="#268bd2" strokeWidth="4" className="animate-current-flow-reverse" />
            <text x="180" y="77" textAnchor="middle" fill="#b92724" fontSize="11" fontWeight="900">IH調理器のように電磁誘導（渦電流）で金属管が発熱！</text>
          </>
        )}
        <text x="180" y="150" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          同一回路の全電線（往復2本・三相3本）は必ず同じ1本の金属管へ！
        </text>
      </svg>
    </div>
  );
}

export function GroundingDClassAnimation() {
  const [leaking, setLeaking] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sol-base01">
          <Zap className="h-3.5 w-3.5 text-sol-green-ink" />
          アース線（100Ω以下）が感電を防ぐ仕組み
        </span>
        <button
          type="button"
          onClick={() => setLeaking((v) => !v)}
          className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
            leaking
              ? 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/40'
              : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'
          }`}
        >
          {leaking ? '漏電発生中（アースで保護）' : '通常時（漏電なし）'}
        </button>
      </div>

      <svg viewBox="0 0 360 175" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="D種接地工事で漏電電流を大地へ逃がすアニメーション">
        <rect x="30" y="32" width="110" height="82" rx="12" fill="#fdf6e3" stroke={leaking ? '#cb4b16' : '#93a1a1'} strokeWidth="2.5" />
        <circle cx="85" cy="73" r="24" fill="#eee8d5" stroke="#657b83" strokeWidth="2" />
        <text x="85" y="25" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">洗濯機などの金属外箱</text>
        {leaking && <text x="85" y="77" textAnchor="middle" fill="#cb4b16" fontSize="10" fontWeight="900">漏電！</text>}
        <path d="M 85 114 L 85 142 L 185 142" fill="none" stroke="#859900" strokeWidth="5" strokeLinecap="round" />
        {leaking && <path d="M 85 114 L 85 142 L 185 142" fill="none" stroke="#fdf6e3" strokeWidth="2.5" className="animate-current-flow-fast" />}
        <text x="135" y="134" textAnchor="middle" fill="#5d6e00" fontSize="10" fontWeight="800">アース線（100Ω以下）</text>
        <line x1="185" y1="130" x2="185" y2="146" stroke="#5d6e00" strokeWidth="3" />
        <line x1="171" y1="146" x2="199" y2="146" stroke="#5d6e00" strokeWidth="3" />
        <line x1="176" y1="152" x2="194" y2="152" stroke="#5d6e00" strokeWidth="2.5" />
        <line x1="181" y1="158" x2="189" y2="158" stroke="#5d6e00" strokeWidth="2" />
        <line x1="140" y1="73" x2="248" y2="73" stroke="#93a1a1" strokeWidth="2" strokeDasharray="4 4" />
        <circle cx="274" cy="54" r="12" fill="#fdf6e3" stroke="#586e75" strokeWidth="2" />
        <path d="M 274 66 L 274 108 M 252 80 L 296 80 M 274 108 L 260 132 M 274 108 L 288 132" stroke="#586e75" strokeWidth="3" strokeLinecap="round" />
        <text x="274" y="148" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">人体（数千Ω）</text>
        <text x="274" y="162" textAnchor="middle" fill="#5d6e00" fontSize="10" fontWeight="800">抵抗が大きいのでほぼ流れない！</text>
      </svg>
    </div>
  );
}

export function ElcbTripAnimation() {
  const [tripped, setTripped] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">「0.5秒以内のELCB → 500Ω以下」</span>
        <button type="button" onClick={() => setTripped((v) => !v)} className="rounded-xl bg-sol-yellow/18 px-3 py-1 text-xs font-bold text-sol-yellow-ink ring-1 ring-sol-yellow/40">
          {tripped ? '0.5秒以内に遮断完了！' : '漏電を発生させる'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="漏電遮断器の0.5秒遮断と500Ω緩和">
        <rect x="24" y="30" width="112" height="92" rx="12" fill="#fdf6e3" stroke={tripped ? '#859900' : '#cb4b16'} strokeWidth="2" />
        <text x="80" y="54" textAnchor="middle" fill="#073642" fontSize="11" fontWeight="800">漏電遮断器</text>
        <rect x="52" y="66" width="56" height="24" rx="6" fill={tripped ? '#e7eed0' : '#f7e6c4'} />
        <text x="80" y="82" textAnchor="middle" fill={tripped ? '#5d6e00' : '#8a6600'} fontSize="11" fontWeight="900">
          {tripped ? 'OFF (遮断)' : 'ON (通電)'}
        </text>
        <text x="80" y="110" textAnchor="middle" fill="#657b83" fontSize="9.5">動作時間 0.5秒以内</text>

        <line x1="136" y1="76" x2="216" y2="76" stroke={tripped ? '#93a1a1' : '#cb4b16'} strokeWidth="3.5" className={!tripped ? 'animate-current-flow-fast' : ''} />

        <rect x="216" y="30" width="120" height="92" rx="12" fill="#fdf6e3" stroke="#268bd2" strokeWidth="2" />
        <text x="276" y="56" textAnchor="middle" fill="#1c6fa8" fontSize="10.5" fontWeight="800">C種・D種とも緩和</text>
        <text x="276" y="86" textAnchor="middle" fill="#cb4b16" fontSize="20" fontWeight="900">500 Ω以下</text>
        <text x="276" y="108" textAnchor="middle" fill="#586e75" fontSize="9.5">水気ある電動機は必須!</text>

        <text x="180" y="148" textAnchor="middle" fill="#5d6e00" fontSize="10" fontWeight="700">
          「0.5秒で500Ω」！即遮断できるから接地抵抗の基準が緩くなる
        </text>
      </svg>
    </div>
  );
}

export function AmpacityDeratingAnimation() {
  const [wires, setWires] = useState<3 | 4 | 5>(3);
  const coef = wires === 3 ? 0.7 : wires === 4 ? 0.63 : 0.56;
  const baseA = 35;
  const resultA = Math.floor(baseA * coef);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[11px] font-bold text-sol-base01">管に詰め込むほど熱がこもる！</span>
        <div className="flex gap-1">
          {([3, 4, 5] as const).map((n) => (
            <button key={n} type="button" onClick={() => setWires(n)} className={`rounded-lg px-2 py-1 text-[11px] font-bold ${wires === n ? 'bg-sol-base02 text-sol-base3' : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'}`}>
              {n === 5 ? '5〜6本' : `${n}本`}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="電線管の本数による電流減少係数シミュレータ">
        <circle cx="96" cy="78" r="46" fill={wires === 5 ? '#fae6e5' : wires === 4 ? '#f7e6c4' : '#fdf6e3'} stroke={wires === 5 ? '#dc322f' : wires === 4 ? '#cb4b16' : '#268bd2'} strokeWidth="4" />
        {Array.from({ length: wires }).map((_, idx) => {
          const angle = (idx / wires) * Math.PI * 2 - Math.PI / 2;
          const cx = 96 + Math.cos(angle) * 20;
          const cy = 78 + Math.sin(angle) * 20;
          return <circle key={idx} cx={cx} cy={cy} r="10" fill="#cb4b16" stroke="#f5d76e" strokeWidth="2" />;
        })}
        <text x="96" y="142" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          電線管断面（{wires === 5 ? '5〜6本' : `${wires}本`}）
        </text>

        <rect x="172" y="24" width="166" height="106" rx="12" fill="#fdf6e3" stroke="#d8d0ba" strokeWidth="1.5" />
        <text x="255" y="46" textAnchor="middle" fill="#657b83" fontSize="10" fontWeight="700">減少係数（7→63→56）</text>
        <text x="255" y="74" textAnchor="middle" fill="#cb4b16" fontSize="22" fontWeight="900">× {coef.toFixed(2)}</text>
        <text x="255" y="98" textAnchor="middle" fill="#1c6fa8" fontSize="10.5" fontWeight="700">
          例) 2.0mm(35A) × {coef.toFixed(2)} = {(baseA * coef).toFixed(2)}
        </text>
        <text x="255" y="118" textAnchor="middle" fill="#5d6e00" fontSize="11.5" fontWeight="900">
          → 切捨て {resultA} A（安全側！）
        </text>

        <text x="180" y="156" textAnchor="middle" fill="#586e75" fontSize="9.5" fontWeight="700">
          単線許容電流：1.6mm=27A / 2.0mm=35A / 2.6mm=48A
        </text>
      </svg>
    </div>
  );
}

export function ParallelResistanceAnimation() {
  const [branches, setBranches] = useState<1 | 2 | 3>(2);
  const rTotal = branches === 1 ? '6 Ω' : branches === 2 ? '3 Ω（半分！）' : '2 Ω（1/3！）';

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">水道管を並列に増やすと流れやすい！</span>
        <div className="flex gap-1">
          {([1, 2, 3] as const).map((b) => (
            <button key={b} type="button" onClick={() => setBranches(b)} className={`rounded-lg px-2 py-1 text-[11px] font-bold ${branches === b ? 'bg-sol-blue text-sol-base3' : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'}`}>
              6Ω×{b}本
            </button>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="並列抵抗の合成抵抗が小さくなる水流アナロジー">
        <line x1="20" y1="78" x2="72" y2="78" stroke="#268bd2" strokeWidth="5" className="animate-current-flow-fast" />
        <line x1="268" y1="78" x2="340" y2="78" stroke="#268bd2" strokeWidth="5" className="animate-current-flow-fast" />
        <line x1="72" y1="34" x2="72" y2="122" stroke="#268bd2" strokeWidth="3" />
        <line x1="268" y1="34" x2="268" y2="122" stroke="#268bd2" strokeWidth="3" />

        {[34, 78, 122].slice(0, branches).map((y) => (
          <g key={y}>
            <line x1="72" y1={y} x2="268" y2={y} stroke="#268bd2" strokeWidth="3.5" className="animate-current-flow-fast" />
            <rect x="135" y={y - 12} width="70" height="24" rx="6" fill="#fdf6e3" stroke="#b58900" strokeWidth="2" />
            <text x="170" y={y + 4} textAnchor="middle" fill="#8a6600" fontSize="11" fontWeight="800">
              6 Ω
            </text>
          </g>
        ))}

        <text x="180" y="152" textAnchor="middle" fill="#5d6e00" fontSize="11" fontWeight="900">
          合成抵抗 ＝ {rTotal}（同じRをn本並列 → R ÷ n！ 2本なら 和分の積）
        </text>
      </svg>
    </div>
  );
}

export function WireResistanceDimAnimation() {
  const [doubled, setDoubled] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">長さ2倍(×2) × 直径2倍(面積4倍 → ×1/4)</span>
        <button type="button" onClick={() => setDoubled((v) => !v)} className="rounded-xl bg-sol-yellow/18 px-3 py-1 text-xs font-bold text-sol-yellow-ink ring-1 ring-sol-yellow/40">
          {doubled ? '長さ2倍・直径2倍（抵抗 1/2倍）' : '元の電線（抵抗 1倍）'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="電線の長さと直径が抵抗に与える影響">
        <rect
          x="40"
          y={doubled ? 42 : 58}
          width={doubled ? 220 : 110}
          height={doubled ? 52 : 26}
          rx="10"
          fill="#cb4b16"
          stroke="#8a6600"
          strokeWidth="2.5"
          style={{ transition: 'all 300ms ease' }}
        />
        <ellipse
          cx={doubled ? 260 : 150}
          cy={doubled ? 68 : 71}
          rx={doubled ? 14 : 8}
          ry={doubled ? 26 : 13}
          fill="#e5b82e"
          stroke="#8a6600"
          strokeWidth="2"
          style={{ transition: 'all 300ms ease' }}
        />
        <text x="180" y="28" textAnchor="middle" fill="#073642" fontSize="11" fontWeight="800">
          {doubled ? '長さ 2L（抵抗×2）／ 直径 2D → 断面積 4倍（抵抗×1/4）' : '元の長さ L・直径 D（断面積 1倍）'}
        </text>
        <text x="180" y="130" textAnchor="middle" fill="#5d6e00" fontSize="15" fontWeight="900">
          {doubled ? '2 ÷ 4 ＝ 1/2 倍（0.5倍）！' : '基準抵抗 ＝ 1 倍'}
        </text>
        <text x="180" y="152" textAnchor="middle" fill="#586e75" fontSize="10">
          公式 R ∝ L / D²（直径は2乗で効く！）
        </text>
      </svg>
    </div>
  );
}

export function SinglePhase2vs3Animation({ cardId }: { cardId?: string }) {
  const [system, setSystem] = useState<'2w' | '3w'>(cardId === 'calc-006' ? '2w' : '3w');

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">2線式(往復2本) vs 3線式(中性線0A)</span>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setSystem('2w')} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${system === '2w' ? 'bg-sol-orange text-sol-base3' : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'}`}>
            単相2線式 (×2)
          </button>
          <button type="button" onClick={() => setSystem('3w')} className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${system === '3w' ? 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/45' : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'}`}>
            単相3線式 (0A)
          </button>
        </div>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="単相2線式と単相3線式の電圧降下比較">
        {system === '2w' ? (
          <>
            <line x1="34" y1="48" x2="290" y2="48" stroke="#cb4b16" strokeWidth="4" className="animate-current-flow-fast" />
            <line x1="34" y1="102" x2="290" y2="102" stroke="#268bd2" strokeWidth="4" className="animate-current-flow-reverse" />
            <rect x="275" y="42" width="56" height="66" rx="8" fill="#fdf6e3" stroke="#b58900" strokeWidth="2" />
            <text x="303" y="79" textAnchor="middle" fill="#8a6600" fontSize="11" fontWeight="800">負荷</text>
            <text x="160" y="38" textAnchor="middle" fill="#cb4b16" fontSize="10" fontWeight="700">行き 20A →（抵抗 r=0.1Ω）</text>
            <text x="160" y="120" textAnchor="middle" fill="#1c6fa8" fontSize="10" fontWeight="700">← 帰り 20A（抵抗 r=0.1Ω）</text>
            <text x="180" y="148" textAnchor="middle" fill="#8a6600" fontSize="10.5" fontWeight="800">
              往復2本分！ 電圧降下 v = 2Ir = 4V ／ 電力損失 P = 2I²r = 80W
            </text>
          </>
        ) : (
          <>
            <line x1="34" y1="36" x2="290" y2="36" stroke="#dc322f" strokeWidth="3.5" className="animate-current-flow-fast" />
            <line x1="34" y1="78" x2="290" y2="78" stroke="#657b83" strokeWidth="3" strokeDasharray="4 4" />
            <line x1="34" y1="120" x2="290" y2="120" stroke="#073642" strokeWidth="3.5" className="animate-current-flow-reverse" />
            <text x="155" y="28" textAnchor="middle" fill="#b92724" fontSize="10" fontWeight="700">上 10A →</text>
            <text x="155" y="72" textAnchor="middle" fill="#5d6e00" fontSize="11" fontWeight="900">中性線：10A − 10A ＝ 0A（流れない！）</text>
            <text x="155" y="112" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">← 下 10A</text>
            <text x="180" y="150" textAnchor="middle" fill="#5d6e00" fontSize="10.5" fontWeight="800">
              平衡時は片道1本分だけ！ 電圧降下 v = Ir = 10×0.1 = 1V
            </text>
          </>
        )}
      </svg>
    </div>
  );
}

export function SinglePhase3WireBreakAnimation() {
  const [broken, setBroken] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">単相3線式（上10Ω・下30Ω）の電圧変化</span>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => setBroken(false)} className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${!broken ? 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/45' : 'bg-sol-base2 text-sol-base00 ring-1 ring-sol-border'}`}>
            正常時
          </button>
          <button type="button" onClick={() => setBroken(true)} className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${broken ? 'bg-sol-red/15 text-sol-red-ink ring-1 ring-sol-red/45' : 'bg-sol-base2 text-sol-base00 ring-1 ring-sol-border'}`}>
            中性線断線！
          </button>
        </div>
      </div>

      <svg viewBox="0 0 360 175" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="単相3線式の中性線断線による電圧不平衡アニメーション">
        <line x1="42" y1="36" x2="262" y2="36" stroke="#dc322f" strokeWidth="3.5" />
        <line x1="42" y1="36" x2="262" y2="36" stroke="#fdf6e3" strokeWidth="2" className="animate-current-flow" />
        {broken ? (
          <>
            <line x1="42" y1="88" x2="132" y2="88" stroke="#657b83" strokeWidth="3" />
            <line x1="176" y1="88" x2="262" y2="88" stroke="#657b83" strokeWidth="3" />
            <text x="154" y="93" textAnchor="middle" fill="#b92724" fontSize="15" fontWeight="900">✕ 断線</text>
          </>
        ) : (
          <line x1="42" y1="88" x2="262" y2="88" stroke="#657b83" strokeWidth="3.5" />
        )}
        <line x1="42" y1="140" x2="262" y2="140" stroke="#073642" strokeWidth="3.5" />
        <line x1="42" y1="140" x2="262" y2="140" stroke="#fdf6e3" strokeWidth="2" className="animate-current-flow-reverse" />
        <text x="26" y="66" textAnchor="middle" fill="#586e75" fontSize="10" fontWeight="700">100V</text>
        <text x="26" y="118" textAnchor="middle" fill="#586e75" fontSize="10" fontWeight="700">100V</text>
        <line x1="42" y1="36" x2="42" y2="140" stroke="#93a1a1" strokeWidth="2" strokeDasharray="3 3" />
        <line x1="262" y1="36" x2="262" y2="88" stroke="#657b83" strokeWidth="2.5" />
        <rect x="230" y="46" width="112" height="32" rx="8" fill="#fdf6e3" stroke={broken ? '#268bd2' : '#859900'} strokeWidth="2" />
        <text x="286" y="61" textAnchor="middle" fill="#586e75" fontSize="9.5">上側 10Ω</text>
        <text x="286" y="73" textAnchor="middle" fill={broken ? '#1c6fa8' : '#5d6e00'} fontSize="11" fontWeight="900">{broken ? '50V（暗い）' : '100V（正常）'}</text>
        <line x1="262" y1="88" x2="262" y2="140" stroke="#657b83" strokeWidth="2.5" />
        <rect x="230" y="98" width="112" height="32" rx="8" fill={broken ? '#fae6e5' : '#fdf6e3'} stroke={broken ? '#dc322f' : '#859900'} strokeWidth="2" className={broken ? 'animate-pulse-glow' : ''} />
        <text x="286" y="113" textAnchor="middle" fill="#586e75" fontSize="9.5">下側 30Ω</text>
        <text x="286" y="125" textAnchor="middle" fill={broken ? '#b92724' : '#5d6e00'} fontSize="11" fontWeight="900">{broken ? '150V（過電圧！）' : '100V（正常）'}</text>
        <text x="180" y="164" textAnchor="middle" fill={broken ? '#b92724' : '#5d6e00'} fontSize="10" fontWeight="700">
          {broken ? '200Vを 10Ω : 30Ω（1 : 3）で分圧 → 抵抗大の側に150V！' : '白線（中性線）があるので上下どちらも安定して100V'}
        </text>
      </svg>
    </div>
  );
}

export function AcImpedanceTriangleAnimation({ cardId }: { cardId?: string }) {
  const [improved, setImproved] = useState(cardId === 'wt-015');

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">電工2種の鉄板「3 : 4 : 5」三角形！</span>
        <button type="button" onClick={() => setImproved((v) => !v)} className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${improved ? 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/45' : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'}`}>
          {improved ? '進相コンデンサ並列（力率UP!）' : '進相コンデンサで力率改善を見る'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="インピーダンス3対4対5三角形と力率改善">
        <polygon
          points={improved ? '60,124 220,124 220,104' : '60,124 220,124 220,44'}
          fill={improved ? '#e7eed0' : '#fdf6e3'}
          stroke={improved ? '#859900' : '#b58900'}
          strokeWidth="3"
          style={{ transition: 'all 300ms ease' }}
        />
        <text x="140" y="140" textAnchor="middle" fill="#1c6fa8" fontSize="11" fontWeight="800">抵抗 R = 8 Ω（4の比）</text>
        <text x="275" y={improved ? 116 : 86} textAnchor="middle" fill="#b92724" fontSize="11" fontWeight="800">
          {improved ? 'X が縮小！' : 'X = 6 Ω（3の比）'}
        </text>
        <text x="122" y={improved ? 105 : 74} textAnchor="middle" fill="#8a6600" fontSize="12" fontWeight="900">
          {improved ? 'Z ≒ 8.1 Ω' : 'Z = 10 Ω（5の比）'}
        </text>

        <rect x="242" y="20" width="104" height="52" rx="10" fill="#fdf6e3" stroke="#d8d0ba" strokeWidth="1.5" />
        <text x="294" y="40" textAnchor="middle" fill="#657b83" fontSize="9.5">力率 cosθ = R/Z</text>
        <text x="294" y="61" textAnchor="middle" fill="#5d6e00" fontSize="15" fontWeight="900">
          {improved ? '98% に改善!' : '80% (0.8)'}
        </text>

        <text x="180" y="158" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          6 : 8 : 10 で即答！進相コンデンサを並列に入れるとXが打ち消され力率UP
        </text>
      </svg>
    </div>
  );
}
