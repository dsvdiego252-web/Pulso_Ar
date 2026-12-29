// Regras do duelo, sem tela, câmera nem rede: dá para testar com Node.
// Cada aparelho manda na própria vida. Quem atira avisa "acertei"; quem leva decide o dano.
// O anfitrião manda no relógio e no fim da partida.
import { BASIC, DUEL, FIELD, WEAPONS, LEGS } from './config.js';

const own = key => Object.hasOwn(WEAPONS, key) ? key : BASIC;
const num = (v, min, max) => Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;

export class DuelRules {
  constructor({ host, weapon, foeWeapon, field = false }) {
    this.host = host;
    this.field = field; // com campo, munição, escudos e outras armas são achados no local
    this.shields = FIELD.shields;
    this.baseKey = own(weapon);
    this.equip();
    this.foeWeaponKey = own(foeWeapon);
    this.t = 0;
    this.over = false;
    this.me = { hp: DUEL.hp, deaths: 0, backAt: 0, immuneUntil: 0, shieldUntil: 0, shieldReadyAt: 0 };
    this.foe = { hp: DUEL.hp, deaths: 0, down: false, shield: false };
    this.shots = this.hits = this.heads = 0;
    this.budget = 3; // limita a cadência aceita do adversário, com folga para atraso da rede
  }

  /** Volta ao equipamento inicial: só a arma escolhida. */
  equip() {
    this.weaponKey = this.baseKey;
    this.bag = { [this.baseKey]: { ammo: this.weapon.mag, reserve: FIELD.reserve } };
    this.reloadUntil = this.nextShot = this.burstLeft = 0;
  }
  // Cada arma guarda a própria munição.
  get ammo() { return this.bag[this.weaponKey].ammo; }
  set ammo(n) { this.bag[this.weaponKey].ammo = n; }
  get reserve() { return this.bag[this.weaponKey].reserve; }
  set reserve(n) { this.bag[this.weaponKey].reserve = n; }
  /** Sem um tiro sequer na arma da mão. */
  get dry() { return this.field && this.ammo === 0 && this.reserve === 0 && !this.reloading; }
  get nextWeapon() { const keys = Object.keys(this.bag); return keys[(keys.indexOf(this.weaponKey) + 1) % keys.length]; }

  swap() {
    const next = this.nextWeapon;
    if (this.over || this.down || next === this.weaponKey) return false;
    this.weaponKey = next;
    this.reloadUntil = this.burstLeft = 0;
    this.nextShot = this.t + .3;
    return true;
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

  /** Tempo esgotado com empate: o próximo abate decide a rodada. */
  get golden() { return !this.over && this.left === 0; }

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
      this.equip();
      events.push('respawn');
    }
    if (this.reloading && this.t >= this.reloadUntil) {
      this.reloadUntil = 0;
      this.ammo = this.weapon.mag;
      events.push('reloaded');
    }
    const tied = this.me.deaths === this.foe.deaths && this.t < DUEL.seconds + DUEL.golden;
    if (this.host && ((this.left === 0 && !tied) || this.me.deaths >= DUEL.limit || this.foe.deaths >= DUEL.limit)) {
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
    if (this.field) { if (this.reserve === 0) return false; this.reserve--; }
    this.burstLeft = 0;
    this.reloadUntil = this.t + this.weapon.reload;
    return true;
  }

  shield() {
    if (this.over || this.down || this.shielded) return false;
    if (this.field) { if (!this.shields) return false; this.shields--; } else if (this.t < this.me.shieldReadyAt) return false;
    this.burstLeft = 0;
    this.me.shieldUntil = this.t + DUEL.shieldTime;
    this.me.shieldReadyAt = this.me.shieldUntil + DUEL.shieldCooldown;
    return true;
  }

  /** Item encontrado no campo. */
  pick(kind) {
    if (this.over || this.down) return false;
    if (kind === 'life') this.me.hp = Math.min(DUEL.hp, this.me.hp + FIELD.life);
    else if (kind === 'ammo') { this.reserve += this.weapon.item ? 1 : FIELD.mags; if (!this.ammo && !this.reloading) this.reload(); }
    else if (kind === 'shield') this.shields++;
    else if (Object.hasOwn(this.bag, kind)) this.bag[kind].reserve++;
    else if (Object.hasOwn(WEAPONS, kind)) {
      this.weaponKey = kind;
      this.bag[kind] = { ammo: this.weapon.mag, reserve: 1 };
      this.reloadUntil = this.nextShot = this.burstLeft = 0;
    }
    else return false;
    return true;
  }

  /** O adversário diz que me acertou. O dano sai da tabela local, nunca da mensagem. */
  takeHit({ zone, near, w: used } = {}) {
    if (this.over || this.down) return { result: 'none' };
    if (this.field && Object.hasOwn(WEAPONS, used)) this.foeWeaponKey = used; // pode ter trocado de arma agora
    if (this.budget < 1) return { result: 'none' };
    this.budget--;
    if (this.shielded) return { result: 'shield' };
    if (this.t < this.me.immuneUntil) return { result: 'immune' };
    const w = this.foeWeapon, head = zone === 'head';
    const part = ['head', 'legs', 'limb'].includes(zone) ? zone : 'body';
    const damage = Math.round((near ? w.near : w.far) * (zone === 'head' ? w.head : part === 'legs' || part === 'limb' ? LEGS : 1));
    const info = { zone: part, head, w: this.foeWeaponKey };
    this.me.hp = Math.max(0, this.me.hp - damage);
    if (this.me.hp > 0) return { result: 'hit', damage, ...info };
    this.me.deaths++;
    this.me.backAt = this.t + DUEL.respawn;
    this.me.shieldUntil = 0;
    this.equip();
    return { result: 'down', damage, ...info };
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
      const shift = num(clock, 0, DUEL.seconds + DUEL.golden) - this.t;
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
