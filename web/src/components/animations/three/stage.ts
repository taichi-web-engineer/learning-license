import * as T from 'three';

/** 終わりのある動きの長さ（ミリ秒） */
const MOTION_MS = 1500;
/** 動きを減らす設定。開いている間に変わることもある */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** 場面が渡すカメラ */
interface CameraRig {
  camera: T.Camera;
  /** 図の幅ぶんのドラッグを 1 として、横に回す */
  rotateBy(amount: number): void;
  setAspect(width: number, height: number): void;
}

export interface StageContent<View> {
  /**
   * view に切り替えてから time ミリ秒後の絵にする。
   * progress は、終わりのある動きの進み具合で、0 から始まって 1 で止まる
   */
  update(view: View, progress: number, time: number): void;
  /** 直前の update で描いた動きに、終わりがないか */
  isEndless(): boolean;
}

function playback<View>(
  renderer: T.WebGLRenderer,
  render: () => void,
  { update, isEndless }: StageContent<View>,
  view: View,
) {
  let previous: number | undefined;
  let visible = true;
  let elapsed = 0;
  function draw() {
    // 動きを減らす設定では、動きの途中を見せず終わりの絵を出す
    const time = reducedMotion.matches ? MOTION_MS : elapsed;
    update(view, Math.min(time / MOTION_MS, 1), time);
    render();
  }
  function schedule() {
    const moving = isEndless() || elapsed < MOTION_MS;
    const running =
      visible && !document.hidden && !reducedMotion.matches && moving;
    // 止めていた間の時間を、動きに数えない
    if (!running) previous = undefined;
    renderer.setAnimationLoop(running ? tick : null);
  }
  function tick(timestamp: number) {
    if (previous !== undefined && timestamp > previous) {
      elapsed += timestamp - previous;
      draw();
    }
    previous = timestamp;
    schedule();
  }
  function restart() {
    previous = undefined;
    elapsed = 0;
    draw();
    schedule();
  }
  return {
    draw,
    schedule,
    restart,
    setVisible(value: boolean) {
      visible = value;
      schedule();
    },
    setView(next: View) {
      if (view === next) return;
      view = next;
      restart();
    },
  };
}

function dragToRotate(
  canvas: HTMLCanvasElement,
  rotateBy: (amount: number) => void,
  signal: AbortSignal,
) {
  let lastX = 0;
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      lastX = event.clientX;
    },
    { signal },
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (!event.isPrimary || !canvas.hasPointerCapture(event.pointerId))
        return;
      rotateBy((event.clientX - lastX) / canvas.clientWidth);
      lastX = event.clientX;
    },
    { signal },
  );
}

function observe(
  canvas: HTMLCanvasElement,
  player: ReturnType<typeof playback<unknown>>,
  fit: () => void,
  signal: AbortSignal,
) {
  const resize = new ResizeObserver(fit);
  const intersection = new IntersectionObserver((entries) =>
    player.setVisible(entries[entries.length - 1].isIntersecting),
  );
  signal.addEventListener('abort', () => {
    resize.disconnect();
    intersection.disconnect();
  });
  resize.observe(canvas);
  intersection.observe(canvas);
  document.addEventListener('visibilitychange', player.schedule, { signal });
  reducedMotion.addEventListener('change', player.restart, { signal });
  // three.js は復旧時に内部状態を作り直すだけで再描画しないため、静止中の図が空白のまま残る
  canvas.addEventListener('webglcontextrestored', fit, { signal });
}

function light(scene: T.Scene) {
  const sun = new T.DirectionalLight(0xfff5e6, 2.2);
  sun.position.set(-4, 6, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -10,
    right: 10,
    top: 10,
    bottom: -10,
  });
  sun.shadow.normalBias = 0.025;
  scene.add(sun, new T.HemisphereLight(0xffffff, 0xb2c2db, 1.75));
}

/** 材質のシェーダーを片付ける。形・テクスチャ・影は、renderer.dispose() が片付ける */
function releaseMaterials(scene: T.Scene) {
  scene.traverse((object) => {
    if (object instanceof T.Mesh || object instanceof T.Sprite)
      object.material.dispose();
  });
}

/**
 * canvas に、明かりを当てた場面を描く。場面ごとに違うのは、カメラと、build が置く物とその動きだけ。
 * 描画できない端末では、作りかけたものを片付けて例外を投げる
 */
export function createStage<View>(
  canvas: HTMLCanvasElement,
  view: View,
  { camera, rotateBy, setAspect }: CameraRig,
  build: (scene: T.Scene) => StageContent<View>,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene();
  const events = new AbortController();
  function dispose() {
    events.abort();
    releaseMaterials(scene);
    renderer.dispose();
  }
  try {
    // renderer の背景色は WebGL の復旧で黒に戻るので、シーン側に持たせる
    scene.background = new T.Color(0xf8fafc);
    renderer.shadowMap.enabled = true;
    light(scene);
    const render = () => renderer.render(scene, camera);
    const player = playback(renderer, render, build(scene), view);
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height, false);
      setAspect(width, height);
      player.draw();
    };
    const rotate = (amount: number) => {
      rotateBy(amount);
      player.draw();
    };
    fit();
    observe(canvas, player, fit, events.signal);
    dragToRotate(canvas, rotate, events.signal);
    player.schedule();
    return { setView: player.setView, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
