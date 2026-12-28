// Modo duelo: liga as regras à câmera, à detecção de pessoas, à rede e à tela.
import { DETECTOR } from './config.js';
import { $, vibrate } from './dom.js';
import { sfx } from './audio.js';
import { camera } from './camera.js';
import { aimAt } from './aim.js';
import { DuelRules } from './duel-rules.js';
import { recoil } from './solo.js';
import * as hud from './hud.js';
import * as stage from './stage.js';

export class Duel {
  constructor(view, { room, detector, weapon, foe, onhint }) {
    Object.assign(this, { view, room, detector, onhint, foeName: foe.name, weaponKey: weapon });
    this.rules = new DuelRules({ host: room.host, weapon, foeWeapon: foe.weapon });
    this.frozen = false;     // conexão caiu: relógio parado
    this.pending = [];       // tiros à espera da próxima análise da câmera
    this.damageAt = -5; this.damage = 0; this.lastShot = -10; this.lastReport = 0;
    this.pressed = false;    // armas sem rajada disparam uma vez por toque
    stage.setWeapon(weapon);
    stage.look(0, 0, 1);
    hud.clearEffects();
    detector.reset();
    detector.onresult = () => this.review();
    $('foeName').textContent = foe.name;
    this.show();
  }

  get zoomLevel() { return this.rules.weapon.zoom; }
  get left() { return this.rules.left; }

  aim() { return this.detector.fresh ? aimAt(this.detector.boxes, this.rules.weapon.tolerance, this.detector.crop) : null; }

  press() { this.pressed = true; this.fire(); }

  fire() {
    if (this.frozen) return;
    if (!this.rules.weapon.auto && !this.pressed) return;
    const result = this.rules.shoot();
    if (!result) return;
    this.pressed = false;
    if (result === 'empty') { sfx.empty(); this.reload(); return; }
    const { w, h } = this.view, scatter = this.weaponKey === 'scatter';
    this.lastShot = this.rules.t;
    sfx.shot(this.weaponKey);
    hud.beam(w / 2, h / 2, stage.weaponColor(), scatter ? 46 : 0);
    vibrate(12);
    const target = this.aim();
    if (target) this.claim(target);
    else this.pending.push(performance.now()); // a análise pode estar atrasada em relação à tela
    this.show();
  }

  /** Nova imagem analisada: confere tiros que ainda não tinham alvo. */
  review() {
    const now = performance.now(), at = this.detector.at;
    const waiting = this.pending;
    this.pending = waiting.filter(shot => at < shot && now - shot < DETECTOR.grace + this.detector.ms);
    const ripe = waiting.filter(shot => at >= shot && at - shot < DETECTOR.grace);
    if (!ripe.length) return;
    const target = aimAt(this.detector.boxes, this.rules.weapon.tolerance, this.detector.crop);
    if (target) for (const _ of ripe) this.claim(target);
  }

  claim({ head, near }) { this.room.send({ t: 'hit', head, near }); }

  reload() { if (!this.frozen && this.rules.reload()) { sfx.reload(); this.show(); } }
  shield() { if (!this.frozen && this.rules.shield()) { sfx.guard(); this.report(); this.show(); } }

  /** Mensagens do adversário durante a partida. */
  receive(msg) {
    const r = this.rules, { w, h } = this.view;
    if (msg.t === 'hit') {
      const ack = r.takeHit(msg);
      this.room.send({ t: 'ack', ...ack });
      if (ack.damage) {
        this.damageAt = r.t; this.damage = ack.damage;
        sfx.hurt(); vibrate(ack.result === 'down' ? [200, 80, 200] : [60, 40, 60]);
        if (ack.result === 'down') { this.view.held = false; this.pending = []; sfx.boom(); }
      } else if (ack.result === 'shield') sfx.blocked();
      this.report(); this.show();
    } else if (msg.t === 'ack') {
      r.confirm(msg);
      const y = h * .43;
      if (msg.result === 'hit' || msg.result === 'down') {
        const damage = Math.round(Number(msg.damage)) || 0;
        hud.marker(msg.head ? '#ffd23e' : '#ffffff', msg.result === 'down');
        hud.label(w / 2 + 44, y, (msg.head ? 'CABEÇA ' : '') + '−' + damage, msg.head ? '#ffd23e' : '#ceff4a');
        if (msg.head) sfx.head(); else sfx.hit();
        if (msg.result === 'down') { hud.burst(w / 2, h / 2, '#ff5f77', 34); this.onhint('Você abateu ' + this.foeName + '!', 2.2); sfx.boom(); }
      } else if (msg.result === 'shield') { hud.label(w / 2, y, 'ESCUDO', '#38e8ff'); sfx.blocked(); }
      else if (msg.result === 'immune') hud.label(w / 2, y, 'PROTEGIDO', '#d5c8ff');
    } else if (msg.t === 'state') { r.sync(msg); this.show(); }
  }

