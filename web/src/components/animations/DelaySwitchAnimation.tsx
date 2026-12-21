import { useEffect, useState } from 'react';
import { SwitchCaption, ToggleHeader } from './AnimationParts';
import { ANIM_BTN_SKY, ANIM_SVG_CLASS, SVG_COLORS } from './animationTheme';

// 遅延スイッチの表示窓の数字と、その下の説明
function delayTimerReading(running: boolean, secondsLeft: number): string {
  if (running) return `0:0${secondsLeft}`;
  return secondsLeft === 0 ? 'OFF' : 'ON';
}

function delayTimerCaption(running: boolean, secondsLeft: number): string {
  if (running) return 'カウントダウン中…';
  return secondsLeft === 0 ? '自動で完全停止！' : 'OFFを押すとタイマー開始';
}

// OFF を押してから残り秒数を1つずつ減らし、0 になったら止まるタイマー
function useDelayTimer() {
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

  const start = () => {
    setSecondsLeft(3);
    setRunning(true);
  };

  return { secondsLeft, running, start };
}

// 遅延スイッチ本体（残り時間の表示窓付き）
function DelaySwitchPanel({
  running,
  secondsLeft,
}: {
  running: boolean;
  secondsLeft: number;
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
        y="64"
        textAnchor="middle"
        fill={SVG_COLORS.skyText}
        fontSize="11"
        fontWeight="800"
      >
        遅延スイッチ ●T
      </text>
      <text
        x="83"
        y="92"
        textAnchor="middle"
        fill={SVG_COLORS.amberText}
        fontSize="22"
        fontFamily="monospace"
        fontWeight="900"
      >
        {delayTimerReading(running, secondsLeft)}
      </text>
      <text
        x="83"
        y="114"
        textAnchor="middle"
        fill={SVG_COLORS.inkMuted}
        fontSize="9.5"
      >
        {delayTimerCaption(running, secondsLeft)}
      </text>
    </>
  );
}

// 遅延スイッチの先につながるトイレ換気扇（残り時間があるうちは回る）
function VentilationFan({ secondsLeft }: { secondsLeft: number }) {
  return (
    <>
      <rect
        x="215"
        y="34"
        width="118"
        height="92"
        rx="12"
        fill={SVG_COLORS.boxFill}
        stroke={
          secondsLeft > 0 ? SVG_COLORS.emeraldStroke : SVG_COLORS.boxBorder
        }
        strokeWidth="2"
      />
      <circle
        cx="274"
        cy="74"
        r="24"
        fill={secondsLeft > 0 ? SVG_COLORS.emeraldFill : SVG_COLORS.boxSubtle}
        stroke={
          secondsLeft > 0 ? SVG_COLORS.emeraldStroke : SVG_COLORS.boxBorder
        }
        strokeWidth="2.5"
      />
      <text
        x="274"
        y="78"
        textAnchor="middle"
        fill={secondsLeft > 0 ? SVG_COLORS.emeraldText : SVG_COLORS.inkMuted}
        fontSize="11"
        fontWeight="800"
      >
        {secondsLeft > 0 ? '換気中' : '停止'}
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
  const { secondsLeft, running, start } = useDelayTimer();
  const fanRunning = running || secondsLeft === 3;
  const powered = fanRunning && secondsLeft > 0;

  return (
    <div className="space-y-2.5">
      <ToggleHeader
        label="トイレ換気扇の遅延OFFを体験"
        onClick={start}
        className={`rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${ANIM_BTN_SKY}`}
      >
        {running ? `あと ${secondsLeft} 分相当…` : 'スイッチOFFを押す'}
      </ToggleHeader>

      <svg
        viewBox="0 0 360 165"
        className={ANIM_SVG_CLASS}
        role="img"
        aria-label="遅延スイッチのカウントダウン動作"
      >
        <DelaySwitchPanel running={running} secondsLeft={secondsLeft} />
        <line
          x1="150"
          y1="80"
          x2="215"
          y2="80"
          stroke={powered ? SVG_COLORS.skyStroke : SVG_COLORS.wireIdle}
          strokeWidth="3.5"
          className={powered ? 'animate-current-flow-fast' : ''}
        />
        <VentilationFan secondsLeft={secondsLeft} />
        <SwitchCaption y="150">
          OFFにした後も一定時間だけ動き続けてから自動で切れる（●T）
        </SwitchCaption>
      </svg>
    </div>
  );
}
