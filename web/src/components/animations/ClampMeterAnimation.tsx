import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_IDLE,
  ANIM_BTN_ROSE,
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
        y="141"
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
