import { cutBottom, cutTop } from './aim.js';
import { DETECTOR } from './config.js';

const SIZE = 320; // entrada do modelo

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Lado do próximo quadrado a analisar: a pessoa mais central deve aparecer inteira e grande.
 *  shown: zoom da tela. turn: conta as análises sem ninguém, para alternar entre perto e longe. */
export function nextCrop(boxes, crop, shown, turn = 0) {
  const least = 1 / (shown * DETECTOR.boost), most = 1;
  boxes = boxes.filter(b => b.foe || !(b.sure < .3)); // vultos não puxam o zoom
  if (!boxes.length) return clamp([1 / shown, least, 1 / Math.max(1, shown * .5)][turn % 3], least, most);
  const off = b => Math.hypot(b.x + b.w / 2 - .5, b.y + b.h / 2 - .5) - (b.foe ? .3 : 0);
  const b = boxes.reduce((a, c) => off(c) < off(a) ? c : a);
  if (crop < 1 && (cutTop(b) || cutBottom(b))) return clamp(crop * 1.5, least, most);
  // Metade do quadrado precisa conter a ponta mais distante da pessoa, com folga para o movimento.
  const reach = 2 * Math.max(Math.abs(b.x - .5), Math.abs(b.x + b.w - .5), Math.abs(b.y - .5), Math.abs(b.y + b.h - .5));
  return clamp(Math.max(b.h / .75, reach * 1.2) * crop, least, most);
}

/** Analisa um quadrado no centro da câmera, ampliando sozinho quem está longe. */
export class Detector {
  constructor() {
    this.boxes = [];
    this.at = -Infinity;   // quando a última imagem analisada foi capturada
    this.crop = 1;
    this.busy = false;
    this.ms = 0;
    this.onresult = null;
  }

  load() {
    return this.loading ??= new Promise((resolve, reject) => {
      const fail = message => { this.loading = null; this.worker?.terminate(); this.worker = null; reject(new Error(message)); };
      this.worker = new Worker(new URL('./detector-worker.js', import.meta.url), { type: 'module' });
      this.worker.onerror = e => fail(e.message || 'worker');
      this.worker.onmessage = ({ data }) => {
        if (data.ready) resolve();
        else if (data.error) fail(data.error);
        else if (data.warn) console.warn('Detecção:', data.warn);
        else {
          this.busy = false;
          if (data.at < this.since) return; // imagem de antes do reset
          this.boxes = data.boxes; this.at = data.at; this.crop = data.crop; this.cam = this.sent; // direção da câmera quando a imagem foi tirada
          this.empty = data.boxes.length ? 0 : (this.empty ?? 0) + 1;
          this.ms = performance.now() - data.at;
          this.onresult?.();
        }
      };
      this.worker.postMessage({ init: true });
    });
  }

  reset() { this.boxes = []; this.at = -Infinity; this.crop = 1; this.cam = null; this.empty = 0; this.since = performance.now(); }
  get fresh() { return performance.now() - this.at < DETECTOR.maxAge + this.ms; }

  /** auto: ajusta a área analisada; sem ele vale exatamente o zoom pedido. */
  async feed(video, zoom, auto = false, cam = null) {
    if (this.busy || !this.worker || video.readyState < 2 || !video.videoWidth) return;
    this.busy = true;
    const { videoWidth: vw, videoHeight: vh } = video, crop = auto ? nextCrop(this.boxes, this.crop, zoom, this.empty) : 1 / zoom, side = Math.min(vw, vh) * crop;
    try {
      const at = performance.now();
      const bitmap = await createImageBitmap(video, (vw - side) / 2, (vh - side) / 2, side, side, { resizeWidth: SIZE, resizeHeight: SIZE });
      this.sent = cam;
      this.worker.postMessage({ bitmap, at, crop }, [bitmap]);
    } catch { this.busy = false; }
  }
}
