// Diz qual das pessoas detectadas é o adversário escaneado.
import { DETECTOR } from './config.js';
import { similarity } from './appearance.js';

const overlap = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h / (a.w * a.h + b.w * b.h - w * h) : 0;
};

export class Identity {
  /** profile: aparências gravadas no escaneamento. Sem elas, qualquer pessoa vale. */
  constructor(profile) { this.profile = profile?.length ? profile : null; this.last = []; }

  score(look) {
    const s = this.profile.map(p => similarity(p, look)).sort((a, b) => b - a), n = Math.min(3, s.length);
    return s.slice(0, n).reduce((a, b) => a + b, 0) / n;
  }

  best(looks) { return Math.max(0, ...looks.map(l => this.score(l))); }

  /** Marca cada caixa com `foe`. Junta as últimas análises da mesma pessoa, para um quadro ruim não decidir.
   *  crop: tamanho da área analisada, que muda com o zoom. */
  judge(boxes, crop = 1) {
    if (!this.profile) { for (const b of boxes) b.foe = true; return boxes; }
    const time = performance.now();
    if (!boxes.length) { if (time - this.at > 900) this.last = []; return boxes; }
    for (const b of boxes) {
      const now = b.looks ? Math.max(this.best(b.looks), this.best(b.guesses ?? []) - DETECTOR.guess) : 0; // hipótese de parte escondida exige mais
      b.place = { x: (b.x - .5) * crop, y: (b.y - .5) * crop, w: b.w * crop, h: b.h * crop };
      let before = null, best = .25;
      for (const old of this.last) { const o = overlap(old.place, b.place); if (o > best) { best = o; before = old; } }
      b.score = before ? before.score * .55 + now * .45 : now;
      b.was = !!before?.foe;
    }
    // Só uma pessoa pode ser o adversário: a mais parecida, se for parecida o bastante.
    const top = boxes.reduce((a, b) => !a || b.score > a.score ? b : a, null);
    for (const b of boxes) b.foe = b === top && b.score >= DETECTOR.same - (b.was ? DETECTOR.keep : 0);
    this.last = boxes; this.at = time;
    return boxes;
  }
}
