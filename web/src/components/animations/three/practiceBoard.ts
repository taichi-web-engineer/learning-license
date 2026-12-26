import * as T from 'three';
import { BOARD_VIEW_WIDTH, createBoardCamera } from './boardCamera';
import { createCurrentDots } from './currentDots';
import { createLabel } from './label';
import { BACKDROP_COLOR, createPart } from './part';
import { createStage, type StageOptions } from './stage';
import { createWire } from './wire';

export const at = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
export const boardLabel = (text: string, position: T.Vector3, px?: number) =>
  createLabel(text, position, BOARD_VIEW_WIDTH, px);

const INK = 0x172334;
const STEEL = 0x899ab1;
const BRASS = 0xe9a74c;

const LAMP = at(5, 2.4, 0);
const BULB = at(5, 2.4, 1.9);
const SWITCH = at(-2.15, -3.05, 0);
const OUTLET = at(2.15, -3.05, 0);
/** 取付枠に付く器具の、上側（1）か下側（-1）の端子の、左（-1）か右（1）の穴。左右の穴は、同じ極として中でつながっている */
const hole = (device: T.Vector3, side: 1 | -1, dx: 1 | -1) =>
  at(device.x + dx * 0.36, device.y + side * 1.28, 0.72);

/** 電線をつなぐ所。ボックスの接続点は、取付枠へ行く電線どうしが交差しない順に並べる */
export const SPOTS = {
  powerN: at(-5.1, 3.4, 0.83),
  powerL: at(-5.1, 1.75, 0.83),
  redJoint: at(-1.95, 2, 0.62),
  blackJoint: at(-0.65, 2.5, 0.62),
  whiteJoint: at(0.65, 3.05, 0.62),
  switchTop: hole(SWITCH, 1, -1),
  /** 渡り線を差す、switchTop と同じ極の、もう 1 つの穴 */
  switchTopSpare: hole(SWITCH, 1, 1),
  switchBottom: hole(SWITCH, -1, -1),
  outletTop: hole(OUTLET, 1, -1),
  outletBottom: hole(OUTLET, -1, 1),
};

/** スイッチの電源側の端子とコンセントをつなぐ渡り線。取付枠の中央の、空いた所を通す */
export const JUMPER_ROUTE = [
  SPOTS.switchTopSpare,
  at(-1, -1.9, 0.8),
  at(0, -2.35, 0.62),
  at(1, -1.9, 0.8),
  SPOTS.outletTop,
];

function plate(scene: T.Scene) {
  const { block, disc } = createPart(scene);
  block(at(0, 0, -0.19), [14.5, 10.2, 0.36], 0xc7d5e3, 0.18);
  block(at(0, 0, -0.05), [14.4, 10.1, 0.12], BACKDROP_COLOR);
  for (const x of [-6.82, 6.82])
    for (const y of [-4.6, 4.6]) {
      disc(at(x, y, 0.04), 0.14, 0.05, STEEL);
      block(at(x, y, 0.07), [0.18, 0.04, 0.02], INK).rotation.z = 0.7;
    }
}

function powerSource(scene: T.Scene) {
  const power = createPart(scene);
  power.block(at(-5.66, 2.575, 0.32), [2.1, 3.1, 0.64], 0x36485e, 0.16);
  power.label(boardLabel('電源', at(-5.7, 5.05, 0.3), 12));
  const pole = ({ x, y }: T.Vector3, name: string, color: number) => {
    const part = createPart(scene);
    part.block(at(-5.65, y, 0.69), [1.8, 1.24, 0.15], color);
    part.disc(at(x, y, 0.8), 0.27, 0.12, BRASS);
    part.disc(at(x, y, 0.87), 0.13, 0.02, INK);
    part.label(boardLabel(name, at(-6.05, y, 0.81), 12));
    return part;
  };
  return {
    power,
    powerN: pole(SPOTS.powerN, 'N', 0xffffff),
    powerL: pole(SPOTS.powerL, 'L', INK),
  };
}

function jointBox(scene: T.Scene) {
  const box = createPart(scene);
  const [x, y, width, depth] = [-0.6, 2.85, 4.3, 2.9];
  const wall = 0x667990;
  box.block(at(x, y, 0.1), [width, depth, 0.2], STEEL);
  box.block(at(x, y, 0.21), [width - 0.28, depth - 0.26, 0.06], 0xc2cfdd);
  for (const side of [-0.5, 0.5]) {
    box.block(at(x, y + side * depth, 0.31), [width, 0.14, 0.5], wall);
    box.block(at(x + side * width, y, 0.31), [0.14, depth, 0.5], wall);
  }
  box.label(boardLabel('ボックス', at(-0.7, 5.5, 0.3), 12));
  const joint = (spot: T.Vector3) => {
    const part = createPart(scene);
    part.disc(at(spot.x, spot.y, 0.45), 0.27, 0.5, BRASS);
    return part;
  };
  return {
    box,
    redJoint: joint(SPOTS.redJoint),
    blackJoint: joint(SPOTS.blackJoint),
    whiteJoint: joint(SPOTS.whiteJoint),
  };
}

