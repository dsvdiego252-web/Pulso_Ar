// Sala de duas pessoas, por duas vias ao mesmo tempo: ligação direta (WebRTC, apresentada pelo PeerJS)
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

/** Eventos: 'open' (sala criada), 'join', 'message', 'lost' (caiu, tentando voltar), 'back', 'gone', 'fail'. */
export class Room extends EventTarget {
  constructor(code) {
    super();
    this.host = !code;
    this.code = code ?? newCode();
    this.key = newCode() + newCode(); // identifica o mesmo convidado quando ele reconecta
    this.conn = null;
    this.closed = this.met = this.announced = this.linked = false;
    this.heard = this.lostAt = 0;
    this.lastDial = this.lastKnock = -Infinity;
  }

  emit(type, detail) { if (!this.closed) this.dispatchEvent(new CustomEvent(type, { detail })); }

  start() {
    const now = performance.now();
    this.net = endpoints();
    this.deadline = now + JOIN_LIMIT;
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
        this.guest = m.knock;
        this.linked = true;
        this.relay.send({ to: this.guest, welcome: true });
        this.hear();
      } else if (this.guest && m.from === this.guest) this.accept(m.msg);
    } else if (m.to === this.key) {
      if (m.refuse) { if (!this.met) this.fail(m.refuse === 'full' ? 'full' : 'version'); }
      else if (m.welcome) { this.linked = true; this.hear(); }
      else this.accept(m.msg);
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
    if (conn) this.adopt(conn);
  }

  refusal(key, v) { return v !== VERSION ? 'version' : this.guest && this.guest !== key ? 'full' : null; }

  receive(conn) {
    if (!this.host) { conn.close(); return; }
    const { key, v } = conn.metadata ?? {}, reason = this.refusal(key, v);
    if (reason) {
      conn.on('open', () => { conn.send({ t: 'refuse', reason }); setTimeout(() => conn.close(), 800); });
      return;
    }
    this.guest = key;
    this.adopt(conn);
  }

  adopt(conn) {
    conn.on('open', () => {
      if (this.closed) { conn.close(); return; }
      const old = this.conn;
      this.conn = conn;
      if (old && old !== conn) old.close();
      if (this.host) this.hear(); // o convidado espera o anfitrião falar: pode ser uma recusa
    });
    conn.on('data', msg => {
      if (msg?.t !== 'refuse') this.accept(msg);
      else if (!this.met) this.fail(msg.reason === 'full' ? 'full' : 'version');
    });
    const drop = () => {
      if (conn !== this.conn) return;
      this.conn = null;
      this.lastDial = performance.now() - REDIAL + RECONNECT;
      if (!this.linked) this.lose(); // com a retransmissão ativa a partida nem percebe
    };
    conn.on('close', drop);
    conn.on('error', drop);
  }

  // ---------- Comum às duas vias ----------
  hear() {
    this.heard = performance.now();
    if (!this.met) { this.met = true; this.emit('join'); }
    else if (this.lostAt) { this.lostAt = 0; this.emit('back'); }
  }

  accept(msg) {
    if (this.closed || !msg || typeof msg !== 'object') return;
    this.hear();
    if (msg.t === 'bye') { this.emit('gone'); this.close(); return; }
    if (msg.t !== 'ping') this.emit('message', msg);
  }

  lose() {
    if (this.closed || !this.met || this.lostAt) return;
    this.lostAt = performance.now();
    this.linked = false;
    const conn = this.conn;
    this.conn = null;
    conn?.close();
    this.emit('lost');
  }

  watch() {
    const now = performance.now();
    if (this.met && !this.lostAt) {
      if (now - (this.pinged ?? 0) > 1000) { this.pinged = now; this.send({ t: 'ping' }); }
      if (now - this.heard > SILENCE) this.lose();
    }
    if (this.lostAt && now - this.lostAt > GIVE_UP) { this.emit('gone'); this.close(); return; }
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

  send(msg) {
    if (this.conn?.open) { try { this.conn.send(msg); return; } catch { /* segue pela retransmissão */ } }
    if (this.linked) this.relay?.send(this.host ? { to: this.guest, msg } : { from: this.key, msg });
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
