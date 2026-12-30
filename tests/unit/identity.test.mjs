import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe, similarity, pack, unpack } from '../../public/js/appearance.js';
import { Identity } from '../../public/js/identity.js';

const W = 100, H = 200, box = { x: 20, y: 10, w: 60, h: 180 };
/** Boneco com camisa e calça de cores dadas, sob luz e ruído. */
function person(shirt, trousers, light = 1, seed = 1, grain = 24) {
  let n = seed * 7919;
  const rand = () => (n = n * 16807 % 2147483647) / 2147483647, data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = (y - box.y) / box.h, c = p < .16 ? [120, 85, 70] : p < .5 ? shirt : trousers;
    for (let k = 0; k < 3; k++) data[(y * W + x) * 4 + k] = c[k] * light + (rand() - .5) * grain * (grain > 24 ? 1 : light);
  }
  return describe(data, W, H, box, 110 * light);
}
const RED = [180, 40, 40], BLUE = [40, 60, 160], BLACK = [28, 28, 32], WHITE = [215, 215, 210];
const at = (x, look) => ({ x, y: .2, w: .2, h: .6, looks: look && [look] });
const profile = [1, 2, 3, 4].map(s => person(RED, BLACK, 1, s));

test('a mesma roupa com outra luz é parecida; outra roupa não', () => {
  assert.ok(similarity(profile[0], person(RED, BLACK, .6, 9)) > .85);
  for (const other of [person(BLUE, BLACK), person(WHITE, BLACK), person(BLACK, BLUE)]) assert.ok(similarity(profile[0], other) < .7);
});

test('só o adversário escaneado vale, mesmo com outra pessoa na mira', () => {
  const id = new Identity([{ id: 1, looks: profile }]);
  const [foe, other] = id.judge([at(.1, person(RED, BLACK, .8, 7)), at(.5, person(BLUE, BLACK, .8, 8))]);
  assert.deepEqual([foe.foe, other.foe], [true, false]);
  const [alone] = new Identity([{ id: 1, looks: profile }]).judge([at(.4, person(WHITE, BLACK))]);
  assert.equal(alone.foe, false);
});

test('dois parecidos: vale um só; um quadro ruim não derruba o alvo', () => {
  const id = new Identity([{ id: 1, looks: profile }]);
  assert.equal(id.judge([at(.1, person(RED, BLACK, 1, 5)), at(.6, person(RED, BLACK, 1, 6))]).filter(b => b.foe).length, 1);
  const one = new Identity([{ id: 1, looks: profile }]);
  for (let i = 0; i < 4; i++) one.judge([at(.4, person(RED, BLACK, 1, i + 5))]);
  assert.equal(one.judge([at(.41, person(RED, [70, 60, 60], .9, 3))])[0].foe, true);
});

test('sem escaneamento qualquer pessoa vale', () => {
  assert.equal(new Identity([{ id: 1, looks: [] }]).judge([at(.4)])[0].foe, true);
  assert.equal(new Identity([{ id: 1, looks: null }]).judge([at(.4)])[0].foe, true);
});

test('mudar o zoom não faz perder quem já era reconhecido', () => {
  const id = new Identity([{ id: 1, looks: profile }]), weak = person(RED, BLACK, 1, 5);
  id.judge([{ x: .45, y: .35, w: .1, h: .3, looks: [weak] }], 1);
  const [b] = id.judge([{ x: .4, y: .2, w: .2, h: .6, looks: [weak] }], .5);
  assert.equal(b.was, 1);
});

test('no escuro, com a imagem cheia de grão, a roupa continua reconhecível', () => {
  const dark = person(RED, BLACK, .3, 9, 70);
  assert.ok(similarity(profile[0], dark) > .75);
  assert.ok(similarity(profile[0], person(BLUE, WHITE, .3, 9, 70)) < .6);
});

test('vulto fraco só vale se as cores forem do adversário', () => {
  const faint = { ...at(.4, person(RED, BLACK, .8, 7)), sure: .22 };
  assert.equal(new Identity([{ id: 1, looks: profile }]).judge([faint])[0].foe, true);
  assert.equal(new Identity([{ id: 1, looks: profile }]).judge([{ ...faint, looks: [person(BLUE, WHITE)] }])[0].foe, false);
  assert.equal(new Identity([{ id: 1, looks: null }]).judge([{ ...faint }])[0].foe, false);
});

test('acompanha a pessoa quando o celular gira', () => {
  const id = new Identity([{ id: 1, looks: profile }]), weak = person(RED, [95, 85, 85], 1, 5);
  id.judge([at(.1, person(RED, BLACK, 1, 5))]);
  assert.equal(id.judge([at(.6, weak)], 1, { x: .5, y: 0 })[0].was, 1);
});

const team = [{ id: 1, looks: profile }, { id: 2, looks: [person(BLUE, WHITE), person(BLUE, WHITE, 1, 4)] }, { id: 3, ally: true, looks: [person(WHITE, BLACK), person(WHITE, BLACK, 1, 4)] }];
test('times: diz quem é cada um, e o parceiro não é alvo', () => {
  const [a, b, c] = new Identity(team).judge([at(.1, person(WHITE, BLACK, .9, 6)), at(.4, person(RED, BLACK, .9, 6)), at(.7, person(BLUE, WHITE, .9, 6))]);
  assert.deepEqual([a.who, a.foe, a.ally, b.who, b.foe, c.who, c.foe], [3, false, true, 1, true, 2, true]);
});
test('times: na dúvida entre o adversário e o parceiro, o tiro não conta', () => {
  const same = [{ id: 1, looks: profile }, { id: 3, ally: true, looks: profile }];
  assert.equal(new Identity(same).judge([at(.4, person(RED, BLACK, .8, 7))])[0].foe, false);
});
test('a aparência chega igual ao outro celular; texto inválido é recusado', () => {
  const [back] = unpack(pack([profile[0]]));
  assert.ok(similarity(back, profile[0]) > .99);
  for (const bad of ['', 'abc', '%%%', btoa('oi')]) assert.equal(unpack(bad), null);
});