function lampReceptacle(scene: T.Scene) {
  const lamp = createPart(scene);
  const above = (z: number) => at(LAMP.x, LAMP.y, z);
  lamp.disc(above(0.2), 1.34, 0.4, 0x2b3645);
  lamp.disc(above(0.5), 0.86, 0.3, 0x39475a);
  for (let i = 0; i < 4; i++)
    lamp.disc(above(0.78 + i * 0.13), 0.54 - i * 0.02, 0.09, BRASS);
  const glass = new T.MeshStandardMaterial({
    color: 0xd6edf9,
    roughness: 0.19,
    transparent: true,
  });
  const bulb = new T.Mesh(new T.SphereGeometry(0.87, 40, 28), glass);
  bulb.position.copy(BULB);
  bulb.scale.z = 1.12;
  lamp.tint(bulb);
  const glow = new T.PointLight(0xffbb39, 0, 5);
  glow.position.copy(above(2.1));
  lamp.group.add(glow);
  lamp.label(boardLabel('照明', at(6.55, 0.95, 0.3), 12));
  return {
    lamp,
    setLit(lit: boolean) {
      glass.emissive.setHex(lit ? 0xffbd18 : 0);
      glass.opacity = lit ? 0.94 : 0.67;
      glow.intensity = lit ? 7 : 0;
    },
  };
}

/** 縦に付けたときの上が左に来るように寝かせた、連用取付枠 */
function mountingStrap(scene: T.Scene) {
  const strap = createPart(scene);
  const metal = 0x8d9cae;
  const { y } = SWITCH;
  for (const side of [-1, 1]) {
    const x = side * 3.85;
    strap.block(at(0, y + side * 1.55, 0.42), [8.7, 0.34, 0.14], metal);
    strap.block(at(x, y, 0.42), [1, 3.3, 0.14], metal);
    strap.block(at(x, y, 0.5), [0.26, 0.9, 0.02], INK, 0.01);
    for (const dy of [-1, 1]) strap.disc(at(x, y + dy, 0.5), 0.13, 0.02, INK);
  }
  strap.label(boardLabel('取付枠', at(5.5, y - 0.4, 0.3)));
  return strap;
}

/** 取付枠に付く器具の胴体。端子は、実物では裏にある差込穴を、表に描く */
function deviceBody(scene: T.Scene, center: T.Vector3) {
  const part = createPart(scene);
  part.block(at(center.x, center.y, 0.42), [2.1, 3, 0.4], 0x4a5a6c);
  for (const side of [1, -1] as const) {
    const y = center.y + side * 1.28;
    part.block(at(center.x, y, 0.66), [1.3, 0.46, 0.1], BRASS, 0.05);
    for (const dx of [1, -1] as const)
      part.disc(hole(center, side, dx), 0.14, 0.02, INK);
  }
  part.block(at(center.x, center.y, 0.62), [2, 1.9, 0.3], 0xf4f1e6);
  return part;
}

function lightSwitch(scene: T.Scene) {
  const part = deviceBody(scene, SWITCH);
  const { x, y } = SWITCH;
  const rocker = part.block(at(x, y, 0.82), [1.5, 1.6, 0.34], 0xfffefa, 0.12);
  rocker.add(part.block(at(0, 0.5, 0.18), [0.5, 0.13, 0.03], INK, 0.01));
  part.label(boardLabel('スイッチ', at(-2.5, -5.55, 0)));
  return {
    switch: part,
    /** 入れると、印のある側が沈む */
    turnSwitch(on: boolean) {
      rocker.rotation.x = on ? -0.2 : 0.2;
    },
  };
}

/** 寝かせた取付枠の上では、短い穴が上、長い穴と W が下になる */
function powerOutlet(scene: T.Scene) {
  const outlet = deviceBody(scene, OUTLET);
  const { x, y } = OUTLET;
  outlet.block(at(x, y, 0.8), [1.5, 1.6, 0.12], 0xfffefa);
  outlet.block(at(x, y + 0.36, 0.86), [0.62, 0.18, 0.05], INK);
  outlet.block(at(x, y - 0.36, 0.86), [0.86, 0.18, 0.05], INK);
  outlet.label(boardLabel('コンセント', at(2.2, -5.55, 0)));
  const outletW = createPart(scene);
  outletW.label(boardLabel('W', at(x - 0.75, SPOTS.outletBottom.y, 0.72)));
  return { outlet, outletW };
}

const whiteWires = (scene: T.Scene) => ({
  powerWhite: createWire(scene, 'white', [
    SPOTS.powerN,
    at(-2.75, 3.5, 0.76),
    SPOTS.whiteJoint,
  ]),
  lampWhite: createWire(scene, 'white', [
    SPOTS.whiteJoint,
    at(1.55, 2.85, 0.76),
    at(2.8, 2.2, 0.3),
    // 台座の裏へ入る
    at(4.2, 2.2, 0.16),
  ]),
  outletWhite: createWire(scene, 'white', [
    SPOTS.whiteJoint,
    at(1.05, 1.4, 0.8),
    at(1.4, 0.2, 0.35),
    at(2.4, -0.6, 0.55),
    at(3.45, -1.4, 0.7),
    at(3.8, -3.3, 0.7),
    at(3.2, -4.3, 0.8),
    SPOTS.outletBottom,
  ]),
});

