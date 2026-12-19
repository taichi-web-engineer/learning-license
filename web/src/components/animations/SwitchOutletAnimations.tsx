import { useEffect, useState } from 'react';

export function HotaruSwitchAnimation() {
  const [lampOn, setLampOn] = useState(false);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">タップして部屋の状態を切替</span>
        <button
          type="button"
          onClick={() => setLampOn((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${
            lampOn
              ? 'bg-sol-orange text-sol-base3'
              : 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/40'
          }`}
        >
          {lampOn ? '照明 ON（部屋が明るい）' : '照明 OFF（部屋が暗い）'}
        </button>
      </div>

      <svg
        viewBox="0 0 360 175"
        className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border"
        role="img"
        aria-label="ホタルスイッチの動作アニメーション"
      >
        <rect x="8" y="8" width="344" height="159" rx="12" fill={lampOn ? '#fdf6e3' : '#073642'} />
        <path d="M 48 135 L 48 45 L 155 45" fill="none" stroke={lampOn ? '#b58900' : '#586e75'} strokeWidth="3" />
        <path d="M 205 45 L 305 45 L 305 135 L 225 135" fill="none" stroke={lampOn ? '#b58900' : '#586e75'} strokeWidth="3" />
        <path d="M 135 135 L 48 135" fill="none" stroke={lampOn ? '#b58900' : '#586e75'} strokeWidth="3" />
        {lampOn && (
          <>
            <path d="M 48 135 L 48 45 L 155 45" fill="none" stroke="#cb4b16" strokeWidth="3" className="animate-current-flow-fast" />
            <path d="M 205 45 L 305 45 L 305 135 L 225 135" fill="none" stroke="#cb4b16" strokeWidth="3" className="animate-current-flow-fast" />
          </>
        )}
        {!lampOn && (
          <path d="M 135 135 L 150 112 L 210 112 L 225 135" fill="none" stroke="#859900" strokeWidth="2.5" className="animate-current-flow" />
        )}
        <circle cx="48" cy="90" r="16" fill={lampOn ? '#eee8d5' : '#002b36'} stroke="#93a1a1" strokeWidth="2" />
        <text x="48" y="94" textAnchor="middle" fill={lampOn ? '#073642' : '#eee8d5'} fontSize="10" fontWeight="700">100V</text>
        {lampOn && <circle cx="180" cy="45" r="30" fill="#b58900" opacity="0.2" className="animate-pulse-glow" />}
        <circle cx="180" cy="45" r="18" fill={lampOn ? '#f5d76e' : '#002b36'} stroke={lampOn ? '#b58900' : '#657b83'} strokeWidth="2.5" />
        <text x="180" y="49" textAnchor="middle" fill={lampOn ? '#073642' : '#93a1a1'} fontSize="10" fontWeight="800">
          {lampOn ? '点灯' : '消灯'}
        </text>
        <rect x="130" y="96" width="100" height="58" rx="10" fill={lampOn ? '#eee8d5' : '#002b36'} stroke={lampOn ? '#b58900' : '#859900'} strokeWidth="2" />
        <rect x="162" y="106" width="36" height="9" rx="4.5" fill={lampOn ? '#d8d0ba' : '#859900'} className={!lampOn ? 'animate-pulse-glow' : ''} />
        <circle cx="148" cy="135" r="3.5" fill={lampOn ? '#586e75' : '#eee8d5'} />
        <circle cx="212" cy="135" r="3.5" fill={lampOn ? '#586e75' : '#eee8d5'} />
        <line x1="148" y1="135" x2={lampOn ? '212' : '206'} y2={lampOn ? '135' : '123'} stroke={lampOn ? '#cb4b16' : '#93a1a1'} strokeWidth="3" strokeLinecap="round" />
        <text x="180" y="164" textAnchor="middle" fill={lampOn ? '#586e75' : '#eee8d5'} fontSize="10" fontWeight="700">
          {lampOn ? '照明ON → ホタル消灯（確認表示灯Lと逆！）' : '照明OFF → 緑ホタル点灯で暗闇でも場所がわかる'}
        </text>
      </svg>
    </div>
  );
}

export function KakuninSwitchAnimation() {
  const [loadOn, setLoadOn] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">屋外灯・換気扇の消し忘れ防止！</span>
        <button
          type="button"
          onClick={() => setLoadOn((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${
            loadOn
              ? 'bg-sol-red/15 text-sol-red-ink ring-1 ring-sol-red/40'
              : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'
          }`}
        >
          {loadOn ? '換気扇・外灯 ON' : '換気扇・外灯 OFF'}
        </button>
      </div>

      <svg
        viewBox="0 0 360 175"
        className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border"
        role="img"
        aria-label="確認表示灯内蔵スイッチの動作アニメーション"
      >
        <path d="M 48 135 L 48 45 L 155 45" fill="none" stroke={loadOn ? '#dc322f' : '#93a1a1'} strokeWidth="3" />
        <path d="M 205 45 L 305 45 L 305 135 L 225 135" fill="none" stroke={loadOn ? '#dc322f' : '#93a1a1'} strokeWidth="3" />
        <path d="M 135 135 L 48 135" fill="none" stroke={loadOn ? '#dc322f' : '#93a1a1'} strokeWidth="3" />
        {loadOn && (
          <>
            <path d="M 48 135 L 48 45 L 155 45" fill="none" stroke="#cb4b16" strokeWidth="3" className="animate-current-flow-fast" />
            <path d="M 205 45 L 305 45 L 305 135 L 225 135" fill="none" stroke="#cb4b16" strokeWidth="3" className="animate-current-flow-fast" />
          </>
        )}
        <circle cx="48" cy="90" r="16" fill="#fdf6e3" stroke="#657b83" strokeWidth="2" />
        <text x="48" y="94" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">100V</text>
        {loadOn && <circle cx="180" cy="45" r="28" fill="#b58900" opacity="0.2" className="animate-pulse-glow" />}
        <circle cx="180" cy="45" r="18" fill={loadOn ? '#f5d76e' : '#fdf6e3'} stroke={loadOn ? '#b58900' : '#93a1a1'} strokeWidth="2.5" />
        <text x="180" y="49" textAnchor="middle" fill={loadOn ? '#073642' : '#657b83'} fontSize="9.5" fontWeight="800">
          {loadOn ? '運転中' : '停止'}
        </text>
        <rect x="130" y="96" width="100" height="58" rx="10" fill="#fdf6e3" stroke={loadOn ? '#dc322f' : '#93a1a1'} strokeWidth="2" />
        <rect x="162" y="106" width="36" height="9" rx="4.5" fill={loadOn ? '#dc322f' : '#d8d0ba'} className={loadOn ? 'animate-pulse-glow' : ''} />
        <circle cx="148" cy="135" r="3.5" fill="#586e75" />
        <circle cx="212" cy="135" r="3.5" fill="#586e75" />
        <line x1="148" y1="135" x2={loadOn ? '212' : '206'} y2={loadOn ? '135' : '123'} stroke={loadOn ? '#dc322f' : '#657b83'} strokeWidth="3" strokeLinecap="round" />
        <text x="180" y="166" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          {loadOn ? '負荷ON → 赤ランプ点灯！（「今ついてますよ！」）' : '負荷OFF → 赤ランプも消灯（ホタルHの真逆）'}
        </text>
      </svg>
    </div>
  );
}

export function ThreeWaySwitchAnimation() {
  const [sw1Up, setSw1Up] = useState(true);
  const [sw2Up, setSw2Up] = useState(true);
  const isLit = sw1Up === sw2Up;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">1階・2階どちらを押しても反転！</span>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setSw1Up((v) => !v)}
            className="rounded-xl bg-sol-blue/12 px-2.5 py-1 text-xs font-bold text-sol-blue-ink ring-1 ring-sol-blue/35 transition hover:bg-sol-blue/20 active:scale-95"
          >
            1階切替 ({sw1Up ? '1番' : '3番'})
          </button>
          <button
            type="button"
            onClick={() => setSw2Up((v) => !v)}
            className="rounded-xl bg-sol-violet/12 px-2.5 py-1 text-xs font-bold text-sol-violet ring-1 ring-sol-violet/35 transition hover:bg-sol-violet/20 active:scale-95"
          >
            2階切替 ({sw2Up ? '1番' : '3番'})
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 175"
        className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border"
        role="img"
        aria-label="3路スイッチの電流経路アニメーション"
      >
        <path d="M 42 105 L 42 35 L 318 35 L 318 105 L 286 105" fill="none" stroke={isLit ? '#b58900' : '#93a1a1'} strokeWidth="3" />
        <line x1="42" y1="105" x2="82" y2="105" stroke={isLit ? '#b58900' : '#93a1a1'} strokeWidth="3" />
        <line x1="128" y1="82" x2="232" y2="82" stroke={isLit && sw1Up ? '#b58900' : '#b8b2a0'} strokeWidth="3" />
        <line x1="128" y1="128" x2="232" y2="128" stroke={isLit && !sw1Up ? '#b58900' : '#b8b2a0'} strokeWidth="3" />
        {isLit && (
          <path
            d={`M 42 105 L 82 105 L 128 ${sw1Up ? 82 : 128} L 232 ${sw2Up ? 82 : 128} L 286 105 L 318 105 L 318 35 L 42 35 L 42 105`}
            fill="none"
            stroke="#cb4b16"
            strokeWidth="3"
            className="animate-current-flow-fast"
          />
        )}
        <circle cx="42" cy="70" r="14" fill="#fdf6e3" stroke="#657b83" strokeWidth="2" />
        <text x="42" y="74" textAnchor="middle" fill="#073642" fontSize="9" fontWeight="700">電源</text>
        {isLit && <circle cx="180" cy="35" r="26" fill="#b58900" opacity="0.2" className="animate-pulse-glow" />}
        <circle cx="180" cy="35" r="15" fill={isLit ? '#f5d76e' : '#fdf6e3'} stroke={isLit ? '#b58900' : '#93a1a1'} strokeWidth="2.5" />
        <text x="180" y="39" textAnchor="middle" fill={isLit ? '#073642' : '#657b83'} fontSize="10" fontWeight="800">
          {isLit ? 'ON' : 'OFF'}
        </text>
        <rect x="68" y="68" width="72" height="74" rx="10" fill="#fdf6e3" stroke="#268bd2" strokeWidth="1.5" />
        <text x="104" y="155" textAnchor="middle" fill="#1c6fa8" fontSize="10" fontWeight="700">1階（3路）</text>
        <circle cx="82" cy="105" r="4" fill="#073642" />
        <text x="76" y="96" fill="#586e75" fontSize="9" fontWeight="700">0</text>
        <circle cx="128" cy="82" r="4" fill="#268bd2" />
        <text x="132" y="78" fill="#586e75" fontSize="9">1</text>
        <circle cx="128" cy="128" r="4" fill="#268bd2" />
        <text x="132" y="135" fill="#586e75" fontSize="9">3</text>
        <line x1="82" y1="105" x2="128" y2={sw1Up ? 82 : 128} stroke="#268bd2" strokeWidth="3.5" strokeLinecap="round" />

        <rect x="220" y="68" width="72" height="74" rx="10" fill="#fdf6e3" stroke="#6c71c4" strokeWidth="1.5" />
        <text x="256" y="155" textAnchor="middle" fill="#6c71c4" fontSize="10" fontWeight="700">2階（3路）</text>
        <circle cx="286" cy="105" r="4" fill="#073642" />
        <text x="281" y="96" fill="#586e75" fontSize="9" fontWeight="700">0</text>
        <circle cx="232" cy="82" r="4" fill="#6c71c4" />
        <text x="223" y="78" fill="#586e75" fontSize="9">1</text>
        <circle cx="232" cy="128" r="4" fill="#6c71c4" />
        <text x="223" y="135" fill="#586e75" fontSize="9">3</text>
        <line x1="286" y1="105" x2="232" y2={sw2Up ? 82 : 128} stroke="#6c71c4" strokeWidth="3.5" strokeLinecap="round" />

        <text x="180" y="109" textAnchor="middle" fill={isLit ? '#8a6600' : '#657b83'} fontSize="10" fontWeight="700">
          {isLit ? '経路がつながった！' : '途中で切れている'}
        </text>
      </svg>
    </div>
  );
}

