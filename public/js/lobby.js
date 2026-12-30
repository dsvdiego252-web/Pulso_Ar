// Sala do duelo ou dos times: criar, entrar, convidar, escolher arma, escanear e ficar pronto.
// Quem cria a sala decide os times e começa a partida.
import { BASIC, ROOM, TEAM, VERSION, WEAPONS } from './config.js';
import { $, el, store, vibrate } from './dom.js';
import { FieldShare } from './field.js';
import { pack, unpack } from './appearance.js';
import { alike } from './identity.js';
import { cleanCode, Room } from './net.js';
import { sfx } from './audio.js';
import { primeVoice, say } from './voice.js';

const FAIL = {
  room: 'Sala não encontrada. Confira o código e se o outro jogador está com a sala aberta.',
  full: 'Esta sala já está cheia.',
  busy: 'A partida já começou. Peça para entrar quando ela terminar.',
  version: 'Os aparelhos estão com versões diferentes. Recarregue a página em todos.',
  network: 'Não foi possível conectar. Verifique a internet dos celulares e tente de novo.',
  browser: 'Este navegador não permite a conexão entre aparelhos. Use o Chrome ou o Safari.',
};
// O que o jogador escaneado precisa fazer, na mesma ordem dos lados em person-scan.js.
const POSES = ['Fique de frente', 'Vire de lado', 'Vire de costas', 'Vire para o outro lado'];
const cleanSides = sides => Object.fromEntries(Object.entries(sides ?? {}).slice(0, TEAM.size * 2).map(([id, side]) => [id, side ? 1 : 0]));
const cleanName = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 12);

/**
 * hooks: { prepare(): Promise abre câmera e detector; begin(): começa a partida;
 *          message(msg); lost(id); back(id); gone(motivo) acabou; missing(nome) um jogador saiu e os outros seguem;
 *          left(); scan() escaneia o campo; scanPerson(nome) um jogador; stopScan(); warm() adianta downloads }
 */
