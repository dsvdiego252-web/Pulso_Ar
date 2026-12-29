// Modo duelo: liga as regras à câmera, à detecção de pessoas, à rede e à tela.
import { DETECTOR, FIELD, LIMB, WEAPONS } from './config.js';
import { Identity } from './identity.js';
import { paletteOf } from './appearance.js';
import { cleanItems, isRare, ItemKeeper, ITEMS } from './items.js';
import { LOOKS } from './arsenal.js';
import { bodyFlash, drawImpacts, impact } from './impact.js';
import { say } from './voice.js';
import { $, vibrate } from './dom.js';
import { sfx } from './audio.js';
import { camera } from './camera.js';
import { aimAt, strangerAt } from './aim.js';
import { DuelRules } from './duel-rules.js';
import { recoil } from './solo.js';
import * as hud from './hud.js';
import * as stage from './stage.js';

const WHERE = { head: 'na cabeça', body: 'no tronco', legs: 'nas pernas', limb: 'de raspão' };
const ZONES = { head: 'CABEÇA', body: 'TRONCO', legs: 'PERNAS' };

export class Duel {
  constructor(view, { room, detector, limbs, weapon, foe, onhint, field = null, profile = null, round = 1 }) {
    Object.assign(this, { view, room, detector, limbs, onhint, field, round, foeName: foe.name });
    this.hitAt = -5; this.hitColor = '#fff'; this.said = new Set(); this.beat = 0;
    this.rules = new DuelRules({ host: room.host, weapon, foeWeapon: foe.weapon, field: !!field });
    this.identity = new Identity(profile);
    this.palette = paletteOf(profile);
    this.strangerSeen = -Infinity;
    this.foeSeen = null;     // última vez que o adversário apareceu: { at, size, light }
    this.keeper = field && room.host ? new ItemKeeper(field.count) : null;
    this.items = []; this.seen = null; this.lastLook = 0; this.lastList = -10;
    this.asked = -10; this.given = new Map(); this.taken = new Set();
    this.picks = 0;
    this.since = new Map(); this.loose = null; this.looseAt = this.looseSeen = this.rareTry = 0; // itens soltos
    field?.ask('release', { all: true }).catch(() => {});
    this.frozen = false;     // conexão caiu: relógio parado
    this.pending = [];       // tiros à espera da próxima análise da câmera
    this.damageAt = -5; this.damage = 0; this.lastShot = -10; this.lastReport = 0;
    this.pressed = false;    // armas sem rajada disparam uma vez por toque
    stage.setWeapon(this.shownWeapon = weapon);
    $('reserve').hidden = $('swap').hidden = !field;
    stage.look(0, 0, 1);
    hud.clearEffects();
    detector.reset();
    detector.onresult = () => this.review();
    $('foeName').textContent = foe.name;
    this.show();
  }

  /** Toda mensagem leva a rodada: as atrasadas da rodada anterior são ignoradas. */
  send(msg) { this.room.send({ ...msg, r: this.round }); }
  /** Aviso falado uma vez por rodada. */
  once(key, run) { if (!this.said.has(key)) { this.said.add(key); run(); } }

  get golden() { return this.rules.golden; }
  get weaponKey() { return this.rules.weaponKey; }
  get zooms() { return this.rules.weapon.zooms; }
  get left() { return this.rules.left; }

  /** Só o adversário escaneado conta como alvo. */
  target(boxes = this.detector.boxes.filter(b => b.foe)) {
    const { crop } = this.detector;
    return aimAt(boxes, this.rules.weapon.tolerance / (this.mag ?? 1) / crop, crop); // a folga vale na tela, não na área analisada
  }
  aim() { return this.detector.fresh ? this.target() : null; }

  press() { this.pressed = true; this.fire(); }

