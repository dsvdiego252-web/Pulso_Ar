import { DETECTOR } from './config.js';

const SIZE = 320; // entrada do modelo

/** Analisa o quadrado central da câmera. Com zoom, o quadrado encolhe e o alcance aumenta. */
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
          this.boxes = data.boxes; this.at = data.at; this.crop = data.crop;
          this.ms = performance.now() - data.at;
          this.onresult?.();
        }
      };
      this.worker.postMessage({ init: true });
    });
  }

  reset() { this.boxes = []; this.at = -Infinity; this.since = performance.now(); }
  get fresh() { return performance.now() - this.at < DETECTOR.maxAge + this.ms; }

  async feed(video, zoom) {
    if (this.busy || !this.worker || video.readyState < 2 || !video.videoWidth) return;
    this.busy = true;
    const { videoWidth: vw, videoHeight: vh } = video, crop = 1 / zoom, side = Math.min(vw, vh) * crop;
    try {
      const at = performance.now();
      const bitmap = await createImageBitmap(video, (vw - side) / 2, (vh - side) / 2, side, side, { resizeWidth: SIZE, resizeHeight: SIZE });
      this.worker.postMessage({ bitmap, at, crop }, [bitmap]);
    } catch { this.busy = false; }
  }
}
