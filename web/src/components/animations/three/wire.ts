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
  const layers = [{ radius: 0.115, geometry: tube(points, 0.115) }];
  part.tint(
    new T.Mesh(
      layers[0].geometry,
      new T.MeshStandardMaterial({ color, roughness: 0.54 }),
    ),
  );
  // 白い電線は、明るい下地の上でも見えるように縁取る
  if (name === 'white') {
    const geometry = tube(points, 0.163);
    layers.push({ radius: 0.163, geometry });
    part.tint(
      new T.Mesh(
        geometry,
        new T.MeshBasicMaterial({ color: 0x485a70, side: T.BackSide }),
      ),
    );
  }
  return {
    ...part,
    points,
    /** 始点から、全体の progress（0〜1）の所まで見せる */
    grow(progress: number) {
      for (const { geometry } of layers)
        geometry.setDrawRange(0, Math.floor(progress * SEGMENTS) * SIDES * 6);
    },
    /** next を順に通る形へ替える */
    reroute(next: T.Vector3[]) {
      for (const { radius, geometry } of layers) {
        const source = tube(next, radius);
        for (const name of ['position', 'normal']) {
          const attribute = geometry.getAttribute(name) as T.BufferAttribute;
          attribute.copyArray(source.getAttribute(name).array);
          attribute.needsUpdate = true;
        }
        geometry.computeBoundingSphere();
      }
    },
  };
}
