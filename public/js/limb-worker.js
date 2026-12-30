// Parte do corpo à mostra: separa pele, cabelo e roupa do fundo em volta da mira. É pesado, então só roda com o adversário escondido.
import './local-only.js';
import { FilesetResolver, ImageSegmenter } from '../vendor/mediapipe-1.5.0/vision_bundle.js';
import { limbAt } from './appearance.js';

let segmenter, ctx;
function analyse(bitmap, palette, light, slack) {
  const size = 256;
  ctx ??= new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, size, size);
  let found = false;
  segmenter.segment(ctx.canvas, ({ confidenceMasks: m }) => {
    const [, hair, body, face, cloth] = m.map(k => k.getAsFloat32Array());
    found = limbAt({ rgba: ctx.getImageData(0, 0, size, size).data, size, hair, body, face, cloth }, palette, light, slack);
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
  try { hit = analyse(data.bitmap, data.palette, data.light, data.slack); } catch (e) { console.warn('Parte do corpo:', e); }
  data.bitmap.close();
  postMessage({ hit });
};
