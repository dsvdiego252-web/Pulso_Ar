// Regras do duelo, sem tela, câmera nem rede: dá para testar com Node.
// Cada aparelho manda na própria vida. Quem atira avisa "acertei"; quem leva decide o dano.
// O anfitrião manda no relógio e no fim da partida.
import { BASIC, DUEL, FIELD, WEAPONS } from './config.js';

const own = key => Object.hasOwn(WEAPONS, key) ? key : BASIC;
const num = (v, min, max) => Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;

export class DuelRules {
  constructor({ host, weapon, foeWeapon, field = false }) {
    this.host = host;
    this.field = field; // com campo há itens escondidos e munição limitada
    this.reserve = FIELD.reserve;
    this.baseKey = this.weaponKey = own(weapon);
    this.foeWeaponKey = own(foeWeapon);
    this.t = 0;
    this.over = false;
    this.me = { hp: DUEL.hp, deaths: 0, backAt: 0, immuneUntil: 0, shieldUntil: 0, shieldReadyAt: 0 };
    this.foe = { hp: DUEL.hp, deaths: 0, down: false, shield: false };
    this.ammo = this.weapon.mag;
    this.reloadUntil = 0;
    this.nextShot = 0;
    this.shots = this.hits = this.heads = 0;
    this.burstLeft = 0; // tiros que faltam na rajada em andamento
    this.budget = 3; // limita a cadência aceita do adversário, com folga para atraso da rede
  }

  get weapon() { return WEAPONS[this.weaponKey]; }
  get foeWeapon() { return WEAPONS[this.foeWeaponKey]; }
  /** Tiros aceitos de uma vez e por segundo, conforme a arma do adversário. */
  get foeCap() { return this.foeWeapon.burst ? this.foeWeapon.burst + 1 : 3; }
  get foeRate() { const w = this.foeWeapon; return w.burst ? w.burst / ((w.burst - 1) * w.interval + w.pause) : 1 / w.interval; }
  get down() { return this.me.backAt > 0; }
  get shielded() { return this.t < this.me.shieldUntil; }
  get reloading() { return this.reloadUntil > 0; }
  get left() { return Math.max(0, DUEL.seconds - this.t); }

  /** Avança o tempo e devolve o que aconteceu: 'respawn', 'reloaded', 'end'. */
  tick(dt) {
    if (this.over) return [];
    const events = [];
    this.t += dt;
    this.budget = Math.min(this.foeCap, this.budget + dt * this.foeRate);
    if (this.down && this.t >= this.me.backAt) {
      this.me.backAt = 0;
      this.me.hp = DUEL.hp;
      this.me.immuneUntil = this.t + DUEL.immunity;
      this.ammo = this.weapon.mag;
      this.reserve = Math.max(2, this.reserve);
      this.reloadUntil = 0;
      events.push('respawn');
    }
    if (this.reloading && this.t >= this.reloadUntil) {
      this.reloadUntil = 0;
      this.ammo = this.weapon.mag;
      events.push('reloaded');
    }
    if (this.host && (this.left === 0 || this.me.deaths >= DUEL.limit || this.foe.deaths >= DUEL.limit)) {
      events.push('end');
    }
    return events;
  }

  /** 'shot', 'empty' (sem munição) ou null (ainda não pode atirar). */
  shoot() {
    if (this.over || this.down || this.shielded || this.reloading || this.t < this.nextShot) return null;
    if (this.ammo === 0) { this.burstLeft = 0; return 'empty'; }
    this.ammo--;
    this.shots++;
    const { burst = 1, interval, pause } = this.weapon;
    this.burstLeft = (this.burstLeft || burst) - 1;
    this.nextShot = this.t + (this.burstLeft || !pause ? interval : pause);
    return 'shot';
  }

  reload() {
    if (this.over || this.down || this.reloading || this.ammo === this.weapon.mag) return false;
    this.burstLeft = 0;
    const spare = !this.field || this.reserve > 0;
    if (this.field && spare) this.reserve--;
    this.reloadUntil = this.t + this.weapon.reload * (spare ? 1 : FIELD.slow);
    return true;
  }

