// Reconhecimento de lugares: pontos marcantes da imagem (FAST), descritos em 256 bits (BRIEF orientado)
// e conferidos por geometria. Sem DOM nem rede: roda no worker e nos testes com Node.

export const SIDE = 400;            // maior lado da imagem analisada
const WORDS = 8, LEVELS = 6, STEP = 1.28, MARGIN = 19, PATCH = 13;

// Pares de comparação sorteados com semente fixa: todos os aparelhos precisam usar os mesmos.
const PAIRS = (() => {
  let n = 20261228;
  const rand = () => (n = n * 16807 % 2147483647) / 2147483647;
  const gauss = () => { let v; do v = Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand()) * 5.6; while (Math.abs(v) > PATCH - 1); return v; };
  return Float32Array.from({ length: 256 * 4 }, gauss);
})();
const RING = [[0, -3], [1, -3], [2, -2], [3, -1], [3, 0], [3, 1], [2, 2], [1, 3], [0, 3], [-1, 3], [-2, 2], [-3, 1], [-3, 0], [-3, -1], [-2, -2], [-1, -3]];

function shrink(src, w, h, nw, nh) {
  const out = new Uint8ClampedArray(nw * nh), sx = w / nw, sy = h / nh;
  for (let y = 0; y < nh; y++) {
    const fy = Math.min(h - 1.001, Math.max(0, (y + .5) * sy - .5)), y0 = fy | 0, ty = fy - y0;
    for (let x = 0; x < nw; x++) {
      const fx = Math.min(w - 1.001, Math.max(0, (x + .5) * sx - .5)), x0 = fx | 0, tx = fx - x0, i = y0 * w + x0;
      out[y * nw + x] = (src[i] * (1 - tx) + src[i + 1] * tx) * (1 - ty) + (src[i + w] * (1 - tx) + src[i + w + 1] * tx) * ty;
    }
  }
  return out;
}

function blur(src, w, h) { // média 5x5 separável
  const tmp = new Uint16Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 2, i = y * w + 2; x < w - 2; x++, i++) tmp[i] = src[i - 2] + src[i - 1] + src[i] + src[i + 1] + src[i + 2];
  for (let y = 2; y < h - 2; y++) for (let x = 0, i = y * w; x < w; x++, i++) out[i] = (tmp[i - 2 * w] + tmp[i - w] + tmp[i] + tmp[i + w] + tmp[i + 2 * w]) / 25;
  return out;
}

function corners(img, w, h, threshold) {
  const ring = RING.map(([x, y]) => y * w + x), score = new Uint16Array(w * h), found = [];
  for (let y = MARGIN; y < h - MARGIN; y++) for (let x = MARGIN, i = y * w + x; x < w - MARGIN; x++, i++) {
    const c = img[i], hi = c + threshold, lo = c - threshold;
    const a = img[i + ring[0]], b = img[i + ring[8]], d = img[i + ring[4]], e = img[i + ring[12]];
    if ((a > hi) + (b > hi) + (d > hi) + (e > hi) < 2 && (a < lo) + (b < lo) + (d < lo) + (e < lo) < 2) continue;
    let up = 0, down = 0, ok = false;
    for (let k = 0; k < 25 && !ok; k++) {
      const v = img[i + ring[k & 15]];
      up = v > hi ? up + 1 : 0; down = v < lo ? down + 1 : 0;
      ok = up >= 9 || down >= 9;
    }
    if (!ok) continue;
    let s = 0;
    for (let k = 0; k < 16; k++) { const v = Math.abs(img[i + ring[k]] - c); if (v > threshold) s += v - threshold; }
    score[i] = s; found.push(i);
  }
  return found.filter(i => {
    const s = score[i];
    return s > score[i - 1] && s >= score[i + 1] && s > score[i - w] && s >= score[i + w] && s > score[i - w - 1] && s > score[i - w + 1] && s >= score[i + w - 1] && s >= score[i + w + 1];
  }).map(i => ({ x: i % w, y: i / w | 0, s: score[i] }));
}

