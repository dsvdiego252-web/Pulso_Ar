// Diz quem é cada pessoa detectada: adversário, parceiro ou alguém de fora.
import { DETECTOR, TEAM } from './config.js';
import { similarity } from './appearance.js';

const overlap = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h / (a.w * a.h + b.w * b.h - w * h) : 0;
};

// Aprendizado durante a partida: análises seguidas até confiar, intervalo em ms, semelhança mínima com o escaneamento, desconto e quantas guardar.
const LEARN = { streak: 3, every: 700, least: .62, less: .04, keep: 6 };
/** Média das três maiores semelhanças. */
function near(looks, look) {
  const s = looks.map(p => similarity(p, look)).sort((a, b) => b - a), n = Math.min(3, s.length);
  return s.slice(0, n).reduce((a, b) => a + b, 0) / n;
}

/** Quanto duas pessoas escaneadas se confundem, de 0 a 1. */
export const alike = (a, b) => a.reduce((sum, look) => sum + near(b, look), 0) / a.length;

export class Identity {
  /** people: [{ id, looks, ally }], com as aparências do escaneamento. Um só adversário sem elas: qualquer pessoa vale. */
  constructor(people) {
    this.people = people.filter(p => p.looks?.length).map(p => ({ ...p, learned: [], learnAt: 0 }));
    this.anyone = this.people.length ? null : people[0]?.id;
    this.last = []; this.streak = 0;
  }

  /** Compara com o escaneamento e com o que foi aprendido na partida, que vale um pouco menos. */
  score(p, look) { return Math.max(near(p.looks, look), p.learned.length ? near(p.learned, look) - LEARN.less : 0); }

  /** Alguém conhecido, sozinho na imagem e bem reconhecido: guarda como ele aparece nesta luz e distância. */
  learn(box, boxes) {
    const alone = boxes.every(b => b === box || b.sure < DETECTOR.minScore), time = performance.now();
    this.streak = box && alone ? (this.studied === box.who ? this.streak + 1 : 1) : 0;
    this.studied = box?.who;
    if (this.streak < LEARN.streak || box.looks?.length !== 1) return;
    const p = this.people.find(p => p.id === box.who), look = box.looks[0], own = near(p.looks, look);
    if (time - p.learnAt < LEARN.every || own < LEARN.least || this.people.some(o => o !== p && near(o.looks, look) > own - TEAM.margin)) return;
    p.learnAt = time;
    p.learned.push(look);
    if (p.learned.length > LEARN.keep) p.learned.shift();
  }

  best(p, looks) { return Math.max(0, ...looks.map(l => this.score(p, l))); }

  /** Marca cada caixa com `who`, `foe` e `ally`. Junta as últimas análises da mesma pessoa, para um quadro ruim não decidir.
   *  crop: tamanho da área analisada, que muda com o zoom. move: quanto a imagem andou desde a análise anterior, pelo giro do celular. */
  judge(boxes, crop = 1, move = null) {
    const { people } = this;
    if (!people.length) { for (const b of boxes) { b.foe = !(b.sure < DETECTOR.minScore); b.who = b.foe ? this.anyone : undefined; } return boxes; }
    if (move) for (const { place } of this.last) { place.x += move.x; place.y += move.y; }
    const time = performance.now();
    if (!boxes.length) { if (time - this.at > 900) this.last = []; return boxes; }
    for (const b of boxes) {
      b.place = { x: (b.x - .5) * crop, y: (b.y - .5) * crop, w: b.w * crop, h: b.h * crop };
      let before = null, best = .25;
      for (const old of this.last) { const o = overlap(old.place, b.place); if (o > best) { best = o; before = old; } }
      b.scores = people.map((p, i) => {
        const now = b.looks ? Math.max(this.best(p, b.looks), this.best(p, b.guesses ?? []) - DETECTOR.guess) : 0; // hipótese de parte escondida exige mais
        return before ? before.scores[i] * .55 + now * .45 : now;
      });
      b.score = Math.max(0, ...b.scores.filter((_, i) => !people[i].ally)); // com o adversário mais parecido
      b.was = before?.who; b.who = undefined;
    }
    // Cada pessoa aparece uma vez só: os pares mais parecidos ficam juntos, se forem parecidos o bastante.
    const pairs = boxes.flatMap(b => people.map((p, i) => ({ b, p, i, s: b.scores[i] }))).sort((x, y) => y.s - x.s), found = new Set();
    for (const { b, p, s } of pairs) if (b.who === undefined && !found.has(p.id) && s >= DETECTOR.same - (b.was === p.id ? DETECTOR.keep : 0)) { b.who = p.id; found.add(p.id); }
    for (const b of boxes) {
      const i = people.findIndex(p => p.id === b.who);
      b.ally = i >= 0 && !!people[i].ally;
      b.foe = i >= 0 && !b.ally;
      // Entre o adversário e um parceiro que não está à vista em outro lugar, a dúvida protege o parceiro.
      if (b.foe && people.some((p, k) => p.ally && !found.has(p.id) && b.scores[i] - b.scores[k] < TEAM.margin)) { b.foe = false; b.who = undefined; }
    }
    this.top = Math.max(...boxes.map(b => b.score)); // da pessoa mais parecida na última análise
    this.learn(boxes.filter(b => b.who !== undefined).sort((a, b) => Math.max(...b.scores) - Math.max(...a.scores))[0] ?? null, boxes);
    this.last = boxes; this.at = time;
    return boxes;
  }
}
