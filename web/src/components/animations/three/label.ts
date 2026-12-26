import * as T from 'three';
import { DIAGRAM_WIDTH_PX, MIN_DIAGRAM_TEXT_PX } from '../animationTheme';

/**
 * 物に隠れず、いつも手前に出る文字。
 * px は幅 375px の画面での実寸の大きさで、下限より小さくは描かない。viewWidth は、図の左端から右端までに写る長さ
 */
export function createLabel(
  text: string,
  position: T.Vector3,
  viewWidth: number,
  px = MIN_DIAGRAM_TEXT_PX,
) {
  const size =
    (Math.max(px, MIN_DIAGRAM_TEXT_PX) * viewWidth) / DIAGRAM_WIDTH_PX;
  const canvas = document.createElement('canvas');
  canvas.width = 72 * text.length + 32;
  canvas.height = 104;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ラベル描画不可');
  ctx.font = 'bold 72px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#fff';
  ctx.strokeText(text, canvas.width / 2, 54);
  ctx.fillStyle = '#132238';
  ctx.fillText(text, canvas.width / 2, 54);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(
    new T.SpriteMaterial({ map, depthTest: false, depthWrite: false }),
  );
  sprite.position.copy(position);
  sprite.scale.set((canvas.width * size) / 72, (canvas.height * size) / 72, 1);
  sprite.renderOrder = 10;
  return sprite;
}
