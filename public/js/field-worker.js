import { extract, grayscale, learn, Loose, pack, recognize, SIDE, Survey, unpack } from './places.js';

let canvas, ctx, survey = null, places = [], loose = new Loose();
function read(bitmap) {
  const k = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height)), w = Math.round(bitmap.width * k), h = Math.round(bitmap.height * k);
  canvas ??= new OffscreenCanvas(w, h);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx ??= canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return extract(grayscale(ctx.getImageData(0, 0, w, h).data), w, h, 220);
}

const jobs = {
  survey: ({ limit }) => { survey = new Survey(limit); places = survey.places; return {}; },
  scan: ({ bitmap }) => ({ ...survey.add(read(bitmap)), count: places.length }),
  // want: lugares com item; near e close: distância aceita; drop: pode soltar um item na cena; views: ângulos por lugar.
  look: ({ bitmap, want, near = 0, close = 99, drop = false, views = 5 }) => {
    const frame = read(bitmap), hit = recognize(places, frame, want ? (i, z) => want.includes(i) && z >= near && z <= close : undefined);
    if (hit) learn(places, hit, frame, views);
    const useful = hit && (!want || want.includes(hit.index) && hit.scale >= near && hit.scale <= close);
    const free = want && !useful ? loose.see(frame, drop) : null;
    if (!hit) return { index: -1, loose: free, detail: frame.n };
    const [x, y] = hit.map(hit.view.w / 2, hit.view.h / 2);
    return { index: hit.index, strength: hit.inliers, x: x / frame.w, y: y / frame.h, scale: hit.scale, useful: !!useful, loose: free };
  },
  release: ({ all }) => { if (all) loose = new Loose(); else loose.release(); return {}; },
  keep: ({ only }) => { places = places.filter((_, i) => only.includes(i)); return { count: places.length }; },
  pack: () => ({ bytes: pack(places) }),
  load: ({ bytes }) => { places = unpack(bytes); return { count: places.length }; },
};
onmessage = ({ data }) => {
  let answer;
  try { answer = jobs[data.job](data); } catch (e) { answer = { error: String(e?.message ?? e) }; }
  postMessage({ id: data.id, ...answer });
};
