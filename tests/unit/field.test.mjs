import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DUEL, FIELD, WEAPONS } from '../../public/js/config.js';
import { DuelRules } from '../../public/js/duel-rules.js';
import { FieldShare } from '../../public/js/field.js';
import { cleanItems, ItemKeeper, isRare } from '../../public/js/items.js';
import { extract, KNOWN, learn, Loose, match, pack, recognize, Survey, unpack } from '../../public/js/places.js';

const W = 400, H = 300;
/** Cena sintética vista com giro, escala, deslocamento e luz diferentes. */
function scene(seed, { angle = 0, zoom = 1, dx = 0, dy = 0, light = 1 } = {}) {
  let n = seed * 7919 + 1;
  const rand = () => (n = n * 16807 % 2147483647) / 2147483647;
  const shapes = Array.from({ length: 170 }, () => ({ x: rand() * 640 - 320, y: rand() * 560 - 280, w: 6 + rand() * 46, h: 6 + rand() * 46, v: 25 + rand() * 170 }));
  const out = new Uint8ClampedArray(W * H), c = Math.cos(angle) / zoom, s = Math.sin(angle) / zoom;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x - W / 2 - dx, v = y - H / 2 - dy, px = c * u + s * v, py = -s * u + c * v;
    let value = 90;
    for (const r of shapes) if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) value = r.v;
    out[y * W + x] = value * light;
  }
  return extract(out, W, H);
}

test('reconhece o mesmo lugar com giro, distância e luz diferentes, e diz onde está', () => {
  const base = scene(1), m = match(base, scene(1, { angle: .3, zoom: 1.25, dx: 25, dy: -14, light: .7 }));
  assert.ok(m.inliers >= KNOWN * 2, `confirmações: ${m.inliers}`);
  const [x, y] = m.map(W / 2, H / 2);
  assert.ok(Math.hypot(x - W / 2 - 25, y - H / 2 + 14) < 12);
  assert.ok(Math.abs(m.scale - 1.25) < .12);
});

test('não confunde lugares diferentes', () => {
  const places = [1, 2, 3].map(i => ({ views: [scene(i)] }));
  assert.equal(recognize(places, scene(2, { zoom: .9 })).index, 1);
  for (const other of [7, 8, 9]) assert.equal(recognize(places, scene(other)), null);
});

test('com dois lugares parecidos na imagem, vale o que tem item', () => {
  const places = [{ views: [scene(4)] }, { views: [scene(4, { dx: 12 })] }], frame = scene(4, { dx: 6 });
  assert.equal(recognize(places, frame, i => i === 0).index, 0);
  assert.equal(recognize(places, frame, i => i === 1).index, 1);
  assert.ok(recognize(places, frame, () => false)); // reconhecido, porém vazio
});

test('aprende ângulos novos até o limite', () => {
  const frame = scene(1), places = [{ views: [frame] }];
  assert.equal(learn(places, { index: 0, inliers: 20 }, frame, 2), true);
  assert.equal(learn(places, { index: 0, inliers: 20 }, frame, 2), false);
  assert.equal(learn([{ views: [] }], { index: 0, inliers: 9 }, frame, 2), false);
});

test('item solto: só em cena nova, fica preso nela e depois pede outra', () => {
  const l = new Loose(), a = scene(1), b = scene(2), blank = extract(new Uint8ClampedArray(W * H).fill(90), W, H);
  assert.equal(l.see(a, true), null);           // cena em que o jogador já estava
  assert.equal(l.see(blank, true), null);
  assert.equal(l.see(b, false), null);
  assert.equal(l.see(b, true).fresh, true);
  const moved = l.see(scene(2, { dx: 40 }), true);
  assert.equal(moved.fresh, false); assert.ok(Math.abs(moved.x - .6) < .04);
  l.release();
  assert.equal(l.see(b, true), null);           // mesma cena de novo não rende outro
  assert.equal(l.see(scene(3), true).fresh, true);
});