/** Os melhores pontos de cada quadrado da imagem, para não se amontoarem em um lugar só. */
function spread(list, w, h, count) {
  const cols = 6, rows = 6, cells = Array.from({ length: cols * rows }, () => []);
  for (const p of list) cells[(p.y / h * rows | 0) * cols + (p.x / w * cols | 0)].push(p);
  for (const c of cells) c.sort((a, b) => b.s - a.s);
  const out = [];
  for (let k = 0; out.length < count; k++) {
    let any = false;
    for (const c of cells) if (c[k] && out.length < count) { out.push(c[k]); any = true; }
    if (!any) break;
  }
  return out;
}

/**
 * @param gray imagem em tons de cinza, w × h, com o maior lado perto de SIDE
 * @returns { w, h, n, xy: Float32Array (x,y), desc: Uint32Array (8 por ponto) }
 */
export function extract(gray, w, h, count = 260) {
  const points = [];
  let img = gray, lw = w, lh = h, scale = 1, weight = 0;
  for (let l = 0; l < LEVELS; l++) weight += STEP ** (-1.4 * l);
  const desc = [];
  for (let level = 0; level < LEVELS; level++) {
    if (Math.min(lw, lh) < MARGIN * 2 + 12) break;
    const want = Math.round(count * STEP ** (-1.4 * level) / weight);
    let list = corners(img, lw, lh, 16);
    if (list.length < want) list = corners(img, lw, lh, 8);
    const soft = blur(img, lw, lh);
    for (const p of spread(list, lw, lh, want)) {
      let mx = 0, my = 0;
      for (let dy = -PATCH; dy <= PATCH; dy++) for (let dx = -PATCH; dx <= PATCH; dx++) {
        if (dx * dx + dy * dy > PATCH * PATCH) continue;
        const v = img[(p.y + dy) * lw + p.x + dx]; mx += dx * v; my += dy * v;
      }
      const angle = Math.atan2(my, mx), c = Math.cos(angle), s = Math.sin(angle);
      for (let word = 0, k = 0; word < WORDS; word++) {
        let bits = 0;
        for (let b = 0; b < 32; b++, k += 4) {
          const x1 = Math.round(c * PAIRS[k] - s * PAIRS[k + 1]), y1 = Math.round(s * PAIRS[k] + c * PAIRS[k + 1]);
          const x2 = Math.round(c * PAIRS[k + 2] - s * PAIRS[k + 3]), y2 = Math.round(s * PAIRS[k + 2] + c * PAIRS[k + 3]);
          bits = bits << 1 | (soft[(p.y + y1) * lw + p.x + x1] < soft[(p.y + y2) * lw + p.x + x2]);
        }
        desc.push(bits >>> 0);
      }
      points.push(p.x * scale, p.y * scale);
    }
    const nw = Math.round(lw / STEP), nh = Math.round(lh / STEP);
    img = shrink(img, lw, lh, nw, nh);
    scale *= lw / nw; lw = nw; lh = nh;
  }
  return { w, h, n: points.length / 2, xy: Float32Array.from(points), desc: Uint32Array.from(desc) };
}

const bits = v => { v -= v >>> 1 & 0x55555555; v = (v & 0x33333333) + (v >>> 2 & 0x33333333); return Math.imul(v + (v >>> 4) & 0x0f0f0f0f, 0x01010101) >>> 24; };

/**
 * Procura a vista `a` (gravada) dentro da imagem `b` (atual).
 * @returns { inliers, scale, map(x, y) } ou null. map leva um ponto da vista para a imagem atual.
 */
