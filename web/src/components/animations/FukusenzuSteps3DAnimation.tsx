import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  ANIM_BTN_AMBER,
  ANIM_BTN_IDLE,
  ANIM_LABEL_CLASS,
  ANIM_SVG_CLASS,
} from './animationTheme';
import { FukusenzuStepsAnimation } from './FukusenzuStepsAnimation';
import type { createFukusenzuScene } from './three/fukusenzuScene';

type Scene = ReturnType<typeof createFukusenzuScene>;
type View = Parameters<Scene['setView']>[0];
const captions: Record<View, string> = {
  1: '① 電源の白（接地側）を、照明の受金ねじ部の端子と、コンセントの W 側につなぐ。この回路の片切スイッチには接地側をつながない。',
  2: '② 電源の黒（非接地側）を、スイッチとコンセントにつなぐ。この回路では、スイッチとコンセントの非接地側を黒い渡り線でつなぐ。',
  3: '③ スイッチから照明へ返り線をつなぐ。これで回路が完成！ 赤は返り線の経路を示す図解用の色で、実際の心線の色は施工条件と使うケーブルで変わる。',
  flow: '粒は電流の通り道。スイッチ ON で 黒 → スイッチ → 返り線 → 照明 → 白 と一周つながり、点灯する。実際の家庭用の交流は向きが1秒間に100回または120回入れ替わるが、見やすいよう一方向に動かしている。コンセントは何も差していないので電流は流れないが、電圧はかかっている。',
};

const button = (active = false) =>
  `rounded-lg px-2 py-1 text-[11px] font-bold ${active ? ANIM_BTN_AMBER : ANIM_BTN_IDLE}`;

export function FukusenzuSteps3DAnimation({ cardId }: { cardId?: string }) {
  return <Board key={cardId} cardId={cardId} />;
}

function useBoard(view: View, on: boolean) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const syncInitialView = useEffectEvent((board: Scene) => {
    board.setSwitchOn(on);
    board.setView(view);
  });

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let cancelled = false;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => scene.current?.setReducedMotion(media.matches);
    import('./three/fukusenzuScene')
      .then(({ createFukusenzuScene }) => {
        if (cancelled) return;
        scene.current = createFukusenzuScene(element, {
          reducedMotion: media.matches,
        });
        syncInitialView(scene.current);
        media.addEventListener('change', update);
        setStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        scene.current?.dispose();
        scene.current = null;
        setStatus('failed');
      });
    return () => {
      cancelled = true;
      media.removeEventListener('change', update);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);
  useLayoutEffect(() => scene.current?.setView(view), [view]);
  useLayoutEffect(() => scene.current?.setSwitchOn(on), [on]);
  return { status, canvas, scene };
}
function Board({ cardId }: { cardId?: string }) {
  const [view, setView] = useState<View>(
    cardId === 'rs-009' ? 1 : cardId === 'rs-010' ? 2 : 3,
  );
  const [on, setOn] = useState(true);
  const { status, canvas, scene } = useBoard(view, on);
  if (status === 'failed') return <FukusenzuStepsAnimation cardId={cardId} />;
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={ANIM_LABEL_CLASS}>複線図の絶対3ステップ（3D）</span>
        <div className="flex flex-wrap gap-1">
          {([1, 2, 3, 'flow'] as const).map((step) => (
            <button
              type="button"
              key={step}
              className={button(view === step)}
              aria-pressed={view === step}
              onClick={() => setView(step)}
            >
              {step === 'flow' ? '電気の流れ' : `Step ${step}`}
            </button>
          ))}
        </div>
      </div>
      <div className="relative">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`複線図の練習ボード。左に電源、中央にボックス、右上に照明、右下にスイッチとコンセント。${view === 'flow' ? (on ? '点灯' : '消灯') : `ステップ${view}`}`}
          className={`${ANIM_SVG_CLASS} block aspect-[16/11] touch-pan-y`}
        />
        {status === 'loading' && (
          <span
            className={`absolute inset-0 grid place-items-center ${ANIM_LABEL_CLASS}`}
          >
            3D 図解を読み込み中…
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {[-1, 1].map((direction) => (
          <button
            type="button"
            key={direction}
            disabled={status !== 'ready'}
            className={button()}
            onClick={() => scene.current?.rotateBy(direction * 0.2)}
          >
            {direction < 0 ? '← 回す' : '回す →'}
          </button>
        ))}
        {view === 'flow' && (
          <button
            type="button"
            aria-pressed={on}
            className={`ml-auto ${button(on)}`}
            onClick={() => setOn(!on)}
          >
            スイッチ {on ? 'ON' : 'OFF'}
          </button>
        )}
      </div>
      <p className="text-xs leading-relaxed text-slate-800">{captions[view]}</p>
    </div>
  );
}
