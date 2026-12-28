// Modo solo: drones em volta do jogador por 60 segundos.
import { SOLO, WEAPONS } from './config.js';
import { $, clamp, TAU, vibrate } from './dom.js';
import { sfx } from './audio.js';
import { centerMotion, motion } from './camera.js';
import * as hud from './hud.js';
import * as stage from './stage.js';

const PITCH_LIMIT = 1.2;

export class Solo {
  constructor(view, { gyro }) {
    this.view = view;
    this.gyro = gyro;
    this.t = 0;
    this.hp = SOLO.hp;
    this.points = this.kills = this.blocks = this.shots = this.streak = this.spawned = 0;
    this.drones = [];
    this.orb = null;
    this.lastShot = -10;
    this.damageAt = -5;
    this.attackAt = 4;
    this.yaw = this.pitch = 0;
    this.level = -1; this.upgrade();
    hud.clearEffects();
    this.showStats();
  }

  get zooms() { return SOLO.zooms; }
  get left() { return Math.max(0, SOLO.seconds - this.t); }
  center() { centerMotion(); this.yaw = this.pitch = 0; }

  showStats() {
    $('score').textContent = this.points;
    $('hp').textContent = this.hp;
    $('health').style.width = this.hp + '%';
    $('vitals').style.color = this.hp > 50 ? 'var(--lime)' : this.hp > 20 ? '#ffb74b' : '#ff416a';
  }

  get gear() { return SOLO.levels[this.level]; }
  /** Troca de arma conforme os abates. */
  upgrade() {
    const next = SOLO.levels.findLastIndex(l => this.kills >= l.kills);
    if (next === this.level) return;
    const first = this.level < 0;
    this.level = next;
    stage.setWeapon(this.gear.weapon);
    const after = SOLO.levels[next + 1];
    if (after) stage.loadWeapon(after.weapon).catch(() => {});
    if (first) return;
    hud.label(this.view.w / 2, this.view.h * .3, WEAPONS[this.gear.weapon].name.toUpperCase() + '!', stage.colorOf(this.gear.weapon));
    sfx.pick(); vibrate([40, 40, 90]);
  }

  spawn() {
    const first = this.spawned++ === 0, half = stage.halfWidthAngle(), tall = stage.halfHeightAngle();
    // Com sensor os drones cercam o jogador aos poucos; sem sensor ficam dentro da tela.
    const reach = this.gyro ? clamp(.5 + this.t / 40, .5, 1.9) : half * .62;
    let az = 0, el = .06;
    for (let i = 0; i < 30 && !first; i++) {
      az = (this.gyro ? this.yaw : 0) + (Math.random() * 2 - 1) * reach;
      el = tall * (-.2 + Math.random() * .7);
      if (!this.drones.some(d => Math.hypot(d.az - az, (d.el - el) * 1.4) < .2)) break;
    }
    this.drones.push({
      az, el, dist: 5.6 + Math.random() * 2.6, life: 0, phase: Math.random() * TAU, charge: 0,
      speed: .77 + this.t * .016 + Math.random() * .5, body: stage.addDrone(),
    });
  }

  move(d, dt) {
    d.life += dt;
    const age = d.life * d.speed, half = stage.halfWidthAngle();
    let az = d.az + Math.sin(d.phase + age) * (this.gyro ? .16 : .05);
    if (!this.gyro) az = clamp(az, -half * .7, half * .7);
    const el = d.el + Math.cos(d.phase + age * 1.29) * .045;
    const dist = d.dist * (1 - .14 * Math.sin(age + d.phase));
    d.x = Math.sin(az) * Math.cos(el) * dist; d.y = Math.sin(el) * dist; d.z = -Math.cos(az) * Math.cos(el) * dist;
    d.grow = Math.min(1, .3 + d.life * 3);
    d.bank = .15 * Math.cos(d.phase + age);
    d.yaw = .43 * Math.cos(age + d.phase);
    d.pitch = .22 * Math.sin(age * 1.6 + d.phase);
    d.body.pose(d);
    d.at = stage.project(d.x, d.y, d.z);
    d.size = d.at.unit * stage.DRONE_WIDTH * d.grow;
  }

  target(x, y) {
    const o = this.orb;
    if (o && !o.at.behind && Math.hypot(x - o.at.x, y - o.at.y) < o.r + 16) return o;
    let hit = null, best = 1;
    for (const d of this.drones) {
      if (d.at.behind) continue;
      const r = Math.hypot((x - d.at.x) / (.44 * d.size + 5), (y - d.at.y) / (.26 * d.size + 7));
      if (r < best) { hit = d; best = r; }
    }
    return hit;
  }

