// Pergunta ao worker se a mira está sobre um braço, uma perna ou outra parte do adversário escondido.
import { LIMB } from './config.js';

const SIZE = 256;

export class Limbs {
  /** onchange: avisa quando terminou de carregar ou desistiu. */
  constructor(onchange = () => {}) { this.onchange = onchange; this.busy = this.ready = false; this.slow = 0; }

  /** Carrega em segundo plano. Se falhar, o jogo segue só com a detecção de corpo. */
  load() {
    if (this.worker || this.slow > 2) return;
    this.worker = new Worker(new URL('./limb-worker.js', import.meta.url), { type: 'module' });
    const drop = message => { console.warn('Parte do corpo indisponível:', message); this.worker?.terminate(); this.worker = null; this.ready = false; this.answer?.(false); this.onchange(); };
    this.worker.onerror = e => drop(e.message);
    this.worker.onmessage = ({ data }) => { if (data.ready) { this.ready = true; this.onchange(); } else if (data.error) drop(data.error); else this.answer?.(data.hit); };
    this.worker.postMessage({ init: true });
    this.onchange();
  }

  get loading() { return !!this.worker && !this.ready; }

  /** sides: lados dos quadrados, em relação ao menor lado da câmera. Devolve se acertou, ou null se não deu para olhar. */
  async check(video, sides, palette, light) {
    if (!this.ready || this.busy || !video.videoWidth) return null;
    this.busy = true;
    const { videoWidth: vw, videoHeight: vh } = video, start = performance.now();
    try {
      const bitmaps = await Promise.all(sides.map(s => {
        const side = Math.min(vw, vh) * s;
        return createImageBitmap(video, (vw - side) / 2, (vh - side) / 2, side, side, { resizeWidth: SIZE, resizeHeight: SIZE });
      }));
      const hit = await new Promise(done => { this.answer = done; this.worker.postMessage({ bitmaps, palette, light }, bitmaps); });
      const late = performance.now() - start > LIMB.late;
      // Aparelho lento demais: o acerto chegaria fora de hora e só atrapalharia o resto.
      this.slow = late ? this.slow + 1 : 0;
      if (this.slow > 2) { this.worker?.terminate(); this.worker = null; this.ready = false; }
      return hit && !late;
    } catch { return null; } finally { this.busy = false; this.answer = null; }
  }
}
