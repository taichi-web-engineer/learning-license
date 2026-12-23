import { useState } from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
  SVG_COLORS,
} from './animationTheme';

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
        className="transition-all duration-300 ease-in-out motion-reduce:transition-none"
      />
      <ellipse
        cx={doubled ? 260 : 150}
        cy={doubled ? 68 : 71}
        rx={doubled ? 14 : 8}
        ry={doubled ? 26 : 13}
        fill="#f59e0b"
        stroke="#92400e"
        strokeWidth="2"
        className="transition-all duration-300 ease-in-out motion-reduce:transition-none"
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
