// Segunda via da sala: retransmissão por servidores MQTT públicos, sobre WebSocket.
// Atende redes que impedem a ligação direta (roteador que isola os aparelhos, 4G/5G).
// O conteúdo vai cifrado com uma chave derivada do código da sala.

const enc = new TextEncoder(), dec = new TextDecoder();
const RETRY = 2500, PING = 25000;

// ---------- MQTT 3.1.1, só o necessário (QoS 0) ----------
const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(type, body) {
  const head = [type];
  let n = body.length;
  do { head.push(n % 128 | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n);
  const out = new Uint8Array(head.length + body.length);
  out.set(head); out.set(body, head.length);
  return out;
}

class Broker {
  constructor(url, topic, onup, ondata) { Object.assign(this, { url, topic, onup, ondata, up: false, closed: false }); this.open(); }

  open() {
    if (this.closed) return;
    let ws;
    try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch { return; }
    ws.binaryType = 'arraybuffer';
    let buffer = new Uint8Array(0);
    const id = 'par' + [...crypto.getRandomValues(new Uint8Array(9))].map(b => b.toString(36)).join('').slice(0, 18);
    ws.onopen = () => ws.send(packet(0x10, [...str('MQTT'), 4, 2, 0, 60, ...str(id)]));
    ws.onmessage = ({ data }) => {
      const more = new Uint8Array(data), all = new Uint8Array(buffer.length + more.length);
      all.set(buffer); all.set(more, buffer.length);
      buffer = all;
      for (;;) {
        let size = 0, at = 1, shift = 0, byte;
        do { if (at >= buffer.length) return; byte = buffer[at++]; size += (byte & 127) << shift; shift += 7; } while (byte & 128);
        if (buffer.length < at + size) return;
        const type = buffer[0], body = buffer.slice(at, at + size);
        buffer = buffer.slice(at + size);
        if (type === 0x20) { if (body[1] === 0) ws.send(packet(0x82, [0, 1, ...str(this.topic), 0])); else ws.close(); }
        else if (type === 0x90) {
          if (body[2] === 0x80) { ws.close(); return; }
          this.up = true;
          this.ping = setInterval(() => ws.readyState === 1 && ws.send(packet(0xc0, [])), PING);
          this.onup();
        } else if (type >> 4 === 3) this.ondata(body.slice(2 + (body[0] << 8 | body[1])));
      }
    };
    ws.onclose = () => { this.up = false; clearInterval(this.ping); if (!this.closed) setTimeout(() => this.open(), RETRY); };
  }
  publish(topic, payload) { if (this.up && this.ws.readyState === 1) this.ws.send(packet(0x30, [...str(topic), ...payload])); }
  close() { this.closed = true; this.ws?.close(); }
}

/** Canal cifrado entre os dois lados. Usa todos os servidores ao mesmo tempo e descarta repetidas. */
export class Relay {
  constructor({ urls, code, host, onup, onmessage }) {
    Object.assign(this, { urls, host, onup, onmessage });
    this.brokers = []; this.seen = new Set(); this.sent = 0;
    this.id = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
    this.out = this.in = Promise.resolve(); // mantém a ordem apesar da cifra assíncrona
    this.start(code).catch(() => {});
  }

  get up() { return this.brokers.some(b => b.up); }

  async start(code) {
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('pulso-ar-v3'), iterations: 150000 }, base, 384));
    this.key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const room = 'pulso-ar/' + [...bits.slice(32)].map(b => b.toString(16).padStart(2, '0')).join('');
    this.target = room + (this.host ? '/g' : '/h');
    if (this.closed) return;
    this.brokers = this.urls.map(url => new Broker(url, room + (this.host ? '/h' : '/g'), () => this.onup(), data => this.read(data)));
  }

  send(msg) {
    this.out = this.out.then(async () => {
      if (!this.key || !this.up) return;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = enc.encode(JSON.stringify({ i: this.id, n: this.sent++, m: msg }));
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, data));
      const payload = new Uint8Array(12 + sealed.length);
      payload.set(iv); payload.set(sealed, 12);
      for (const b of this.brokers) b.publish(this.target, payload);
    }).catch(() => {});
  }

  read(payload) {
    this.in = this.in.then(async () => {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: payload.slice(0, 12) }, this.key, payload.slice(12));
      const { i, n, m } = JSON.parse(dec.decode(plain)), tag = i + n;
      if (this.closed || this.seen.has(tag)) return;
      this.seen.add(tag);
      if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value);
      this.onmessage(m);
    }).catch(() => { /* mensagem de terceiros ou corrompida */ });
  }

  /** Espera o que já foi pedido para enviar antes de desligar. */
  close() { this.out.then(() => { this.closed = true; this.brokers.forEach(b => b.close()); }); }
}