export function FourWaySwitchAnimation() {
  const [sw1Up, setSw1Up] = useState(true);
  const [sw4Cross, setSw4Cross] = useState(false);
  const [sw3Up, setSw3Up] = useState(true);

  const afterMidUp = sw4Cross ? !sw1Up : sw1Up;
  const isLit = afterMidUp === sw3Up;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[11px] font-bold text-sol-base01">3路 − 4路 − 3路で3箇所点滅！</span>
        <div className="flex gap-1">
          <button type="button" onClick={() => setSw1Up((v) => !v)} className="rounded-lg bg-sol-blue/12 px-2 py-1 text-[11px] font-bold text-sol-blue-ink ring-1 ring-sol-blue/35">
            1階(3路)
          </button>
          <button type="button" onClick={() => setSw4Cross((v) => !v)} className="rounded-lg bg-sol-yellow/18 px-2 py-1 text-[11px] font-bold text-sol-yellow-ink ring-1 ring-sol-yellow/40">
            2階(4路:{sw4Cross ? '交差' : '平行'})
          </button>
          <button type="button" onClick={() => setSw3Up((v) => !v)} className="rounded-lg bg-sol-violet/12 px-2 py-1 text-[11px] font-bold text-sol-violet ring-1 ring-sol-violet/35">
            3階(3路)
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 360 175"
        className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border"
        role="img"
        aria-label="4路スイッチを挟んだ3箇所点滅アニメーション"
      >
        <path d="M 28 105 L 28 32 L 332 32 L 332 105 L 308 105" fill="none" stroke={isLit ? '#b58900' : '#93a1a1'} strokeWidth="2.5" />
        <line x1="28" y1="105" x2="52" y2="105" stroke={isLit ? '#b58900' : '#93a1a1'} strokeWidth="2.5" />
        <line x1="92" y1="84" x2="148" y2="84" stroke={isLit && sw1Up ? '#b58900' : '#b8b2a0'} strokeWidth="2.5" />
        <line x1="92" y1="126" x2="148" y2="126" stroke={isLit && !sw1Up ? '#b58900' : '#b8b2a0'} strokeWidth="2.5" />
        <line x1="212" y1="84" x2="268" y2="84" stroke={isLit && afterMidUp ? '#b58900' : '#b8b2a0'} strokeWidth="2.5" />
        <line x1="212" y1="126" x2="268" y2="126" stroke={isLit && !afterMidUp ? '#b58900' : '#b8b2a0'} strokeWidth="2.5" />

        {isLit && (
          <path
            d={`M 28 105 L 52 105 L 92 ${sw1Up ? 84 : 126} L 148 ${sw1Up ? 84 : 126} L 212 ${afterMidUp ? 84 : 126} L 268 ${afterMidUp ? 84 : 126} L 308 105 L 332 105 L 332 32 L 28 32 L 28 105`}
            fill="none"
            stroke="#cb4b16"
            strokeWidth="2.5"
            className="animate-current-flow-fast"
          />
        )}

        {isLit && <circle cx="180" cy="32" r="24" fill="#b58900" opacity="0.2" className="animate-pulse-glow" />}
        <circle cx="180" cy="32" r="14" fill={isLit ? '#f5d76e' : '#fdf6e3'} stroke={isLit ? '#b58900' : '#93a1a1'} strokeWidth="2.5" />
        <text x="180" y="36" textAnchor="middle" fill={isLit ? '#073642' : '#657b83'} fontSize="9.5" fontWeight="800">{isLit ? 'ON' : 'OFF'}</text>

        <rect x="42" y="70" width="60" height="70" rx="8" fill="#fdf6e3" stroke="#268bd2" strokeWidth="1.5" />
        <line x1="52" y1="105" x2="92" y2={sw1Up ? 84 : 126} stroke="#268bd2" strokeWidth="3" strokeLinecap="round" />
        <text x="72" y="154" textAnchor="middle" fill="#1c6fa8" fontSize="9.5" fontWeight="700">1階 3路</text>

        <rect x="140" y="68" width="80" height="74" rx="10" fill="#fdf6e3" stroke="#b58900" strokeWidth="2" />
        {sw4Cross ? (
          <>
            <line x1="148" y1="84" x2="212" y2="126" stroke="#b58900" strokeWidth="3" strokeLinecap="round" />
            <line x1="148" y1="126" x2="212" y2="84" stroke="#b58900" strokeWidth="3" strokeLinecap="round" />
          </>
        ) : (
          <>
            <line x1="148" y1="84" x2="212" y2="84" stroke="#b58900" strokeWidth="3" strokeLinecap="round" />
            <line x1="148" y1="126" x2="212" y2="126" stroke="#b58900" strokeWidth="3" strokeLinecap="round" />
          </>
        )}
        <text x="180" y="155" textAnchor="middle" fill="#8a6600" fontSize="10" fontWeight="800">真ん中 4路（交差切替）</text>

        <rect x="258" y="70" width="60" height="70" rx="8" fill="#fdf6e3" stroke="#6c71c4" strokeWidth="1.5" />
        <line x1="308" y1="105" x2="268" y2={sw3Up ? 84 : 126} stroke="#6c71c4" strokeWidth="3" strokeLinecap="round" />
        <text x="288" y="154" textAnchor="middle" fill="#6c71c4" fontSize="9.5" fontWeight="700">3階 3路</text>
      </svg>
    </div>
  );
}

