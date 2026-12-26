import type { DiagramTabTexts } from './AnimationParts';
import { FLOW_TAB, TERMINAL_NOTE } from './practiceBoardTexts';
import { SceneDiagram } from './SceneDiagram';
import type { View } from './three/strapWireCountScene';

const TABS: DiagramTabTexts<View> = {
  four: {
    label: '2本＋2本＝4本',
    caption:
      'スイッチに2本（黒と、赤で描いた返り線）、コンセントに2本（黒と白）を別々に引くと、黄色い帯を横切るのは4本。照明もコンセントも使えるので誤りではないが、同じ電源の黒を2本運んでいるので、最少ではない。',
  },
  three: {
    label: '渡り線で3本',
    caption: `スイッチには黒と返り線（照明へ行く線）、コンセントには黒と白が要る。黒はどちらも同じ電源の黒なので、ボックスからは1本だけ運び、枠の中の渡り線で分け合う。だから、ボックスから取付枠まで（黄色い帯の所）は、電源の黒・電源の白・スイッチからの返り線の3本で足り、これより減らせない。渡り線は枠の中だけの線なので、この本数には数えない。返り線の赤は、経路を示す図解用の色。${TERMINAL_NOTE}`,
  },
  flow: FLOW_TAB,
};

const loadScene = () =>
  import('./three/strapWireCountScene').then(
    (module) => module.createStrapWireCountScene,
  );

export function StrapWireCount3DAnimation() {
  return (
    <SceneDiagram
      title="ボックスから取付枠までの本数（3D）"
      description="スイッチとコンセントを付けた取付枠へ、ボックスから行く電線を数える練習ボード。"
      tabs={TABS}
      initialView="three"
      load={loadScene}
    />
  );
}