  fire() {
    if (this.frozen) return;
    if (!this.rules.weapon.auto && !this.pressed) return;
    const result = this.rules.shoot();
    if (!result) return;
    this.pressed = false;
    if (result === 'empty') { sfx.empty(); if (!this.reload()) this.warnDry(); return; }
    const { w, h } = this.view, { spread, item } = this.rules.weapon;
    this.lastShot = this.rules.t;
    sfx.shot(this.weaponKey);
    hud.beam(w / 2, h / 2, stage.weaponColor(), spread * 2);
    if (item) hud.burst(w / 2, h / 2, stage.weaponColor(), 22);
    vibrate(12);
    const target = this.aim();
    if (target) this.claim(target);
    else {
      const shot = { at: performance.now(), weapon: this.weaponKey };
      this.pending.push(shot); // a análise pode estar atrasada em relação à tela
      this.graze(shot);
      if (this.detector.fresh && this.target(this.detector.boxes)) hud.label(w / 2, h * .43, 'NÃO RECONHECIDO', '#ffffffb0');
    }
    this.show();
  }

  /** Nova imagem analisada: confere tiros que ainda não tinham alvo. */
  review() {
    this.identity.judge(this.detector.boxes, this.detector.crop);
    const now = performance.now(), at = this.detector.at;
    const waiting = this.pending;
    this.remember(now);
    this.pending = waiting.filter(s => !s.done && at < s.at && now - s.at < DETECTOR.grace + this.detector.ms);
    const ripe = waiting.filter(s => !s.done && at >= s.at && at - s.at < DETECTOR.grace);
    if (!ripe.length) return;
    const target = this.target();
    if (target) for (const shot of ripe) { shot.done = true; this.claim(target, shot.weapon); }
  }

  remember(now) {
    if (this.palette && strangerAt(this.detector.boxes, LIMB.stranger)) this.strangerSeen = now;
    const b = this.detector.boxes.find(b => b.foe);
    if (b) this.foeSeen = { at: now, size: Math.max(b.h, b.w * 2) * this.detector.crop, light: b.light ?? 110 };
  }

  /** Tiro sem alvo: o adversário pode estar escondido, com só um braço ou uma perna à mostra. */
  async graze(shot) {
    const { foeSeen } = this;
    if (this.rules.foe.down || !foeSeen || shot.at - foeSeen.at > LIMB.memory * 1000) return;
    if (this.grazing) { (shot.at - this.grazing.at < 450 ? this.grazing.shots : this.grazing.next).push(shot); return; } // rajada: a mesma imagem vale
    // Outra pessoa bem visível na mira não é o adversário.
    if (shot.at - this.strangerSeen < LIMB.wary) return;
    // Recorte do tamanho do corpo inteiro: apertado demais, o modelo não entende que é um braço.
    const far = 1 / (this.mag ?? 1), side = Math.min(1, Math.max(far / 3, foeSeen.size)), shots = [shot], next = [];
    this.grazing = { at: shot.at, shots, next };
    const hit = await this.limbs.check(camera.video, [side, side < .8 ? Math.min(1, side * 1.4) : side * .65], this.palette, foeSeen.light);
    this.grazing = null;
    // Tiros dados durante a análise: confere juntos, com a imagem de agora.
    const waiting = next.filter(s => !s.done && performance.now() - s.at < LIMB.late);
    if (waiting.length && !this.gone) { this.graze({ ...waiting[0], at: performance.now() }); this.grazing?.shots.push(...waiting.slice(1)); }
    if (this.strangerSeen > shot.at) return; // apareceu enquanto a imagem era analisada
    if (hit && !this.gone && !this.frozen) for (const s of shots) if (!s.done) { s.done = true; this.claim({ zone: 'limb', near: false }, s.weapon); }
  }

  /** weapon: a arma do disparo, que pode já ter sido trocada quando a confirmação chega. */
  claim({ zone, near }, weapon = this.weaponKey) { this.send({ t: 'hit', zone, near, w: weapon }); }

