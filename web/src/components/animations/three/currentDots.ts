import * as T from 'three';

/** 電流の粒が route を端から端まで進む時間（ミリ秒） */
const LAP_MS = 5200;

/** route に沿って流れ、終わりまで行くと始めに戻る、電流の粒 */
export function createCurrentDots(scene: T.Scene, route: T.Curve<T.Vector3>) {
  const dots = Array.from({ length: 17 }, () => {
    const dot = new T.Group();
    // 端子の真ちゅう色と紛れないよう、濃い縁を付ける
    for (const [radius, color, order] of [
      [0.2, 0x172334, 5],
      [0.14, 0xffc400, 6],
    ]) {
      const ball = new T.Mesh(
        new T.SphereGeometry(radius, 12, 8),
        new T.MeshBasicMaterial({ color, depthTest: false }),
      );
      ball.renderOrder = order;
      dot.add(ball);
    }
    scene.add(dot);
    return dot;
  });
  return (flowing: boolean, time: number) => {
    dots.forEach((dot, i) => {
      dot.visible = flowing;
      if (flowing)
        route.getPoint((i / dots.length + time / LAP_MS) % 1, dot.position);
    });
  };
}