export function DelaySwitchAnimation() {
  const [secondsLeft, setSecondsLeft] = useState<number>(3);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    if (secondsLeft <= 0) {
      setRunning(false);
      return;
    }
    const timer = window.setTimeout(() => setSecondsLeft((s) => s - 1), 850);
    return () => window.clearTimeout(timer);
  }, [running, secondsLeft]);

  const fanRunning = running || secondsLeft === 3;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">トイレ換気扇の遅延OFFを体験</span>
        <button
          type="button"
          onClick={() => {
            setSecondsLeft(3);
            setRunning(true);
          }}
          className="rounded-xl bg-sol-blue/12 px-3 py-1 text-xs font-bold text-sol-blue-ink ring-1 ring-sol-blue/35 active:scale-95"
        >
          {running ? `あと ${secondsLeft} 分相当…` : 'スイッチOFFを押す'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="遅延スイッチのカウントダウン動作">
        <rect x="28" y="34" width="110" height="92" rx="12" fill="#fdf6e3" stroke="#268bd2" strokeWidth="2" />
        <text x="83" y="64" textAnchor="middle" fill="#1c6fa8" fontSize="11" fontWeight="800">遅延スイッチ ●T</text>
        <text x="83" y="92" textAnchor="middle" fill="#cb4b16" fontSize="22" fontFamily="monospace" fontWeight="900">
          {running ? `0:0${secondsLeft}` : secondsLeft === 0 ? 'OFF' : 'ON'}
        </text>
        <text x="83" y="114" textAnchor="middle" fill="#657b83" fontSize="9.5">
          {running ? 'カウントダウン中…' : secondsLeft === 0 ? '自動で完全停止！' : 'OFFを押すとタイマー開始'}
        </text>

        <line x1="138" y1="80" x2="215" y2="80" stroke={fanRunning && secondsLeft > 0 ? '#268bd2' : '#93a1a1'} strokeWidth="3.5" className={fanRunning && secondsLeft > 0 ? 'animate-current-flow-fast' : ''} />

        <rect x="215" y="34" width="118" height="92" rx="12" fill="#fdf6e3" stroke={secondsLeft > 0 ? '#859900' : '#93a1a1'} strokeWidth="2" />
        <circle cx="274" cy="74" r="24" fill="#eee8d5" stroke={secondsLeft > 0 ? '#859900' : '#93a1a1'} strokeWidth="2.5" />
        <text x="274" y="78" textAnchor="middle" fill={secondsLeft > 0 ? '#5d6e00' : '#657b83'} fontSize="11" fontWeight="800">
          {secondsLeft > 0 ? '換気中' : '停止'}
        </text>
        <text x="274" y="114" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">トイレ換気扇</text>
        <text x="180" y="150" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          OFFにした後も一定時間だけ動き続けてから自動で切れる（●T）
        </text>
      </svg>
    </div>
  );
}

