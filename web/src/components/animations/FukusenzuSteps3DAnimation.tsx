import type { DiagramTabTexts } from './AnimationParts';
import { FLOW_TAB, TERMINAL_NOTE } from './practiceBoardTexts';
import { SceneDiagram } from './SceneDiagram';
import type { View } from './three/fukusenzuScene';

const TABS: DiagramTabTexts<View> = {
  step1: {
    label: 'Step 1',
    caption: `① 電源の白（接地側）を、照明の受金ねじ部の端子と、コンセントの W 側（W は接地側の印）につなぐ。この回路の片切スイッチは、電圧のかかる黒（非接地側）のほうを切って感電を防ぐので、スイッチには白をつながない。${TERMINAL_NOTE}`,
  },
  step2: {
    label: 'Step 2',
    caption: `② 電源の黒（非接地側）を、片切スイッチの一方の端子と、コンセントの非接地側（W の反対側）につなぐ。図では、電源の黒をつないだスイッチの端子から、コンセントへ黒い渡り線を出している。スイッチの手前で分かれるので、スイッチを切ってもコンセントは使える。黒を照明へ直結すると、スイッチを切っても照明に電圧がかかったままで危ないので、直結しない。${TERMINAL_NOTE}`,
  },
  step3: {
    label: 'Step 3',
    caption:
      '③ スイッチの残りの端子から照明へ、返り線をつなぐ。これで回路が完成！ 赤は返り線の経路を示す図解用の色で、実際の心線の色は施工条件と使うケーブルで変わる。',
  },
  flow: FLOW_TAB,
};

const loadScene = () =>
  import('./three/fukusenzuScene').then(
    (module) => module.createFukusenzuScene,
  );

export function FukusenzuSteps3DAnimation({ cardId }: { cardId?: string }) {
  return (
    <SceneDiagram
      title="複線図の基本3ステップ（3D）"
      description="複線図の練習ボード。左に電源、中央にボックス、右に照明、手前の取付枠にスイッチとコンセント。"
      tabs={TABS}
      initialView={cardId === 'rs-010' ? 'step2' : 'step1'}
      load={loadScene}
    />
  );
}
