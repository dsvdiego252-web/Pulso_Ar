// Parte do corpo à mostra: separa pele, cabelo e roupa do fundo em volta da mira. É pesado, então só roda quando há um tiro sem alvo.
import './local-only.js';
import { FilesetResolver, ImageSegmenter } from '../vendor/mediapipe-1.5.0/vision_bundle.js';
import { limbAt } from './appearance.js';

let segmenter, ctx;
function analyse(bitmap, palette, light) {
  const size = 256;
  ctx ??= new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, size, size);
  let found = null;
  segmenter.segment(ctx.canvas, ({ confidenceMasks: m }) => {
    const [, hair, body, face, cloth] = m.map(k => k.getAsFloat32Array());
    found = limbAt({ rgba: ctx.getImageData(0, 0, size, size).data, size, hair, body, face, cloth }, palette, light);
  });
  return found;
}

onmessage = async ({ data }) => {
  if (data.init) {
    try {
      const files = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe-1.5.0', import.meta.url).href, true);
      segmenter = await ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: new URL('../models/selfie_multiclass_256.tflite', import.meta.url).href, delegate: 'CPU' },
        runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
      });
      segmenter.segment(new OffscreenCanvas(256, 256).getContext('2d').canvas, () => {}); // a primeira análise é a mais lenta
      postMessage({ ready: true });
    } catch (e) { postMessage({ error: String(e?.message ?? e) }); }
    return;
  }
  let hit = false;
  // Primeiro bem de perto; se não achar, abre um pouco mais.
  try { for (const b of data.bitmaps) hit ||= analyse(b, data.palette, data.light); } catch (e) { console.warn('Parte do corpo:', e); }
  for (const b of data.bitmaps) b.close();
  postMessage({ hit });
};
