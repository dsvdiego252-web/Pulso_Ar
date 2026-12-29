// Sala do duelo: criar, entrar, convidar, escolher arma e ficar pronto.
import { BASIC, ROOM, VERSION, WEAPONS } from './config.js';
import { $, el, store, vibrate } from './dom.js';
import { FieldShare } from './field.js';
import { cleanCode, Room } from './net.js';
import { sfx } from './audio.js';
import { primeVoice, say } from './voice.js';

const FAIL = {
  room: 'Sala não encontrada. Confira o código e se o outro jogador está com a sala aberta.',
  full: 'Esta sala já tem dois jogadores.',
  version: 'Os aparelhos estão com versões diferentes. Recarregue a página nos dois.',
  network: 'Não foi possível conectar. Verifique a internet dos dois celulares e tente de novo.',
  browser: 'Este navegador não permite a conexão entre aparelhos. Use o Chrome ou o Safari.',
};
// O que o jogador escaneado precisa fazer, na mesma ordem dos lados em person-scan.js.
const POSES = ['Fique de frente', 'Vire de lado', 'Vire de costas', 'Vire para o outro lado'];
const cleanName = v => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 12);

/**
 * hooks: { prepare(): Promise abre câmera e detector; begin(): começa a partida;
 *          message(msg); lost(); back(); gone(); left(); scan() escaneia o campo; scanPerson() o adversário; stopScan(); warm() adianta downloads }
 */
export class Lobby {
  constructor(hooks, field) {
    this.hooks = hooks;
    this.field = field;
    this.sharing = new FieldShare(field, msg => this.room?.send(msg), () => { this.update(); this.tryStart(); });
    $('scanField').onclick = () => { if (!this.meReady && !this.preparing && !this.scanning) { this.scanning = 'field'; this.hello(); hooks.scan(); } };
    $('scanPerson').onclick = () => this.startPerson();
    $('skipPerson').onclick = () => { this.profile = []; this.update(); };
    $('dropField').onclick = () => { if (!this.meReady) { field.clear(); this.fieldChanged(); } };
    this.room = null;
    this.weapon = WEAPONS[store.get('pulsoWeapon')] && !WEAPONS[store.get('pulsoWeapon')].item ? store.get('pulsoWeapon') : BASIC;
    $('name').value = cleanName(store.get('pulsoName', ''));
    $('name').onchange = () => { $('name').value = cleanName($('name').value); store.set('pulsoName', $('name').value); };
    $('create').onclick = () => this.open();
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

  show(code) {
    $('lobby').hidden = false;
    $('entry').hidden = !!this.room; $('waiting').hidden = !this.room;
    if (!this.room) { this.status(''); if (code) $('code').value = code; }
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

  open(code) {
    this.reset(); primeVoice(); // o celular vai falar quando for a vez de virar
    const room = this.room = new Room(code);
    this.show();
    $('invite').hidden = true;
    this.status(code ? 'Entrando na sala… pode levar alguns segundos.' : 'Criando a sala…');
    this.update();
    room.addEventListener('open', () => {
      this.showInvite();
      this.status('Convide o adversário: ele aponta a câmera para o QR ou digita o código.');
    });
    room.addEventListener('join', () => { $('invite').hidden = true; this.hello(); this.hooks.warm(); if (room.host) this.sharing.offer(); });
    room.addEventListener('message', e => this.receive(e.detail));
    room.addEventListener('lost', () => { if (this.playing) this.hooks.lost(); else this.status('Conexão instável. Tentando voltar…', true); });
    room.addEventListener('back', () => {
      this.hello();
      if (this.playing) this.hooks.back();
      else { if (room.host) this.sharing.offer(); this.update(); }
    });
    room.addEventListener('gone', () => this.end('O adversário saiu da sala.'));
    room.addEventListener('fail', e => this.end((FAIL[e.detail] ?? FAIL.network) + (['room', 'network'].includes(e.detail) ? ` (${room.diagnosis()})` : '')));
    room.start();
  }

  async showInvite() {
    const url = `${location.origin}${location.pathname}?sala=${this.room.code}`;
    this.url = url;
    $('roomCode').textContent = this.room.code;
    $('invite').hidden = false;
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
    const data = { title: 'Pulso AR', text: `Duelo no Pulso AR! Sala ${this.room.code}`, url: this.url };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(this.url); this.status('Link copiado.'); }
    } catch (e) { if (e.name !== 'AbortError') this.status('Não deu para compartilhar. Passe o código da sala.', true); }
  }

