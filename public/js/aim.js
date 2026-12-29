// Decide se a mira está sobre uma pessoa. Coordenadas de 0 a 1 dentro do quadrado analisado;
// a mira é sempre o centro da imagem.
import { DETECTOR } from './config.js';

const EDGE = .025, TALL = 2.4; // altura média de uma pessoa em pé: 2,4 vezes a largura da caixa
export const cutTop = b => b.y < EDGE, cutBottom = b => b.y + b.h > 1 - EDGE;

/** Corpo inteiro estimado, quando a borda da imagem corta a pessoa. stretch varia a estimativa. */
export function bodyOf(box, stretch = 1) {
  const top = cutTop(box), bottom = cutBottom(box);
  if (!top && !bottom) return box;
  const h = Math.max(box.h, box.w * TALL * stretch);
  // Cortada só em cima: os pés aparecem, a altura cresce para cima. Nos dois lados: divide a sobra.
  const y = !top ? box.y : !bottom ? box.y + box.h - h : box.y - (h - box.h) * .3;
  return { x: box.x, y, w: box.w, h };
}
/** Hipóteses de corpo inteiro para comparar a roupa na altura certa. */
export const bodies = box => cutTop(box) || cutBottom(box) ? [box, ...[.8, 1, 1.3].map(s => bodyOf(box, s))] : [box];

/** Só uma parte aparece por trás de algo: hipóteses de corpo inteiro para baixo (busto) e para cima (pernas). */
export const partial = box => cutTop(box) || cutBottom(box) || box.w < box.h * .45 ? []
  : [...[1.4, 1.9].map(m => ({ ...box, h: box.h * m })), ...[1.6, 2.1].map(m => ({ ...box, y: box.y + box.h - box.h * m, h: box.h * m }))];

/** Região da cabeça: topo da caixa, proporcional ao menor lado para valer de corpo inteiro ou só busto. */
export function headOf(box) {
  const height = Math.min(box.h * .3, box.w * .5);
  const width = Math.min(box.w, height * 1.1);
  return { x: box.x + (box.w - width) / 2, y: box.y, w: width, h: height };
}

/** Outra pessoa perto da mira? Corpo inteiro não reconhecido já basta; de um pedaço estreito ou baixo, exige pouca semelhança. */
export function strangerAt(boxes, least, pad = .06) {
  return boxes.some(b => {
    if (b.foe || !inside(b, .5, .5, pad)) return false;
    const slim = b.w / b.h;
    return (slim > .28 && slim < .45) || !(b.score >= least);
  });
}

/** Mira na cabeça, com folga em cima e dos lados: de longe ela é pequena e a mão treme. */
function onHead(box) {
  const { x, y, w, h } = headOf(box), side = w * .25, over = h * .5;
  return !cutTop(box) && .5 >= x - side && .5 <= x + w + side && .5 >= y - over && .5 <= y + h + Math.max(.01, box.h < .35 ? box.h * .05 : 0); // pequena na imagem: a caixa também é menos exata
}

const inside = (b, x, y, pad) => x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;

/**
 * @param boxes  pessoas detectadas
 * @param crop   lado do quadrado analisado em relação ao menor lado da câmera (1 sem zoom)
 * @returns null ou { box, zone: 'head' | 'body' | 'legs', near }
 */
export function aimAt(boxes, tolerance, crop = 1) {
  let best = null, distance = Infinity;
  for (const box of boxes) {
    if (!inside(box, .5, .5, tolerance) && !onHead(box)) continue;
    // Quem está mesmo na mira ganha de quem está só perto dela.
    const d = (onHead(box) || inside(box, .5, .5, 0) ? 0 : 1) + (onHead(box) ? 0 : Math.hypot(box.x + box.w / 2 - .5, box.y + box.h / 2 - .5));
    if (d < distance) { best = box; distance = d; }
  }
  if (!best) return null;
  const body = bodyOf(best);
  return {
    box: best,
    zone: onHead(best) ? 'head' : .5 > body.y + body.h * .53 ? 'legs' : 'body',
    near: body.h * crop >= DETECTOR.nearSize,
  };
}