  shield() {
    if (this.over || this.down || this.t < this.me.shieldReadyAt) return false;
    this.burstLeft = 0;
    this.me.shieldUntil = this.t + DUEL.shieldTime;
    this.me.shieldReadyAt = this.me.shieldUntil + DUEL.shieldCooldown;
    return true;
  }

  /** Item encontrado no campo. */
  pick(kind) {
    if (this.over || this.down) return false;
    if (kind === 'life') this.me.hp = Math.min(DUEL.hp, this.me.hp + FIELD.life);
    else if (kind === 'ammo') { this.reserve += FIELD.mags; this.ammo = this.weapon.mag; this.reloadUntil = 0; }
    else if (Object.hasOwn(WEAPONS, kind) && WEAPONS[kind].item) { this.weaponKey = kind; this.ammo = this.weapon.mag; this.reloadUntil = this.nextShot = this.burstLeft = 0; }
    else if (kind === 'shield') this.me.shieldReadyAt = this.t;
    else return false;
    return true;
  }

  /** O adversário diz que me acertou. O dano sai da tabela local, nunca da mensagem. */
  takeHit({ head, near } = {}) {
    if (this.over || this.down) return { result: 'none' };
    if (this.budget < 1) return { result: 'none' };
    this.budget--;
    if (this.shielded) return { result: 'shield' };
    if (this.t < this.me.immuneUntil) return { result: 'immune' };
    const w = this.foeWeapon;
    const damage = Math.round((near ? w.near : w.far) * (head ? w.head : 1));
    this.me.hp = Math.max(0, this.me.hp - damage);
    if (this.me.hp > 0) return { result: 'hit', damage, head: !!head };
    this.me.deaths++;
    this.me.backAt = this.t + DUEL.respawn;
    this.me.shieldUntil = 0;
    this.weaponKey = this.baseKey;
    this.burstLeft = 0;
    return { result: 'down', damage, head: !!head };
  }

  /** Resposta do adversário a um tiro meu. */
  confirm({ result, head } = {}) {
    if (result !== 'hit' && result !== 'down') return;
    this.hits++;
    if (head) this.heads++;
  }

  snapshot() {
    return { hp: this.me.hp, deaths: this.me.deaths, down: this.down, shield: this.shielded, clock: this.t, weapon: this.weaponKey };
  }

  /** Aplica o estado enviado pelo adversário. */
  sync({ hp, deaths, down, shield, clock, weapon } = {}) {
    if (this.field && Object.hasOwn(WEAPONS, weapon)) this.foeWeaponKey = weapon;
    this.foe.hp = num(hp, 0, DUEL.hp);
    this.foe.deaths = Math.max(this.foe.deaths, Math.floor(num(deaths, 0, DUEL.limit)));
    this.foe.down = !!down;
    this.foe.shield = !!shield;
    // O convidado segue o relógio do anfitrião; prazos locais andam junto para não encurtar.
    if (!this.host && Number.isFinite(clock)) {
      const shift = num(clock, 0, DUEL.seconds) - this.t;
      if (Math.abs(shift) > .5) this.shiftClock(shift);
    }
  }

  shiftClock(d) {
    this.t += d;
    this.nextShot += d;
    if (this.reloadUntil) this.reloadUntil += d;
    if (this.me.backAt) this.me.backAt += d;
    for (const key of ['immuneUntil', 'shieldUntil', 'shieldReadyAt']) if (this.me[key]) this.me[key] += d;
  }

  /** Placar final. O convidado recebe os números do anfitrião. */
  finish(final) {
    this.over = true;
    if (final) {
      this.me.deaths = Math.floor(num(final.guest, 0, DUEL.limit));
      this.foe.deaths = Math.floor(num(final.host, 0, DUEL.limit));
    }
    return this.foe.deaths > this.me.deaths ? 'win' : this.foe.deaths < this.me.deaths ? 'lose' : 'draw';
  }

  get final() { return { host: this.me.deaths, guest: this.foe.deaths }; }
}
