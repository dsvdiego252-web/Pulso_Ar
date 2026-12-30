// Campo de batalha: conversa com o worker que grava e reconhece os lugares.
import { FIELD } from './config.js';
import { SIDE } from './places.js';

export class Field {
  constructor() { this.count = 0; this.stamp = null; this.busy = false; this.calls = new Map(); this.next = 0; }

  get ready() { return this.count >= FIELD.min; }

  ask(job, data = {}, transfer = []) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./field-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data: d }) => {
        const call = this.calls.get(d.id);
        this.calls.delete(d.id);
        if (d.error) call?.reject(new Error(d.error)); else call?.resolve(d);
      };
      this.worker.onerror = e => { for (const c of this.calls.values()) c.reject(new Error(e.message || 'worker')); this.calls.clear(); };
    }
    return new Promise((resolve, reject) => {
      const id = this.next++;
      this.calls.set(id, { resolve, reject });
      this.worker.postMessage({ id, job, ...data }, transfer);
    });
  }

  /** Manda a imagem atual para 'scan' ou 'look'. Devolve null se ainda está ocupado com a anterior. */
  async see(job, video, options = {}) {
    if (this.busy || video.readyState < 2 || !video.videoWidth) return null;
    this.busy = true;
    const started = performance.now();
    try {
      const k = Math.min(1, SIDE / Math.max(video.videoWidth, video.videoHeight));
      const bitmap = await createImageBitmap(video, { resizeWidth: Math.round(video.videoWidth * k), resizeHeight: Math.round(video.videoHeight * k), resizeQuality: 'medium' });
      const answer = await this.ask(job, { ...options, bitmap }, [bitmap]);
      return { ...answer, ms: performance.now() - started };
    } catch (e) { console.warn('Campo:', e.message); return null; }
    finally { this.busy = false; }
  }

  async begin() { this.count = 0; this.stamp = null; await this.ask('survey', { limit: FIELD.max }); }
  async finish(only) {
    if (only) await this.ask('keep', { only });
    const { bytes } = await this.ask('pack');
    // Recarrega da própria versão compactada: os dois aparelhos ficam com dados idênticos.
    this.count = (await this.ask('load', { bytes })).count;
    this.stamp = crypto.getRandomValues(new Uint32Array(1))[0];
    this.text = encode(bytes);
  }
  async load(text, stamp) {
    this.count = (await this.ask('load', { bytes: decode(text) })).count;
    this.stamp = stamp; this.text = text;
  }
  clear() { this.count = 0; this.stamp = this.text = null; }
}

function encode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

// ---------- Envio ao adversário, em partes pedidas por quem recebe ----------
const PART = 9000, WINDOW = 4, MAX_PARTS = 120;

export class FieldShare {
  /** send(msg, para quem); peers(): números dos convidados na sala. */
  constructor(field, send, onchange, peers) { Object.assign(this, { field, send, onchange, peers }); this.reset(); }
  reset() { clearInterval(this.timer); clearInterval(this.insist); this.incoming = null; this.synced = new Map(); }
  /** O anfitrião só começa quando todos os aparelhos têm o mesmo campo (ou nenhum). */
  get settled() { return !this.field.ready || this.peers().every(id => this.synced.get(id) === this.field.stamp); }

  /** Quem tem o campo avisa. Sem campo, avisa também, para o outro lado não usar um antigo. */
  offer() {
    const { field } = this;
    clearInterval(this.insist);
    if (!this.settled) this.insist = setInterval(() => { if (this.settled) clearInterval(this.insist); else this.announce(); }, 4000);
    this.announce();
  }
  announce() {
    const { field } = this;
    this.send({ t: 'field', stamp: field.ready ? field.stamp : 0, parts: field.ready ? Math.ceil(field.text.length / PART) : 0, places: field.count });
  }

  receive(msg) {
    const { field } = this;
    if (msg.t === 'field') {
      if (msg.stamp && msg.stamp === this.incoming?.stamp) return; // aviso repetido
      clearInterval(this.timer); this.incoming = null;
      if (!msg.stamp) { field.clear(); this.onchange(); return; }
      if (msg.stamp === field.stamp) { this.send({ t: 'fieldok', stamp: msg.stamp }, 0); this.onchange(); return; }
      if (!Number.isInteger(msg.parts) || msg.parts < 1 || msg.parts > MAX_PARTS) return;
      field.clear();
      this.incoming = { stamp: msg.stamp, parts: Array(msg.parts).fill(null), asked: new Map() };
      this.timer = setInterval(() => this.request(), 500);
      this.request(); this.onchange();
    } else if (msg.t === 'fieldget') {
      if (msg.stamp !== field.stamp || !field.text) return;
      for (const i of (Array.isArray(msg.parts) ? msg.parts : []).slice(0, WINDOW)) if (Number.isInteger(i) && i >= 0) this.send({ t: 'fieldpart', stamp: field.stamp, i, data: field.text.slice(i * PART, (i + 1) * PART) }, msg._from);
    } else if (msg.t === 'fieldpart') {
      const inc = this.incoming;
      if (!inc || msg.stamp !== inc.stamp || !(msg.i in inc.parts) || typeof msg.data !== 'string' || msg.data.length > PART) return;
      inc.parts[msg.i] = msg.data; inc.asked.delete(msg.i);
      if (inc.parts.every(p => p !== null)) this.complete(inc); else { this.request(); this.onchange(); }
    } else if (msg.t === 'fieldok') { this.synced.set(msg._from, msg.stamp); this.onchange(); }
  }

  request() {
    const inc = this.incoming, now = performance.now(), want = [];
    if (!inc) return;
    for (const [i, at] of inc.asked) if (now - at > 3000) inc.asked.delete(i); // perdida: pede de novo
    for (let i = 0; i < inc.parts.length && inc.asked.size < WINDOW; i++) if (inc.parts[i] === null && !inc.asked.has(i)) { inc.asked.set(i, now); want.push(i); }
    if (want.length) this.send({ t: 'fieldget', stamp: inc.stamp, parts: want }, 0);
  }

  async complete(inc) {
    clearInterval(this.timer);
    try { await this.field.load(inc.parts.join(''), inc.stamp); } catch (e) { console.warn('Campo recebido inválido:', e.message); return; }
    if (this.incoming !== inc) return;
    this.incoming = null;
    this.send({ t: 'fieldok', stamp: inc.stamp }, 0);
    this.onchange();
  }

  get progress() { const p = this.incoming?.parts; return p ? p.filter(x => x !== null).length / p.length : null; }
}
