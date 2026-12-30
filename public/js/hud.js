// Camada 2D: disparos, mira, luneta, marcadores e avisos de dano.
import { clamp, TAU } from './dom.js';
import { clearImpacts } from './impact.js';

const canvas = document.getElementById('fx'), ctx = canvas.getContext('2d');
export { ctx };
let w = 1, h = 1, effects = [];

export function resizeHud(width, height) {
  w = width; h = height;
  const d = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.floor(w * d); canvas.height = Math.floor(h * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
}
export const clearEffects = () => { effects = []; clearImpacts(); };
export const clearHud = () => ctx.clearRect(0, 0, w, h);

export function beam(x, y, color, spread = 0) { effects.push({ type: 'beam', x, y, color, spread, life: 0, d: .135 }); }
export function label(x, y, text, color = '#ceff4a') { effects.push({ type: 'label', x, y, text, color, life: 0, d: .8 }); }
export function marker(color, big) { effects.push({ type: 'marker', color, big, life: 0, d: .28 }); }
export function burst(x, y, color = '#ceff4a', n = 18) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, r = 60 + Math.random() * 190;
    effects.push({ type: 'spark', x, y, dx: Math.cos(a) * r, dy: Math.sin(a) * r, color, life: 0, d: .24 + Math.random() * .29 });
  }
}

function glow(x, y, r, color) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, 'white'); g.addColorStop(.21, color); g.addColorStop(1, color + '00');
  ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function text(value, x, y, font, color) {
  ctx.font = font; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#1c1030'; ctx.strokeText(value, x, y);
  ctx.fillStyle = color; ctx.fillText(value, x, y);
}

export function drawEffects(dt, muzzle) {
  for (const e of effects) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - e.life / e.d);
    if (e.type === 'beam') {
      const rays = e.spread ? [-1, -.4, .3, 1] : [0];
      ctx.shadowColor = e.color; ctx.shadowBlur = 12;
      for (const r of rays) {
        ctx.beginPath(); ctx.moveTo(...muzzle); ctx.lineTo(e.x + r * e.spread, e.y - Math.abs(r) * e.spread * .4);
        ctx.strokeStyle = e.color; ctx.lineWidth = 6; ctx.stroke();
        ctx.strokeStyle = 'white'; ctx.lineWidth = 2; ctx.stroke();
      }
      glow(...muzzle, 48, e.color); glow(e.x, e.y, 18, e.color);
    } else if (e.type === 'spark') {
      ctx.fillStyle = e.color;
      ctx.translate(e.x + e.life * e.dx, e.y + e.life * e.dy + 200 * e.life * e.life); ctx.rotate(e.life * 7);
      ctx.fillRect(-2, -3, 4, 7);
    } else if (e.type === 'marker') {
      ctx.translate(w / 2, h / 2); ctx.rotate(Math.PI / 4); ctx.strokeStyle = e.color; ctx.lineWidth = e.big ? 5 : 3;
      for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 2); ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(e.big ? 48 : 38, 0); ctx.stroke(); }
    } else text(e.text, e.x, e.y - e.life * 70, 'italic 900 23px system-ui', e.color);
    ctx.restore();
    e.life += dt;
  }
  effects = effects.filter(e => e.life < e.d);
}

export function reticle(x, y, locked, zoom, spread = 0) {
  ctx.save(); ctx.translate(x, y);
  ctx.strokeStyle = ctx.fillStyle = locked ? '#c2ff40' : '#fff';
  ctx.shadowColor = '#140928'; ctx.shadowBlur = 4; ctx.lineWidth = 2.2;
  const r = 14 + zoom * 8 + spread;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
  for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 2); ctx.beginPath(); ctx.moveTo(r - 6, 0); ctx.lineTo(r + 8, 0); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, TAU); ctx.fill();
  ctx.restore();
}

export function scopeMask(amount) {
  if (amount < .002) return;
  const r = Math.min(w, h) * .47;
  ctx.save(); ctx.globalAlpha = amount;
  ctx.fillStyle = '#08031d82'; ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.arc(w / 2, h / 2, r, 0, TAU, true); ctx.fill('evenodd');
  ctx.strokeStyle = '#deff94'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(w / 2, h / 2, r, 0, TAU); ctx.stroke();
  ctx.translate(w / 2, h / 2); ctx.strokeStyle = '#ffffffbf';
  for (let i = 0; i < 48; i++) { ctx.rotate(TAU / 48); ctx.beginPath(); ctx.moveTo(r - 2, 0); ctx.lineTo(r - (i % 6 ? 6 : 14), 0); ctx.stroke(); }
  ctx.restore();
}

