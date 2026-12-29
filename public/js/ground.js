// Itens presos ao chão. O sensor diz para onde a câmera aponta; daí se calcula onde um ponto do chão aparece na tela.
// Mundo em metros, com o celular na origem: x para o leste, y para o norte, z para cima.
import { FIELD } from './config.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a, p, b, q) => a.map((v, i) => v * p + b[i] * q);
export const turnBy = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Eixos da câmera a partir dos ângulos do aparelho (em radianos) e do giro da tela. */
export function axes({ a, b, g }, screenAngle = 0) {
  const [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
  const X = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg], Y = [-sa * cb, ca * cb, sb];
  const c = Math.cos(screenAngle), s = Math.sin(screenAngle);
  return { right: mix(X, c, Y, -s), up: mix(X, s, Y, c), forward: [-(ca * sg + sa * sb * cg), -(sa * sg - ca * sb * cg), -cb * cg] };
}
/** Aparelho sem sensor: supõe a câmera um pouco inclinada para baixo. */
export const LEVEL = axes({ a: 0, b: Math.PI / 2 - .3, g: 0 });

/** Rumo (giro horizontal) de um ponto da tela. dx e dy: distância do centro, em distâncias focais. */
export function bearing({ right, up, forward }, dx = 0, dy = 0) {
  const d = forward.map((v, i) => v + right[i] * dx - up[i] * dy);
  return Math.atan2(d[0], d[1]);
}
/** Ponto do mundo na tela, em distâncias focais a partir do centro; null se estiver atrás da câmera. */
export function project({ right, up, forward }, point) {
  const z = dot(point, forward);
  return z < .15 ? null : { x: dot(point, right) / z, y: -dot(point, up) / z, z };
}

/** Caixa apoiada no chão no rumo dado: cantos das faces visíveis e o contorno da sombra. */
export function crate(cam, yaw) {
  const { distance: D, eye, box } = FIELD.ground, r = box / 2, turn = yaw + .5;
  const cx = Math.sin(yaw) * D, cy = Math.cos(yaw) * D, c = Math.cos(turn), s = Math.sin(turn);
  const at = (u, v, z) => [cx + u * c + v * s, cy - u * s + v * c, z - eye];
  const middle = at(0, 0, box / 2), centre = project(cam, middle);
  if (!centre) return { centre: null, side: Math.sign(dot(middle, cam.right)) || 1 };
  // Cada face: canto de cima à esquerda, de cima à direita e de baixo à esquerda, mais a direção para fora.
  const faces = [
    { points: [at(-r, r, box), at(r, r, box), at(r, -r, box), at(-r, -r, box)], out: [0, 0, 1], shade: 1 },
    ...[[-r, -r, r, -r, 0, -1, .78], [r, -r, r, r, 1, 0, .55], [r, r, -r, r, 0, 1, .78], [-r, r, -r, -r, -1, 0, .62]].map(([u1, v1, u2, v2, nu, nv, shade]) => ({
      points: [at(u1, v1, box), at(u2, v2, box), at(u2, v2, 0), at(u1, v1, 0)], out: [nu * c + nv * s, -nu * s + nv * c, 0], shade,
    })),
  ];
  const seen = faces.filter(f => dot(f.points[0], f.out) < 0).map(f => ({ shade: f.shade, points: f.points.map(p => project(cam, p)) }));
  const ring = Array.from({ length: 24 }, (_, i) => project(cam, at(Math.cos(i * Math.PI / 12) * box * .95, Math.sin(i * Math.PI / 12) * box * .95, 0)));
  if (seen.some(f => f.points.includes(null)) || ring.includes(null)) return { centre: null, side: 1 };
  return { centre, faces: seen, ring, size: box / centre.z };
}
