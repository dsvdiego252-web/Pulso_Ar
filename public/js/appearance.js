// Aparência de uma pessoa: cores da roupa e do cabelo por faixa do corpo. Não usa o rosto nem guarda imagem.
// Sem DOM nem rede: roda no worker e nos testes com Node.
import { LIMB } from './config.js';

// Faixas do corpo, em fração da caixa: [topo, base, meia largura]. O miolo da caixa evita o fundo.
const PARTS = [[.02, .13, .13], [.18, .34, .24], [.34, .5, .24], [.53, .7, .2], [.7, .88, .2]];
const NL = 5, NC = 7, BINS = NL * NC * NC;
export const LENGTH = PARTS.length * BINS;
const PALE = 25; // tira a cor de tons muito escuros, onde ela é só ruído
const SAMPLES = 9; // pontos por lado em cada faixa

/** Posição suave em `n` caixinhas: devolve [índice, peso do próximo]. */
const slot = (v, n) => { const p = Math.min(n - 1.001, Math.max(0, v * (n - 1))), i = p | 0; return [i, p - i]; };

/** Soma uma cor ao histograma, repartida entre as caixinhas vizinhas. */
function tally(sum, r, g, b, l, gain, d) {
  const [li, lf] = slot(Math.sqrt(Math.min(1, l * gain / 255)), NL);
  const [ai, af] = slot(.5 + (r - g) / d * .55, NC), [bi, bf] = slot(.5 + ((r + g) / 2 - b) / d * .55, NC);
  for (let c = 0; c < 8; c++) {
    const weight = (c & 1 ? lf : 1 - lf) * (c & 2 ? af : 1 - af) * (c & 4 ? bf : 1 - bf);
    sum[((li + (c & 1)) * NC + ai + (c >> 1 & 1)) * NC + bi + (c >> 2)] += weight;
  }
}

/**
 * @param rgba, w, h  imagem; box: { x, y, w, h } em pixels
 * @param light       brilho médio da imagem (0 a 255), para comparar claro e escuro sob luzes diferentes
 */
export function describe(rgba, w, h, box, light) {
  const out = new Float32Array(LENGTH), gain = 110 / Math.max(12, light);
  const blur = Math.min(6, Math.max(1, Math.round(box.w / 40))), step = Math.max(1, blur >> 1);
  PARTS.forEach(([top, bottom, half], part) => {
    let total = 0;
    const base = part * BINS, sum = new Float32Array(BINS);
    for (let i = 0; i < SAMPLES; i++) for (let j = 0; j < SAMPLES; j++) {
      const x = Math.round(box.x + box.w * (.5 - half + 2 * half * (j + .5) / SAMPLES)), y = Math.round(box.y + box.h * (top + (bottom - top) * (i + .5) / SAMPLES));
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      // Média da vizinhança: o grão das câmeras simples e do escuro inventa cores em um ponto só.
      let r = 0, g = 0, b = 0, n = 0;
      for (let v = Math.max(0, y - blur); v <= Math.min(h - 1, y + blur); v += step) for (let u = Math.max(0, x - blur); u <= Math.min(w - 1, x + blur); u += step) {
        const k = (v * w + u) * 4; r += rgba[k]; g += rgba[k + 1]; b += rgba[k + 2]; n++;
      }
      r /= n; g /= n; b /= n;
      const l = (r + g + b) / 3;
      tally(sum, r, g, b, l, gain, l + PALE / gain);
      total++;
    }
    if (total > SAMPLES) for (let c = 0; c < BINS; c++) out[base + c] = Math.sqrt(sum[c] / total);
    else out[base] = NaN; // faixa fora da imagem
  });
  return out;
}

const WEIGHT = [.6, 1.2, 1.2, 1, .7];
/** Semelhança de 0 a 1 entre duas aparências, só com as faixas visíveis nas duas. */
export function similarity(a, b) {
  let sum = 0, weight = 0;
  for (let p = 0; p < PARTS.length; p++) {
    const base = p * BINS;
    if (Number.isNaN(a[base]) || Number.isNaN(b[base])) continue;
    let dot = 0;
    for (let c = base; c < base + BINS; c++) dot += a[c] * b[c];
    sum += WEIGHT[p] * dot; weight += WEIGHT[p];
  }
  return weight ? sum / weight : 0;
}

/** Cores da roupa do adversário, de todas as aparências escaneadas, sem importar a altura no corpo. */
export function paletteOf(profile) {
  if (!profile?.length) return null;
  const out = new Float32Array(BINS);
  for (const look of profile) for (let p = 1; p < PARTS.length; p++) {
    if (Number.isNaN(look[p * BINS])) continue;
    for (let c = 0; c < BINS; c++) out[c] = Math.max(out[c], look[p * BINS + c] ** 2);
  }
  return out;
}

/**
 * A mira está sobre uma parte do adversário? Imagem quadrada com a mira no centro e, para cada ponto, a chance de ser
 * cabelo, pele do corpo, rosto ou roupa. A roupa precisa ter as cores dele; pele sozinha não diz de quem é e vale.
 * Sem palette (jogo sem escanear), qualquer pessoa vale.
 */
export function limbAt(image, palette, light, slack) {
  const { sure, skin, clothes, same } = limbLook(image, palette, light, slack);
  if (sure < LIMB.sure) return false;
  if (!palette) return true;
  return clothes < 20 || skin > clothes * 2 ? skin >= 20 : same >= LIMB.same;
}

/** Medidas em volta da mira: certeza de haver gente (0 a 1), pontos de pele e de roupa, e quanto da roupa tem as cores do adversário (0 a 1). */
export function limbLook({ rgba, size, hair, body, face, cloth }, palette, light, slack = LIMB.slack) {
  const mid = size / 2, at = i => hair[i] + body[i] + face[i] + cloth[i];
  let sure = 0;
  for (let v = -slack; v <= slack; v += 4) for (let u = -slack; u <= slack; u += 4) {
    let sum = 0;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) sum += at((mid + v + y) * size + mid + u + x);
    sure = Math.max(sure, sum / 25);
  }
  const sum = new Float32Array(BINS), gain = 110 / Math.max(12, light), reach = Math.round(size * .16);
  let clothes = 0, skin = 0, same = 0;
  for (let y = mid - reach; y <= mid + reach; y += 2) for (let x = mid - reach; x <= mid + reach; x += 2) {
    const i = y * size + x;
    if (cloth[i] > LIMB.sure) { const k = i * 4, r = rgba[k], g = rgba[k + 1], b = rgba[k + 2], l = (r + g + b) / 3; tally(sum, r, g, b, l, gain, l + PALE / gain); clothes++; }
    else if (body[i] + face[i] > LIMB.sure) skin++;
  }
  if (palette && clothes) for (let c = 0; c < BINS; c++) same += sum[c] / clothes * Math.min(1, palette[c] / .08);
  return { sure, skin, clothes, same };
}

/** Aparências em texto, para passar aos celulares do mesmo jogo, e de volta. */
export function pack(looks) {
  let text = '';
  for (const look of looks) for (const v of look) text += String.fromCharCode(Number.isNaN(v) ? 255 : Math.min(254, Math.round(v * 254)));
  return btoa(text);
}
export function unpack(text) {
  let raw;
  try { raw = atob(text); } catch { return null; }
  if (!raw.length || raw.length % LENGTH || raw.length > LENGTH * 40) return null;
  return Array.from({ length: raw.length / LENGTH }, (_, n) => Float32Array.from({ length: LENGTH }, (_, i) => { const v = raw.charCodeAt(n * LENGTH + i); return v === 255 ? NaN : v / 254; }));
}
