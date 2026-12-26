/**
 * ライトモード SVG 図解・インタラクティブボタン用の共通スタイル定数。
 * テキストは背景に対して 4.5:1 以上、図形線・UI 枠線は 3.0:1 以上（WCAG 2.2 AA）を満たす。
 */
export const ANIM_SVG_CLASS =
  'w-full rounded-2xl bg-slate-50 ring-1 ring-slate-300';

/** 幅 375px の画面での、図の幅（px）。3D のラベルの大きさは、この幅で決める */
export const DIAGRAM_WIDTH_PX = 341;

/**
 * 図の中の文字の、幅 375px の画面での下限（実寸の px）。これより小さい文字は、スマホで読みづらい。
 * 幅 1024〜1081px の画面では、図が狭いぶん下限より少し小さくなるが、下限は幅 375px の画面で見る
 */
export const MIN_DIAGRAM_TEXT_PX = 11;

export const ANIM_LABEL_CLASS = 'text-[11px] font-bold text-slate-800';

export const ANIM_BTN_IDLE =
  'min-h-7 border border-slate-500 bg-white text-slate-800 hover:bg-slate-100';

export const ANIM_BTN_AMBER =
  'min-h-7 border border-amber-800 bg-amber-300 text-slate-950 hover:bg-amber-400';

export const ANIM_BTN_EMERALD =
  'min-h-7 border border-emerald-700 bg-emerald-100 text-emerald-950 hover:bg-emerald-200';

export const ANIM_BTN_ROSE =
  'min-h-7 border border-rose-700 bg-rose-100 text-rose-950 hover:bg-rose-200';

export const ANIM_BTN_SKY =
  'min-h-7 border border-sky-700 bg-sky-100 text-sky-950 hover:bg-sky-200';

export const ANIM_BTN_VIOLET =
  'min-h-7 border border-violet-700 bg-violet-100 text-violet-950 hover:bg-violet-200';

export const ANIM_BTN_INDIGO =
  'min-h-7 border border-indigo-700 bg-indigo-100 text-indigo-950 hover:bg-indigo-200';

/** SVG 内のライトモード用カラー（#f8fafc / #ffffff 背景上で WCAG 2.2 AA 準拠） */
export const SVG_COLORS = {
  boxFill: '#ffffff',
  boxSubtle: '#f1f5f9',
  boxBorder: '#64748b',
  wireIdle: '#64748b',
  ink: '#0f172a',
  inkSub: '#334155',
  inkMuted: '#475569',
  amberText: '#92400e',
  amberStroke: '#b45309',
  amberFlow: '#fde68a',
  amberFill: '#fef3c7',
  yellowText: '#854d0e',
  yellowStroke: '#facc15',
  yellowOutline: '#713f12',
  emeraldText: '#065f46',
  emeraldStroke: '#047857',
  emeraldFill: '#ecfdf5',
  skyText: '#075985',
  skyStroke: '#0284c7',
  skyFill: '#f0f9ff',
  roseText: '#9f1239',
  roseStroke: '#dc2626',
  roseFill: '#ffe4e6',
  violetText: '#5b21b6',
  violetStroke: '#6d28d9',
} as const;
