// Placar da disputa em rodadas, visto por um dos jogadores. O anfitrião decide; o convidado só acompanha.
import { DUEL } from './config.js';

const count = v => Number.isInteger(v) ? Math.min(DUEL.rounds, Math.max(0, v)) : 0;

export class Series {
  /** ours: estou no time do anfitrião. */
  constructor(host, ours = host) { this.host = host; this.ours = ours; this.round = 1; this.won = this.lost = 0; this.ended = false; this.totals = { kills: 0, deaths: 0, heads: 0, hits: 0, shots: 0, picks: 0 }; }

  /** Fecha a rodada atual. Empate não dá ponto a ninguém. */
  close(outcome, stats = {}) {
    if (this.ended) return;
    this.ended = true;
    if (outcome === 'win') this.won++; else if (outcome === 'lose') this.lost++;
    for (const key of Object.keys(this.totals)) this.totals[key] += stats[key] ?? 0;
  }
  next(round = this.round + 1) { this.round = round; this.ended = false; }

  get over() { return this.ended && (Math.max(this.won, this.lost) >= DUEL.wins || this.round >= DUEL.rounds); }
  get outcome() { return this.won > this.lost ? 'win' : this.won < this.lost ? 'lose' : 'draw'; }

  /** Situação enviada pelo anfitrião; repetir a mesma mensagem não muda nada. */
  message(final) { return { t: 'series', r: this.round, live: !this.ended, over: this.over, host: this.won, guest: this.lost, final }; }
  /** O placar do anfitrião vale para todos. */
  adopt({ host, guest }) { this.won = count(this.ours ? host : guest); this.lost = count(this.ours ? guest : host); }
}