const blackWires = (scene: T.Scene) => ({
  powerBlack: createWire(scene, 'black', [
    SPOTS.powerL,
    at(-2.75, 2.95, 0.76),
    SPOTS.blackJoint,
  ]),
  switchBlack: createWire(scene, 'black', [
    SPOTS.blackJoint,
    at(-0.78, 1.4, 0.8),
    at(-0.95, 0.15, 0.3),
    at(-1.75, -1.1, 0.7),
    SPOTS.switchTop,
  ]),
  outletBlack: createWire(scene, 'black', JUMPER_ROUTE),
});

const redWires = (scene: T.Scene) => ({
  switchRed: createWire(scene, 'red', [
    SPOTS.switchBottom,
    at(-3.2, -4.3, 0.8),
    at(-3.75, -3.4, 0.7),
    at(-3.4, -1.45, 0.68),
    at(-2.35, 0.15, 0.3),
    at(-2, 1.4, 0.8),
    SPOTS.redJoint,
  ]),
  lampRed: createWire(scene, 'red', [
    SPOTS.redJoint,
    at(-2.15, 3, 1.15),
    at(-1.5, 3.95, 0.95),
    at(1.5, 3.95, 0.8),
    at(3, 3.3, 0.3),
    // 台座の裏へ入る
    at(4.2, 2.9, 0.16),
  ]),
});

function createParts(scene: T.Scene) {
  const { setLit, ...lamp } = lampReceptacle(scene);
  const { turnSwitch, ...controls } = lightSwitch(scene);
  const parts = {
    ...powerSource(scene),
    ...jointBox(scene),
    ...lamp,
    strap: mountingStrap(scene),
    ...controls,
    ...powerOutlet(scene),
    ...whiteWires(scene),
    ...blackWires(scene),
    ...redWires(scene),
  };
  return { parts, setLit, turnSwitch };
}
type Parts = ReturnType<typeof createParts>['parts'];
export type BoardPart = keyof Parts;

/** 電源の黒から、スイッチと照明を通って、電源の白へ戻る道筋。台座の裏に隠れる照明の中は、道筋に入れない */
function currentRoute(parts: Parts) {
  const { powerBlack, switchBlack, switchRed, lampRed } = parts;
  const { lampWhite, powerWhite } = parts;
  const back = (points: T.Vector3[]) => [...points].reverse();
  const legs = [
    powerBlack.points,
    switchBlack.points,
    [SPOTS.switchTop, SPOTS.switchBottom],
    switchRed.points,
    lampRed.points,
    back(lampWhite.points),
    back(powerWhite.points),
  ];
  const route = new T.CurvePath<T.Vector3>();
  for (const points of legs) route.add(new T.CatmullRomCurve3(points));
  return route;
}

/** 電流の粒を流すときに薄くする所。電線と器具は、電流が通らないコンセントも、つながったままだと分かるように濃くしておく */
const BEHIND_CURRENT: readonly string[] = [
  'box',
  'strap',
] satisfies readonly BoardPart[];

/** 技能試験の練習ボード。左に電源、中央にボックス、右に照明、手前に、スイッチとコンセントを付けた取付枠を置く */
function createPracticeBoard(scene: T.Scene) {
  plate(scene);
  const { parts, setLit, turnSwitch } = createParts(scene);
  const showDots = createCurrentDots(scene, currentRoute(parts));
  function draw(focused: readonly string[], on: boolean, time: number) {
    for (const [name, part] of Object.entries(parts))
      part.setFocused(focused.includes(name));
    turnSwitch(on);
    setLit(on);
    showDots(on, time);
  }
  return {
    parts,
    /** スイッチを切り、focused だけを濃くしてラベルを出す */
    show(focused: readonly BoardPart[]) {
      draw(focused, false, 0);
    },
    /** スイッチを入れて照明をつけ、電流の粒を time ミリ秒ぶん流す */
    showCurrent(time: number) {
      const front = Object.keys(parts).filter(
        (name) => !BEHIND_CURRENT.includes(name),
      );
      draw(front, true, time);
    },
  };
}
type PracticeBoard = ReturnType<typeof createPracticeBoard>;

/**
 * 練習ボードを使う図解の、場面を作る関数を返す。
 * build は、view のタブに切り替えてから time ミリ秒後の絵にする関数を返す。電流の粒を流し続けるのは flow のタブだけ
 */
export function defineBoardScene<View extends string>(
  build: (
    board: PracticeBoard,
    scene: T.Scene,
  ) => (view: View, time: number) => void,
) {
  return (canvas: HTMLCanvasElement, options: StageOptions<View>) =>
    createStage(canvas, options, createBoardCamera(), (scene) => ({
      update: build(createPracticeBoard(scene), scene),
      isEndless: (view) => view === 'flow',
    }));
}