export function DoublePoleSwitchAnimation() {
  const [closed, setClosed] = useState(false);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">200Vは2本とも対地100Vで危険！</span>
        <button
          type="button"
          onClick={() => setClosed((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
            closed
              ? 'bg-sol-orange text-sol-base3'
              : 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/40'
          }`}
        >
          {closed ? '通電中（ON）' : '2本同時遮断（安全OFF）'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="両切スイッチが200Vの2本を同時遮断する図解">
        <line x1="25" y1="54" x2="145" y2="54" stroke="#dc322f" strokeWidth="4" />
        <line x1="205" y1="54" x2="335" y2="54" stroke={closed ? '#dc322f' : '#b8b2a0'} strokeWidth="4" />
        {closed && <line x1="25" y1="54" x2="335" y2="54" stroke="#fdf6e3" strokeWidth="2" className="animate-current-flow-fast" />}
        <text x="72" y="42" fill="#b92724" fontSize="10" fontWeight="700">赤線（対地100V）</text>

        <line x1="25" y1="106" x2="145" y2="106" stroke="#073642" strokeWidth="4" />
        <line x1="205" y1="106" x2="335" y2="106" stroke={closed ? '#073642' : '#b8b2a0'} strokeWidth="4" />
        {closed && <line x1="25" y1="106" x2="335" y2="106" stroke="#b58900" strokeWidth="2" className="animate-current-flow-reverse" />}
        <text x="72" y="124" fill="#073642" fontSize="10" fontWeight="700">黒線（対地100V）</text>

        <rect x="135" y="34" width="80" height="92" rx="10" fill="#fdf6e3" stroke={closed ? '#cb4b16' : '#859900'} strokeWidth="2" />
        <line x1="145" y1="54" x2={closed ? '205' : '195'} y2={closed ? '54' : '40'} stroke="#073642" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="145" y1="106" x2={closed ? '205' : '195'} y2={closed ? '106' : '92'} stroke="#073642" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="175" y1={closed ? '54' : '46'} x2="175" y2={closed ? '106' : '98'} stroke="#268bd2" strokeWidth="2.5" strokeDasharray="3 3" />

        <text x="285" y="84" textAnchor="middle" fill={closed ? '#cb4b16' : '#5d6e00'} fontSize="11" fontWeight="800">
          {closed ? '200V機器 運転' : '完全0V（安全！）'}
        </text>
        <text x="180" y="152" textAnchor="middle" fill="#073642" fontSize="10" fontWeight="700">
          2P（両切）は点線連動で2本の活線を一発で同時遮断！
        </text>
      </svg>
    </div>
  );
}

export function LockOutletAnimation() {
  const [locked, setLocked] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">差して右にひねると抜けない！</span>
        <button
          type="button"
          onClick={() => setLocked((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
            locked
              ? 'bg-sol-green/15 text-sol-green-ink ring-1 ring-sol-green/40'
              : 'bg-sol-base2 text-sol-base01 ring-1 ring-sol-border'
          }`}
        >
          {locked ? '右にひねってロック中（LK）' : '差し込み直後（まだ抜ける）'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="抜け止めコンセントのロック動作">
        <circle cx="180" cy="76" r="46" fill="#fdf6e3" stroke={locked ? '#859900' : '#93a1a1'} strokeWidth="2.5" />
        <path d="M 156 56 A 26 26 0 0 1 178 48" fill="none" stroke="#c8c0aa" strokeWidth="7" strokeLinecap="round" />
        <path d="M 204 96 A 26 26 0 0 1 182 104" fill="none" stroke="#c8c0aa" strokeWidth="7" strokeLinecap="round" />

        <g style={{ transformOrigin: '180px 76px', transform: `rotate(${locked ? '28deg' : '0deg'})`, transition: 'transform 280ms ease' }}>
          <rect x="153" y="54" width="8" height="22" rx="2" fill={locked ? '#859900' : '#cb4b16'} />
          <rect x="199" y="76" width="8" height="22" rx="2" fill={locked ? '#859900' : '#cb4b16'} />
        </g>

        <text x="180" y="146" textAnchor="middle" fill={locked ? '#5d6e00' : '#8a6600'} fontSize="10.5" fontWeight="800">
          {locked ? 'ロック完了！引っ張っても抜けない（LK＝Lock）' : '差し込んだ後、時計回りに少し回してロックする'}
        </text>
      </svg>
    </div>
  );
}

export function AutoSwitchAnimation() {
  const [isNight, setIsNight] = useState(true);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-sol-base01">明るさセンサーで自動ON/OFF</span>
        <button
          type="button"
          onClick={() => setIsNight((v) => !v)}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition ${
            isNight
              ? 'bg-sol-violet/15 text-sol-violet ring-1 ring-sol-violet/40'
              : 'bg-sol-orange text-sol-base3'
          }`}
        >
          {isNight ? '夜間（暗い → 自動ON）' : '昼間（明るい → 自動OFF）'}
        </button>
      </div>

      <svg viewBox="0 0 360 165" className="w-full rounded-2xl bg-sol-base2 ring-1 ring-sol-border" role="img" aria-label="自動点滅器の昼夜動作アニメーション">
        <rect x="8" y="8" width="344" height="149" rx="12" fill={isNight ? '#073642' : '#fdf6e3'} />
        <circle cx="66" cy="56" r="20" fill={isNight ? '#6c71c4' : '#b58900'} />
        <text x="66" y="96" textAnchor="middle" fill={isNight ? '#eee8d5' : '#586e75'} fontSize="10" fontWeight="700">
          {isNight ? '暗くなった' : '昼間（明るい）'}
        </text>

        <rect x="136" y="42" width="88" height="62" rx="10" fill={isNight ? '#002b36' : '#eee8d5'} stroke={isNight ? '#b58900' : '#93a1a1'} strokeWidth="2" />
        <text x="180" y="68" textAnchor="middle" fill={isNight ? '#fdf6e3' : '#073642'} fontSize="12" fontWeight="900">□ A</text>
        <text x="180" y="88" textAnchor="middle" fill={isNight ? '#f5d76e' : '#657b83'} fontSize="10" fontWeight="700">
          {isNight ? 'センサーON' : '待機OFF'}
        </text>

        <line x1="224" y1="73" x2="270" y2="73" stroke={isNight ? '#b58900' : '#93a1a1'} strokeWidth="3.5" className={isNight ? 'animate-current-flow-fast' : ''} />

        {isNight && <circle cx="298" cy="73" r="30" fill="#b58900" opacity="0.28" className="animate-pulse-glow" />}
        <circle cx="298" cy="73" r="18" fill={isNight ? '#f5d76e' : '#eee8d5'} stroke={isNight ? '#b58900' : '#93a1a1'} strokeWidth="2.5" />
        <text x="298" y="77" textAnchor="middle" fill={isNight ? '#073642' : '#657b83'} fontSize="10" fontWeight="800">
          {isNight ? '点灯' : '消灯'}
        </text>

        <text x="180" y="144" textAnchor="middle" fill={isNight ? '#eee8d5' : '#073642'} fontSize="10" fontWeight="700">
          街灯や門灯を暗くなったら自動点灯・朝に自動消灯（EEスイッチ）
        </text>
      </svg>
    </div>
  );
}