  hello() { this.room?.send({ t: 'hello', name: this.name, weapon: this.weapon, ready: this.meReady, scanning: this.scanning, side: this.side, v: VERSION }); }

  startPerson() {
    if (this.meReady || this.preparing || this.scanning || !this.foe || this.posing) return;
    this.scanning = 'person'; this.side = 0; this.hello(); this.hooks.scanPerson();
  }
  /** O adversário está me escaneando: um de cada vez, porque é preciso virar de costas. */
  get posing() { return this.foe?.scanning === 'person'; }
  /** Próximo lado: o celular do adversário mostra e fala o que fazer. */
  personSide(side) { this.side = side; this.hello(); }
  pose(before) {
    const { foe } = this;
    if (!foe) return;
    if (this.posing) {
      if (this.scanning === 'person') { if (this.room.host) return; this.hooks.stopScan(); this.status(`${foe.name} começou antes. Depois é a sua vez.`); }
      if (before?.scanning === 'person' && before.side === foe.side) return;
      $('poseWho').textContent = `${foe.name} está escaneando você`;
      $('poseText').textContent = POSES[foe.side];
      sfx.found(); vibrate([60, 40, 60]); say(POSES[foe.side], 3);
    } else if (before?.scanning === 'person') { sfx.pick(); vibrate(60); say('Pronto, pode se mexer', 3); }
  }

  /** views: aparências do adversário, ou null se cancelou. */
  personDone(views) {
    this.scanning = false;
    if (views && this.room) this.profile = views;
    this.show(); this.hello();
    if (this.room) this.update(); else this.status('O adversário saiu da sala.', true);
  }

  /** Terminou (ou desistiu) de escanear, ou retirou o campo. */
  fieldChanged() {
    this.scanning = false;
    this.show();
    if (this.room) { this.hello(); this.sharing.offer(); this.update(); }
    else this.status(this.field.ready ? 'O adversário saiu, mas o campo ficou salvo. Crie outra sala para usá-lo.' : '');
  }

  receive(msg) {
    if (msg.t === 'hello') {
      const first = !this.foe, before = this.foe;
      this.foe = { name: cleanName(msg.name) || 'Rival', weapon: Object.hasOwn(WEAPONS, msg.weapon) && !WEAPONS[msg.weapon].item ? msg.weapon : BASIC, ready: !!msg.ready, scanning: ['field', 'person'].includes(msg.scanning) ? msg.scanning : null, side: Number.isInteger(msg.side) && POSES[msg.side] ? msg.side : 0 };
      if (first) this.hello();
      if (!this.playing) this.pose(before);
      this.update(); this.tryStart();
    } else if (msg.t === 'start') {
      if (!this.room.host && !this.playing && this.meReady && this.foe) this.launch(!!msg.field && msg.field === this.field.stamp);
    } else if (String(msg.t).startsWith('field')) {
      // Só o anfitrião define o campo.
      if (this.room.host === ['fieldget', 'fieldok'].includes(msg.t)) this.sharing.receive(msg);
    } else this.hooks.message(msg);
  }

