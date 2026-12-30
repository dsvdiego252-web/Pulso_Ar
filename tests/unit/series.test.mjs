import test from 'node:test';
import assert from 'node:assert/strict';
import { Series } from '../../public/js/series.js';

test('melhor de 3: duas vitórias encerram, sem terceira rodada', () => {
  const s = new Series(true);
  s.close('win', { kills: 3, shots: 10 }); assert.equal(s.over, false);
  s.close('win'); assert.equal(s.won, 1); // fechar de novo não conta duas vezes
  s.next(); assert.equal(s.over, false);
  s.close('win', { kills: 2, shots: 5 }); assert.equal(s.over, true); assert.equal(s.outcome, 'win');
  assert.deepEqual([s.round, s.totals.kills, s.totals.shots], [2, 5, 15]);
});
test('uma para cada lado vai à terceira; empates não pontuam', () => {
  const s = new Series(true);
  s.close('win'); s.next(); s.close('lose'); assert.equal(s.over, false);
  s.next(); s.close('draw'); assert.equal(s.over, true); assert.equal(s.outcome, 'draw');
});
test('o convidado vê o placar espelhado e números inválidos viram zero', () => {
  const h = new Series(true), g = new Series(false);
  h.close('win'); g.close('win'); g.adopt(h.message());
  assert.deepEqual([g.won, g.lost], [0, 1]);
  g.adopt({ host: 'x', guest: 99 }); assert.deepEqual([g.won, g.lost], [3, 0]);
});
test('times: convidado do mesmo time de quem criou a sala vê o mesmo placar', () => {
  const h = new Series(true), mate = new Series(false, true), rival = new Series(false, false);
  h.close('win'); for (const s of [mate, rival]) s.adopt(h.message());
  assert.deepEqual([mate.won, mate.lost, rival.won, rival.lost], [1, 0, 0, 1]);
});
