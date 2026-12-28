// Efeito de cada arma no corpo de quem foi atingido. Desenha sobre a imagem da câmera, na camada 2D.
import { TAU } from './dom.js';
import { LOOKS } from './arsenal.js';

const LIFE = { spark: .36, ion: .34, vortex: .6, prism: .5, eclipse: .75, nova: .9, down: 1, shield: .5 };
let list = [];
export const clearImpacts = () => { list = []; };

/** size: 1 para um corpo que ocupa boa parte da tela. head: acerto na cabeça. */
export function impact(x, y, kind, size = 1, head = false) {
  const color = kind === 'shield' ? '#38e8ff' : kind === 'down' ? '#ff5f77' : LOOKS[kind].color;
  const bits = Array.from({ length: kind === 'nova' || kind === 'down' ? 26 : 14 }, () => ({ a: Math.random() * TAU, r: .35 + Math.random() * .65, s: Math.random() }));
  list.push({ x, y, kind, size: size * (head ? 1.25 : 1), color: head && kind !== 'down' ? '#ffd23e' : color, bits, t: 0, d: LIFE[kind] });
  if (list.length > 10) list.shift();
}

function ring(ctx, r, width, color) { ctx.beginPath(); ctx.arc(0, 0, Math.max(0, r), 0, TAU); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
function flash(ctx, r, color, alpha) {
  if (r <= 0 || alpha <= 0) return;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, '#fff'); g.addColorStop(.3, color); g.addColorStop(1, color + '00');
  ctx.globalAlpha = alpha; ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2);
}