  async getReady() {
    if (this.meReady || this.preparing || !this.foe) return;
    if (this.scanning || this.posing) return;
    if (!this.profile) { this.startPerson(); return; }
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
    const foe = this.foe, { field, sharing } = this, host = this.room?.host, part = sharing.progress;
    const { posing } = this;
    $('fieldBox').hidden = !this.room || posing || !(host || foe);
    $('fieldBox').classList.toggle('call', !!host && !field.ready);
    $('pose').hidden = !posing; $('ready').hidden = !foe || posing;
    $('fieldText').textContent = part !== null ? `Recebendo o campo… ${Math.round(part * 100)}%`
      : !field.ready ? host ? 'Opcional, mas é a melhor parte: filme o local e o jogo esconde vida, munição e armas nele. Leva 1 ou 2 minutos.' : foe?.scanning === 'field' ? `${foe.name} está escaneando o local…` : 'Quem criou a sala pode escanear o local e esconder vida, munição e armas.'
        : host && foe && !sharing.settled ? `Enviando ${field.count} lugares ao adversário…`
          : `Campo pronto: ${field.count} lugares com itens`;
    $('scanField').hidden = !host; $('scanField').textContent = field.ready ? 'Refazer' : 'Escanear campo';
    $('dropField').hidden = !host || !field.ready;
    $('scanField').disabled = $('dropField').disabled = !!(this.meReady || this.preparing);
    $('match').hidden = !foe || posing;
    if (!foe) return;
    $('foeInfo').textContent = foe.scanning ? `${foe.name} está escaneando o campo` : foe.ready ? `${foe.name} está pronto` : `${foe.name} está escolhendo`;
    $('foeInfo').classList.toggle('ok', foe.ready);
    const known = !!this.profile?.length;
    $('personText').textContent = known ? 'Escaneado: só ele conta como alvo' : this.profile ? 'Sem escanear: qualquer pessoa na mira conta' : 'Escaneie para só ele levar dano';
    $('scanPerson').textContent = known ? 'Refazer' : 'Escanear';
    $('skipPerson').hidden = !!this.profile;
    $('scanPerson').disabled = $('skipPerson').disabled = !!(this.meReady || this.preparing);
    $('ready').disabled = !!(this.meReady || this.preparing);
    $('ready').textContent = this.preparing ? 'Preparando…' : this.meReady ? 'Esperando o adversário…' : 'Estou pronto';
    for (const b of $('weapons').children) b.disabled = !!this.meReady;
    if (posing) this.status(''); else if (!this.preparing) this.status(this.meReady && host && !sharing.settled ? 'Enviando o campo ao adversário…' : this.meReady ? 'Fiquem frente a frente, a alguns metros.' : known || this.profile ? 'Tudo certo? Toque em “Estou pronto”.' : 'Escolha a arma e escaneie o adversário.');
  }

  tryStart() {
    if (this.room?.host && !this.playing && !this.scanning && this.meReady && this.foe?.ready && this.sharing.settled) {
      this.room.send({ t: 'start', field: this.field.ready ? this.field.stamp : 0 });
      this.launch(this.field.ready);
    }
  }
  launch(withField) { this.playing = true; this.hide(); this.hooks.begin(withField); }

  /** Fim de partida: volta à sala com a mesma conexão. */
  rematch() {
    this.playing = this.meReady = false; // foe.ready fica: ele pode ter se preparado antes
    this.show(); this.update(); this.hello();
  }
  /** Libera nova partida sem mostrar a sala ainda (tela de resultado). */
  settle() { this.meReady = false; if (this.foe) this.foe.ready = false; }

  end(reason) {
    const playing = this.playing;
    this.reset();
    if (playing) this.hooks.gone(reason);
    else { this.show(); this.status(reason, true); this.hooks.left(); }
  }
  reset() {
    this.room?.close(true);
    this.sharing.reset();
    this.scanning = false;
    this.room = this.foe = this.profile = null; $('pose').hidden = $('ready').hidden = true;
    this.playing = this.meReady = this.preparing = false;
  }
  leave() {
    const inside = !!this.room;
    this.reset(); this.hooks.left();
    if (inside) this.show(); else { this.hide(); this.hooks.home(); }
  }
}
