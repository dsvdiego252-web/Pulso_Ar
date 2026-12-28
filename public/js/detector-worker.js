// Detecção de pessoas fora da linha principal, para a tela não engasgar.
import './local-only.js';
import { FilesetResolver, ObjectDetector } from '../vendor/mediapipe-1.5.0/vision_bundle.js';
import { DETECTOR } from './config.js';

let detector;
onmessage = async ({ data }) => {
  if (data.init) {
    try {
      const files = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe-1.5.0', import.meta.url).href, true);
      detector = await ObjectDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: new URL('../models/efficientdet_lite0.tflite', import.meta.url).href, delegate: 'CPU' },
        runningMode: 'IMAGE', scoreThreshold: DETECTOR.minScore, maxResults: 4, categoryAllowlist: ['person'],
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
      x: b.originX / size, y: b.originY / size, w: b.width / size, h: b.height / size, score: categories[0].score,
    }));
  } catch (e) { postMessage({ warn: String(e?.message ?? e) }); }
  bitmap.close();
  postMessage({ boxes, at, crop });
};