export function match(a, b) {
  const pairs = [], A = a.desc, B = b.desc, taken = new Map();
  for (let i = 0; i < a.n; i++) {
    let best = 999, second = 999, at = -1;
    const p = i * WORDS;
    for (let j = 0; j < b.n; j++) {
      const q = j * WORDS;
      let d = bits(A[p] ^ B[q]) + bits(A[p + 1] ^ B[q + 1]) + bits(A[p + 2] ^ B[q + 2]) + bits(A[p + 3] ^ B[q + 3]);
      if (d >= second) continue;
      d += bits(A[p + 4] ^ B[q + 4]) + bits(A[p + 5] ^ B[q + 5]) + bits(A[p + 6] ^ B[q + 6]) + bits(A[p + 7] ^ B[q + 7]);
      if (d < best) { second = best; best = d; at = j; } else if (d < second) second = d;
    }
    // O segundo melhor pode ser o mesmo canto em outra escala; por isso a folga é generosa.
    if (best > 72 || best > second * .9) continue;
    const old = taken.get(at);
    if (old && old.d <= best) continue;
    taken.set(at, { d: best, i });
  }
  for (const [j, { i }] of taken) pairs.push([a.xy[i * 2], a.xy[i * 2 + 1], b.xy[j * 2], b.xy[j * 2 + 1]]);
  if (pairs.length < 6) return null;

  // Giro + escala + deslocamento a partir de dois pares; vence o que mais pares confirmam.
  const tol = (.035 * Math.max(b.w, b.h)) ** 2, n = pairs.length;
  const agree = (c, s, tx, ty) => {
    const set = [], cells = new Set();
    for (const p of pairs) {
      const ex = c * p[0] - s * p[1] + tx - p[2], ey = s * p[0] + c * p[1] + ty - p[3];
      const cell = (p[0] / 9 | 0) * 1000 + (p[1] / 9 | 0);
      if (ex * ex + ey * ey < tol && !cells.has(cell)) { set.push(p); cells.add(cell); }
    }
    return set;
  };
  let win = null, seed = 7;
  const rand = () => (seed = seed * 16807 % 2147483647) % n;
  for (let k = 0; k < 260; k++) {
    const p = pairs[rand()], q = pairs[rand()];
    const dx = q[0] - p[0], dy = q[1] - p[1], len = dx * dx + dy * dy;
    if (len < 900) continue;
    const ux = q[2] - p[2], uy = q[3] - p[3], c = (dx * ux + dy * uy) / len, s = (dx * uy - dy * ux) / len, z = Math.hypot(c, s);
    if (z < .3 || z > 3.3) continue;
    const tx = p[2] - c * p[0] + s * p[1], ty = p[3] - s * p[0] - c * p[1], set = agree(c, s, tx, ty);
    if (!win || set.length > win.set.length) win = { c, s, tx, ty, set };
  }
  if (!win) return null;
  return { inliers: win.set.length, pairs: n, scale: Math.hypot(win.c, win.s), map: (x, y) => [win.c * x - win.s * y + win.tx, win.s * x + win.c * y + win.ty] };
}

export const KNOWN = 9;   // pares confirmados para dizer "é este lugar"

/**
 * Lugar mais provável da imagem atual. places: [{ views: [...] }]
 * wanted(índice, escala): lugares que interessam. Entre dois lugares vizinhos na mesma imagem, vence o que interessa;
 * sem nenhum deles, devolve o mais forte.
 */
export function recognize(places, frame, wanted = () => true) {
  let best = null, other = null;
  places.forEach((place, index) => {
    let top = null;
    for (const view of place.views) { const m = match(view, frame); if (m && (!top || m.inliers > top.inliers)) top = { ...m, view, index }; }
    if (!top || top.inliers < KNOWN) return;
    if (wanted(index, top.scale)) { if (!best || top.inliers > best.inliers) best = top; } else if (!other || top.inliers > other.inliers) other = top;
  });
  return best ?? other;
}

/** Aprende um ângulo novo de um lugar reconhecido com segurança, mas visto de um jeito diferente. */
export function learn(places, hit, frame, limit) {
  const place = places[hit.index];
  if (hit.inliers < 12 || hit.inliers > 35 || place.views.length >= limit) return false;
  place.views.push(frame);
  return true;
}

/**
 * Item solto: quando ninguém acha um item no lugar dele, ele passa a flutuar na próxima cena nova que o jogador olhar.
 * Só aparece se a cena mudou desde a última vez: parado no mesmo ponto, nada surge.
 */
