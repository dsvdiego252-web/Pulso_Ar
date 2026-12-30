// Sala de dois a quatro aparelhos. Quem cria fica no centro: cada convidado fala só com ele, que repassa aos demais.
// Cada ligação usa duas vias ao mesmo tempo: ligação direta (WebRTC, apresentada pelo PeerJS)
// e retransmissão (relay.js). A primeira que funcionar abre a sala; a direta tem preferência por ser mais rápida.
import { RELAYS, ROOM, VERSION } from './config.js';
import { Relay } from './relay.js';

const LIB = '../vendor/peerjs-1.5.5.js';
const KNOCK = 1500, REDIAL = 7000, RECONNECT = 2000, JOIN_LIMIT = 35000, GIVE_UP = 25000, SILENCE = 6000;

export function cleanCode(text) {
  const code = String(text ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  return code.length === ROOM.length && [...code].every(c => ROOM.alphabet.includes(c)) ? code : null;
}

export function newCode() {
  const n = crypto.getRandomValues(new Uint32Array(ROOM.length));
  return [...n].map(v => ROOM.alphabet[v % ROOM.alphabet.length]).join('');
}

// Testes locais: ?sinal=localhost:9000&rele=localhost:9020 usam servidores próprios.
function endpoints() {
  const query = new URLSearchParams(location.search), sinal = query.get('sinal'), rele = query.get('rele');
  if ((sinal || rele) && ['localhost', '127.0.0.1'].includes(location.hostname)) {
    const [host, port] = (sinal ?? 'localhost:1').split(':');
    return { peer: { host, port: Number(port), path: '/', secure: false, config: { iceServers: [] } }, relays: rele ? [`ws://${rele}`] : [] };
  }
  return { peer: {}, relays: RELAYS };
}

/** Ligação com um dos aparelhos. id: 0 é quem criou a sala; os convidados recebem 1, 2, 3… na ordem de chegada. */
const newLink = (key, id) => ({ key, id, conn: null, linked: false, met: false, heard: 0, lostAt: 0, pinged: 0 });

/**
 * Eventos: 'open' (sala criada), 'fail', 'message' (com _from: quem enviou) e, com { id } do aparelho,
 * 'join', 'lost' (caiu, tentando voltar), 'back' e 'gone'.
 */
export class Room extends EventTarget {
  constructor(code, size = 2) {
    super();
    this.host = !code;
    this.size = size;
    this.code = code ?? newCode();
    this.key = newCode() + newCode(); // identifica o mesmo convidado quando ele reconecta
    this.id = 0;                      // o convidado recebe o seu ao entrar
    this.links = new Map();           // chave → ligação; o convidado só tem a do anfitrião
    this.nextId = 1;
    this.locked = false;              // partida em andamento: ninguém novo entra
    this.closed = this.announced = false;
    this.lastDial = this.lastKnock = -Infinity;
  }
  /** Ligação do convidado com o anfitrião (ou a primeira, no anfitrião). */
  get link() { return this.links.values().next().value; }
  get conn() { return this.link?.conn ?? null; }
  get linked() { return !!this.link?.linked; }
  get met() { return [...this.links.values()].some(l => l.met); }

  emit(type, detail) { if (!this.closed) this.dispatchEvent(new CustomEvent(type, { detail })); }

  start() {
    const now = performance.now();
    this.net = endpoints();
    this.deadline = now + JOIN_LIMIT;
    if (!this.host) this.links.set('host', newLink('host', 0));
    this.timer = setInterval(() => this.watch(), 500);
    if (this.net.relays.length) this.openRelay();
    import(LIB).then(m => { this.lib = m.Peer; if (!this.closed) this.makePeer(); }).catch(() => {}); // resta a retransmissão
  }

  /** Resumo do que respondeu, para mostrar junto do erro. */
  diagnosis() {
    const brokers = this.relay?.brokers ?? [];
    return `encontro ${this.peer?.open ? 'ok' : 'falhou'} · sala ${this.missing ? 'não vista' : '?'} · reserva ${brokers.filter(b => b.up).length}/${brokers.length}`;
  }

  announce() { if (this.host && !this.announced) { this.announced = true; this.emit('open'); } }

  // ---------- Retransmissão ----------
  openRelay() {
    this.relay?.close();
    this.relay = new Relay({
      urls: this.net.relays, code: this.code, host: this.host,
      onup: () => { this.announce(); if (!this.host) this.knock(); },
      onmessage: m => this.fromRelay(m),
    });
  }
  knock() { this.lastKnock = performance.now(); this.relay?.send({ knock: this.key, v: VERSION }); }

  /** Pela retransmissão toda mensagem leva `to`/`from` com a chave do convidado; o resto é ignorado. */
  fromRelay(m) {
    if (this.closed || !m || typeof m !== 'object') return;
    if (this.host) {
      if (typeof m.knock === 'string') {
        const reason = this.refusal(m.knock, m.v);
        if (reason) { this.relay.send({ to: m.knock, refuse: reason }); return; }
        const link = this.guest(m.knock);
        link.linked = true;
        this.relay.send({ to: m.knock, welcome: true });
        this.hear(link);
      } else if (this.links.has(m.from)) this.accept(this.links.get(m.from), m.msg);
    } else if (m.to === this.key) {
      if (m.refuse) { if (!this.met) this.fail(m.refuse); }
      else if (m.welcome) { this.link.linked = true; this.hear(this.link); }
      else this.accept(this.link, m.msg);
    }
  }

  // ---------- Ligação direta ----------
  makePeer() {
    const Peer = this.lib;
    this.peer?.destroy();
    const peer = this.peer = this.host ? new Peer(ROOM.prefix + this.code, this.net.peer) : new Peer(this.net.peer);
    peer.on('open', () => {
      if (peer !== this.peer) return;
      if (this.host) this.announce(); else this.dial();
    });
    peer.on('connection', conn => this.receive(conn));
    peer.on('disconnected', () => {
      // Perdeu só o servidor de apresentação. A partida em andamento não depende dele.
      setTimeout(() => { if (!this.closed && peer === this.peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, RECONNECT);
    });
    peer.on('error', e => {
      if (this.closed || peer !== this.peer) return;
      if (e.type === 'unavailable-id' && this.host && !this.announced) {
        this.code = newCode();
        if (this.relay) this.openRelay();
        this.makePeer();
      } else if (e.type === 'peer-unavailable') { this.missing = true; this.lastDial = performance.now() - REDIAL + RECONNECT; }
      else if (e.type === 'browser-incompatible') this.noDirect = true;
      // Demais erros: watch() insiste e desiste no prazo.
    });
  }

  dial() {
    if (this.closed || this.host || !this.peer?.open) return;
    this.lastDial = performance.now();
    const old = this.trying;
    const conn = this.trying = this.peer.connect(ROOM.prefix + this.code, { reliable: true, metadata: { key: this.key, v: VERSION } });
    if (old && old !== this.conn) old.close();
    if (conn) this.adopt(conn, this.link);
  }

  refusal(key, v) {
    if (v !== VERSION) return 'version';
    return this.links.has(key) ? null : this.links.size >= this.size - 1 ? 'full' : this.locked ? 'busy' : null;
  }
  /** Ligação do convidado com esta chave; cria na primeira vez. */
  guest(key) {
    if (!this.links.has(key)) this.links.set(key, newLink(key, this.nextId++));
    return this.links.get(key);
  }

  receive(conn) {
    if (!this.host) { conn.close(); return; }
    const { key, v } = conn.metadata ?? {}, reason = this.refusal(key, v);
    if (reason) {
      conn.on('open', () => { conn.send({ t: 'refuse', reason }); setTimeout(() => conn.close(), 800); });
      return;
    }
    this.adopt(conn, this.guest(key));
  }

  adopt(conn, link) {
    conn.on('open', () => {
      if (this.closed || this.links.get(link.key) !== link) { conn.close(); return; }
      const old = link.conn;
      link.conn = conn;
      if (old && old !== conn) old.close();
      if (this.host) this.hear(link); // o convidado espera o anfitrião falar: pode ser uma recusa
    });
    conn.on('data', msg => {
      if (msg?.t !== 'refuse') this.accept(link, msg);
      else if (!this.met) this.fail(msg.reason);
    });
    const drop = () => {
      if (conn !== link.conn) return;
      link.conn = null;
      this.lastDial = performance.now() - REDIAL + RECONNECT;
      if (!link.linked) this.lose(link); // com a retransmissão ativa a partida nem percebe
    };
    conn.on('close', drop);
    conn.on('error', drop);
  }

  // ---------- Comum às duas vias ----------
  hear(link) {
    link.heard = performance.now();
    if (link.met) { if (link.lostAt) { link.lostAt = 0; this.emit('back', { id: link.id }); } return; }
    if (this.host) this.ping(link); // a primeira mensagem diz ao convidado o número dele
    else if (!this.id) return;
    link.met = true;
    this.emit('join', { id: link.id });
  }

  accept(link, msg) {
    if (this.closed || !msg || typeof msg !== 'object' || this.links.get(link.key) !== link) return;
    if (!this.host && !this.id && msg.t === 'ping' && Number.isInteger(msg.id)) this.id = msg.id;
    this.hear(link);
    if (!link.met) return;
    if (msg.t === 'bye') { this.drop(link); return; }
    if (msg.t === 'ping') return;
    if (this.host) {
      msg = { ...msg, _from: link.id }; // o remetente é o dono da ligação, não o que a mensagem diz
      for (const other of this.links.values()) if (other !== link && other.met && (msg._to === undefined || msg._to === other.id)) this.post(other, msg);
      if (msg._to) return;
    }
    this.emit('message', msg._from === undefined ? { ...msg, _from: 0 } : msg);
  }

  lose(link) {
    if (this.closed || !link.met || link.lostAt) return;
    link.lostAt = performance.now();
    link.linked = false;
    const { conn } = link;
    link.conn = null;
    conn?.close();
    this.emit('lost', { id: link.id });
  }

  /** Saiu de vez. Sem o anfitrião a sala acaba. */
  drop(link) {
    this.links.delete(link.key);
    const { conn } = link;
    setTimeout(() => conn?.close(), 500);
    this.emit('gone', { id: link.id });
    if (!this.host) this.close();
  }

  watch() {
    const now = performance.now();
    for (const link of [...this.links.values()]) {
      if (link.met && !link.lostAt) {
        if (now - link.pinged > 1000) this.ping(link);
        if (now - link.heard > SILENCE) this.lose(link);
      }
      if (link.lostAt && now - link.lostAt > GIVE_UP) this.drop(link);
      if (this.closed) return;
    }
    if (!this.met && now > this.deadline && (!this.host || !this.announced)) {
      // Se algum servidor respondeu, a internet está boa: o que falta é a sala.
      this.fail(this.missing || this.relay?.up ? 'room' : 'network');
      return;
    }
    if (this.host) return;
    if (!this.linked && this.relay?.up && now - this.lastKnock > KNOCK) this.knock();
    if (!this.conn && !this.noDirect && this.lib && now - this.lastDial > REDIAL) {
      if (this.peer?.destroyed) { this.lastDial = now; this.makePeer(); } else this.dial();
    }
  }

  ping(link) { link.pinged = performance.now(); this.post(link, { t: 'ping', id: this.host ? link.id : undefined }); }

  /** Sem `to`, vai para todos da sala. */
  send(msg, to) {
    if (!this.host) { this.post(this.link, to === undefined ? msg : { ...msg, _to: to }); return; }
    for (const link of [...this.links.values()]) if (link.met && (to === undefined || to === link.id)) this.post(link, msg);
  }
  post(link, msg) {
    if (!link) return;
    if (link.conn?.open) { try { link.conn.send(msg); return; } catch { /* segue pela retransmissão */ } }
    if (link.linked) this.relay?.send(this.host ? { to: link.key, msg } : { from: this.key, msg });
  }

  fail(reason) { this.emit('fail', reason); this.close(); }

  close(goodbye = false) {
    if (this.closed) return;
    if (goodbye) this.send({ t: 'bye' });
    this.closed = true;
    clearInterval(this.timer);
    this.relay?.close();
    const peer = this.peer;
    setTimeout(() => peer?.destroy(), goodbye ? 400 : 0);
  }
}
