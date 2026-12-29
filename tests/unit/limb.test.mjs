import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, limbAt, paletteOf } from '../../public/js/appearance.js';
import { DuelRules } from '../../public/js/duel-rules.js';
import { WEAPONS } from '../../public/js/config.js';

const S = 256, fill = v => new Float32Array(S * S).fill(v);
/** Faixa vertical no centro com a cor e a classe pedidas; o resto é parede. */
function view(color, kind, half = 18, at = 128) {
  const rgba = new Uint8ClampedArray(S * S * 4).fill(140), m = { hair: fill(0), body: fill(0), face: fill(0), cloth: fill(0) };
  for (let y = 0; y < S; y++) for (let x = at - half; x < at + half; x++) { const i = y * S + x; rgba.set(color, i * 4); m[kind][i] = 1; }
  return { rgba, size: S, ...m };
}
const suit = color => { const d = new Uint8ClampedArray(100 * 200 * 4); for (let i = 0; i < d.length; i += 4) d.set(color, i); return describe(d, 100, 200, { x: 0, y: 0, w: 100, h: 200 }, 110); };
const red = paletteOf([suit([190, 40, 40])]);

test('manga com a cor do adversário conta; de outra cor, não', () => {
  assert.equal(limbAt(view([190, 40, 40], 'cloth'), red, 110), true);
  assert.equal(limbAt(view([40, 60, 190], 'cloth'), red, 110), false);
  assert.equal(limbAt(view([40, 60, 190], 'cloth'), null, 110), true); // sem escanear, qualquer pessoa
});
test('braço nu conta; parede e braço longe da mira, não', () => {
  assert.equal(limbAt(view([200, 150, 120], 'body'), red, 110), true);
  assert.equal(limbAt(view([190, 40, 40], 'cloth', 0), red, 110), false);
  assert.equal(limbAt(view([190, 40, 40], 'cloth', 10, 60), red, 110), false);
});
test('de raspão vale metade do tronco', () => {
  const r = new DuelRules({ host: true, weapon: 'spark', foeWeapon: 'spark' });
  const { damage, zone } = r.takeHit({ zone: 'limb' });
  assert.deepEqual([damage, zone], [Math.round(WEAPONS.spark.far / 2), 'limb']);
});