  report() { this.lastReport = this.rules.t; this.room.send({ t: 'state', ...this.rules.snapshot() }); }

  freeze(on) { this.frozen = on; this.view.held = false; this.pending = []; if (!on) this.report(); }

  show() {
    const r = this.rules, hpColor = v => v > 50 ? 'var(--lime)' : v > 20 ? '#ffb74b' : '#ff416a';
    $('hp').textContent = r.me.hp; $('health').style.width = r.me.hp + '%'; $('vitals').style.color = hpColor(r.me.hp);
    $('foeHealth').style.width = r.foe.hp + '%'; $('foeBox').style.color = r.foe.shield ? '#38e8ff' : hpColor(r.foe.hp);
    $('foeBox').classList.toggle('down', r.foe.down);
    $('myKills').textContent = r.foe.deaths; $('foeKills').textContent = r.me.deaths;
    $('ammo').textContent = r.reloading ? '…' : r.ammo;
    $('reload').classList.toggle('low', !r.reloading && r.ammo <= r.weapon.mag * .2);
    $('reload').classList.toggle('busy', r.reloading);
  }

  frame(dt, zoom) {
    const r = this.rules, view = this.view, { w, h } = view;
    const events = this.frozen ? [] : r.tick(dt);
    if (events.includes('respawn')) { sfx.go(); this.onhint('De volta! Protegido por instantes.', 2); this.report(); }
    if (events.length) this.show();
    if (view.held && !r.down) this.fire();
    if (r.t - this.lastReport > 1) this.report();

    const mag = 1 + zoom * (this.zoomLevel - 1);
    this.detector.feed(camera.video, mag);
    view.aimX = w / 2; view.aimY = h / 2;

    // Pessoas detectadas, convertidas do quadrado analisado para a tela.
    const target = this.aim(), { videoWidth: vw, videoHeight: vh } = camera.video;
    if (this.detector.fresh && vw) {
      const side = Math.min(vw, vh) * this.detector.crop * Math.max(w / vw, h / vh) * mag;
      const toX = v => w / 2 + (v - .5) * side, toY = v => h / 2 + (v - .5) * side;
      for (const b of this.detector.boxes) {
        hud.brackets(toX(b.x), toY(b.y), b.w * side, b.h * side, b === target?.box, target?.head ? 'CABEÇA' : 'NA MIRA');
      }
    }
    const muzzle = stage.drawStage({ time: r.t, zoom, sway: 0, kick: recoil(r.t - this.lastShot), lower: r.down ? 1 : r.reloading ? .45 : 0 });
    hud.scopeMask(zoom);
    if (r.shielded) hud.shieldGlow(r.t);
    hud.drawEffects(dt, muzzle);
    hud.damageFlash(r.t - this.damageAt, this.damage);
    if (!r.down) hud.reticle(w / 2, h / 2, !!target, zoom, this.weaponKey === 'scatter' ? 22 : 0);

    $('downed').hidden = !r.down;
    if (r.down) $('backIn').textContent = Math.ceil(r.me.backAt - r.t);
    const wait = Math.ceil(r.me.shieldReadyAt - r.t);
    $('shield').disabled = r.down || wait > 0;
    $('shieldText').textContent = r.shielded ? 'ATIVO' : wait > 0 ? wait + 's' : 'ESCUDO';
    return events.includes('end') ? 'end' : null;
  }

  stats() {
    const r = this.rules;
    return { kills: r.foe.deaths, deaths: r.me.deaths, heads: r.heads, accuracy: Math.min(100, Math.round(100 * r.hits / Math.max(1, r.shots))) };
  }

  dispose() { this.detector.onresult = null; }
}