  reload() {
    if (this.frozen || !this.rules.reload()) return false;
    sfx.reload(); this.show();
    return true;
  }
  swap() { if (!this.frozen && this.rules.swap()) { sfx.reload(); this.pressed = false; this.report(); this.show(); } }
  warnDry() {
    if (!this.rules.dry) return;
    const other = Object.entries(this.rules.bag).some(([k, b]) => k !== this.weaponKey && b.ammo + b.reserve > 0);
    say(other ? 'Troque de arma' : 'Sem munição', 1);
    this.onhint(other ? 'Sem munição! Troque de arma.' : 'Sem munição! Procure munição ou outra arma.', 2.5);
  }
  shield() { if (!this.frozen && this.rules.shield()) { sfx.guard(); this.report(); this.show(); } else if (this.field && !this.rules.shields && !this.rules.shielded) this.onhint('Sem escudo. Procure outro no campo.', 2); }

  /** Mensagens do adversário durante a partida. */
  receive(msg) {
    if (msg.r !== this.round) return;
    const r = this.rules, { w, h } = this.view;
    if (msg.t === 'hit') {
      const ack = r.takeHit(msg);
      this.send({ t: 'ack', ...ack });
      if (ack.damage) {
        this.damageAt = r.t; this.damage = ack.damage;
        sfx.hurt(); vibrate(ack.result === 'down' ? [350, 90, 350] : [140 + ack.damage * 4], true); this.shake(ack.result === 'down');
        if (ack.result === 'down') { $('downBy').textContent = `${this.foeName} · ${WEAPONS[ack.w].name} ${WHERE[ack.zone]} · −${ack.damage}`; this.view.held = false; this.pending = []; sfx.boom(); say('Você foi abatido', 3); }
      } else if (ack.result === 'shield') { sfx.blocked(); vibrate(50, true); }
      this.report(); this.show();
    } else if (msg.t === 'ack') {
      r.confirm(msg);
      const y = h * .43;
      if (msg.result === 'hit' || msg.result === 'down') {
        const damage = Math.round(Number(msg.damage)) || 0;
        hud.marker(msg.head ? '#ffd23e' : '#ffffff', msg.result === 'down');
        hud.label(w / 2 + 44, y, ({ head: 'CABEÇA ', legs: 'PERNAS ', limb: 'RASPÃO ' }[msg.zone] ?? '') + '−' + damage, msg.head ? '#ffd23e' : msg.zone === 'body' ? '#ceff4a' : '#d5c8ff');
        const kind = Object.hasOwn(LOOKS, msg.w) ? msg.w : this.weaponKey, size = this.foeSize();
        impact(w / 2, h / 2, kind, size, !!msg.head);
        this.hitAt = r.t; this.hitColor = LOOKS[kind].color;
        sfx.hit(kind); if (msg.head) sfx.head();
        vibrate(msg.head ? [25, 30, 45] : 25);
        if (msg.head && msg.result !== 'down') say('Na cabeça!', 1);
        if (msg.result === 'down') { impact(w / 2, h / 2, 'down', size); hud.burst(w / 2, h / 2, '#ff5f77', 34); this.onhint('Você abateu ' + this.foeName + '!', 2.2); sfx.boom(); say(msg.head ? 'Na cabeça! Adversário abatido!' : 'Adversário abatido!', 3); }
      } else if (msg.result === 'shield') { impact(w / 2, h / 2, 'shield', this.foeSize()); hud.label(w / 2, y, 'ESCUDO', '#38e8ff'); sfx.blocked(); }
      else if (msg.result === 'immune') hud.label(w / 2, y, 'PROTEGIDO', '#d5c8ff');
    } else if (msg.t === 'state') { r.sync(msg); this.show(); }
    else if (!this.field) return;
    else if (msg.t === 'items') { if (!this.keeper) { this.items = cleanItems(msg.list); this.announce(); } }
    else if (msg.t === 'lostrare') { if (isRare(msg.kind)) this.rivalGot(msg.kind); }
    else if (msg.t === 'take') { if (this.keeper) this.deliver(msg.id); }
    else if (msg.t === 'got') { if (!this.keeper) this.collect(msg.id, msg.kind); }
  }

