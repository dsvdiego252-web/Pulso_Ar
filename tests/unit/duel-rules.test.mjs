import test from 'node:test';
import assert from 'node:assert/strict';
import { cap, DuelRules } from '../../public/js/duel-rules.js';
import { DUEL, TEAM, WEAPONS } from '../../public/js/config.js';

const make = ({ foeWeapon = 'prism', host = true, ...o } = {}) => new DuelRules({ host, weapon: 'spark', foes: [{ id: host ? 1 : 0, weapon: foeWeapon }], ...o });
const run = (r, seconds) => { const all = []; for (let t = 0; t < seconds; t += .05) all.push(...r.tick(.05)); return all; };

test('dano vem da tabela local, não da mensagem', () => {
  const r = make();
  const ack = r.takeHit({ damage: 9999, zone: 'body' });
  assert.equal(ack.damage, WEAPONS.prism.far);
  assert.equal(r.me.hp, DUEL.hp - WEAPONS.prism.far);
});

test('tiro na cabeça de precisão abate, espera e volta protegido', () => {
  const r = make();
  assert.equal(r.takeHit({ zone: 'head' }).result, 'down');
  assert.equal(r.me.deaths, 1);
  assert.equal(r.shoot(), null);
  assert.equal(r.takeHit({ zone: 'head' }).result, 'none');
  assert.ok(run(r, DUEL.respawn + .1).includes('respawn'));
  assert.equal(r.me.hp, DUEL.hp);
  assert.equal(r.takeHit({}).result, 'immune');
  run(r, DUEL.immunity);
  assert.equal(r.takeHit({}).result, 'hit');
});

test('cadência impossível é descartada', () => {
  const r = make({ foeWeapon: 'spark' });
  const hits = Array.from({ length: 50 }, () => r.takeHit({})).filter(a => a.result === 'hit');
  assert.equal(hits.length, 3);
});

test('escudo bloqueia, impede de atirar e tem recarga', () => {
  const r = make();
  assert.ok(r.shield());
  assert.equal(r.takeHit({ zone: 'head' }).result, 'shield');
  assert.equal(r.shoot(), null);
  run(r, DUEL.shieldTime + .1);
  assert.equal(r.shoot(), 'shot');
  assert.equal(r.shield(), false);
  run(r, DUEL.shieldCooldown);
  assert.ok(r.shield());
});

test('munição acaba e recarrega', () => {
  const r = make({ weapon: 'prism' });
  for (let i = 0; i < WEAPONS.prism.mag; i++) { assert.equal(r.shoot(), 'shot'); assert.equal(r.shoot(), null); run(r, 1.2); }
  assert.equal(r.shoot(), 'empty');
  assert.ok(r.reload());
  assert.ok(run(r, WEAPONS.prism.reload + .1).includes('reloaded'));
  assert.equal(r.shoot(), 'shot');
});

test('só o anfitrião encerra, por limite ou por tempo', () => {
  const host = make(), guest = make({ host: false });
  host.sync({ hp: 0, deaths: DUEL.limit });
  assert.ok(host.tick(.01).includes('end'));
  assert.ok(!run(guest, DUEL.seconds + 5).includes('end'));
  const ahead = make(); ahead.foe.deaths = 1;
  assert.ok(run(ahead, DUEL.seconds + .1).includes('end'));
});

test('os dois lados chegam ao mesmo resultado', () => {
  const host = make(), guest = make({ host: false });
  host.me.deaths = 1; host.foe.deaths = 3;
  assert.equal(host.finish(), 'win');
  assert.equal(guest.finish(host.final), 'lose');
  assert.deepEqual([guest.me.deaths, guest.foe.deaths], [3, 1]);
});

test('convidado acompanha o relógio sem encurtar a própria volta', () => {
  const r = make({ host: false });
  r.takeHit({ zone: 'head' });
  r.sync({ hp: 100, deaths: 0, clock: 30 });
  assert.equal(r.t, 30);
  assert.ok(!run(r, DUEL.respawn - .5).includes('respawn'));
  assert.ok(run(r, 1).includes('respawn'));
});

test('mensagens malformadas não quebram o estado', () => {
  const r = make();
  r.sync({ hp: 'x', deaths: -9, clock: NaN }); r.sync(); r.takeHit(); r.confirm();
  assert.equal(r.foe.hp, 0); assert.equal(r.foe.deaths, 0);
});

