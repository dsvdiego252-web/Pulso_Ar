// Detecção de pessoas fora da linha principal, para a tela não engasgar.
import './local-only.js';
import { FilesetResolver, ObjectDetector } from '../vendor/mediapipe-1.5.0/vision_bundle.js';
import { describe } from './appearance.js';
import { bodies, partial } from './aim.js';
import { DETECTOR } from './config.js';

let detector, ctx;
/** Resumo das cores de cada pessoa, tirado da mesma imagem analisada. */
function looks(bitmap, boxes) {
  const size = bitmap.width;
  ctx ??= new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const { data } = ctx.getImageData(0, 0, size, size);
  let light = 0, n = 0;
  for (let i = 0; i < data.length; i += 404) { light += data[i] + data[i + 1] + data[i + 2]; n += 3; }
  for (const b of boxes) b.light = light / n;
  const look = q => describe(data, size, size, { x: q.x * size, y: q.y * size, w: q.w * size, h: q.h * size }, light / n);
  for (const b of boxes) { b.looks = bodies(b).map(look); b.guesses = partial(b).map(look); }
}

onmessage = async ({ data }) => {
  if (data.init) {
    try {
      const files = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe-1.5.0', import.meta.url).href, true);
      detector = await ObjectDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: new URL('../models/efficientdet_lite0.tflite', import.meta.url).href, delegate: 'CPU' },
        runningMode: 'IMAGE', scoreThreshold: DETECTOR.faint, maxResults: 6, categoryAllowlist: ['person'],
      });
      postMessage({ ready: true });
    } catch (e) { postMessage({ error: String(e?.message ?? e) }); }
    return;
  }
  const { bitmap, at, crop } = data;
  let boxes = [];
  try {
    const size = bitmap.width;
    boxes = detector.detect(bitmap).detections.map(({ boundingBox: b, categories }) => ({
      x: b.originX / size, y: b.originY / size, w: b.width / size, h: b.height / size, sure: categories[0].score, // certeza de ser uma pessoa
    }));
    if (boxes.length) looks(bitmap, boxes);
  } catch (e) { postMessage({ warn: String(e?.message ?? e) }); }
  bitmap.close();
  postMessage({ boxes, at, crop });
};