test('a gravação guarda lugares novos só com a imagem parada e não repete', () => {
  const survey = new Survey(2), a = scene(1), b = scene(2), events = f => survey.add(f).event;
  assert.equal(events(a), 'moving');
  assert.equal(events(a), 'look');
  assert.equal(events(a), 'new');
  assert.equal(events(a), 'known');
  assert.equal(events(b), 'moving');
  events(b); assert.equal(events(b), 'new');
  const c = scene(3); events(c); assert.equal(events(c), 'full');
  assert.equal(events(extract(new Uint8ClampedArray(W * H).fill(90), W, H)), 'plain');
});

test('o campo vai e volta igual, e dados inválidos são recusados', () => {
  const places = [{ views: [scene(1), scene(1, { zoom: 1.2 })] }, { views: [scene(2)] }], back = unpack(pack(places));
  assert.deepEqual(back.map(p => p.views.length), [2, 1]);
  assert.deepEqual(back[1].views[0].desc, places[1].views[0].desc);
  assert.equal(recognize(back, scene(2)).index, 1);
  assert.throws(() => unpack(pack(places).slice(0, 500)));
  assert.throws(() => unpack(new Uint8Array(40).fill(255)));
});

test('os itens não repetem lugar, só saem uma vez e voltam em outro ponto', () => {
  const k = new ItemKeeper(6);
  k.tick(100);
  assert.equal(k.list.length, k.target + 1); // mais a arma rara
  assert.equal(new Set(k.list.map(i => i.place)).size, k.target + 1);
  const { id, place, kind } = k.list[0];
  assert.equal(k.take(id, 100), kind);
  assert.equal(k.take(id, 100), null);
  assert.equal(k.tick(100 + FIELD.every - .1), false);
  assert.equal(k.tick(100 + FIELD.every), true);
  assert.notEqual(k.list.at(-1).place, place);
  assert.deepEqual(cleanItems([{ id: 1, place: 2, kind: 'constructor' }, null, { id: 1, place: 2, kind: 'life', x: 1 }]), [{ id: 1, place: 2, kind: 'life' }]);
});

test('em milhares de sorteios nenhum item volta ao lugar de onde saiu', () => {
  for (const places of [4, 5, 6, 9, 15]) for (let run = 0; run < 400; run++) {
    const k = new ItemKeeper(places);
    k.tick(100);
    for (let t = 200, n = 0; n < 6; n++, t += 100) {
      const { id, place, kind } = k.list[Math.floor(Math.random() * k.list.length)];
      k.take(id, t); k.tick(t + FIELD.rare.every);
      assert.notEqual(k.list.at(-1).place, place);
      assert.equal(new Set(k.list.map(i => i.place)).size, k.target + 1);
      assert.equal(k.list.filter(i => isRare(i.kind)).length, 1);
      assert.equal(isRare(k.list.at(-1).kind), isRare(kind));
    }
  }
});

test('arma rara: aparece na hora certa, uma por vez, e só ela traz Eclipse e Supernova', () => {
  const k = new ItemKeeper(8);
  k.tick(FIELD.rare.first - .1);
  assert.ok(!k.list.some(i => isRare(i.kind)));
  assert.equal(k.tick(FIELD.rare.first), true);
  const rare = k.list.find(i => isRare(i.kind));
  assert.equal(k.take(rare.id, 30), rare.kind);
  k.tick(30 + FIELD.rare.every - .1); assert.ok(!k.list.some(i => isRare(i.kind)));
  k.tick(30 + FIELD.rare.every); assert.ok(k.list.some(i => isRare(i.kind)));
});

