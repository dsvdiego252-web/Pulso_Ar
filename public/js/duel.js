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
import { attitude, camera } from './camera.js';
import { axes, bearing, crate, LEVEL, project, turnBy } from './ground.js';
import { aimAt, inside, shifted, strangerAt } from './aim.js';
import { DuelRules } from './duel-rules.js';
import { recoil } from './solo.js';
import * as hud from './hud.js';
import * as stage from './stage.js';

const WHERE = { head: 'na cabeça', body: 'no tronco', legs: 'nas pernas', limb: 'de raspão' };
const LIMB_HIT = { zone: 'limb', near: false };
const ZONES = { head: 'CABEÇA', body: 'TRONCO', legs: 'PERNAS' };

export class Duel {
  /** others: [{ id, name, weapon, ally, looks }], os demais jogadores; team: times em vez de 1 contra 1. */
  constructor(view, { room, detector, limbs, weapon, others, team = false, onhint, field = null, round = 1 }) {
    const foes = others.filter(p => !p.ally), mates = others.filter(p => p.ally);
    Object.assign(this, { view, room, detector, limbs, onhint, field, round, team, others, foeName: foes.map(p => p.name).join(' e ') });
    this.hitAt = -5; this.hitColor = '#fff'; this.said = new Set(); this.beat = 0;
    this.rules = new DuelRules({ host: room.host, id: room.id, weapon, foes, mates, team, field: !!field });
    this.identity = new Identity(others);
    this.palettes = new Map(foes.map(p => [p.id, paletteOf(p.looks)])); // cores da roupa de cada adversário
    this.strangerSeen = -Infinity;
    this.limb = { at: -Infinity, until: 0, next: 0, turn: 0 }; // última vez que um braço ou uma perna esteve na mira
    this.foeSeen = null;     // última vez que o adversário apareceu: { at, size, light, who }
    this.keeper = field && room.host ? new ItemKeeper(field.count) : null;
    this.items = []; this.seen = null; this.lastLook = 0; this.lastList = -10;
    this.asked = -10; this.given = new Map(); this.taken = new Set();
    this.picks = 0;
    this.since = new Map(); this.loose = null; this.looseAt = this.rareTry = 0; this.grabbing = null; // itens soltos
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
    // Etiquetas com nome e vida: adversários à direita, parceiro à esquerda.
    this.cards = [['foeBox', foes[0]], ['foeBox2', foes[1]], ['mateBox', mates[0]]].map(([box, p]) => { $(box).hidden = !p; return p && { box: $(box), id: p.id, name: p.name }; }).filter(Boolean);
    for (const { box, name } of this.cards) box.querySelector('span').textContent = name;
    this.show();
  }

  /** Toda mensagem leva a rodada: as atrasadas da rodada anterior são ignoradas. Sem `to`, vai para todos. */
  send(msg, to) { this.room.send({ ...msg, r: this.round }, to); }
  nameOf(id) { return this.others.find(p => p.id === id)?.name ?? 'Rival'; }
  isMate(id) { return !!this.others.find(p => p.id === id)?.ally; }
  /** Um parceiro na frente do adversário recebe o tiro no lugar dele. */
  behindMate(hit, boxes, tolerance, crop) {
    const mate = this.team && aimAt(boxes.filter(b => b.ally), tolerance, crop);
    return !!mate && mate.box.h > hit.box.h;
  }
  /** Aviso falado uma vez por rodada. */
  once(key, run) { if (!this.said.has(key)) { this.said.add(key); run(); } }

  get golden() { return this.rules.golden; }
  get weaponKey() { return this.rules.weaponKey; }
  get zooms() { return this.rules.weapon.zooms; }
  get left() { return this.rules.left; }

