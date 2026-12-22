import { MathUtils, OrthographicCamera } from 'three';

// 斜めに回しても板の角が切れないよう、板の対角ぶんの余白を見込む
const VIEW_HALF_WIDTH = 8.7;
const MAX_ANGLE = 0.5;
// 正面より少し斜めから始め、器具の高さと電線の重なりが最初から分かるようにする
const INITIAL_ANGLE = 0.22;

/** 練習ボードを斜め上から見下ろし、左右にだけ回せるカメラ */
export function createBoardCamera() {
  const camera = new OrthographicCamera(
    -VIEW_HALF_WIDTH,
    VIEW_HALF_WIDTH,
    6,
    -6,
    0.1,
    60,
  );
  let angle = INITIAL_ANGLE;
  function rotateBy(rad: number) {
    angle = MathUtils.clamp(angle + rad, -MAX_ANGLE, MAX_ANGLE);
    camera.position.set(-16 * Math.sin(angle), -16 * Math.cos(angle), 15);
    camera.up.set(0, 0, 1);
    camera.lookAt(0, 0, 0);
  }
  function setAspect(width: number, height: number) {
    camera.top = (VIEW_HALF_WIDTH * height) / width;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
  }
  rotateBy(0);
  return { camera, rotateBy, setAspect };
}
