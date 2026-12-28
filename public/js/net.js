// Sala de duas pessoas sobre WebRTC. O PeerJS só apresenta os aparelhos; a partida vai direto entre eles.
import { ROOM, VERSION } from './config.js';

const LIB = '../vendor/peerjs-1.5.5.js';
const RETRY = 2000, GIVE_UP = 20000, SILENCE = 6000;

export function cleanCode(text) {
  const code = String(text ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  return code.length === ROOM.length && [...code].every(c => ROOM.alphabet.includes(c)) ? code : null;
}

export function newCode() {
  const n = crypto.getRandomValues(new Uint32Array(ROOM.length));
  return [...n].map(v => ROOM.alphabet[v % ROOM.alphabet.length]).join('');
}

function peerOptions() {
  // Testes locais: ?sinal=localhost:9000 usa um servidor PeerJS próprio.
  const custom = new URLSearchParams(location.search).get('sinal');
  if (custom && ['localhost', '127.0.0.1'].includes(location.hostname)) {
    const [host, port] = custom.split(':');
    return { host, port: Number(port), path: '/', secure: false, config: { iceServers: [] } };
  }
  return {};
}

/** Eventos: 'open' (sala criada), 'join', 'message', 'lost' (caiu, tentando voltar), 'back', 'gone', 'fail'. */
export class Room extends EventTarget {
  constructor(code) {
    super();
    this.host = !code;
    this.code = code ?? newCode();
    this.key = newCode() + newCode(); // identifica o mesmo convidado quando ele reconecta
    this.conn = null;
    this.closed = false;
    this.met = false;
    this.lostAt = 0;
    this.tries = 0;
  }

  emit(type, detail) { if (!this.closed) this.dispatchEvent(new CustomEvent(type, { detail })); }

  async start() {
    try {
      this.lib ??= (await import(LIB)).Peer;
      if (this.closed) return;
      this.makePeer();
    } catch { this.fail('network'); return; }
    this.timer ??= setInterval(() => this.watch(), 1000);
    this.deadline = performance.now() + GIVE_UP;
  }

  makePeer() {
    const Peer = this.lib;
    this.peer?.destroy();
    const peer = this.peer = this.host ? new Peer(ROOM.prefix + this.code, peerOptions()) : new Peer(peerOptions());
    peer.on('open', () => {
      if (peer !== this.peer) return;
      this.ready = true;
      if (this.host) this.emit('open'); else this.dial();
    });
    peer.on('connection', conn => this.receive(conn));
    peer.on('disconnected', () => {
      // Perdeu só o servidor de apresentação. A partida em andamento não depende dele.
      if (!this.closed && peer === this.peer) setTimeout(() => { if (!this.closed && peer === this.peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, RETRY);
    });
    peer.on('error', e => {
      if (this.closed || peer !== this.peer) return;
      if (e.type === 'unavailable-id' && !this.met && this.tries++ < 5) { this.code = newCode(); this.makePeer(); return; }
      if (e.type === 'peer-unavailable') {
        // O anfitrião pode ter saído do navegador para mandar o convite: insiste até o prazo.
        this.missing = true;
        return;
      }
      if (e.type === 'browser-incompatible') this.fail('browser');
      // Demais erros: watch() tenta de novo e desiste no prazo.
    });
  }

  dial() {
    if (this.closed || this.host || !this.peer || this.peer.destroyed) return;
    this.lastDial = performance.now();
    const conn = this.peer.connect(ROOM.prefix + this.code, { reliable: true, metadata: { key: this.key, v: VERSION } });
    if (conn) this.adopt(conn);
  }

  receive(conn) {
    if (!this.host) { conn.close(); return; }
    const { key, v } = conn.metadata ?? {};
    const reason = v !== VERSION ? 'version' : this.guest && this.guest !== key ? 'full' : null;
    if (reason) {
      conn.on('open', () => { conn.send({ t: 'refuse', reason }); setTimeout(() => conn.close(), 800); });
      return;
    }
    this.guest = key;
    this.adopt(conn);
  }

  adopt(conn) {
    const old = this.conn;
    this.conn = conn;
    if (old && old !== conn) old.close();
    conn.on('open', () => {
      if (conn !== this.conn) return;
      this.heard = performance.now();
      if (!this.met) { this.met = true; this.emit('join'); } else if (this.lostAt) this.emit('back');
      this.lostAt = 0;
    });
    conn.on('data', msg => {
      if (conn !== this.conn || !msg || typeof msg !== 'object') return;
      this.heard = performance.now();
      if (msg.t === 'refuse') { this.fail(msg.reason === 'full' ? 'full' : 'version'); return; }
      if (msg.t === 'bye') { this.emit('gone'); this.close(); return; }
      if (msg.t !== 'ping') this.emit('message', msg);
    });
    conn.on('close', () => { if (conn === this.conn) this.lose(); });
    conn.on('error', () => { if (conn === this.conn) this.lose(); });
  }

  lose() {
    if (this.closed || !this.met || this.lostAt) return;
    this.lostAt = performance.now();
    this.emit('lost');
  }

  watch() {
    const now = performance.now();
    if (this.met && !this.lostAt) {
      this.send({ t: 'ping' });
      if (now - this.heard > SILENCE) this.lose();
    }
    if (this.lostAt) {
      if (now - this.lostAt > GIVE_UP) { this.emit('gone'); this.close(); return; }
      if (!this.host && now - this.lastDial > RETRY * 2) { if (this.peer.destroyed) this.makePeer(); else this.dial(); }
    } else if (!this.met && now > this.deadline && (!this.host || !this.ready)) this.fail(this.missing ? 'room' : 'network');
    else if (!this.met && this.missing && now - this.lastDial > RETRY) this.dial();
  }

  send(msg) { if (this.conn?.open) try { this.conn.send(msg); } catch { /* watch() percebe a queda */ } }

  fail(reason) { this.emit('fail', reason); this.close(); }

  close(goodbye = false) {
    if (this.closed) return;
    if (goodbye) this.send({ t: 'bye' });
    this.closed = true;
    clearInterval(this.timer);
    const peer = this.peer;
    setTimeout(() => peer?.destroy(), goodbye ? 400 : 0);
  }
}
