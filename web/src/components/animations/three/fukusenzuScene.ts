import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createBoardCamera } from './boardCamera';

type Step = 1 | 2 | 3;
type View = Step | 'flow';
const point = (x: number, y: number, z = 0.46) => new T.Vector3(x, y, z);
const ink = 0x172334;
const steel = 0x899ab1;
const ivory = 0xfff9e9;
const brass = 0xe9a74c;

function label(
  text: string,
  position: T.Vector3,
  size = 0.6,
  color = '#132238',
) {
  const canvas = document.createElement('canvas');
  canvas.width = 72 * text.length + 32;
  canvas.height = 104;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ラベル描画不可');
  ctx.font = 'bold 72px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#fff';
  ctx.strokeText(text, canvas.width / 2, 54);
  ctx.fillStyle = color;
  ctx.fillText(text, canvas.width / 2, 54);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(
    new T.SpriteMaterial({ map, depthTest: false, depthWrite: false }),
  );
  sprite.position.copy(position);
  sprite.scale.set((canvas.width * size) / 72, (canvas.height * size) / 72, 1);
  sprite.renderOrder = 10;
  return sprite;
}

const duration = 1500;
function toolsFor(scene: T.Scene) {
  function solid(
    geometry: T.BufferGeometry,
    position: T.Vector3,
    color: number,
  ) {
    const material = new T.MeshStandardMaterial({ color, roughness: 0.54 });
    const mesh = new T.Mesh(geometry, material);
    mesh.position.copy(position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }
  function block(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    r = 0.09,
  ) {
    return solid(new RoundedBoxGeometry(w, h, d, 2, r), point(x, y, z), color);
  }
  function disc(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    color: number,
  ) {
    return solid(
      new T.CylinderGeometry(r, r, h, 40).rotateX(Math.PI / 2),
      point(x, y, z),
      color,
    );
  }
  function terminal(p: T.Vector3, color: number) {
    disc(p.x, p.y, p.z - 0.12, 0.29, 0.2, ink);
    disc(p.x, p.y, p.z, 0.24, 0.14, color);
    disc(p.x, p.y, p.z + 0.1, 0.14, 0.09, brass);
    block(p.x, p.y, p.z + 0.15, 0.2, 0.045, 0.012, ink).rotation.z = 0.65;
  }
  return { scene, solid, block, disc, terminal };
}
type Tools = ReturnType<typeof toolsFor>;
const n = point(-5.2, 1.05, 0.83),
  l = point(-5.2, -0.65, 0.83);
const neutral = point(-1.92, 1.05),
  live = point(-1.92, -0.65),
  back = point(-0.36, 0.14);
const shell = point(3.16, 2.98, 0.5),
  center = point(3.16, 1.68, 0.5);
const input = point(1.4, -1.86, 0.47),
  output = point(2.5, -1.86, 0.47);
const w = point(4.78, -1.86, 0.47),
  hot = point(5.88, -1.86, 0.47);

function base({ scene, block, disc, terminal }: Tools) {
  block(0, 0, -0.19, 14.5, 10, 0.36, 0xc7d5e3, 0.18);
  block(0, 0, -0.05, 14.4, 9.9, 0.12, 0xe3edf4);
  for (const x of [-6.82, 6.82])
    for (const y of [-4.5, 4.5]) {
      disc(x, y, 0.04, 0.14, 0.05, steel);
      block(x, y, 0.07, 0.18, 0.04, 0.02, ink).rotation.z = 0.7;
    }
  block(-5.66, 0.2, 0.32, 2.1, 3, 0.64, 0x36485e, 0.16);
  for (const [p, c, name] of [
    [n, 0xffffff, 'N'],
    [l, ink, 'L'],
  ] as const) {
    block(-5.65, p.y, 0.69, 1.8, 1.24, 0.15, c);
    terminal(p, c);
    scene.add(label(name, point(-6.12, p.y, 0.81), 0.68));
  }
  scene.add(label('電源', point(-5.65, 2.48)));

  block(-1.14, 0.2, 0.1, 3.36, 3.24, 0.2, steel);
  block(-1.14, 0.2, 0.21, 3.08, 2.98, 0.06, 0xc2cfdd);
  for (const side of [-1, 1]) {
    block(-1.14, 0.2 + side * 1.55, 0.31, 3.36, 0.14, 0.5, 0x667990);
    block(-1.14 + side * 1.61, 0.2, 0.31, 0.14, 3, 0.5, 0x667990);
    disc(-1.14 + side * 1.27, 0.2 - side * 1.23, 0.28, 0.12, 0.07, steel);
  }
  scene.add(label('ボックス', point(-1.56, 2.83)));
  const joints = [neutral, live, back].map((p) => {
    const joint = new T.Group();
    joint.add(
      disc(p.x, p.y, 0.53, 0.28, 0.3, ink),
      disc(p.x, p.y, 0.71, 0.21, 0.1, brass),
    );
    scene.add(joint);
    return joint;
  });
  return joints;
}
function lamp({ scene, disc, terminal, solid }: Tools) {
  disc(4.06, 2.33, 0.16, 1.34, 0.32, 0x344356);
  disc(4.06, 2.33, 0.36, 1.24, 0.15, ivory);
  terminal(shell, ivory);
  terminal(center, ink);
  disc(4.06, 2.33, 0.61, 0.77, 0.44, 0x394459);
  for (let i = 0; i < 4; i++)
    disc(4.06, 2.33, 0.84 + i * 0.13, 0.54 - i * 0.02, 0.09, brass);
  const bulb = solid(
    new T.SphereGeometry(0.87, 40, 28),
    point(4.06, 2.33, 1.93),
    0xd6edf9,
  );
  bulb.scale.z = 1.12;
  bulb.material.transparent = true;
  bulb.material.opacity = 0.67;
  bulb.material.roughness = 0.19;
  bulb.castShadow = false;
  const filament = new T.CatmullRomCurve3(
    [-1, 0, 1].map((i) =>
      point(4.06 + i * 0.34, 2.33, 2.18 - Math.abs(i) * 0.7),
    ),
  );
  solid(new T.TubeGeometry(filament, 24, 0.045, 8), point(0, 0, 0), 0xad712e);
  const glow = new T.PointLight(0xffbb39, 0, 5);
  glow.position.set(4.06, 2.33, 2.1);
  scene.add(glow, label('照明', point(5.98, 3.02)));
  return { bulb, glow };
}
function devices({ scene, block, terminal }: Tools) {
  for (const x of [1.95, 5.33]) {
    block(x, -2.68, 0.14, 2.42, 2.48, 0.28, steel);
    block(x, -2.68, 0.32, 2.26, 2.32, 0.23, ivory);
  }
  for (const p of [input, output, w, hot]) terminal(p, p === w ? ivory : ink);
  block(1.95, -3, 0.5, 1.81, 1.45, 0.16, ink);
  const rocker = block(1.95, -3, 0.74, 1.6, 1.26, 0.34, 0xf7fafc, 0.12);
  const marker = block(0, 0.34, 0.18, 0.64, 0.115, 0.03, 0x168575);
  rocker.add(marker);
  block(5.33, -3, 0.5, 1.85, 1.44, 0.2, 0xffffff);
  for (const x of [4.94, 5.72])
    block(x, -3, 0.61, 0.19, x < 5 ? 0.93 : 0.72, 0.05, ink);
  const cross = label('✕', point(1.95, -3, 0.94), 1.04, '#b91c1c');
  scene.add(
    cross,
    label('W', point(4.0, -2.6, 0.62), 0.6),
    label('スイッチ', point(1.95, -4.64, 0)),
    label('コンセント', point(5.33, -4.64, 0)),
  );
  return { cross, rocker };
}
function wiring({ scene, solid }: Tools) {
  const wires: {
    step: Step;
    geometry: T.TubeGeometry;
    start: number;
    end: number;
  }[] = [];
  function wire(
    step: Step,
    start: number,
    end: number,
    ...points: T.Vector3[]
  ) {
    const curve = new T.CatmullRomCurve3(points);
    const geometry = new T.TubeGeometry(curve, 96, 0.115, 12);
    solid(geometry, point(0, 0, 0), [0, 0xffffff, 0x111827, 0xe22d35][step]);
    wires.push({ step, geometry, start, end });
    if (step === 1) {
      const edge = new T.TubeGeometry(curve, 96, 0.163, 12);
      scene.add(
        new T.Mesh(
          edge,
          new T.MeshBasicMaterial({ color: 0x485a70, side: T.BackSide }),
        ),
      );
      wires.push({ step, geometry: edge, start, end });
    }
    return curve;
  }
  return { wire, wires };
}
function circuit(wire: ReturnType<typeof wiring>['wire'], bulb: T.Vector3) {
  const v = point;
  const inlet = (p: T.Vector3) => v(-2.76, p.y, 0.76);
  const sourceN = wire(1, 0, 0.35, n, inlet(n), neutral);
  const rise = [v(-0.89, 1.14, 0.72), v(0.35, 2.83), v(1.35, 2.98)];
  const lampN = wire(1, 0.35, 1, neutral, ...rise, shell);
  const upper = [v(-0.75, 0.96, 0.72), v(0.55, 0.86, 0.72)];
  wire(1, 0.35, 1, neutral, ...upper, v(4.24, 0.75), v(4.78, 0.23), w);
  const sourceL = wire(2, 0, 0.32, l, inlet(l), live);
  const lower = [v(-1.15, -0.81, 0.73), v(0.45, -0.85, 0.72), v(1.29, -1.02)];
  const feed = wire(2, 0.32, 0.68, live, ...lower, input);
  const jumper = [
    v(1.6, -1.08, 0.82),
    v(3.32, -0.56, 0.95),
    v(5.63, -0.65, 0.86),
  ];
  wire(2, 0.68, 1, input, ...jumper, hot);
  const bend = [v(2.42, -0.34), v(1.83, 0.09), v(0.5, 0.14, 0.76)];
  const ret = wire(3, 0, 0.48, output, ...bend, back);
  const lampL = wire(
    3,
    0.48,
    1,
    back,
    v(0.53, 0.55, 1.08),
    v(1.54, 1.6),
    center,
  );
  const route = new T.CurvePath<T.Vector3>();
  route.add(sourceL);
  route.add(feed);
  route.add(new T.LineCurve3(input, output));
  route.add(ret);
  route.add(lampL);
  route.add(new T.CatmullRomCurve3([center, bulb, shell]));
  for (const curve of [lampN, sourceN])
    route.add(new T.CatmullRomCurve3([...curve.points].reverse()));
  return route;
}
function buildBoard(scene: T.Scene) {
  const tools = toolsFor(scene);
  const joints = base(tools);
  const { bulb, glow } = lamp(tools);
  const { cross, rocker } = devices(tools);
  const { wire, wires } = wiring(tools);
  const route = circuit(wire, bulb.position);
  const dots = Array.from({ length: 17 }, () => {
    const dot = new T.Mesh(
      new T.SphereGeometry(0.135, 12, 8),
      new T.MeshBasicMaterial({ color: 0xffb000, depthTest: false }),
    );
    dot.renderOrder = 5;
    scene.add(dot);
    return dot;
  });
  function showWires(view: View, step: Step, time: number) {
    for (const wire of wires) {
      const progress =
        view === wire.step
          ? T.MathUtils.clamp(
              (time / duration - wire.start) / (wire.end - wire.start),
              0,
              1,
            )
          : Number(step >= wire.step);
      wire.geometry.setDrawRange(0, Math.floor(progress * 96) * 12 * 6);
    }
  }
  return (view: View, on: boolean, time: number) => {
    const lit = view === 'flow' && on;
    const step = view === 'flow' ? 3 : view;
    cross.visible = step === 1;
    rocker.rotation.x = lit ? -0.31 : 0.31;
    bulb.material.emissive.setHex(lit ? 0xffbd18 : 0);
    bulb.material.opacity = lit ? 0.94 : 0.67;
    glow.intensity = lit ? 7 : 0;
    showWires(view, step, time);
    joints.forEach((joint, i) => {
      joint.visible = step > i;
    });
    dots.forEach((dot, i) => {
      dot.visible = lit;
      if (lit)
        route.getPoint((i / dots.length + time / 5200) % 1, dot.position);
    });
  };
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
function playback(draw: () => void, reducedMotion: boolean) {
  let frame = 0;
  let previous: number | undefined;
  let visible = true;
  let view: View = 3;
  let on = true;
  let elapsed = 0;
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = undefined;
  }
  function schedule() {
    const moving = view === 'flow' ? on : elapsed < duration;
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
    render(update: ReturnType<typeof buildBoard>) {
      // 動きを減らす設定では、電線が伸びる途中を見せず完成形を出す
      update(view, on, reducedMotion ? duration : elapsed);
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
    setSwitchOn(next: boolean) {
      if (on === next) return;
      on = next;
      if (view === 'flow') restart();
    },
    setReducedMotion(next: boolean) {
      reducedMotion = next;
      restart();
    },
  };
}
function observe(
  canvas: HTMLCanvasElement,
  player: ReturnType<typeof playback>,
  fit: () => void,
  rotateBy: (rad: number) => void,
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
export function createFukusenzuScene(
  canvas: HTMLCanvasElement,
  { reducedMotion }: { reducedMotion: boolean },
) {
  const scene = new T.Scene();
  const view = createBoardCamera();
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  const events = new AbortController();
  let update: ReturnType<typeof buildBoard>;
  const player = playback(draw, reducedMotion);
  function dispose() {
    player.stop();
    events.abort();
    release(scene);
    renderer.dispose();
  }
  function draw() {
    player.render(update);
    renderer.render(scene, view.camera);
  }
  function rotateBy(rad: number) {
    view.rotateBy(rad);
    draw();
  }
  function fit() {
    const width = canvas.clientWidth || 320;
    const height = canvas.clientHeight || Math.round((width * 11) / 16);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    view.setAspect(width, height);
    draw();
  }
  try {
    // renderer の背景色は WebGL の復旧で黒に戻るので、シーン側に持たせる
    scene.background = new T.Color(0xf8fafc);
    renderer.shadowMap.enabled = true;
    light(scene);
    update = buildBoard(scene);
    fit();
    observe(canvas, player, fit, rotateBy, events.signal);
    player.schedule();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    setView: player.setView,
    setSwitchOn: player.setSwitchOn,
    setReducedMotion: player.setReducedMotion,
    rotateBy,
    dispose,
  };
}