/** Clarão vermelho com o dano recebido. since: segundos desde o golpe. */
export function damageFlash(since, damage) {
  if (since >= .62) return;
  ctx.save(); ctx.globalAlpha = 1 - since / .62;
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * .53);
  g.addColorStop(0, '#ff113300'); g.addColorStop(1, '#ff163cda');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  text('−' + damage, w / 2, h * .36 - since * 25, '900 30px system-ui', 'white');
  ctx.restore();
}

export function shieldGlow(time) {
  ctx.save();
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.max(w, h) * .24, w / 2, h / 2, Math.max(w, h) * .56);
  g.addColorStop(0, '#38e8ff00'); g.addColorStop(1, '#38e8ffb0');
  ctx.globalAlpha = .75 + .25 * Math.sin(time * 9);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** Cantoneiras em volta de uma pessoa detectada. */
export function brackets(x, y, bw, bh, locked, tag, other = false, friend = '') {
  const s = clamp(Math.min(bw, bh) * .22, 8, 26);
  ctx.save(); ctx.strokeStyle = locked ? '#ff3a54' : friend ? '#38e8ffb0' : other ? '#ffffff4a' : '#ffffffd0'; ctx.lineWidth = locked ? 3 : 2;
  ctx.beginPath();
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + bw, y, -1, 1], [x, y + bh, 1, -1], [x + bw, y + bh, -1, -1]]) {
    ctx.moveTo(cx + dx * s, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * s);
  }
  ctx.stroke();
  if (friend) text(friend, x + bw / 2, y - 8, '800 12px system-ui', '#38e8ff');
  if (locked && tag) text(tag, w / 2, h / 2 + 50, '900 13px system-ui', '#ff8094');
  ctx.restore();
}

