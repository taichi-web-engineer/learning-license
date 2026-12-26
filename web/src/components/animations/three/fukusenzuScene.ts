import { MathUtils } from 'three';
import { type BoardPart, defineBoardScene } from './practiceBoard';
import { MOTION_MS } from './stage';

const VIEWS = ['step1', 'step2', 'step3', 'flow'] as const;
export type View = (typeof VIEWS)[number];

/**
 * 手順ごとに濃く見せる、つなぐ相手（ends）、ボックスの接続点（joint）、つなぐ電線（wires）。
 * 電線は、手順の動きのうち from から to までのあいだに伸ばす
 */
const STEPS = [
  {
    // スイッチは、白をつながないことが分かるように、ここでも見せる
    ends: ['power', 'powerN', 'lamp', 'switch', 'outlet', 'outletW'],
    joint: 'whiteJoint',
    wires: [
      { name: 'powerWhite', from: 0, to: 0.35 },
      { name: 'lampWhite', from: 0.35, to: 1 },
      { name: 'outletWhite', from: 0.35, to: 1 },
    ],
  },
  {
    ends: ['power', 'powerL', 'switch', 'outlet', 'outletW'],
    joint: 'blackJoint',
    wires: [
      { name: 'powerBlack', from: 0, to: 0.32 },
      { name: 'switchBlack', from: 0.32, to: 0.68 },
      { name: 'outletBlack', from: 0.68, to: 1 },
    ],
  },
  {
    ends: ['switch', 'lamp'],
    joint: 'redJoint',
    wires: [
      { name: 'switchRed', from: 0, to: 0.48 },
      { name: 'lampRed', from: 0.48, to: 1 },
    ],
  },
] as const satisfies readonly {
  ends: readonly BoardPart[];
  joint: BoardPart;
  wires: readonly { name: BoardPart; from: number; to: number }[];
}[];

export const createFukusenzuScene = defineBoardScene<View>(
  (board) => (view, time) => {
    const current = VIEWS.indexOf(view);
    if (view === 'flow') board.showCurrent(time);
    else {
      const { ends, joint, wires } = STEPS[current];
      board.show([...ends, joint, ...wires.map(({ name }) => name)]);
    }
    for (const [index, { joint, wires }] of STEPS.entries()) {
      board.parts[joint].group.visible = index <= current;
      for (const { name, from, to } of wires) {
        const drawn = MathUtils.inverseLerp(from, to, time / MOTION_MS);
        board.parts[name].grow(
          index === current
            ? MathUtils.clamp(drawn, 0, 1)
            : Number(index < current),
        );
      }
    }
  },
);
