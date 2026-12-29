import test from 'node:test';
import assert from 'node:assert/strict';
import { axes, bearing, crate, project, turnBy } from '../../public/js/ground.js';
import { FIELD } from '../../public/js/config.js';

const rad = Math.PI / 180, cam = (alpha, beta, gamma = 0, screen = 0) => axes({ a: alpha * rad, b: beta * rad, g: gamma * rad }, screen * rad);
const down = Math.atan2(FIELD.ground.eye - FIELD.ground.box / 2, FIELD.ground.distance) / rad; // quanto olhar para baixo

test('celular em pé e na horizontal: a caixa fica abaixo do centro da tela', () => {
  const { centre } = crate(cam(0, 90), 0);
  assert.ok(Math.abs(centre.x) < 1e-9 && centre.y > .4);
});
test('apontando para o chão, a caixa fica na mira e não sai do lugar quando o celular gira', () => {
  const ahead = crate(cam(0, 90 - down), 0).centre;
  assert.ok(Math.hypot(ahead.x, ahead.y) < 1e-6);
  assert.ok(crate(cam(-10, 90 - down), 0).centre.x < -.1); // virou para a direita: ela vai para a esquerda
  assert.ok(crate(cam(0, 80 - down), 0).centre.y < -.1);   // olhou mais para baixo: ela sobe na tela
  assert.equal(crate(cam(180, 90 - down), 0).centre, null); // atrás do jogador
});
test('celular deitado: a mesma direção dá o mesmo lugar', () => {
  // Girado 90 graus para a esquerda, a câmera aponta para o horizonte: beta 0, gamma -90.
  const c = cam(0, 0, -90, 90);
  assert.ok(Math.abs(c.forward[2]) < 1e-9 && c.up[2] > .99);
  const yaw = bearing(c), { centre } = crate(c, yaw);
  assert.ok(Math.abs(centre.x) < 1e-6 && centre.y > .4);
});
test('rumo de um ponto da tela e volta', () => {
  const c = cam(20, 70), yaw = bearing(c, .3, 0);
  assert.ok(turnBy(bearing(c), yaw) > .2);
  assert.ok(crate(c, yaw).centre.x > .2);
  assert.ok(Math.abs(turnBy(3.1, -3.1) - .083) < .01);
  assert.equal(project(c, c.forward.map(v => -v)), null);
});
test('a caixa mostra o tampo e a base encosta no chão', () => {
  const { faces, ring, centre } = crate(cam(0, 60), 0);
  assert.ok(faces.length >= 2 && faces.length <= 3);
  const low = Math.max(...faces.flatMap(f => f.points.map(p => p.y)));
  assert.ok(low > centre.y && low < Math.max(...ring.map(p => p.y)));
});
