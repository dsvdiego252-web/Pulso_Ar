// Aparência de uma pessoa: cores da roupa e do cabelo por faixa do corpo. Não usa o rosto nem guarda imagem.
// Sem DOM nem rede: roda no worker e nos testes com Node.

// Faixas do corpo, em fração da caixa: [topo, base, meia largura]. O miolo da caixa evita o fundo.
const PARTS = [[.02, .13, .13], [.18, .34, .24], [.34, .5, .24], [.53, .7, .2], [.7, .88, .2]];
const NL = 5, NC = 7, BINS = NL * NC * NC;
export const LENGTH = PARTS.length * BINS;
const SAMPLES = 9; // pontos por lado em cada faixa

/** Posição suave em `n` caixinhas: devolve [índice, peso do próximo]. */
const slot = (v, n) => { const p = Math.min(n - 1.001, Math.max(0, v * (n - 1))), i = p | 0; return [i, p - i]; };

/**
 * @param rgba, w, h  imagem; box: { x, y, w, h } em pixels
 * @param light       brilho médio da imagem (0 a 255), para comparar claro e escuro sob luzes diferentes
 */
export function describe(rgba, w, h, box, light) {
  const out = new Float32Array(LENGTH), gain = 110 / Math.max(40, light);
  PARTS.forEach(([top, bottom, half], part) => {
    let total = 0;
    const base = part * BINS, sum = new Float32Array(BINS);
    for (let i = 0; i < SAMPLES; i++) for (let j = 0; j < SAMPLES; j++) {
      const x = Math.round(box.x + box.w * (.5 - half + 2 * half * (j + .5) / SAMPLES)), y = Math.round(box.y + box.h * (top + (bottom - top) * (i + .5) / SAMPLES));
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const k = (y * w + x) * 4, r = rgba[k], g = rgba[k + 1], b = rgba[k + 2], l = (r + g + b) / 3, d = l + 25;
      const [li, lf] = slot(Math.sqrt(Math.min(1, l * gain / 255)), NL);
      const [ai, af] = slot(.5 + (r - g) / d * .55, NC), [bi, bf] = slot(.5 + ((r + g) / 2 - b) / d * .55, NC);
      for (let c = 0; c < 8; c++) {
        const weight = (c & 1 ? lf : 1 - lf) * (c & 2 ? af : 1 - af) * (c & 4 ? bf : 1 - bf);
        sum[((li + (c & 1)) * NC + ai + (c >> 1 & 1)) * NC + bi + (c >> 2)] += weight;
      }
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
