import { useEffect, useState } from 'react';
import { DiagramNote, SwitchCaption } from './AnimationParts';
import {
  ANIM_BTN_EMERALD,
  ANIM_BTN_IDLE,
  ANIM_BTN_SKY,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

type DelayMode = 'on' | 'delaying' | 'off';

// 遅延スイッチの表示窓の数字と、その下の説明
function delayTimerReading(mode: DelayMode, minutesLeft: number): string {
  if (mode === 'delaying') return `残り ${minutesLeft}分`;
  return mode === 'off' ? 'OFF' : 'ON';
}

function delayTimerCaption(mode: DelayMode): string {
  if (mode === 'delaying') return '遅延カウント中（例）';
  return mode === 'off' ? '自動で完全停止！' : 'OFFで遅延タイマー開始';
}

// 運転中 → OFF押下で遅延運転（3分相当を短縮再現） → 自動停止 → ON押下で運転再開
function useDelayTimer() {
  const [mode, setMode] = useState<DelayMode>('on');
  const [minutesLeft, setMinutesLeft] = useState<number>(3);

  useEffect(() => {
    if (mode !== 'delaying') return;
    const timer = window.setTimeout(() => {
      if (minutesLeft <= 1) {
        setMode('off');
      } else {
        setMinutesLeft((m) => m - 1);
      }
    }, 850);
    return () => window.clearTimeout(timer);
  }, [mode, minutesLeft]);

  const toggle = () => {
    if (mode === 'on') {
      setMinutesLeft(3);
      setMode('delaying');
    } else if (mode === 'off') {
      setMinutesLeft(3);
      setMode('on');
    }
  };

  return { mode, minutesLeft, toggle };
}

// 遅延スイッチ本体（残り時間の表示窓付き）
function DelaySwitchPanel({
  mode,
  minutesLeft,
}: {
  mode: DelayMode;
  minutesLeft: number;
}) {
  return (
    <>
      <rect
        x="16"
        y="34"
        width="134"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={SVG_COLORS.skyStroke}
        strokeWidth="2"
      />
      <text
        x="83"
        y="62"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="11"
        fontWeight="800"
      >
        遅延スイッチ ●D
      </text>
      <text
        x="83"
        y="91"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize={mode === 'delaying' ? '16' : '20'}
        fontFamily="monospace"
        fontWeight="900"
      >
        {delayTimerReading(mode, minutesLeft)}
      </text>
      <text
        x="83"
        y="114"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
      >
        {delayTimerCaption(mode)}
      </text>
    </>
  );
}

// 遅延スイッチの先につながるトイレ換気扇（通電しているうちは回る）
function VentilationFan({ powered }: { powered: boolean }) {
  return (
    <>
      <rect
        x="215"
        y="34"
        width="118"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={powered ? SVG_COLORS.emeraldStroke : SVG_COLORS.boxBorder}
        strokeWidth="2"
      />
      <circle
        cx="274"
        cy="74"
        r="24"
        fill={powered ? SVG_COLORS.emeraldFill : SVG_COLORS.boxSubtle}
        stroke={powered ? SVG_COLORS.emeraldStroke : SVG_COLORS.boxBorder}
        strokeWidth="2.5"
      />
      <text
        x="274"
        y="78"
        textAnchor="middle"
        fill={powered ? SVG_COLORS.emeraldText : SVG_COLORS.inkMuted}
        fontSize="11"
        fontWeight="800"
      >
        {powered ? '換気中' : '停止'}
      </text>
      <text
        x="274"
        y="114"
        textAnchor="middle"
        fill={SVG_COLORS.inkSub}
        fontSize="10"
        fontWeight="700"
      >
        トイレ換気扇
      </text>
    </>
  );
}

export function DelaySwitchAnimation() {
  const { mode, minutesLeft, toggle } = useDelayTimer();
  const powered = mode !== 'off';
  const buttonStyle =
    mode === 'delaying'
      ? ANIM_BTN_IDLE
      : mode === 'off'
        ? ANIM_BTN_EMERALD
        : ANIM_BTN_SKY;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>トイレ換気扇の遅延OFFを体験</span>
        <button
          type="button"
          disabled={mode === 'delaying'}
          onClick={toggle}
          className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 disabled:cursor-not-allowed ${buttonStyle}`}
        >
          {mode === 'delaying'
            ? `遅延運転中（あと ${minutesLeft} 分相当…）`
            : mode === 'off'
              ? 'スイッチONを押す'
              : 'スイッチOFFを押す'}
        </button>
      </div>

      <svg
        viewBox="0 0 360 176"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="遅延スイッチのカウントダウン動作と電力供給経路の模式図"
      >
        <DelaySwitchPanel mode={mode} minutesLeft={minutesLeft} />
        <line
          x1="150"
          y1="80"
          x2="215"
          y2="80"
          stroke={powered ? SVG_COLORS.skyStroke : SVG_COLORS.wireIdle}
          strokeWidth="3.5"
          className={powered ? 'animate-current-flow-fast' : ''}
        />
        <VentilationFan powered={powered} />
        <SwitchCaption y="148">
          OFF後も一定時間運転して自動停止（遅延スイッチ ●D・例：3分）
        </SwitchCaption>
        <DiagramNote y="164">
          ※点線は電力供給の経路を示す模式表示（実配線は省略）
        </DiagramNote>
      </svg>
    </div>
  );
}
