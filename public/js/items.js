// Itens escondidos no campo. Só o anfitrião sorteia e entrega; assim dois jogadores nunca pegam o mesmo.
import { FIELD } from './config.js';

export const ITEMS = {
  life: { name: 'VIDA', got: `+${FIELD.life} de vida!`, color: '#ff5f77' },
  ammo: { name: 'MUNIÇÃO', got: `+${FIELD.mags} pentes!`, color: '#ffd23e' },
  bolt: { name: 'RELÂMPAGO', got: 'Arma especial até ser abatido!', color: '#ff5cf0' },
  shield: { name: 'ESCUDO', got: 'Escudo recarregado!', color: '#38e8ff' },
};

export class ItemKeeper {
  constructor(places, random = Math.random) {
    this.places = places;
    this.random = random;
    this.target = Math.max(2, Math.min(5, Math.round(places * .45)));
    this.list = [];
    this.next = 0;
    this.due = Array.from({ length: this.target }, (_, i) => FIELD.first + i * 2);
    this.recent = []; // lugares usados há pouco não repetem
  }

  /** Repõe itens vencidos. Devolve true se a lista mudou. */
  tick(t) {
    const ready = this.due.filter(d => d <= t);
    if (!ready.length) return false;
    this.due = this.due.filter(d => d > t);
    for (const _ of ready) this.hide();
    return true;
  }

  hide() {
    const used = new Set(this.list.map(i => i.place));
    let free = Array.from({ length: this.places }, (_, i) => i).filter(i => !used.has(i));
    const fresh = free.filter(i => !this.recent.includes(i));
    if (fresh.length) free = fresh;
    const place = free[Math.floor(this.random() * free.length)];
    const pool = Object.entries(FIELD.kinds).flatMap(([k, n]) => Array(n).fill(k)).filter(k => !this.list.some(i => i.kind === k));
    this.list.push({ id: this.next++, place, kind: pool[Math.floor(this.random() * pool.length)] ?? 'life' });
    this.recent = [...this.recent, place].slice(-Math.floor(this.places / 3));
  }

  /** Entrega o item a quem pediu primeiro. */
  take(id, t) {
    const at = this.list.findIndex(i => i.id === id);
    if (at < 0) return null;
    this.due.push(t + FIELD.every);
    return this.list.splice(at, 1)[0].kind;
  }
}

/** Lista vinda do outro aparelho, já conferida. */
export const cleanItems = list => (Array.isArray(list) ? list : []).slice(0, 10)
  .filter(i => i && Number.isInteger(i.id) && Number.isInteger(i.place) && Object.hasOwn(ITEMS, i.kind))
  .map(({ id, place, kind }) => ({ id, place, kind }));