test('no campo, munição e escudo acabam e só voltam achando', () => {
  const r = new DuelRules({ host: true, weapon: 'spark', foes: [{ id: 1, weapon: 'spark' }], field: true }), w = WEAPONS.spark;
  const step = s => { r.t += s; r.tick(0); };
  r.me.hp = 70; r.pick('life'); assert.equal(r.me.hp, DUEL.hp);
  for (let i = 0; i < FIELD.reserve; i++) { r.ammo = 0; assert.equal(r.reload(), true); step(w.reload); assert.equal(r.ammo, w.mag); }
  r.ammo = 0;
  assert.equal(r.reload(), false); assert.equal(r.dry, true); assert.equal(r.shoot(), 'empty');
  r.pick('ammo'); step(w.reload); // recarrega sozinha se estava vazia
  assert.deepEqual([r.ammo, r.reserve, r.dry], [w.mag, FIELD.mags - 1, false]);
  assert.equal(r.shield(), true); step(DUEL.shieldTime + 60);
  assert.equal(r.shield(), false);
  r.pick('shield'); assert.equal(r.shield(), true);
});

test('armas achadas: cada uma com sua munição, troca e perda ao ser abatido', () => {
  const r = new DuelRules({ host: true, weapon: 'spark', foes: [{ id: 1, weapon: 'spark' }], field: true });
  assert.equal(r.swap(), false);
  r.ammo = 3; r.pick('nova');
  assert.deepEqual([r.weaponKey, r.ammo, r.reserve], ['nova', WEAPONS.nova.mag, 1]);
  assert.equal(r.shoot(), 'shot');
  assert.equal(r.swap(), true); assert.deepEqual([r.weaponKey, r.ammo], ['spark', 3]);
  assert.equal(r.shoot(), null); r.t += .4; assert.equal(r.shoot(), 'shot');
  r.pick('nova'); assert.deepEqual([r.weaponKey, r.bag.nova.reserve], ['spark', 2]);
  r.swap(); assert.equal(r.ammo, WEAPONS.nova.mag - 1);
  assert.equal(r.pick('constructor'), false);
  r.me.hp = 1; r.takeHit({ near: true });
  assert.deepEqual(Object.keys(r.bag), ['spark']); assert.equal(r.pick('life'), false);
  // O dano segue a arma usada no tiro, mesmo logo depois da troca.
  const v = new DuelRules({ host: true, weapon: 'spark', foes: [{ id: 1, weapon: 'spark' }], field: true });
  assert.equal(v.takeHit({ w: 'nova' }).damage, WEAPONS.nova.far);
  const free = new DuelRules({ host: true, weapon: 'spark', foes: [{ id: 1, weapon: 'spark' }] });
  for (let i = 0; i < 9; i++) { free.ammo = 0; assert.ok(free.reload()); free.reloadUntil = 0; }
  assert.equal(free.takeHit({ w: 'nova' }).damage, WEAPONS.spark.far); // sem campo não há outras armas
});

test('sempre há munição ou arma escondida', () => {
  for (let run = 0; run < 500; run++) {
    const k = new ItemKeeper(4 + run % 12);
    for (let t = 100; t < 2000; t += 100) {
      k.tick(t);
      assert.ok(k.list.some(i => i.kind === 'ammo' || WEAPONS[i.kind]));
      k.take(k.list[Math.floor(Math.random() * k.list.length)].id, t);
    }
  }
});

test('o envio do campo recupera partes perdidas', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let clock = 0; t.mock.method(performance, 'now', () => clock);
  const a = { ready: true, count: 5, stamp: 77, text: 'x'.repeat(50000) + 'fim' };
  const b = { ready: false, stamp: null, clear() {}, async load(text, stamp) { Object.assign(this, { text, stamp, ready: true }); } };
  let n = 0;
  const lossy = (to, from = 0) => m => { if (++n % 4) queueMicrotask(() => to().receive({ ...m, _from: from })); };
  const host = new FieldShare(a, lossy(() => guest), () => {}, () => [1]), guest = new FieldShare(b, lossy(() => host, 1), () => {});
  assert.equal(host.settled, false);
  host.offer();
  for (let i = 0; i < 200 && !host.settled; i++) { clock += 500; t.mock.timers.tick(500); await new Promise(r => setImmediate(r)); }
  assert.equal(b.text, a.text);
  assert.equal(host.settled, true);
  host.reset(); guest.reset();
});
