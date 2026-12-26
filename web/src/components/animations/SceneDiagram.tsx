import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  DiagramFrame,
  DiagramTabs,
  type DiagramTabTexts,
} from './AnimationParts';
import { ANIM_LABEL_CLASS, ANIM_SVG_CLASS } from './animationTheme';
import type { StageOptions } from './three/stage';

interface Scene<View> {
  setView(view: View): void;
  setReducedMotion(reducedMotion: boolean): void;
  dispose(): void;
}

/** three.js の場面を、図解を開いたときにだけ読み込む関数。コンポーネントの外で定義する */
type SceneLoader<View> = () => Promise<
  (canvas: HTMLCanvasElement, options: StageOptions<View>) => Scene<View>
>;

function useScene<View>(load: SceneLoader<View>, view: View) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    'loading',
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene<View> | null>(null);
  // 読み込みを待つ間にタブを替えたら、替えた後のタブから始める
  const currentView = useEffectEvent(() => view);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let cancelled = false;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => scene.current?.setReducedMotion(media.matches);
    load()
      .then((createScene) => {
        if (cancelled) return;
        scene.current = createScene(element, {
          view: currentView(),
          reducedMotion: media.matches,
        });
        media.addEventListener('change', update);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('failed');
      });
    return () => {
      cancelled = true;
      media.removeEventListener('change', update);
      scene.current?.dispose();
      scene.current = null;
    };
  }, [load]);
  useLayoutEffect(() => scene.current?.setView(view), [view]);
  return { status, canvas };
}

/** 3D の場面を描く図。読み込み中と、描けない端末での案内も出す */
function SceneFigure<View>({
  load,
  view,
  label,
}: {
  load: SceneLoader<View>;
  view: View;
  label: string;
}) {
  const { status, canvas } = useScene(load, view);
  return (
    <div className="relative">
      <canvas
        ref={canvas}
        role="img"
        aria-label={`${label}。横にドラッグして回せる`}
        className={`${ANIM_SVG_CLASS} aspect-[16/10] touch-pan-y ${status === 'failed' ? 'hidden' : 'block'}`}
      />
      {status === 'loading' && (
        <span
          className={`absolute inset-0 grid place-items-center ${ANIM_LABEL_CLASS}`}
        >
          3D 図解を読み込み中…
        </span>
      )}
      {status === 'failed' && (
        <p className={`${ANIM_SVG_CLASS} p-4 text-center ${ANIM_LABEL_CLASS}`}>
          この端末では 3D
          図解を表示できません。ボタンで替わる下の説明文で確認できます。
        </p>
      )}
    </div>
  );
}

/** タブで場面を切り替える 3D の図解 */
export function SceneDiagram<View extends string>({
  title,
  description,
  tabs,
  initialView,
  load,
}: {
  title: string;
  /** 図に何が描いてあるか（読み上げ用） */
  description: string;
  tabs: DiagramTabTexts<View>;
  initialView: View;
  load: SceneLoader<View>;
}) {
  const [view, setView] = useState(initialView);
  const { label, caption } = tabs[view];
  return (
    <DiagramFrame
      title={title}
      controls={<DiagramTabs tabs={tabs} view={view} onSelect={setView} />}
      caption={caption}
    >
      <SceneFigure load={load} view={view} label={`${description}${label}`} />
    </DiagramFrame>
  );
}
