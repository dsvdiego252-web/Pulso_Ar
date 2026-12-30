// Pergunta ao worker se a mira está sobre um braço, uma perna ou outra parte do adversário escondido.

const SIZE = 256;

export class Limbs {
  /** onchange: avisa quando terminou de carregar ou desistiu. */
  constructor(onchange = () => {}) { this.onchange = onchange; this.busy = this.ready = this.failed = false; this.ms = 0; }

  /** Carrega em segundo plano. Se falhar, o jogo segue só com a detecção de corpo. */
  load() {
    if (this.worker || this.failed) return;
    this.worker = new Worker(new URL('./limb-worker.js', import.meta.url), { type: 'module' });
    const drop = message => { console.warn('Parte do corpo indisponível:', message); this.worker?.terminate(); this.worker = null; this.ready = false; this.failed = true; this.answer?.(false); this.onchange(); };
    this.worker.onerror = e => drop(e.message);
    this.worker.onmessage = ({ data }) => { if (data.ready) { this.ready = true; this.onchange(); } else if (data.error) drop(data.error); else this.answer?.(data.hit); };
    this.worker.postMessage({ init: true });
    this.onchange();
  }

  /** Situação em palavras, para a janela de pausa. */
  get status() { return this.failed ? 'não funciona neste aparelho' : !this.ready ? 'carregando' : this.ms ? `ligado, ${(this.ms / 1000).toFixed(1).replace('.', ',')} s por olhada` : 'ligado'; }
  get loading() { return !!this.worker && !this.ready; }

  /**
   * side: lado do quadrado analisado, em relação ao menor lado da câmera.
   * @returns { hit, ms }, ou null se não deu para olhar. Celular lento só demora mais: nunca desliga.
   */
  async check(video, side, palette, light, slack) {
    if (!this.ready || this.busy || !video.videoWidth) return null;
    this.busy = true;
    const { videoWidth: vw, videoHeight: vh } = video, start = performance.now(), px = Math.min(vw, vh) * side;
    try {
      const bitmap = await createImageBitmap(video, (vw - px) / 2, (vh - px) / 2, px, px, { resizeWidth: SIZE, resizeHeight: SIZE });
      const hit = await new Promise(done => { this.answer = done; this.worker.postMessage({ bitmap, palette, light, slack }, [bitmap]); });
      return { hit, ms: this.ms = performance.now() - start };
    } catch { return null; } finally { this.busy = false; this.answer = null; }
  }
}