export class Loose {
  constructor() { this.anchor = this.before = null; }
  /** drop: pode soltar agora. Devolve { x, y, fresh } em frações da imagem, ou null. */
  see(frame, drop) {
    if (this.anchor) {
      const m = match(this.anchor, frame);
      if (m && m.inliers >= 8) { const [x, y] = m.map(this.anchor.w / 2, this.anchor.h / 2); return { x: x / frame.w, y: y / frame.h, fresh: false }; }
    }
    if (frame.n < 60) return null; // tremida ou lisa demais
    this.before ??= frame;
    if (!drop || (match(this.before, frame)?.inliers ?? 0) >= KNOWN) return null;
    this.anchor = this.before = frame;
    return { x: .5, y: .5, fresh: true };
  }
  /** Item pego ou perdido: o próximo só aparece em outra cena. */
  release() { this.before = this.anchor ?? this.before; this.anchor = null; }
}

/**
 * Gravação do campo: recebe imagens em sequência e guarda sozinha lugares novos e vistas diferentes dos já vistos.
 */
export class Survey {
  constructor(limit) { this.limit = limit; this.places = []; this.last = null; this.fresh = 0; }

  /** @returns { event: 'new' | 'view' | 'known' | 'moving' | 'plain' | 'look' | 'full', index } */
  add(frame) {
    const previous = this.last;
    this.last = frame;
    if (frame.n < 110) { this.fresh = 0; return { event: 'plain' }; }
    // Só grava com a imagem parada: tremida, ela não serve para reconhecer depois.
    const still = previous && match(previous, frame), side = Math.max(frame.w, frame.h);
    if (!still || still.inliers < 25) { this.fresh = 0; return { event: 'moving' }; }
    const [x, y] = still.map(frame.w / 2, frame.h / 2);
    if (Math.hypot(x - frame.w / 2, y - frame.h / 2) > side * .07) { this.fresh = 0; return { event: 'moving' }; }
    let best = 0, index = -1;
    this.places.forEach((p, i) => { for (const v of p.views) { const n = match(v, frame)?.inliers ?? 0; if (n > best) { best = n; index = i; } } });
    if (best >= KNOWN) {
      this.fresh = 0;
      const place = this.places[index];
      if (best < 32 && place.views.length < 5) { place.views.push(frame); return { event: 'view', index }; }
      return { event: 'known', index };
    }
    if (best >= KNOWN - 2) { this.fresh = 0; return { event: 'look' }; } // parecido demais com outro: não arrisca
    if (this.places.length >= this.limit) return { event: 'full' };
    if (++this.fresh < 2) return { event: 'look' };
    this.fresh = 0;
    this.places.push({ views: [frame] });
    return { event: 'new', index: this.places.length - 1 };
  }
}

// ---------- Envio do campo ao outro aparelho ----------
export function pack(places) {
  const views = places.flatMap((p, i) => p.views.map(v => [i, v]));
  const out = new DataView(new ArrayBuffer(4 + views.reduce((s, [, v]) => s + 8 + v.n * 36, 0)));
  let at = 0;
  const u16 = v => { out.setUint16(at, v); at += 2; };
  u16(places.length); u16(views.length);
  for (const [i, v] of views) {
    u16(i); u16(v.w); u16(v.h); u16(v.n);
    for (const c of v.xy) u16(Math.round(c * 64));
    for (const d of v.desc) { out.setUint32(at, d); at += 4; }
  }
  return new Uint8Array(out.buffer);
}

/** Lança erro se os dados não fizerem sentido: eles vêm de outro aparelho. */
export function unpack(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  const u16 = () => { const v = data.getUint16(at); at += 2; return v; };
  const count = u16(), views = u16();
  if (count < 1 || count > 30 || views > 120) throw new Error('campo inválido');
  const places = Array.from({ length: count }, () => ({ views: [] }));
  for (let k = 0; k < views; k++) {
    const i = u16(), w = u16(), h = u16(), n = u16();
    if (i >= count || !w || !h || w > 1000 || h > 1000 || n > 600) throw new Error('campo inválido');
    const xy = Float32Array.from({ length: n * 2 }, () => u16() / 64);
    const desc = Uint32Array.from({ length: n * WORDS }, () => { const v = data.getUint32(at); at += 4; return v; });
    places[i].views.push({ w, h, n, xy, desc });
  }
  return places;
}

/** Tons de cinza a partir de RGBA. */
export function grayscale(rgba) {
  const out = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return out;
}