const DRAW = {
  // Estouro curto com faíscas em linha.
  spark(ctx, e, k, out) {
    flash(ctx, 78 * out, e.color, 1 - k);
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#eafff7'; ctx.shadowColor = e.color; ctx.shadowBlur = 10; ctx.lineWidth = 4;
    for (const b of e.bits) { const r = 105 * b.r * out, c = Math.cos(b.a), s = Math.sin(b.a); ctx.beginPath(); ctx.moveTo(c * r * .55, s * r * .55); ctx.lineTo(c * r, s * r); ctx.stroke(); }
  },
  // Descarga elétrica que percorre o corpo.
  ion(ctx, e, k) {
    flash(ctx, 62, e.color, 1 - k);
    ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#e4f5ff'; ctx.shadowColor = e.color; ctx.shadowBlur = 14; ctx.lineWidth = 3.6;
    for (const b of e.bits.slice(0, 6)) {
      ctx.beginPath(); ctx.moveTo(0, 0);
      for (let i = 1; i < 6; i++) { const r = i * 23 * b.r, a = b.a + Math.sin(i * 9 * (b.s + .4) + e.t * 70) * .42; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx.stroke();
    }
  },
  // Fogo: brasas que sobem e fumaça.
  vortex(ctx, e, k, out) {
    flash(ctx, 80 * out, e.color, .9 * (1 - k));
    for (const b of e.bits) {
      const r = 85 * b.r * out, x = Math.cos(b.a) * r, y = Math.sin(b.a) * r - 45 * k * b.s;
      ctx.globalAlpha = (1 - k) * .35; ctx.fillStyle = '#3a2a2a'; ctx.beginPath(); ctx.arc(x * .7, y * .7 - 30 * k, 12 + 16 * k, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1 - k; ctx.fillStyle = b.s > .5 ? '#ffd23e' : e.color; ctx.fillRect(x, y, 5, 5);
    }
  },
  // Cristal que se parte.
  prism(ctx, e, k, out) {
    flash(ctx, 60 * (1 - k), e.color, 1);
    ctx.globalAlpha = 1 - k;
    for (const b of e.bits) {
      const r = 100 * b.r * out;
      ctx.save(); ctx.rotate(b.a); ctx.translate(r, 0); ctx.rotate(b.s * 6 + k * 5);
      ctx.fillStyle = b.s > .5 ? '#fff' : e.color; ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(0, -4); ctx.lineTo(11, 0); ctx.lineTo(0, 4); ctx.fill(); ctx.restore();
    }
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.moveTo(i ? 0 : -95 * out, i ? -95 * out : 0); ctx.lineTo(i ? 0 : 95 * out, i ? 95 * out : 0); ctx.stroke(); }
  },
  // Esfera escura que suga a luz e explode em anel.
  eclipse(ctx, e, k, out) {
    const suck = Math.min(1, k / .35), blast = Math.max(0, (k - .35) / .65);
    ctx.globalAlpha = 1 - blast; ctx.fillStyle = '#0b0416'; ctx.beginPath(); ctx.arc(0, 0, 44 * suck * (1 - blast * .6), 0, TAU); ctx.fill();
    ring(ctx, 46 * suck, 4, e.color);
    if (!blast) for (const b of e.bits) { const r = 110 * b.r * (1 - suck) + 40; ctx.fillStyle = e.color; ctx.fillRect(Math.cos(b.a + k * 5) * r, Math.sin(b.a + k * 5) * r, 4, 4); }
    else { ring(ctx, 46 + 95 * blast, 9 * (1 - blast), e.color); flash(ctx, 100 * blast, e.color, .5 * (1 - blast)); }
  },
  // Explosão estelar.
  nova(ctx, e, k, out) {
    flash(ctx, 150 * out, e.color, 1 - k);
    ctx.globalAlpha = 1 - k; ring(ctx, 150 * out, 9 * (1 - k), '#fff'); ring(ctx, 105 * out, 14 * (1 - k), e.color);
    for (const b of e.bits) { const r = 175 * b.r * out; ctx.fillStyle = b.s > .5 ? '#fff' : e.color; ctx.beginPath(); ctx.arc(Math.cos(b.a) * r, Math.sin(b.a) * r, 4 * (1 - k) + 1, 0, TAU); ctx.fill(); }
  },
  // Abatido: o corpo se desfaz em pixels que sobem.
  down(ctx, e, k, out) {
    flash(ctx, 120 * out, e.color, .8 * (1 - k)); ctx.globalAlpha = 1 - k; ring(ctx, 170 * out, 7 * (1 - k), '#fff');
    for (const b of e.bits) { ctx.fillStyle = b.s > .6 ? '#fff' : e.color; const s = 5 + b.s * 9; ctx.fillRect(Math.cos(b.a) * 60 * b.r, Math.sin(b.a) * 130 * b.r - 150 * k * (.4 + b.s), s, s); }
  },
  // Escudo do adversário: bolha de hexágono.
  shield(ctx, e, k) {
    ctx.globalAlpha = 1 - k; ctx.shadowColor = e.color; ctx.shadowBlur = 16; ctx.strokeStyle = e.color; ctx.fillStyle = e.color + '30'; ctx.lineWidth = 4;
    ctx.beginPath(); for (let i = 0; i < 6; i++) ctx.lineTo(Math.cos(i * TAU / 6) * (70 + 22 * k), Math.sin(i * TAU / 6) * (70 + 22 * k));
    ctx.closePath(); ctx.fill(); ctx.stroke();
  },
};

export function drawImpacts(ctx, dt) {
  for (const e of list) {
    const k = Math.min(1, e.t / e.d);
    ctx.save(); ctx.translate(e.x, e.y); ctx.scale(e.size, e.size);
    DRAW[e.kind](ctx, e, k, 1 - (1 - k) ** 3);
    ctx.restore();
    e.t += dt;
  }
  list = list.filter(e => e.t < e.d);
}
/** Clarão da cor da arma sobre o corpo inteiro. since: segundos desde o acerto. */
export function bodyFlash(ctx, x, y, w, h, color, since) {
  if (since > .4) return;
  ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.scale(w * .6, h * .56); ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color); g.addColorStop(.65, color + '88'); g.addColorStop(1, color + '00');
  ctx.globalAlpha = .75 * (1 - since / .4); ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}
