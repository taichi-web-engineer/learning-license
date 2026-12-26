import { MathUtils, type Scene } from 'three';
import { createPart } from './part';
import {
  at,
  type BoardPart,
  boardLabel,
  defineBoardScene,
  SPOTS,
} from './practiceBoard';

export type View = 'four' | 'three' | 'flow';

/** コンセントの黒を、渡り線にせず、ボックスから別に引くときの道筋 */
const SEPARATE_ROUTE = [
  SPOTS.blackJoint,
  at(0, 1.4, 0.8),
  at(0.35, 0.15, 0.3),
  at(1.45, -1.1, 0.7),
  SPOTS.outletTop,
];

/** 本数を数えるときに濃く見せる、ボックスから取付枠までの電線と渡り線、その両端 */
const COUNTED_PARTS: readonly BoardPart[] = [
  'box',
  'redJoint',
  'blackJoint',
  'whiteJoint',
  'switchRed',
  'switchBlack',
  'outletBlack',
  'outletWhite',
  'strap',
  'switch',
  'outlet',
];

/** ボックスと取付枠のあいだを横切る、本数を数える所を示す帯 */
function countingBand(scene: Scene) {
  const { group, block } = createPart(scene);
  const color = 0xffd75e;
  block(at(0.6, 0.35, 0.03), [8, 0.9, 0.04], color, 0.02);
  // 帯とひと続きの札に書き、近くの照明ではなく、帯を横切る電線の本数だと分かるようにする
  const tag = at(5, 0.1, 0.1);
  block(at(tag.x, tag.y, 0.03), [2.4, 1.5, 0.04], color, 0.02);
  const four = boardLabel('4本', tag, 20);
  const three = boardLabel('3本', tag, 20);
  const jumper = boardLabel('渡り線', at(0, -3.2, 0.3));
  group.add(four, three, jumper);
  return (counting: boolean, shared: boolean) => {
    group.visible = counting;
    four.visible = !shared;
    three.visible = shared;
    jumper.visible = shared;
  };
}

export const createScene = defineBoardScene<View>((board, scene) => {
  const showBand = countingBand(scene);
  return (view, progress, time) => {
    const moved = MathUtils.smoothstep(progress, 0, 1);
    // コンセントの黒の端は、0 ではスイッチの電源側の端子に、1 ではボックスにある
    const separate = { four: moved, three: 1 - moved, flow: 0 }[view];
    board.parts.outletBlack.reroute(SEPARATE_ROUTE, separate);
    if (view === 'flow') board.showCurrent(time);
    else board.show(COUNTED_PARTS);
    showBand(view !== 'flow', separate < 0.5);
  };
});
