import test from 'node:test';
import assert from 'node:assert/strict';
import { aimAt, headOf } from '../../public/js/aim.js';
import { cleanCode, newCode } from '../../public/js/net.js';

const body = { x: .4, y: .2, w: .2, h: .7 };

test('mira no tronco acerta o corpo', () => {
  const hit = aimAt([body], .02);
  assert.equal(hit.box, body); assert.equal(hit.head, false); assert.equal(hit.near, true);
});
test('mira no topo da caixa acerta a cabeça', () => {
  assert.equal(aimAt([{ x: .4, y: .46, w: .2, h: .5 }], .02).head, true);
});
test('fora da pessoa erra; a folga da arma amplia o acerto', () => {
  const beside = { x: .55, y: .2, w: .2, h: .7 };
  assert.equal(aimAt([beside], .02), null);
  assert.ok(aimAt([beside], .11));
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