const ICONS = {
  life: new Path2D('M-5-15H5V-5H15V5H5V15H-5V5H-15V-5H-5Z'),
  ammo: new Path2D('M-13-9Q-9-19-5-9V13H-13ZM-3-9Q1-19 5-9V13H-3ZM7-9Q11-19 15-9V13H7Z'),
  shield: new Path2D('M0-17 14-11V0Q13 11 0 18-13 11-14 0V-11Z'),
};
const pictures = {};
function picture(kind) {
  if (!pictures[kind]) { pictures[kind] = new Image(); pictures[kind].src = `img/weapons/${kind}.webp`; }
  return pictures[kind];
}
/** Item escondido, flutuando sobre o lugar reconhecido. progress: quanto falta para pegar. */
const path = (points, x, y, f) => { ctx.beginPath(); for (const p of points) ctx.lineTo(x + p.x * f, y + p.y * f); ctx.closePath(); };
/** Caixa apoiada no chão. x, y: centro da tela; f: distância focal em pixels; box: vem de ground.js. */
export function crate(x, y, f, { faces, ring, centre, size }, kind, { name, color, weapon }, { time, rare, aimed, fade }) {
  ctx.save(); ctx.globalAlpha = fade; ctx.lineJoin = 'round';
  // Sombra e círculo pintados no chão, com a mesma perspectiva da caixa.
  path(ring, x, y, f); ctx.fillStyle = '#00000080'; ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = aimed ? 5 : 2.5; ctx.globalAlpha = fade * (aimed ? 1 : .5 + .3 * Math.sin(time * 4)); ctx.stroke();
  ctx.globalAlpha = fade;
  for (const { points, shade } of faces) {
    path(points, x, y, f);
    ctx.fillStyle = rare ? '#2a1140' : '#1c2136'; ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${(shade - .5) * .28})`; ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
    // Desenho colado na face: de 40 por 40 unidades, inclinado como ela.
    const [a, b, , d] = points;
    ctx.save();
    ctx.transform((b.x - a.x) * f / 40, (b.y - a.y) * f / 40, (d.x - a.x) * f / 40, (d.y - a.y) * f / 40, x + (a.x + (b.x - a.x + d.x - a.x) / 2) * f, y + (a.y + (b.y - a.y + d.y - a.y) / 2) * f);
    ctx.globalAlpha = fade * (.45 + shade * .55);
    if (!weapon) { ctx.scale(.8, .8); ctx.fillStyle = color; ctx.fill(ICONS[kind]); }
    else if (picture(kind).naturalWidth) ctx.drawImage(picture(kind), -18, -9, 36, 18);
    ctx.restore();
  }
  if (aimed) text(name, x + centre.x * f, y + (centre.y - size) * f - 12, '900 15px system-ui', color);
  ctx.restore();
}
/** Seta na beirada: o item está fora da tela, para aquele lado. */
export function pointer(dx, dy, color) {
  const a = Math.atan2(dy, dx), x = w / 2 + Math.cos(a) * w * .36, y = h / 2 + Math.sin(a) * h * .2;
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  ctx.fillStyle = color; ctx.strokeStyle = '#120c26'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-9, -13); ctx.lineTo(-3, 0); ctx.lineTo(-9, 13); ctx.closePath(); ctx.stroke(); ctx.fill();
  ctx.restore();
}
export const tag = (x, y, message) => text(message, x, y, '900 13px system-ui', '#ff5f77');

export function warnDrone(x, y, r) {
  ctx.save(); ctx.strokeStyle = '#ff3a54'; ctx.lineWidth = 3; ctx.shadowColor = '#c8002b'; ctx.shadowBlur = 6;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#dd0e39'; ctx.fillRect(x - 38, y - r - 22, 76, 19);
  ctx.shadowBlur = 0; ctx.fillStyle = 'white'; ctx.font = '900 11px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('PERIGO', x, y - r - 8);
  ctx.restore();
}

export function orbGlow(x, y, r) {
  ctx.save(); glow(x, y, r * 2.2, '#ff143b');
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r * .87, 0, TAU); ctx.stroke();
  ctx.restore();
}

export function arrow(angle, danger) {
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(angle);
  ctx.beginPath(); ctx.moveTo(58, -11); ctx.lineTo(77, 0); ctx.lineTo(58, 11); ctx.closePath();
  ctx.fillStyle = danger ? '#ff3250' : '#c2ff40'; ctx.fill(); ctx.strokeStyle = '#211031'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

/** Cidade ao fundo do treino sem câmera. */
export function paintSkyline(bg, w, h) {
  bg.width = w; bg.height = h;
  const c = bg.getContext('2d');
  let n = 837;
  const rand = () => ((n = n * 16807 % 2147483647) / 2147483647);
  const sky = c.createLinearGradient(0, 0, 0, h);
  ['#0c092b', '#34187c', '#ab58e0', '#fa9dbf', '#271362'].forEach((col, i) => sky.addColorStop(i * .25, col));
  c.fillStyle = sky; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 230; i++) { c.fillStyle = `rgba(255,255,255,${rand() * .8})`; c.fillRect(rand() * w, rand() * h * .6, 1.5, 1.5); }
  c.fillStyle = '#efdbff'; c.shadowColor = '#eca3ff'; c.shadowBlur = 45;
  c.beginPath(); c.arc(w * .7, h * .34, Math.min(w, h) * .16, 0, TAU); c.fill(); c.shadowBlur = 0;
  ['#6136a3', '#321965', '#17103b', '#0c0923'].forEach((color, i) => {
    for (let x = 0; x < w;) {
      const a = 18 + rand() * (32 + i * 10), y = h * (.64 + i * .09 - rand() * .26 + .08 * Math.sin(x / w * Math.PI));
      c.fillStyle = color; c.fillRect(x, y, a, h - y);
      if (rand() < .5) c.fillRect(x + a * .6, y - 32, 2, 38);
      c.fillStyle = rand() > .5 ? '#ee8efa80' : '#9292ff88';
      if (rand() < .42) c.fillRect(x + 3, y, 2, h - y);
      for (let u = x + 6; u < x + a - 4; u += 7) for (let q = y + 6; q < h; q += 10) if (rand() < .3) c.fillRect(u, q, 3, 4);
      x += a - 1;
    }
  });
}
