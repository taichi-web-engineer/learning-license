import * as T from 'three';
import { createPart } from './part';

const SEGMENTS = 96;
const SIDES = 12;
/** 電線の色と、薄くするときに下地の色へ寄せる割合。黒は、薄くしても白い電線に見えない明るさで止める */
const WIRES = {
  white: { color: 0xffffff, fade: 0.74 },
  black: { color: 0x111827, fade: 0.5 },
  /** 返り線の経路を示す図解用の色。実際の心線の色は、施工条件と使うケーブルで変わる */
  red: { color: 0xe22d35, fade: 0.7 },
};

const tube = (points: T.Vector3[], radius: number) =>
  new T.TubeGeometry(new T.CatmullRomCurve3(points), SEGMENTS, radius, SIDES);

/** points を順に通る電線。影は、もう 1 本の電線に見えるので落とさない */
export function createWire(
  scene: T.Scene,
  name: keyof typeof WIRES,
  points: T.Vector3[],
) {
  const { color, fade } = WIRES[name];
  const part = createPart(scene, fade);
  const layers = [
    new T.Mesh(
      tube(points, 0.115),
      new T.MeshStandardMaterial({ color, roughness: 0.54 }),
    ),
    // 白い電線は、明るい下地の上でも見えるように縁取る
    ...(name === 'white'
      ? [
          new T.Mesh(
            tube(points, 0.163),
            new T.MeshBasicMaterial({ color: 0x485a70, side: T.BackSide }),
          ),
        ]
      : []),
  ];
  for (const layer of layers) part.tint(layer);
  let rerouted = 0;
  return {
    ...part,
    points,
    /** 始点から、全体の progress（0〜1）の所まで見せる */
    grow(progress: number) {
      for (const { geometry } of layers)
        geometry.setDrawRange(0, Math.floor(progress * SEGMENTS) * SIDES * 6);
    },
    /** points の道筋を、点の数が同じ other の道筋へ、amount（0〜1）だけ寄せた形にする */
    reroute(other: T.Vector3[], amount: number) {
      // 電流の粒を流しているあいだなど、形が変わらないときは作り直さない
      if (amount === rerouted) return;
      rerouted = amount;
      const next = points.map((point, i) =>
        point.clone().lerp(other[i], amount),
      );
      for (const layer of layers) {
        layer.geometry.dispose();
        layer.geometry = tube(next, layer.geometry.parameters.radius);
      }
    },
  };
}