  fire() {
    if (this.t - this.lastShot < Math.min(.13, this.gear.interval)) return;
    const { aimX: x, aimY: y } = this.view;
    this.lastShot = this.t;
    this.shots++;
    const { weapon, blast } = this.gear, color = stage.colorOf(weapon);
    sfx.shot(weapon);
    hud.beam(x, y, color, blast / 5);
    const hit = this.target(x, y);
    if (!hit) { this.streak = 0; return; }
    vibrate(15);
    if (hit === this.orb) {
      this.blocks++; this.orb = null;
      hud.burst(x, y); hud.label(x, y, 'DEFESA'); sfx.guard();
      return;
    }
    // A explosão alcança os drones em volta do alvo.
    const { x: cx, y: cy } = hit.at;
    this.drop(hit, color);
    if (blast) for (const d of this.drones.filter(d => !d.at.behind && Math.hypot(d.at.x - cx, d.at.y - cy) < blast)) this.drop(d, color);
    sfx.boom();
    this.showStats(); this.upgrade();
  }
  drop(d, color) {
    this.kills++; this.streak++;
    const bonus = Math.min(5, this.streak) * 100;
    this.points += bonus;
    d.body.remove();
    this.drones.splice(this.drones.indexOf(d), 1);
    hud.burst(d.at.x, d.at.y, color, 26); hud.label(d.at.x, d.at.y, '+' + bonus);
  }

  visible(p, margin = 12) {
    const { w, h } = this.view;
    return !p.behind && p.x > margin && p.x < w - margin && p.y > (w > h ? 60 : 95) && p.y < h * (w > h ? .92 : .77);
  }

  attacks() {
    const t = this.t, attacker = this.drones.find(d => d.charge);
    if (t >= this.attackAt && !attacker && !this.orb) {
      const seen = this.drones.filter(d => d.life > .33 && this.visible(d.at, 20));
      const pool = seen.length ? seen : this.drones;
      if (pool.length) {
        pool[Math.floor(Math.random() * pool.length)].charge = t + 1.95 - t * .009;
        this.attackAt = t + 4.3 - t * .021;
        sfx.charge();
      }
    }
    if (attacker && t >= attacker.charge) {
      this.orb = { x: attacker.x, y: attacker.y, z: attacker.z, born: t, r: 8, at: attacker.at };
      attacker.charge = 0;
      sfx.orb();
    }
    const o = this.orb;
    if (!o) return;
    const p = (t - o.born) / 1.12, far = 1 - p * .88;
    o.at = stage.project(o.x * far, o.y * far, o.z * far);
    o.r = 8 + 33 * p * p;
    if (p >= 1) {
      this.orb = null; this.damageAt = t;
      this.hp = Math.max(0, this.hp - SOLO.damage);
      sfx.hurt(); vibrate([60, 40, 60]);
      this.showStats();
    }
  }

  frame(dt, zoom) {
    const view = this.view;
    this.t += dt;
    if (this.gyro) {
      const m = motion(), smooth = 1 - Math.exp(-dt * 25);
      if (m) {
        // Caminho mais curto, para não dar a volta ao passar pelas costas.
        const d = m.yaw - this.yaw;
        this.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * smooth;
        this.pitch += (clamp(m.pitch, -PITCH_LIMIT, PITCH_LIMIT) - this.pitch) * smooth;
      }
      view.aimX = view.w / 2; view.aimY = view.h / 2;
    }
    const mag = 1 + zoom * (view.zoomLevel - 1);
    stage.look(this.yaw, this.pitch, mag);
    if (this.drones.length < Math.min(5, 3 + Math.floor(this.t / 20))) this.spawn();
    for (const d of this.drones) this.move(d, dt);
    if (view.held && this.t - this.lastShot > this.gear.interval) this.fire();
    this.attacks();

    const since = this.t - this.lastShot;
    const muzzle = stage.drawStage({ time: this.t, zoom, sway: view.aimX / view.w - .5, kick: recoil(since) });
    for (const d of this.drones) if (d.charge && !d.at.behind) hud.warnDrone(d.at.x, d.at.y, d.size * (.29 + .052 * (d.charge - this.t)));
    hud.scopeMask(zoom);
    hud.drawEffects(dt, muzzle);
    if (this.orb && !this.orb.at.behind) hud.orbGlow(this.orb.at.x, this.orb.at.y, this.orb.r);
    this.guide();
    hud.damageFlash(this.t - this.damageAt, SOLO.damage);
    hud.reticle(view.aimX, view.aimY, !!this.target(view.aimX, view.aimY), zoom);
    return this.hp === 0 || this.left === 0 ? 'end' : null;
  }

  /** Seta para a ameaça fora da tela, ou para o drone mais próximo quando não há nenhum à vista. */
  guide() {
    const { w, h } = this.view;
    let t = this.orb ?? this.drones.find(d => d.charge);
    const danger = !!t;
    if (!t && !this.drones.some(d => this.visible(d.at))) {
      const off = d => { const a = Math.atan2(d.x, -d.z) - this.yaw; return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); };
      t = this.drones.reduce((a, b) => !a || off(b) < off(a) ? b : a, null);
    }
    if (!t || this.visible(t.at)) return;
    const flip = t.at.behind ? -1 : 1;
    const dx = flip * (t.at.x - w / 2) , dy = t.at.behind ? 0 : t.at.y - h / 2;
    hud.arrow(Math.atan2(dy, dx), danger);
  }

  dispose() { for (const d of this.drones) d.body.remove(); this.drones = []; }
}

export const recoil = since => since < .22 ? Math.sin(since / .22 * Math.PI) * Math.exp(-since * 10) * 2 : 0;
