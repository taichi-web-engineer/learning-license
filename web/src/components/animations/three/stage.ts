import * as T from 'three';

/** 終わりのある動きの長さ（ミリ秒） */
export const MOTION_MS = 1500;

/** 場面が渡すカメラ */
interface CameraRig {
  camera: T.Camera;
  /** 図の幅ぶんのドラッグを 1 として、横に回す */
  rotateBy(amount: number): void;
  setAspect(width: number, height: number): void;
}

interface StageContent<View> {
  /** view に切り替えてから time ミリ秒後の絵にする */
  update(view: View, time: number): void;
  /** view の動きに終わりがないか */
  isEndless(view: View): boolean;
}

export interface StageOptions<View> {
  view: View;
  reducedMotion: boolean;
}

function playback<View>(
  draw: () => void,
  { update, isEndless }: StageContent<View>,
  { view, reducedMotion }: StageOptions<View>,
) {
  let frame = 0;
  let previous: number | undefined;
  let visible = true;
  let elapsed = 0;
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = undefined;
  }
  function schedule() {
    const moving = isEndless(view) || elapsed < MOTION_MS;
    if (visible && !document.hidden && !reducedMotion && moving) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else stop();
  }
  function tick(timestamp: number) {
    frame = 0;
    if (previous !== undefined && timestamp > previous) {
      elapsed += timestamp - previous;
      draw();
    }
    previous = timestamp;
    schedule();
  }
  function restart() {
    stop();
    elapsed = 0;
    draw();
    schedule();
  }
  return {
    stop,
    schedule,
    update() {
      // 動きを減らす設定では、動きの途中を見せず終わりの絵を出す
      update(view, reducedMotion ? MOTION_MS : elapsed);
    },
    setVisible(value: boolean) {
      visible = value;
      schedule();
    },
    setView(next: View) {
      if (view === next) return;
      view = next;
      restart();
    },
    setReducedMotion(next: boolean) {
      reducedMotion = next;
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
  player: Pick<ReturnType<typeof playback<unknown>>, 'schedule' | 'setVisible'>,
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

function release(scene: T.Scene) {
  const materials = new Set<T.Material>();
  scene.traverse((object) => {
    if (object instanceof T.Mesh || object instanceof T.Sprite) {
      if (object instanceof T.Sprite) object.material.map?.dispose();
      else object.geometry.dispose();
      materials.add(object.material);
    }
    if (object instanceof T.DirectionalLight) object.shadow.dispose();
  });
  for (const material of materials) material.dispose();
}

/**
 * canvas に、明かりを当てた場面を描く。場面ごとに違うのは、カメラと、build が置く物とその動きだけ。
 * 描画できない端末では、作りかけたものを片付けて例外を投げる
 */
export function createStage<View>(
  canvas: HTMLCanvasElement,
  options: StageOptions<View>,
  { camera, rotateBy, setAspect }: CameraRig,
  build: (scene: T.Scene) => StageContent<View>,
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const scene = new T.Scene();
  const events = new AbortController();
  let player: ReturnType<typeof playback<View>> | undefined;
  function dispose() {
    player?.stop();
    events.abort();
    release(scene);
    renderer.dispose();
  }
  function draw() {
    player?.update();
    renderer.render(scene, camera);
  }
  function fit() {
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || Math.round((width * 10) / 16);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    setAspect(width, height);
    draw();
  }
  function rotate(amount: number) {
    rotateBy(amount);
    draw();
  }
  try {
    // renderer の背景色は WebGL の復旧で黒に戻るので、シーン側に持たせる
    scene.background = new T.Color(0xf8fafc);
    renderer.shadowMap.enabled = true;
    light(scene);
    player = playback(draw, build(scene), options);
    fit();
    observe(canvas, player, fit, events.signal);
    dragToRotate(canvas, rotate, events.signal);
    player.schedule();
    const { setView, setReducedMotion } = player;
    return { setView, setReducedMotion, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
