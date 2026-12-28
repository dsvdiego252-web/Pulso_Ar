// Decide se a mira está sobre uma pessoa. Coordenadas de 0 a 1 dentro do quadrado analisado;
// a mira é sempre o centro da imagem.
import { DETECTOR } from './config.js';

/** Região da cabeça: topo da caixa, proporcional ao menor lado para valer de corpo inteiro ou só busto. */
export function headOf(box) {
  const height = Math.min(box.h * .3, box.w * .5);
  const width = Math.min(box.w, height * 1.1);
  return { x: box.x + (box.w - width) / 2, y: box.y, w: width, h: height };
}

const inside = (b, x, y, pad) => x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;

/**
 * @param boxes  pessoas detectadas
 * @param crop   lado do quadrado analisado em relação ao menor lado da câmera (1 sem zoom)
 * @returns null ou { box, head, near }
 */
export function aimAt(boxes, tolerance, crop = 1) {
  let best = null, distance = Infinity;
  for (const box of boxes) {
    if (!inside(box, .5, .5, tolerance)) continue;
    const d = Math.hypot(box.x + box.w / 2 - .5, box.y + box.h / 2 - .5);
    if (d < distance) { best = box; distance = d; }
  }
  if (!best) return null;
  return {
    box: best,
    head: inside(headOf(best), .5, .5, Math.min(tolerance, .015)),
    near: best.h * crop >= DETECTOR.nearSize,
  };
}