  // ---------- Itens escondidos ----------
  /** Anfitrião entrega ao convidado. Pedido repetido (resposta perdida) recebe a mesma resposta. */
  deliver(id) {
    if (!this.given.has(id)) {
      const kind = this.keeper.take(id, this.rules.t);
      if (kind) this.given.set(id, kind);
      if (isRare(kind)) this.rivalGot(kind);
      this.listItems();
    }
    if (this.given.has(id)) this.send({ t: 'got', id, kind: this.given.get(id) });
  }
  /** Arma rara no campo: os dois ficam sabendo e correm atrás. */
  announce() {
    for (const { id, kind } of this.items) if (isRare(kind)) this.once('rare' + id, () => {
      const { name } = WEAPONS[kind];
      this.onhint(`${name} apareceu no campo! Ache antes do rival.`, 4); sfx.rare(); vibrate([60, 50, 60, 50, 120]); say(`${name} no campo!`, 2);
    });
  }
  rivalGot(kind) { const { name } = WEAPONS[kind]; this.onhint(`Cuidado! ${this.foeName} pegou a ${name}.`, 3.5); sfx.charge(); say(`Cuidado! O rival pegou a ${name}`, 2); }
  /** A tela treme ao tomar tiro: no iPhone, que não deixa o navegador vibrar, é o que avisa junto com o som grave. */
  shake(hard) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const d = hard ? 14 : 8, move = [0, -d, d * .8, -d * .5, d * .3, 0].map((x, i) => ({ transform: `translate(${x}px, ${i % 2 ? d * .4 : 0}px)` }));
    $('arena').animate(move, { duration: hard ? 420 : 240 });
  }
  /** Tamanho do adversário na tela, para o efeito combinar com a distância. */
  foeSize() { return Math.min(1.7, Math.max(.55, (this.foeBox?.h ?? 300) / 380)); }

  listItems() { this.items = this.keeper.list; this.announce(); this.lastList = this.rules.t; this.send({ t: 'items', list: this.items }); }

  collect(id, kind) {
    if (this.taken.has(id) || !Object.hasOwn(ITEMS, kind)) return;
    this.taken.add(id);
    this.items = this.items.filter(i => i.id !== id);
    this.seen = null;
    if (this.loose?.id === id) this.release();
    const had = !!this.rules.bag[kind];
    if (!this.rules.pick(kind)) return;
    this.picks++;
    const { w, h } = this.view, { got, color } = ITEMS[kind];
    hud.burst(w / 2, h / 2, color, 30); this.onhint(had ? `+1 pente de ${WEAPONS[kind].name}!` : got, 2.2); sfx.pick(); vibrate([40, 40, 90]);
    if (isRare(kind)) say(`Você pegou a ${WEAPONS[kind].name}!`, 2);
    this.report(); this.show();
  }

  /** Item há mais tempo no campo sem ninguém achar; a arma rara passa na frente. */
  stray() {
    const { after, every } = FIELD.loose, t = this.rules.t;
    if (this.rules.down || t - this.looseAt < every || this.detector.boxes.length) return null;
    const old = this.items.filter(i => t - (this.since.get(i.id) ?? t) > after), rare = old.find(i => isRare(i.kind));
    // Cada jogador começa por uma ponta da lista, para não disputarem sempre o mesmo item. A rara é dos dois.
    return rare && this.rareTry++ % 2 === 0 ? rare : old.filter(i => i !== rare).at(this.keeper ? 0 : -1) ?? rare ?? null;
  }

  async look() {
    this.lastLook = performance.now();
    for (const { id } of this.items) if (!this.since.has(id)) this.since.set(id, this.rules.t);
    const stray = this.loose ? null : this.stray();
    const hit = await this.field.see('look', camera.video, { want: this.items.map(i => i.place), near: FIELD.near, close: FIELD.close, drop: !!stray, views: 8 });
    if (!hit || this.gone) return;
    const now = performance.now();
    let item = hit.useful ? this.items.find(i => i.place === hit.index) : null, at = hit;
    if (!item && hit.loose) {
      if (hit.loose.fresh) { this.loose = stray; this.looseAt = this.rules.t; }
      item = this.items.find(i => i.id === this.loose?.id); at = hit.loose;
    }
    if (hit.loose && item) this.looseSeen = now;
    // Outro jogador pegou, ou o item solto ficou para trás.
    if (this.loose && (!this.items.some(i => i.id === this.loose.id) || now - this.looseSeen > FIELD.loose.lost * 1000)) { this.release(); this.looseAt -= FIELD.loose.every - 1.5; }
    if (!item) return;
    if (this.seen?.id !== item.id) { this.seen = { ...item, held: 0, x: at.x, y: at.y }; sfx.found(); vibrate(35); }
    Object.assign(this.seen, { tx: at.x, ty: at.y, at: now, ms: hit.ms });
  }
  release() { this.loose = null; this.looseAt = this.rules.t; this.field.ask('release').catch(() => {}); }

  frameItems(dt, mag) {
    const r = this.rules, { w, h } = this.view, now = performance.now();
    if (this.keeper && !this.frozen && (this.keeper.tick(r.t) || r.t - this.lastList > 2)) this.listItems();
    if (now - this.lastLook > 200) this.look();
    const s = this.seen, { videoWidth: vw, videoHeight: vh } = camera.video;
    if (!vw) return;
    if (!s) return;
    if (now - s.at > 1100 + s.ms || !this.items.some(i => i.id === s.id)) { this.seen = null; return; }
    const ease = 1 - Math.exp(-dt * 9);
    s.x += (s.tx - s.x) * ease; s.y += (s.ty - s.y) * ease;
    const fit = Math.max(w / vw, h / vh) * mag, x = w / 2 + (s.x - .5) * vw * fit, floor = h / 2 + (s.y - .5) * vh * fit + FIELD.drop * Math.max(vw, vh) * fit;
    // No chão, abaixo do lugar gravado, mas sempre à vista: acima da arma e dos botões.
    const y = Math.min(h * .64, Math.max(h * .45, floor));
    // Basta o item estar na frente, sem precisar pôr a mira em cima.
    const ahead = Math.abs(x - w / 2) < w * .36;
    if (ahead && !r.down && !this.frozen) s.held += dt; else s.held = Math.max(0, s.held - dt * .5);
    const rare = isRare(s.kind), hold = rare ? FIELD.rare.hold : FIELD.hold;
    hud.item(x, y, s.kind, ITEMS[s.kind], Math.min(1, s.held / hold), r.t, rare);
    if (s.held < hold || r.t - this.asked < .6) return;
    this.asked = r.t;
    if (!this.keeper) { this.send({ t: 'take', id: s.id }); return; }
    const { id } = s, kind = this.keeper.take(id, r.t);
    this.listItems();
    if (kind && isRare(kind)) this.send({ t: 'lostrare', kind });
    if (kind) this.collect(id, kind);
  }

  report() { this.lastReport = this.rules.t; this.send({ t: 'state', ...this.rules.snapshot() }); }

  freeze(on) { this.frozen = on; this.view.held = false; this.pending = []; if (!on) this.report(); }

  show() {
    const r = this.rules, hpColor = v => v > 50 ? 'var(--lime)' : v > 20 ? '#ffb74b' : '#ff416a';
    $('hp').textContent = r.me.hp; $('health').style.width = r.me.hp + '%'; $('vitals').style.color = hpColor(r.me.hp);
    $('foeHealth').style.width = r.foe.hp + '%'; $('foeBox').style.color = r.foe.shield ? '#38e8ff' : hpColor(r.foe.hp);
    $('foeBox').classList.toggle('down', r.foe.down);
    $('myKills').textContent = r.foe.deaths; $('foeKills').textContent = r.me.deaths;
    if (this.shownWeapon !== r.weaponKey) stage.setWeapon(this.shownWeapon = r.weaponKey);
    $('ammo').textContent = r.reloading ? '…' : r.ammo;
    $('reserve').textContent = r.reserve ? `+${r.reserve} pente${r.reserve > 1 ? 's' : ''}` : 'sem pentes';
    $('reserve').classList.toggle('none', !r.reserve);
    if (this.field && this.shownNext !== r.nextWeapon) $('swapImg').src = `img/weapons/${this.shownNext = r.nextWeapon}.webp`;
    $('swap').disabled = r.nextWeapon === r.weaponKey;
    $('swap').classList.toggle('call', r.dry && !$('swap').disabled);
    $('reload').classList.toggle('low', !r.reloading && r.ammo <= r.weapon.mag * .2);
    $('reload').classList.toggle('busy', r.reloading);
  }

  frame(dt, zoom) {
    const r = this.rules, view = this.view, { w, h } = view;
    const events = this.frozen ? [] : r.tick(dt);
    if (events.includes('respawn')) { sfx.go(); this.onhint('De volta! Protegido por instantes.', 2); this.report(); }
    if (events.length) this.show();
    if ((view.held || r.burstLeft) && !r.down) this.fire(); // a rajada termina mesmo se soltar o botão
    if (r.t - this.lastReport > 1) this.report();

    const mag = this.mag = 1 + zoom * (this.view.zoomLevel - 1);
    // Enquanto confere um braço, a detecção espera um pouco: as duas juntas ficam lentas.
    if (!this.grazing || performance.now() - this.grazing.at > 500) this.detector.feed(camera.video, mag, true);
    view.aimX = w / 2; view.aimY = h / 2;

    // Pessoas detectadas, convertidas do quadrado analisado para a tela.
    const target = this.aim(), { videoWidth: vw, videoHeight: vh } = camera.video;
    if (this.detector.fresh && vw) {
      const side = Math.min(vw, vh) * this.detector.crop * Math.max(w / vw, h / vh) * mag;
      const toX = v => w / 2 + (v - .5) * side, toY = v => h / 2 + (v - .5) * side;
      for (const b of this.detector.boxes) {
        if (b.foe) { this.foeBox = { h: b.h * side }; bodyFlash(hud.ctx, toX(b.x), toY(b.y), b.w * side, b.h * side, this.hitColor, r.t - this.hitAt); }
        hud.brackets(toX(b.x), toY(b.y), b.w * side, b.h * side, b === target?.box, ZONES[target?.zone], !b.foe);
      }
    }
    if (this.field) this.frameItems(dt, mag);
    if (!this.frozen) this.tension(dt);
    const muzzle = stage.drawStage({ time: r.t, zoom, sway: 0, kick: recoil(r.t - this.lastShot), lower: r.down ? 1 : r.reloading ? .45 : 0 });
    hud.scopeMask(zoom);
    if (r.shielded) hud.shieldGlow(r.t);
    drawImpacts(hud.ctx, dt);
    hud.drawEffects(dt, muzzle);
    hud.damageFlash(r.t - this.damageAt, this.damage);
    if (!r.down) hud.reticle(w / 2, h / 2, !!target, zoom, r.weapon.spread);

    $('downed').hidden = !r.down;
    if (r.down) $('backIn').textContent = Math.ceil(r.me.backAt - r.t);
    const wait = this.field ? 0 : Math.ceil(r.me.shieldReadyAt - r.t);
    $('shield').disabled = r.down || wait > 0;
    $('shield').classList.toggle('none', !!this.field && !r.shields && !r.shielded);
    $('shieldText').textContent = r.shielded ? 'ATIVO' : wait > 0 ? wait + 's' : this.field ? '×' + r.shields : 'ESCUDO';
    return events.includes('end') ? 'end' : null;
  }

  /** Sons e avisos do fim da rodada e de vida baixa. */
  tension(dt) {
    const r = this.rules, left = Math.ceil(r.left);
    if (r.left > 0 && left <= 30) this.once('30', () => say('Trinta segundos!', 2));
    if (r.left > 0 && left <= 5) this.once('s' + left, () => sfx.last());
    if (r.golden && r.me.deaths === r.foe.deaths) this.once('golden', () => { sfx.rare(); this.onhint('PONTO DE OURO! O próximo abate vence a rodada.', 4); say('Ponto de ouro!', 3); });
    if (!r.down && r.me.hp <= 25 && (this.beat -= dt) <= 0) { this.beat = 1; sfx.heart(); }
  }

  stats() {
    const r = this.rules;
return { kills: r.foe.deaths, deaths: r.me.deaths, picks: this.picks, heads: r.heads, hits: r.hits, shots: r.shots };
  }

  dispose() { this.gone = true; this.detector.onresult = null; }
}

