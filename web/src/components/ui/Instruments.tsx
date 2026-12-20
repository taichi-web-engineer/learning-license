import type { MouseEvent, ReactNode } from 'react';

function updateSpotlight(e: MouseEvent<HTMLElement>) {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
  el.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
}

export function SpotlightPanel({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: マウス位置に光を追従させる装飾で、操作ではない
    <div
      onMouseMove={updateSpotlight}
      className={`instrument-panel spotlight-surface rounded-3xl ${className}`}
    >
      {children}
    </div>
  );
}

export function SpotlightButton({
  children,
  className = '',
  disabled,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onMouseMove={updateSpotlight}
      className={`instrument-panel spotlight-surface text-left transition duration-200 ${className}`}
    >
      {children}
    </button>
  );
}

export function KbdKey({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <kbd className={`kbd-cap ${className}`}>{children}</kbd>;
}

export function StatusLed({
  tone,
  pulse = false,
}: {
  tone: 'amber' | 'emerald' | 'crimson' | 'slate' | 'cyan';
  pulse?: boolean;
}) {
  const toneStyles: Record<typeof tone, string> = {
    amber: 'bg-amber-400 shadow-[0_0_10px_rgba(245,184,46,0.85)]',
    emerald: 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.85)]',
    crimson: 'bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.85)]',
    cyan: 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.85)]',
    slate: 'bg-slate-600',
  };

  return (
    <span className="relative inline-flex size-2 shrink-0 items-center justify-center">
      {pulse && (
        <span
          className={`absolute inline-flex size-full animate-ping rounded-full opacity-60 ${toneStyles[tone]}`}
        />
      )}
      <span
        className={`relative inline-flex size-2 rounded-full ${toneStyles[tone]}`}
      />
    </span>
  );
}

function GaugeRings({
  size,
  strokeWidth,
  stops,
  gradId,
  value,
}: {
  size: number;
  strokeWidth: number;
  stops: string[];
  gradId: string;
  value: number;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const r = (size - strokeWidth * 2) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="-rotate-90"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={stops[0]} />
          <stop offset="100%" stopColor={stops[1]} />
        </linearGradient>
      </defs>
      {/* Outer tick track */}
      <circle
        cx={cx}
        cy={cy}
        r={r + strokeWidth * 0.65}
        fill="none"
        stroke="rgba(148,163,184,0.14)"
        strokeWidth="1"
        strokeDasharray="2 5"
      />
      {/* Base ring */}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke="rgba(255,255,255,0.07)"
        strokeWidth={strokeWidth}
      />
      {/* Active arc */}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        style={{
          transition: 'stroke-dashoffset 600ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
    </svg>
  );
}

export function RadialGauge({
  value,
  size = 112,
  strokeWidth = 7,
  accent = 'amber',
  label,
  sublabel,
}: {
  value: number;
  size?: number;
  strokeWidth?: number;
  accent?: 'amber' | 'emerald' | 'cyan';
  label: string;
  sublabel?: string;
}) {
  const gradId = `gauge-${accent}-${size}`;
  const stops =
    accent === 'emerald'
      ? ['#34d399', '#10b981']
      : accent === 'cyan'
        ? ['#7dd3fc', '#38bdf8']
        : ['#fde68a', '#f5b82e'];

  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <GaugeRings
        size={size}
        strokeWidth={strokeWidth}
        stops={stops}
        gradId={gradId}
        value={value}
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-xl leading-none font-bold tracking-tight text-white">
          {label}
        </span>
        {sublabel && (
          <span className="font-mono-tech mt-1 text-[9px] font-semibold tracking-[0.14em] text-slate-400 uppercase">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}

export function BlueprintStage({
  code,
  children,
}: {
  code?: string;
  children: ReactNode;
}) {
  return (
    <div className="blueprint-grid relative overflow-hidden rounded-2xl border border-sky-400/15 p-5 shadow-[inset_0_2px_20px_rgba(0,0,0,0.65)]">
      {/* Precision corner registration ticks */}
      <span className="pointer-events-none absolute top-2.5 left-2.5 size-3 border-t border-l border-amber-400/50" />
      <span className="pointer-events-none absolute top-2.5 right-2.5 size-3 border-t border-r border-amber-400/50" />
      <span className="pointer-events-none absolute bottom-2.5 left-2.5 size-3 border-b border-l border-amber-400/50" />
      <span className="pointer-events-none absolute right-2.5 bottom-2.5 size-3 border-r border-b border-amber-400/50" />

      <div className="pointer-events-none mb-2 flex items-center justify-between">
        <span className="font-mono-tech text-[9px] tracking-[0.2em] text-sky-300/60 uppercase">
          {'JIS C 0303 // SCHEMATIC VIEW'}
        </span>
        {code && (
          <span className="font-mono-tech text-[9px] tracking-[0.16em] text-amber-300/70 uppercase">
            {code}
          </span>
        )}
      </div>

      <div className="relative z-10 flex items-center justify-center py-2">
        {children}
      </div>
    </div>
  );
}
