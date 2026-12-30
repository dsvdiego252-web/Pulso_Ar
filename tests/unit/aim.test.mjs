import test from 'node:test';
import assert from 'node:assert/strict';
import { partial, aimAt, bodyOf, headOf, shifted } from '../../public/js/aim.js';
import { nextCrop } from '../../public/js/detector.js';
import { cleanCode, newCode } from '../../public/js/net.js';

const body = { x: .4, y: .25, w: .2, h: .7 };

test('mira no tronco acerta o corpo', () => {
  const hit = aimAt([body], .02);
  assert.equal(hit.box, body); assert.equal(hit.zone, 'body'); assert.equal(hit.near, true);
});
test('mira no topo da caixa acerta a cabeça', () => {
  assert.equal(aimAt([{ x: .4, y: .46, w: .2, h: .5 }], .02).zone, 'head');
});
test('fora da pessoa erra; a folga da arma amplia o acerto', () => {
  const beside = { x: .52, y: .2, w: .2, h: .7 };
  assert.equal(aimAt([beside], .02), null);
  assert.ok(aimAt([beside], .11, 1, .22));
  // Mesmo a arma mais folgada não acerta quem está a um palmo de distância da mira.
  assert.equal(aimAt([{ ...beside, x: .56 }], .15, 1, .22), null);
  assert.equal(aimAt([], .5), null);
});
test('com zoom, tamanho aparente não vira "perto"', () => {
  assert.equal(aimAt([body], .02, 1 / 2.6).near, false);
});
test('com duas pessoas vale a mais próxima da mira', () => {
  const behind = { x: .3, y: .1, w: .6, h: .85 };
  assert.equal(aimAt([behind, body], .02).box, body);
});
test('cabeça fica dentro da caixa', () => {
  const h = headOf(body);
  assert.ok(h.x >= body.x && h.x + h.w <= body.x + body.w && h.h < body.h / 2);
});
test('código da sala', () => {
  for (let i = 0; i < 200; i++) { const c = newCode(); assert.equal(cleanCode(c.toLowerCase()), c); }
  for (const bad of ['ABC', 'ABCDO', '', null, '<b>AB']) assert.equal(cleanCode(bad), null);
});
test('metade de baixo do corpo são as pernas, mesmo com o corpo cortado na imagem', () => {
  assert.equal(aimAt([{ x: .4, y: .05, w: .2, h: .6 }], .02).zone, 'legs');
  // De perto, só o busto aparece: o centro da imagem é o tronco, não a perna.
  assert.equal(aimAt([{ x: .2, y: .1, w: .6, h: .9 }], .02).zone, 'body');
  // Só as pernas aparecem, vindas do alto da imagem.
  assert.equal(aimAt([{ x: .3, y: 0, w: .4, h: .7 }], .02).zone, 'legs');
  assert.ok(bodyOf({ x: .2, y: .1, w: .6, h: .9 }).h > 1.3);
  assert.equal(bodyOf(body), body);
});
test('cabeça de longe: vale com a mira um pouco acima ou ao lado', () => {
  const far = (dx, dy) => [{ x: .47 + dx, y: .5 + dy, w: .06, h: .16 }]; // topo da cabeça em .5 + dy
  assert.equal(aimAt(far(0, .012), .035).zone, 'head');
  assert.equal(aimAt(far(0, .012), .001).zone, 'head'); // arma de precisão, folga mínima
  assert.equal(aimAt(far(.012, -.01), .035).zone, 'head');
  assert.equal(aimAt(far(0, -.06), .035).zone, 'body');
  assert.equal(aimAt(far(0, .05), .01), null);          // bem acima: errou
});
test('cantos vazios da caixa não são o corpo', () => {
  assert.equal(aimAt([{ x: .49, y: .4, w: .3, h: .7 }], .035), null);  // ao lado da cabeça, acima do ombro
  assert.equal(aimAt([{ x: .47, y: -.15 + .2, w: .3, h: .5 }], .035), null); // ao lado das pernas
  assert.ok(aimAt([{ x: .43, y: .25, w: .3, h: .7 }], .035));          // braço junto ao corpo
});
test('a imagem analisada é antiga: desconta o quanto a câmera girou', () => {
  const [moved] = shifted([body], .3, 0);
  assert.equal(aimAt([moved], .035), null);
  assert.equal(moved.from, body);
});
test('cabeça na mira ganha de outra pessoa ao lado', () => {
  const foe = { x: .45, y: .48, w: .1, h: .3 }, beside = { x: .51, y: .3, w: .14, h: .4 };
  assert.equal(aimAt([beside, foe], .035).box, foe);
});
test('quem aparece só da cintura para cima ganha hipóteses de corpo inteiro', () => {
  assert.equal(partial({ x: .3, y: .3, w: .2, h: .25 }).length, 4);
  assert.equal(partial({ x: .4, y: .1, w: .2, h: .7 }).length, 0);
});
test('a análise se ajusta à distância da pessoa', () => {
  const far = nextCrop([{ x: .47, y: .42, w: .06, h: .16 }], 1, 1);
  assert.ok(far < .7 && far >= 1 / 2.2 - 1e-9);
  assert.ok(nextCrop([{ x: .47, y: .42, w: .06, h: .16 }], 1, 3) < .3); // com luneta aproxima mais
  assert.equal(nextCrop([{ x: .3, y: .02, w: .4, h: .96 }], .3, 5), .3 * 1.5); // cortada: abre
  assert.equal(nextCrop([{ x: .05, y: .4, w: .06, h: .16 }], 1, 1), 1); // na beirada: não perde de vista
  const seen = new Set([0, 1, 2].map(t => nextCrop([], 1, 4, t)));
  assert.equal(seen.size, 3);
});