test('rajada: três tiros por toque, pausa, e o adversário aceita a cadência certa', () => {
  const a = make({ weapon: 'ion' }), b = make({ foeWeapon: 'ion' });
  const w = WEAPONS.ion, times = [];
  b.foe.budget = cap(w);
  let refused = 0;
  for (let t = 0; t < 3; t += .01) {
    a.tick(.01); b.tick(.01); b.me.hp = DUEL.hp;
    if (a.shoot() === 'shot') { times.push(a.t); if (b.takeHit({}).result !== 'hit') refused++; }
  }
  assert.equal(refused, 0);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  gaps.slice(0, 8).forEach((g, i) => assert.ok(Math.abs(g - (i % 3 === 2 ? w.pause : w.interval)) < .03, `intervalo ${i}: ${g}`));
});

test('pernas tiram pouco, tronco mais e cabeça mais ainda, em todas as armas', () => {
  for (const [weapon, w] of Object.entries(WEAPONS)) for (const near of [true, false]) {
    const hit = zone => { const r = new DuelRules({ host: true, weapon: 'spark', foes: [{ id: 1, weapon: 'spark' }], field: true }); r.me.hp = 1000; return r.takeHit({ zone, near, w: weapon }).damage; };
    assert.ok(hit('legs') < hit('body') && hit('body') < hit('head'), weapon);
    assert.ok(hit('head') <= DUEL.hp && w.zooms.length === 2 && w.zooms[0] < w.zooms[1], weapon);
    assert.equal(hit('constructor'), hit('body'));
  }
});

test('empate no tempo vira ponto de ouro: o próximo abate decide, com prazo', () => {
  const r = make();
  assert.ok(!run(r, DUEL.seconds + 1).includes('end')); assert.equal(r.golden, true);
  r.sync({ hp: 0, deaths: 1, down: true });
  assert.ok(r.tick(.01).includes('end')); assert.equal(r.finish(), 'win');
  const none = make();
  assert.ok(run(none, DUEL.seconds + DUEL.golden + .2).includes('end')); assert.equal(none.finish(), 'draw');
});

const squad = (id, foes, mates) => new DuelRules({ host: id === 0, id, weapon: 'spark', team: true, foes: foes.map(id => ({ id, weapon: 'spark' })), mates: mates.map(id => ({ id, weapon: 'spark' })) });
test('times: tiro do parceiro ou de desconhecido não conta, e cada adversário tem a própria cadência', () => {
  const r = squad(0, [1, 3], [2]);
  r.me.hp = 1000;
  assert.equal(r.takeHit({}, 2).result, 'none'); assert.equal(r.takeHit({}, 9).result, 'none');
  const hits = from => Array.from({ length: 9 }, () => r.takeHit({}, from)).filter(a => a.result === 'hit').length;
  assert.deepEqual([hits(1), hits(3)], [3, 3]);
});
test('times: vale a soma dos abates, e os quatro chegam ao mesmo resultado', () => {
  const host = squad(0, [1, 3], [2]);
  assert.equal(host.left, TEAM.seconds);
  host.sync({ hp: 0, deaths: 3 }, 1); host.sync({ hp: 100, deaths: 1 }, 2);
  assert.ok(!host.tick(.01).includes('end'));
  host.sync({ hp: 0, deaths: 2 }, 3);
  assert.deepEqual([host.kills, host.losses], [5, 1]);
  assert.ok(host.tick(.01).includes('end'));
  const others = [squad(1, [0, 2], [3]), squad(2, [1, 3], [0]), squad(3, [0, 2], [1])];
  assert.deepEqual([host.finish(), ...others.map(r => r.finish(host.final))], ['win', 'lose', 'win', 'lose']);
  assert.deepEqual([others[0].kills, others[0].losses], [1, 5]);
});
test('times: só o relógio de quem criou a sala vale', () => {
  const r = squad(1, [0, 2], [3]);
  r.sync({ hp: 100, deaths: 0, clock: 40 }, 2); assert.equal(r.t, 0);
  r.sync({ hp: 100, deaths: 0, clock: 40 }, 0); assert.equal(r.t, 40);
});