export class Lobby {
  constructor(hooks, field) {
    this.hooks = hooks;
    this.field = field;
    this.sharing = new FieldShare(field, (msg, to) => this.room?.send(msg, to), () => { this.update(); this.tryStart(); }, () => [...this.players.keys()]);
    $('scanField').onclick = () => { if (!this.meReady && !this.preparing && this.scanning === null) { this.scanning = 'field'; this.hello(); hooks.scan(); } };
    $('scanPerson').onclick = () => this.startPerson(this.foe?.id);
    $('skipPerson').onclick = () => { this.looks.set(this.foe.id, { views: [] }); this.update(); };
    $('dropField').onclick = () => { if (!this.meReady) { field.clear(); this.fieldChanged(); } };
    this.room = null;
    this.clear();
    this.weapon = WEAPONS[store.get('pulsoWeapon')] && !WEAPONS[store.get('pulsoWeapon')].item ? store.get('pulsoWeapon') : BASIC;
    $('name').value = cleanName(store.get('pulsoName', ''));
    $('name').onchange = () => { $('name').value = cleanName($('name').value); store.set('pulsoName', $('name').value); };
    $('create').onclick = () => this.open();
    $('createTeam').onclick = () => this.open(null, true);
    $('code').maxLength = ROOM.length;
    $('code').oninput = () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z]/g, ''); };
    $('code').onkeydown = e => { if (e.key === 'Enter') $('join').click(); };
    $('join').onclick = () => {
      const code = cleanCode($('code').value);
      if (code) this.open(code); else this.status(`O código tem ${ROOM.length} letras.`, true);
    };
    $('share').onclick = () => this.share();
    $('ready').onclick = () => this.getReady();
    $('lobbyBack').onclick = () => this.leave();
    $('weapons').replaceChildren(...Object.entries(WEAPONS).filter(([, w]) => !w.item).map(([key, w]) => el('button', {
      onclick: () => this.pick(key), id: 'w-' + key, className: 'weapon',
    }, el('img', { src: `img/weapons/${key}.webp`, alt: '', width: 150, height: 75 }), el('b', { textContent: w.name }))));
    this.pick(this.weapon);
  }

  get name() { return cleanName($('name').value) || (this.room?.host === false ? 'Rival' : 'Jogador'); }

  /** Dados da sala atual. */
  clear() {
    this.players = new Map(); // os outros: número → { name, weapon, ready, scanning, side, has }
    this.sides = { 0: 0 };    // time de cada número, 0 ou 1; quem criou a sala decide
    this.looks = new Map();   // aparência de cada número, { views }; vale a última escaneada, por qualquer celular
    this.team = this.playing = this.meReady = this.preparing = false;
    this.scanning = null;     // 'field', número de quem estou escaneando ou null
  }
  get id() { return this.room?.id ?? 0; }
  nameOf(id) { return id === this.id ? this.name : this.players.get(id)?.name ?? 'Jogador'; }
  /** O adversário, no 1 contra 1. */
  get foe() { return this.players.values().next().value; }
  get withHost() { return this.sides[this.id] === this.sides[0]; }
  isMate(id) { return this.team && this.sides[id] === this.sides[this.id]; }
  /** Os demais jogadores, do jeito que a partida precisa. */
  get others() { return [...this.players.values()].map(({ id, name, weapon }) => ({ id, name, weapon, ally: this.isMate(id), looks: this.looks.get(id)?.views })); }
  get everyone() { return [this.id, ...this.players.keys()].sort((a, b) => a - b); }
  /** Em times, quem ainda não foi escaneado por ninguém. */
  get unknown() { return this.everyone.filter(id => !this.looks.get(id)?.views.length); }
  /** O que falta para eu ficar pronto, ou '' se nada. */
  get missing() {
    if (!this.team) return '';
    const { unknown, everyone } = this, count = side => everyone.filter(id => this.sides[id] === side).length;
    if (everyone.length < 2) return 'Esperando mais jogadores.';
    if (!count(0) || !count(1)) return 'Falta alguém no outro time.';
    if (unknown.length) return `Falta escanear: ${unknown.map(id => id === this.id ? 'você' : this.nameOf(id)).join(', ')}.`;
    const late = [...this.players.values()].filter(p => !p.ready);
    return this.room.host && late.length ? `Esperando ficar pronto: ${late.map(p => p.name).join(', ')}.` : '';
  }

  show(code) {
    $('lobby').hidden = false;
    $('entry').hidden = !!this.room; $('waiting').hidden = !this.room;
    if (!this.room) { this.update(); this.status(''); if (code) $('code').value = code; }
  }
  hide() { $('lobby').hidden = true; }
  status(text, bad = false) { $('status').textContent = text; $('status').classList.toggle('bad', bad); }

  pick(key) {
    if (this.meReady) return;
    this.weapon = key;
    store.set('pulsoWeapon', key);
    $('weaponInfo').textContent = `${WEAPONS[key].name} · ${WEAPONS[key].info}`;
    for (const k of Object.keys(WEAPONS)) $('w-' + k)?.setAttribute('aria-pressed', String(k === key));
  }

  open(code, team = false) {
    this.reset(); primeVoice(); // o celular vai falar quando for a vez de virar
    const room = this.room = new Room(code, team ? TEAM.size * 2 : 2);
    this.team = team;
    clearInterval(this.beat);
    this.beat = setInterval(() => { if (!this.playing && this.players.size) this.hello(); }, 3000); // repõe avisos perdidos
    this.show();
    this.status(code ? 'Entrando na sala… pode levar alguns segundos.' : 'Criando a sala…');
    this.update();
    room.addEventListener('open', () => {
      this.showInvite();
      this.status(team ? 'Convide até três amigos: eles apontam a câmera para o QR ou digitam o código.' : 'Convide o adversário: ele aponta a câmera para o QR ou digita o código.');
    });
    room.addEventListener('join', e => {
      const { id } = e.detail;
      if (room.host) {
        // Entra no time com menos gente.
        const count = side => Object.values(this.sides).filter(s => s === side).length;
        this.sides[id] = count(1) < count(0) ? 1 : 0;
      }
      if (room.host) this.sharing.offer();
      this.hello(); this.hooks.warm(); this.update();
    });
    room.addEventListener('message', e => this.receive(e.detail));
    room.addEventListener('lost', e => { if (this.playing) this.hooks.lost(e.detail.id); else this.status('Conexão instável. Tentando voltar…', true); });
    room.addEventListener('back', e => {
      this.hello();
      if (this.playing) this.hooks.back(e.detail.id);
      else { if (room.host) this.sharing.offer(); this.update(); }
    });
    room.addEventListener('gone', e => {
      if (!this.team || !room.host) { this.end(this.team ? 'Quem criou a sala saiu, e a partida acabou.' : 'O adversário saiu da sala.'); return; }
      room.send({ t: 'left', id: e.detail.id });
      this.remove(e.detail.id);
    });
    room.addEventListener('fail', e => this.end((FAIL[e.detail] ?? FAIL.network) + (['room', 'network'].includes(e.detail) ? ` (${room.diagnosis()})` : '')));
    room.start();
  }

  async showInvite() {
    const url = `${location.origin}${location.pathname}?sala=${this.room.code}`;
    this.url = url;
    $('roomCode').textContent = this.room.code;
    this.update();
    try {
      const { default: qr } = await import('../vendor/qrcode-2.0.4.js');
      const q = qr(0, 'M'); q.addData(url); q.make();
      const n = q.getModuleCount(), c = $('qr'), scale = 6, pad = 3, g = c.getContext('2d');
      c.width = c.height = (n + pad * 2) * scale;
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#100d21';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + pad) * scale, (y + pad) * scale, scale, scale);
    } catch { $('qr').hidden = true; }
  }

  async share() {
    const data = { title: 'Pulso AR', text: `${this.team ? 'Partida em times' : 'Duelo'} no Pulso AR! Sala ${this.room.code}`, url: this.url };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(this.url); this.status('Link copiado.'); }
    } catch (e) { if (e.name !== 'AbortError') this.status('Não deu para compartilhar. Passe o código da sala.', true); }
  }

  hello() {
    const { room, team } = this;
    if (!room || (!room.host && !room.id)) return;
    room.send({ t: 'hello', name: this.name, weapon: this.weapon, ready: this.meReady, scanning: this.scanning, side: this.side,
      ...(team ? { has: [...this.looks.keys()] } : {}), ...(room.host ? { team, sides: this.sides } : {}) });
  }

  /** Em times, alguém saiu de vez. A partida segue enquanto houver gente dos dois lados. */
  remove(id) {
    const name = this.nameOf(id);
    if (!this.players.delete(id)) return;
    delete this.sides[id]; this.looks.delete(id);
    if (this.scanning === id) this.hooks.stopScan();
    if (this.playing) {
      this.hooks.missing(name);
      if (this.room.host && new Set(Object.values(this.sides)).size < 2) { this.room.send({ t: 'empty' }); this.end('O outro time saiu da partida.'); return; }
    } else this.status(`${name} saiu da sala.`);
    this.pose(); this.update(); this.tryStart();
  }

  /** Quem criou a sala passa um jogador para o outro time; com o time cheio, troca com alguém de lá. */
  move(id) {
    if (!this.room?.host || this.playing || this.preparing) return;
    const to = 1 - this.sides[id], there = this.everyone.filter(o => this.sides[o] === to);
    if (there.length >= TEAM.size) this.sides[there.at(-1)] = 1 - to;
    this.sides[id] = to;
    this.hello(); this.update();
  }

  startPerson(id) {
    const target = this.players.get(id);
    if (!target || this.preparing || this.scanning !== null || this.posing || (this.meReady && !this.team)) return;
    const rival = this.scannerOf(id);
    if (rival || (this.team && typeof target.scanning === 'number')) { this.status(rival ? `${rival.name} já está escaneando ${target.name}.` : `${target.name} está escaneando alguém. Espere terminar.`, true); return; }
    this.meReady = false; // em times, dá para escanear quem chegou depois
    this.scanning = id; this.side = 0; this.hello(); this.hooks.scanPerson(this.team ? target.name : 'o adversário');
  }
  scannerOf(id) { return [...this.players.values()].find(p => p.scanning === id); }
  /** Quem está me escaneando. É preciso virar de costas, então ninguém escaneia enquanto é escaneado. */
  get posing() { return this.scannerOf(this.id); }
  /** Próximo lado: o celular de quem é escaneado mostra e fala o que fazer. */
  personSide(side) { this.side = side; this.hello(); }
  pose() {
    const { posing: by, posed } = this;
    if (typeof this.scanning === 'number') {
      // Dois começaram juntos: segue quem tem o número menor.
      const first = by ?? this.scannerOf(this.scanning);
      if (first && first.id < this.id) { this.hooks.stopScan(); this.status(`${first.name} começou antes. Depois é a sua vez.`); } else if (by) return;
    }
    this.posed = by && { id: by.id, side: by.side };
    if (by) {
      if (posed?.id === by.id && posed.side === by.side) return;
      $('poseWho').textContent = `${by.name} está escaneando você`;
      $('poseText').textContent = POSES[by.side];
      sfx.found(); vibrate([60, 40, 60]); say(POSES[by.side], 3);
    } else if (posed) { sfx.pick(); vibrate(60); say('Pronto, pode se mexer', 3); }
  }

  /** views: aparências de quem foi escaneado, ou null se cancelou. */
  personDone(views) {
    const id = this.scanning;
    this.scanning = null;
    if (views && this.players.has(id)) { this.looks.set(id, { views }); if (this.team) this.sendLooks(id); }
    this.show(); this.hello();
    if (this.room) this.update(); else this.status('O adversário saiu da sala.', true);
  }
  /** Em times, o resumo das cores vai para os outros celulares: assim cada um escaneia uma pessoa só. */
  sendLooks(who, to) { this.room.send({ t: 'looks', who, views: pack(this.looks.get(who).views) }, to); }

  /** Terminou (ou desistiu) de escanear, ou retirou o campo. */
  fieldChanged() {
    this.scanning = null;
    this.show();
    if (this.room) { this.hello(); this.sharing.offer(); this.update(); }
    else this.status(this.field.ready ? 'O adversário saiu, mas o campo ficou salvo. Crie outra sala para usá-lo.' : '');
  }

  receive(msg) {
    const from = msg._from;
    if (msg.t === 'hello') {
      const first = !this.players.has(from);
      if (first && this.room.host && !(from in this.sides)) return; // já saiu
      if (from === 0) { this.team = !!msg.team; if (!this.playing) this.sides = cleanSides(msg.sides); }
      const { scanning } = msg;
      this.players.set(from, {
        id: from, name: cleanName(msg.name) || 'Rival', ready: !!msg.ready,
        weapon: Object.hasOwn(WEAPONS, msg.weapon) && !WEAPONS[msg.weapon].item ? msg.weapon : BASIC,
        scanning: scanning === 'field' || Number.isInteger(scanning) ? scanning : null, side: Number.isInteger(msg.side) && POSES[msg.side] ? msg.side : 0,
      });
      if (first) this.hello();
      // Repõe aparências que faltam no outro aparelho; entre dois convidados, quem cuida disso é o anfitrião.
      if (this.team && Array.isArray(msg.has) && (this.room.host || from === 0)) for (const id of this.looks.keys()) if (!msg.has.includes(id)) this.sendLooks(id, from);
      if (!this.playing) this.pose();
      this.update(); this.tryStart();
    } else if (msg.t === 'looks') {
      const views = this.team && typeof msg.views === 'string' && Number.isInteger(msg.who) ? unpack(msg.views) : null;
      if (!views || !(msg.who in this.sides)) return;
      this.looks.set(msg.who, { views });
      if (!this.playing) { this.update(); this.tryStart(); }
    } else if (msg.t === 'left' && from === 0) this.remove(msg.id);
    else if (msg.t === 'empty' && from === 0) this.end('O outro time saiu da partida.');
    else if (msg.t === 'start') {
      if (from === 0 && !this.playing && this.meReady && this.foe) { if (msg.sides) this.sides = cleanSides(msg.sides); this.launch(!!msg.field && msg.field === this.field.stamp); }
    } else if (String(msg.t).startsWith('field')) {
      // Só o anfitrião define o campo.
      if (this.room.host === ['fieldget', 'fieldok'].includes(msg.t)) this.sharing.receive(msg);
    } else this.hooks.message(msg);
  }

  async getReady() {
    if (this.meReady || this.preparing || !this.foe) return;
    if (this.scanning !== null || this.posing || this.missing) return;
    if (!this.team && !this.looks.has(this.foe.id)) { this.startPerson(this.foe.id); return; }
    this.preparing = true;
    const room = this.room;
    this.update();
    this.status('Preparando a câmera e a detecção de jogadores…');
    try { await this.hooks.prepare(); }
    catch (e) {
      this.preparing = false;
      if (room !== this.room) return;
      this.update();
      this.status(e.message, true);
      return;
    }
    this.preparing = false;
    if (room !== this.room) return;
    this.meReady = true;
    this.hello(); this.update(); this.tryStart();
  }

  update() {
    const { foe, field, sharing, team, posing } = this, host = this.room?.host, part = sharing.progress, whole = this.players.size >= TEAM.size * 2 - 1;
    $('lobbyTag').textContent = !this.room || (!host && !foe) ? 'COM AMIGOS' : team ? 'TIMES' : '1 CONTRA 1';
    $('lobbyTitle').textContent = !this.room || (!host && !foe) ? 'Duelo ou times' : team ? 'Monte os times' : 'Duelo';
    $('invite').hidden = !this.url || !host || !!posing || (team ? whole : !!foe);
    $('fieldBox').hidden = !this.room || !!posing || !(host || foe);
    $('fieldBox').classList.toggle('call', !!host && !field.ready);
    $('pose').hidden = !posing; $('ready').hidden = !foe || !!posing;
    const filming = [...this.players.values()].find(p => p.scanning === 'field');
    $('fieldText').textContent = part !== null ? `Recebendo o campo… ${Math.round(part * 100)}%`
      : !field.ready ? host ? 'Opcional, mas é a melhor parte: filme o local e o jogo esconde vida, munição e armas nele. Leva 1 ou 2 minutos.' : filming ? `${filming.name} está escaneando o local…` : 'Quem criou a sala pode escanear o local e esconder vida, munição e armas.'
        : host && foe && !sharing.settled ? `Enviando ${field.count} lugares ${team ? 'aos outros' : 'ao adversário'}…`
          : `Campo pronto: ${field.count} lugares com itens`;
    $('scanField').hidden = !host; $('scanField').textContent = field.ready ? 'Refazer' : 'Escanear campo';
    $('dropField').hidden = !host || !field.ready;
    $('scanField').disabled = $('dropField').disabled = !!(this.meReady || this.preparing);
    $('match').hidden = !foe || !!posing;
    $('foeInfo').hidden = $('person').hidden = !!team; $('roster').hidden = !team;
    if (!foe) return;
    for (const b of $('weapons').children) b.disabled = !!this.meReady;
    $('ready').textContent = this.preparing ? 'Preparando…' : this.meReady ? team ? 'Esperando começar…' : 'Esperando o adversário…' : team && host ? 'Começar partida' : 'Estou pronto';
    if (team) { this.updateTeams(); return; }
    $('foeInfo').textContent = foe.scanning !== null ? `${foe.name} está escaneando o campo` : foe.ready ? `${foe.name} está pronto` : `${foe.name} está escolhendo`;
    $('foeInfo').classList.toggle('ok', foe.ready);
    const looks = this.looks.get(foe.id), known = !!looks?.views.length;
    $('personText').textContent = known ? 'Escaneado: só ele conta como alvo' : looks ? 'Sem escanear: qualquer pessoa na mira conta' : 'Escaneie para só ele levar dano';
    $('scanPerson').textContent = known ? 'Refazer' : 'Escanear';
    $('skipPerson').hidden = !!looks;
    $('scanPerson').disabled = $('skipPerson').disabled = !!(this.meReady || this.preparing);
    $('ready').disabled = !!(this.meReady || this.preparing);
    if (posing) this.status(''); else if (!this.preparing) this.status(this.meReady && host && !sharing.settled ? 'Enviando o campo ao adversário…' : this.meReady ? 'Fiquem frente a frente, a alguns metros.' : looks ? 'Tudo certo? Toque em “Estou pronto”.' : 'Escolha a arma e escaneie o adversário.');
  }

  updateTeams() {
    const { missing, id: me } = this, host = this.room.host;
    $('rosterText').textContent = 'Todos precisam ser escaneados, uma vez só: cada um escaneia outra pessoa.' + (host ? '' : ' Quem criou a sala monta os times.');
    const card = id => {
      const p = this.players.get(id), looks = this.looks.get(id), known = !!looks?.views.length, by = this.scanning === id ? { name: 'Você' } : this.scannerOf(id);
      const state = by ? `${by.name} está escaneando` : !known ? 'Falta escanear' : (id === me ? this.meReady : p.ready) ? 'Pronto' : 'Escaneado';
      const row = el('div', { className: 'mate' }, el('b', { textContent: this.nameOf(id) + (id === me ? ' (você)' : '') }), el('span', { textContent: state, className: known && !by ? 'ok' : '' }));
      row.dataset.id = id;
      if (id !== me) row.append(el('button', { textContent: known ? 'Refazer' : 'Escanear', className: known ? '' : 'primary', disabled: !!this.preparing || !!by, onclick: () => this.startPerson(id) }));
      if (host && id !== me) row.append(el('button', { textContent: 'Trocar de time', disabled: !!this.preparing, onclick: () => this.move(id) }));
      return row;
    };
    for (const [box, title, mine] of [['teamMine', 'SEU TIME', true], ['teamFoes', 'ADVERSÁRIOS', false]]) {
      $(box).replaceChildren(el('h3', { textContent: title }), ...this.everyone.filter(id => (this.sides[id] === this.sides[me]) === mine).map(card));
    }
    const pairs = this.lookalikes();
    $('alike').hidden = !pairs.length;
    $('alike').textContent = pairs.length ? `Roupas parecidas: ${pairs.map(([a, b]) => `${this.nameOf(a)} e ${this.nameOf(b)}`).join('; ')}. O jogo pode confundir. Troquem uma camiseta e escaneiem de novo, ou fiquem no mesmo time.` : '';
    $('ready').disabled = !!(this.meReady || this.preparing || missing);
    if (!this.preparing) this.status(missing || (this.meReady ? this.sharing.settled || !host ? 'Tudo pronto. Espalhem-se!' : 'Enviando o campo aos outros…' : host ? 'Todos prontos. Pode começar!' : 'Tudo certo? Toque em “Estou pronto”.'));
  }
  /** Pares de times opostos que se confundem. A conta só refaz quando uma aparência muda. */
  lookalikes() {
    const ids = this.everyone.filter(id => this.looks.get(id)?.views.length), out = [];
    this.pairs ??= new WeakMap();
    for (const a of ids) for (const b of ids) if (a < b && this.sides[a] !== this.sides[b]) {
      const x = this.looks.get(a).views, y = this.looks.get(b).views;
      if (!this.pairs.has(x)) this.pairs.set(x, new WeakMap());
      const known = this.pairs.get(x);
      if (!known.has(y)) known.set(y, alike(x, y));
      if (known.get(y) >= TEAM.alike) out.push([a, b]);
    }
    return out;
  }

  tryStart() {
    if (this.room?.host && !this.playing && this.scanning === null && this.meReady && this.foe && [...this.players.values()].every(p => p.ready) && !this.missing && this.sharing.settled) {
      this.room.send({ t: 'start', field: this.field.ready ? this.field.stamp : 0, sides: this.sides });
      this.launch(this.field.ready);
    }
  }
  launch(withField) { this.playing = this.room.locked = true; this.hide(); this.hooks.begin(withField); }

  /** Fim de partida: volta à sala com a mesma conexão. */
  rematch() {
    this.playing = this.meReady = this.room.locked = false; // o `ready` dos outros fica: eles podem ter se preparado antes
    this.show(); this.update(); this.hello();
  }
  /** Libera nova partida sem mostrar a sala ainda (tela de resultado). */
  settle() { this.meReady = false; for (const p of this.players.values()) p.ready = false; }

  end(reason) {
    const playing = this.playing;
    this.reset();
    if (playing) this.hooks.gone(reason);
    else { this.show(); this.status(reason, true); this.hooks.left(); }
  }
  reset() {
    clearInterval(this.beat);
    this.room?.close(true);
    this.sharing.reset();
    this.room = this.url = this.posed = null;
    this.clear();
    $('pose').hidden = $('ready').hidden = true;
  }
  leave() {
    const inside = !!this.room;
    this.reset(); this.hooks.left();
    if (inside) this.show(); else { this.hide(); this.hooks.home(); }
  }
}
