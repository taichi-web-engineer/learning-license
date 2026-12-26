import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** 図の下地の色。薄くする部品の色を、この色へ寄せる */
export const BACKDROP_COLOR = 0xe3edf4;
const BACKDROP = new T.Color(BACKDROP_COLOR);

type TintedMesh = T.Mesh<
  T.BufferGeometry,
  T.MeshStandardMaterial | T.MeshBasicMaterial
>;
type Size = readonly [width: number, depth: number, height: number];

/** まとめて濃くしたり薄くしたりする、立体とラベルの集まり。fade は、薄くするときに下地の色へ寄せる割合 */
export function createPart(scene: T.Scene, fade = 0.74) {
  const group = new T.Group();
  const colors = new Map<TintedMesh, T.Color>();
  const casters: T.Mesh[] = [];
  const labels: T.Sprite[] = [];
  scene.add(group);

  function tint(mesh: TintedMesh) {
    colors.set(mesh, mesh.material.color.clone());
    group.add(mesh);
  }
  function solid(
    geometry: T.BufferGeometry,
    position: T.Vector3,
    color: number,
  ) {
    const mesh = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ color, roughness: 0.54 }),
    );
    mesh.position.copy(position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    casters.push(mesh);
    tint(mesh);
    return mesh;
  }
  return {
    group,
    /** 影を落とさない立体を足す */
    tint,
    solid,
    /** 角を丸めた直方体を足す */
    block(position: T.Vector3, size: Size, color: number, radius = 0.09) {
      const geometry = new RoundedBoxGeometry(...size, 2, radius);
      return solid(geometry, position, color);
    },
    /** 寝かせた円柱を足す */
    disc(position: T.Vector3, radius: number, height: number, color: number) {
      const geometry = new T.CylinderGeometry(radius, radius, height, 40);
      return solid(geometry.rotateX(Math.PI / 2), position, color);
    },
    label(sprite: T.Sprite) {
      labels.push(sprite);
      group.add(sprite);
    },
    /** 見てほしいときは濃くしてラベルを出し、ほかを見てほしいときは、薄くしてラベルと影を消す */
    setFocused(focused: boolean) {
      for (const [mesh, color] of colors)
        mesh.material.color.copy(color).lerp(BACKDROP, focused ? 0 : fade);
      for (const mesh of casters) mesh.castShadow = focused;
      for (const sprite of labels) sprite.visible = focused;
    },
  };
}