  /** Quanto a imagem andou na tela entre duas direções da câmera, em relação ao menor lado do vídeo. */
  drift(from, to) {
    const p = from && to && project(to, from.forward), { videoWidth: vw, videoHeight: vh } = camera.video;
    if (!p || !vw) return { x: 0, y: 0 };
    const k = FIELD.focal * Math.max(vw, vh) / Math.min(vw, vh);
    return { x: p.x * k, y: p.y * k };
  }
  /** Pessoas da última análise, no lugar em que aparecem com a câmera em cam. */
  placed(cam = this.cam) {
    const { boxes, crop } = this.detector, d = this.drift(this.detector.cam, cam);
    return shifted(boxes, d.x / crop, d.y / crop);
  }
  /** Só o adversário escaneado conta como alvo. any: qualquer pessoa à vista, para saber em quem a mira está. */
  target(boxes = this.placed(), any = false) {
    const { crop } = this.detector, tolerance = this.rules.weapon.tolerance / (this.mag ?? 1) / crop; // a folga vale na tela, não na área analisada
    const hit = aimAt(any ? boxes : boxes.filter(b => b.foe), tolerance, crop, this.rules.weapon.spread ? .22 : .06);
    return hit && !any && this.behindMate(hit, boxes, tolerance, crop) ? null : hit;
  }
  aim() { return this.detector.fresh ? this.target() : null; }
  /** Números do reconhecimento, para a janela de pausa. */
  get sight() {
    const { ms } = this.detector, { videoWidth: w, videoHeight: h } = camera.video, best = this.identity.top;
    return `${(ms / 1000).toFixed(1).replace('.', ',')} s por olhada, câmera ${w}×${h}, ${this.cam ? 'com' : 'sem'} sensor` + (best ? `, semelhança ${Math.round(best * 100)}%` : '');
  }
  /** Direção atual da câmera, ou null sem sensor. */
  gaze() { const a = attitude(); return a && axes(a, a.screen); }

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
      const shot = { at: performance.now(), weapon: this.weaponKey, cam: this.cam };
      if (this.limbAimed) this.claim(this.limb.hit);
      else { this.pending.push(shot); this.limb.next = 0; } // a análise pode estar atrasada em relação à tela
      const seen = this.detector.fresh && this.target(this.placed().filter(b => b.sure >= DETECTOR.minScore), true);
      if (seen) hud.label(w / 2, h * .43, ...(seen.box.ally ? ['É DO SEU TIME', '#38e8ff'] : ['NÃO RECONHECIDO', '#ffffffb0']));
    }
    this.show();
  }

  /** Nova imagem analisada: confere tiros que ainda não tinham alvo. */
  review() {
    this.identity.judge(this.detector.boxes, this.detector.crop, this.drift(this.judged, this.detector.cam));
    this.judged = this.detector.cam;
    const now = performance.now(), at = this.detector.at;
    const waiting = this.pending;
    this.remember(now);
    this.pending = waiting.filter(s => !s.done && now - s.at < LIMB.wait + this.limbs.ms); // ainda pode ser um braço
    const ripe = waiting.filter(s => !s.done && at >= s.at && at - s.at < DETECTOR.grace);
    // Cada tiro é conferido com a direção em que o celular estava ao atirar.
    for (const shot of ripe) {
      const target = this.target(this.placed(shot.cam));
      if (target) { shot.done = true; this.claim(target, shot.weapon); }
    }
  }

  remember(now) {
    if (this.palettes.get(this.foeSeen?.who) && strangerAt(this.detector.boxes, LIMB.stranger)) this.strangerSeen = now;
    // Com dois adversários à vista, vale o mais perto do centro.
    const b = this.detector.boxes.filter(b => b.foe).sort((a, b) => Math.abs(a.x + a.w / 2 - .5) - Math.abs(b.x + b.w / 2 - .5))[0];
    if (b) this.foeSeen = { at: now, size: Math.max(b.h, b.w * 2) * this.detector.crop, light: b.light ?? 110, who: b.who };
  }

  /**
   * Adversário escondido: enquanto não há ninguém inteiro na mira, procura sem parar um braço, uma perna ou outra parte dele.
   * Cada olhada usa um recorte de tamanho diferente, porque a distância exata não é conhecida.
   */
  async seek() {
    const { foeSeen, limb } = this, start = performance.now();
    if (limb.busy || start < limb.next || this.frozen || this.rules.down || !foeSeen || this.rules.other(foeSeen.who)?.down || start - foeSeen.at > LIMB.memory * 1000) return;
    // Outra pessoa bem visível na mira não é o adversário.
    if (start - this.strangerSeen < LIMB.wary || this.aim()) return;
    // Adversário à vista: só procura um braço dentro da área dele, sem folga em volta. Ao lado do corpo é erro.
    const foe = this.detector.fresh && this.placed().find(b => b.foe);
    if (foe && !inside(foe, .5, .5, 0)) return;
    limb.busy = true;
    const { cam } = this;
    const far = 1 / (this.mag ?? 1), side = Math.max(far / 3, foeSeen.size) * [1, .65, 1.4][limb.turn++ % 3];
    const seen = await this.limbs.check(camera.video, Math.min(1, side), this.palettes.get(foeSeen.who) ?? null, foeSeen.light, foe ? 0 : LIMB.slack);
    const now = performance.now();
    limb.busy = false;
    limb.next = now + (this.pending.length ? 0 : Math.max(LIMB.gap, 2 * (seen?.ms ?? 0))); // em celular lento, a prioridade é achar o adversário inteiro
    if (!seen?.hit || this.gone || this.frozen || this.strangerSeen > start - LIMB.wary) return;
    limb.until = now + LIMB.hold; limb.cam = cam; limb.hit = { ...LIMB_HIT, box: { who: foeSeen.who } };
    for (const s of this.pending) if (!s.done && start - s.at < LIMB.wait && this.still(s.cam, cam)) { s.done = true; this.claim(limb.hit, s.weapon); }
  }

  /** O celular apontava para o mesmo lugar? Sem sensor, supõe que sim. */
  still(a, b) { const d = this.drift(a, b); return Math.hypot(d.x, d.y) < LIMB.still * 1.4; }
  /** Um braço visto agora há pouco ainda está na mira. */
  get limbAimed() { return performance.now() < this.limb.until && this.still(this.limb.cam, this.cam); }

  /** weapon: a arma do disparo, que pode já ter sido trocada quando a confirmação chega. */
  claim({ zone, near, box }, weapon = this.weaponKey) { this.send({ t: 'hit', zone, near, w: weapon }, box.who); }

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

  /** Mensagens dos outros jogadores durante a partida. */
  receive(msg) {
    if (msg.r !== this.round) return;
    const r = this.rules, { w, h } = this.view, from = msg._from;
    if (msg.t === 'hit') {
      const ack = r.takeHit(msg, from);
      this.send({ t: 'ack', ...ack }, from);
      if (ack.damage) {
        this.damageAt = r.t; this.damage = ack.damage;
        sfx.hurt(); vibrate(ack.result === 'down' ? [350, 90, 350] : [140 + ack.damage * 4], true); this.shake(ack.result === 'down');
        if (ack.result === 'down') { $('downBy').textContent = `${this.nameOf(from)} · ${WEAPONS[ack.w].name} ${WHERE[ack.zone]} · −${ack.damage}`; this.view.held = false; this.pending = []; sfx.boom(); say('Você foi abatido', 3); }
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
        if (msg.result === 'down') { impact(w / 2, h / 2, 'down', size); hud.burst(w / 2, h / 2, '#ff5f77', 34); this.onhint('Você abateu ' + this.nameOf(from) + '!', 2.2); sfx.boom(); say(msg.head ? 'Na cabeça! Adversário abatido!' : 'Adversário abatido!', 3); }
      } else if (msg.result === 'shield') { impact(w / 2, h / 2, 'shield', this.foeSize()); hud.label(w / 2, y, 'ESCUDO', '#38e8ff'); sfx.blocked(); }
      else if (msg.result === 'immune') hud.label(w / 2, y, 'PROTEGIDO', '#d5c8ff');
    } else if (msg.t === 'state') {
      const p = r.other(from), before = p?.down;
      r.sync(msg, from); this.show();
      if (p?.down && !before && this.isMate(from)) { this.onhint(`${this.nameOf(from)}, do seu time, foi abatido!`, 2.2); say('Seu parceiro caiu', 2); }
    }
    else if (!this.field) return;
    else if (msg.t === 'items') { if (!this.keeper) { this.items = cleanItems(msg.list); this.announce(); } }
    else if (msg.t === 'lostrare') { if (isRare(msg.kind)) this.rivalGot(msg.kind, msg.who); }
    else if (msg.t === 'take') { if (this.keeper) this.deliver(msg.id, from); }
    else if (msg.t === 'got') { if (!this.keeper) this.collect(msg.id, msg.kind); }
  }

  // ---------- Itens escondidos ----------
  /** Anfitrião entrega a um convidado. Pedido repetido (resposta perdida) recebe a mesma resposta. */
  deliver(id, to) {
    if (!this.given.has(id)) {
      const kind = this.keeper.take(id, this.rules.t);
      if (kind) this.given.set(id, { kind, to });
      if (isRare(kind)) this.tellRare(kind, to);
      this.listItems();
    }
    const given = this.given.get(id);
    if (given?.to === to) this.send({ t: 'got', id, kind: given.kind }, to); // de outro jogador: a lista nova já mostra que sumiu
  }
  /** Conta aos demais quem pegou a arma rara. */
  tellRare(kind, who) {
    for (const { id } of this.others) if (id !== who) this.send({ t: 'lostrare', kind, who }, id);
    if (who !== this.room.id) this.rivalGot(kind, who);
  }
  /** Arma rara no campo: os dois ficam sabendo e correm atrás. */
  announce() {
    for (const { id, kind } of this.items) if (isRare(kind)) this.once('rare' + id, () => {
      const { name } = WEAPONS[kind];
      this.onhint(`${name} apareceu no campo! Ache antes ${this.team ? 'do outro time' : 'do rival'}.`, 4); sfx.rare(); vibrate([60, 50, 60, 50, 120]); say(`${name} no campo!`, 2);
    });
  }
  rivalGot(kind, who) {
    const { name } = WEAPONS[kind], player = this.nameOf(who);
    if (this.isMate(who)) { this.onhint(`${player}, do seu time, pegou a ${name}!`, 3); sfx.pick(); return; }
    this.onhint(`Cuidado! ${player} pegou a ${name}.`, 3.5); sfx.charge(); say(`Cuidado! O rival pegou a ${name}`, 2);
  }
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
    $('grab').hidden = true;
    const had = !!this.rules.bag[kind];
    if (!this.rules.pick(kind)) return;
    this.picks++;
    const { w, h } = this.view, { got, color } = ITEMS[kind];
    hud.burst(w / 2, h / 2, color, 30); this.onhint(had ? `+1 pente de ${WEAPONS[kind].name}!` : got, 2.2); sfx.pick(); vibrate([40, 40, 90]);
    if (isRare(kind)) say(`Você pegou a ${WEAPONS[kind].name}!`, 2);
    this.report(); this.show();
  }

  /** Sem combate nos últimos instantes: item novo não atrapalha a mira. */
  get calm() {
    const { t } = this.rules, { calm } = FIELD;
    return t - this.lastShot > calm && t - this.damageAt > calm && !this.detector.boxes.some(b => b.sure >= DETECTOR.minScore) && !(performance.now() - this.foeSeen?.at < calm * 1000);
  }

  /** Item há mais tempo no campo sem ninguém achar; a arma rara passa na frente. */
  stray() {
    const { after, every } = FIELD.loose, t = this.rules.t;
    if (this.rules.down || t - this.looseAt < every || this.seen || !this.calm) return null;
    const old = this.items.filter(i => t - (this.since.get(i.id) ?? t) > after), rare = old.find(i => isRare(i.kind));
    // Cada jogador começa por uma ponta da lista, para não disputarem sempre o mesmo item. A rara é dos dois.
    return rare && this.rareTry++ % 2 === 0 ? rare : old.filter(i => i !== rare).at(this.keeper ? 0 : -1) ?? rare ?? null;
  }

  async look() {
    this.lastLook = performance.now();
    const { lens } = this, cam = this.cam ?? LEVEL;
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
    if (!item) return;
    // Rumo do lugar visto, com a câmera como estava quando a imagem foi tirada.
    const { videoWidth: vw, videoHeight: vh } = camera.video, loose = at === hit.loose, long = Math.max(vw, vh) * FIELD.focal;
    if (loose && at.fresh) { const [a, b] = FIELD.loose.aside; this.aside = lens ? (a + Math.random() * (b - a)) * (Math.random() < .5 ? -1 : 1) : 0; }
    const yaw = bearing(cam, (at.x - .5) * vw / long, (at.y - .5) * vh / long) + (loose ? this.aside : 0);
    if (this.seen?.id !== item.id) {
      // Um item por vez, e nunca de repente no meio do combate.
      if (this.seen?.shown || !this.calm) { if (loose) this.release(); return; }
      this.seen = { ...item, yaw, loose, born: now }; sfx.found(); vibrate(35);
    }
    Object.assign(this.seen, { to: yaw, at: now });
  }
  release() { this.loose = null; this.looseAt = this.rules.t; this.field.ask('release').catch(() => {}); }

  /** Itens no chão: pega quem mira na caixa e toca no botão da mão. */
  frameItems(dt, mag) {
    const r = this.rules, { w, h } = this.view, now = performance.now();
    if (this.keeper && !this.frozen && (this.keeper.tick(r.t) || r.t - this.lastList > 2)) this.listItems();
    const cam = this.cam ?? LEVEL; this.lens = !!this.cam;
    if (now - this.lastLook > Math.max(200, this.detector.ms)) this.look();
    let s = this.seen;
    const { videoWidth: vw, videoHeight: vh } = camera.video;
    if (s && (!this.items.some(i => i.id === s.id) || now - s.at > (s.shown ? 2 : 1) * FIELD.keep * 1000)) {
      if (s.loose) this.release();
      s = this.seen = null;
    }
    let aimed = false;
    if (s && vw) {
      s.yaw += turnBy(s.yaw, s.to) * (1 - Math.exp(-dt * (this.lens ? 2 : 9)));
      const f = FIELD.focal * Math.max(vw, vh) * Math.max(w / vw, h / vh) * mag, box = crate(cam, s.yaw), c = box.centre;
      const x = c ? c.x * f : box.side * w, y = c ? c.y * f : h * .2;
      s.shown = !!c && Math.abs(x) < w / 2 && Math.abs(y) < h / 2;
      if (s.shown) {
        // Sem sensor a altura é suposta: basta a caixa estar à frente.
        const reach = Math.max(56, box.size * f * .75) * (s.aimed ? 1.3 : 1);
        aimed = !r.down && !this.frozen && (this.lens ? Math.hypot(x, y) < reach : Math.abs(x) < w * .25);
        hud.crate(w / 2, h / 2, f, box, s.kind, ITEMS[s.kind], { time: r.t, rare: isRare(s.kind), aimed, fade: Math.min(1, (now - s.born) / 600) });
      } else if (!r.down) hud.pointer(x, y, ITEMS[s.kind].color);
      s.aimed = aimed;
    }
    $('grab').hidden = !aimed;
    const g = this.grabbing;
    if (g && (r.t > g.until || r.down || !this.items.some(i => i.id === g.id))) this.grabbing = null;
    else if (g && r.t - this.asked > .6 && !this.frozen) this.request(g.id);
  }

  grab() {
    const s = this.seen;
    if (!s?.aimed || this.frozen || this.rules.down) return;
    vibrate(20);
    this.grabbing = { id: s.id, until: this.rules.t + 2.5 }; // o convidado repete o pedido se a resposta se perder
    this.request(s.id);
  }
  request(id) {
    this.asked = this.rules.t;
    if (!this.keeper) { this.send({ t: 'take', id }, 0); return; }
    const kind = this.keeper.take(id, this.rules.t);
    this.listItems();
    if (isRare(kind)) this.tellRare(kind, this.room.id);
    if (kind) this.collect(id, kind);
  }

  report() { this.lastReport = this.rules.t; this.send({ t: 'state', ...this.rules.snapshot() }); }

  freeze(on) { this.frozen = on; this.view.held = false; this.pending = []; if (!on) this.report(); }

  show() {
    const r = this.rules, hpColor = v => v > 50 ? 'var(--lime)' : v > 20 ? '#ffb74b' : '#ff416a';
    $('hp').textContent = r.me.hp; $('health').style.width = r.me.hp + '%'; $('vitals').style.color = hpColor(r.me.hp);
    for (const { box, id } of this.cards) {
      const p = r.other(id);
      box.querySelector('.track div').style.width = p.hp + '%'; box.style.color = p.shield ? '#38e8ff' : hpColor(p.hp);
      box.classList.toggle('down', p.down);
    }
    $('myKills').textContent = r.kills; $('foeKills').textContent = r.losses;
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
    this.cam = this.gaze();
    this.seek();
    this.detector.feed(camera.video, mag, true, this.cam);
    view.aimX = w / 2; view.aimY = h / 2;

    // Pessoas detectadas, convertidas do quadrado analisado para a tela.
    const people = this.placed(), target = this.detector.fresh ? this.target(people) : null, { videoWidth: vw, videoHeight: vh } = camera.video;
    if (this.detector.fresh && vw) {
      const side = Math.min(vw, vh) * this.detector.crop * Math.max(w / vw, h / vh) * mag;
      const toX = v => w / 2 + (v - .5) * side, toY = v => h / 2 + (v - .5) * side;
      for (const b of people) {
        if (!b.foe && !b.ally && b.sure < DETECTOR.minScore) continue; // vulto que não é o adversário
        if (b.foe && (!this.team || b === target?.box)) { this.foeBox = { h: b.h * side }; bodyFlash(hud.ctx, toX(b.x), toY(b.y), b.w * side, b.h * side, this.hitColor, r.t - this.hitAt); }
        hud.brackets(toX(b.x), toY(b.y), b.w * side, b.h * side, b === target?.box, ZONES[target?.zone], !b.foe, b.ally && this.nameOf(b.who));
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
    const limb = !target && this.limbAimed;
    if (limb && !r.down) hud.tag(w / 2, h / 2 - 46, 'RASPÃO NA MIRA');
    if (!r.down) hud.reticle(w / 2, h / 2, !!target || limb, zoom, r.weapon.spread);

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
    if (r.golden && r.kills === r.losses) this.once('golden', () => { sfx.rare(); this.onhint('PONTO DE OURO! O próximo abate vence a rodada.', 4); say('Ponto de ouro!', 3); });
    if (!r.down && r.me.hp <= 25 && (this.beat -= dt) <= 0) { this.beat = 1; sfx.heart(); }
  }

  stats() {
    const r = this.rules;
    return { kills: this.team ? r.downs : r.foe.deaths, deaths: r.me.deaths, picks: this.picks, heads: r.heads, hits: r.hits, shots: r.shots };
  }

  dispose() { this.gone = true; $('grab').hidden = true; this.detector.onresult = null; }
}

