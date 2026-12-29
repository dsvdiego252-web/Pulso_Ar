import { store } from './dom.js';

let on = store.get('pulsoSound', 'on') !== 'off', audio, noise, master;

export const soundOn = () => on;
export function toggleSound() { on = !on; store.set('pulsoSound', on ? 'on' : 'off'); unlock(); tone(560, 880, .16); return on; }

/** Precisa ser chamado dentro de um toque para o navegador liberar o som. */
export function unlock() {
  if (!on) return;
  try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume().catch(() => {}); } catch { /* sem áudio */ }
}

/** Tudo passa por um compressor: sons juntos não estouram e os fracos aparecem mais. */
function output() {
  if (!master) {
    master = audio.createDynamicsCompressor(); master.threshold.value = -20; master.ratio.value = 5;
    const g = audio.createGain(); g.gain.value = 1.7;
    master.connect(g).connect(audio.destination);
  }
  return master;
}
function envelope(vol, len) {
  const g = audio.createGain(), t = audio.currentTime;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(.0001, t + len);
  g.connect(output());
  return g;
}

export function tone(from, to, len, vol = .07, type = 'triangle') {
  if (!on || !audio) return;
  const o = audio.createOscillator(), t = audio.currentTime;
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  o.connect(envelope(vol, len));
  o.start(t); o.stop(t + len);
}

function hiss(cutoff, len, vol) {
  if (!on || !audio) return;
  if (!noise) {
    noise = audio.createBuffer(1, audio.sampleRate / 2, audio.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = audio.createBufferSource(), f = audio.createBiquadFilter();
  s.buffer = noise; f.type = 'lowpass'; f.frequency.value = cutoff;
  s.connect(f).connect(envelope(vol, len));
  s.start(); s.stop(audio.currentTime + len);
}

export const sfx = {
  shot(kind) {
    if (kind === 'ion') { tone(1500, 210, .1, .13); }
    else if (kind === 'eclipse') { tone(310, 48, .5, .24); tone(620, 90, .3, .1, 'square'); hiss(1500, .35, .16); }
    else if (kind === 'nova') { tone(900, 30, .7, .24); tone(1800, 240, .4, .1); hiss(3800, .6, .22); }
    else if (kind === 'prism') { tone(1700, 60, .42, .16); hiss(5200, .3, .12); }
    else if (kind === 'vortex') { tone(420, 34, .3, .22); hiss(2400, .28, .22); }
    else { tone(1030, 52, .18, .15); tone(175, 40, .11, .15); }
  },
  empty() { tone(190, 150, .05, .1, 'square'); },
  reload() { tone(240, 480, .1); setTimeout(() => tone(480, 800, .09), 160); },
  /** Impacto no corpo do adversário, com o timbre da arma. */
  hit(kind) {
    tone(1250, 1700, .08, .13);
    if (kind === 'ion') hiss(6500, .08, .12);
    else if (kind === 'vortex') { tone(190, 45, .22, .22); hiss(1300, .25, .18); }
    else if (kind === 'prism') { tone(2600, 3900, .22, .08, 'sine'); hiss(7000, .16, .1); }
    else if (kind === 'eclipse') { tone(80, 260, .3, .24, 'sine'); hiss(900, .35, .16); }
    else if (kind === 'nova') { tone(120, 28, .6, .3); hiss(3000, .5, .22); }
    else tone(300, 90, .1, .16);
  },
  head() { tone(1500, 2500, .16, .15); tone(2100, 2100, .45, .1, 'sine'); setTimeout(() => tone(3150, 3150, .4, .07, 'sine'), 60); },
  rare() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, f * 1.01, .3, .14), i * 110)); },
  heart() { tone(68, 42, .13, .4, 'sine'); setTimeout(() => tone(60, 38, .16, .3, 'sine'), 170); },
  last() { tone(880, 860, .09, .12, 'square'); },
  round(good) { (good ? [523, 659, 784] : [440, 370, 294]).forEach((f, i) => setTimeout(() => tone(f, f, .28, .14), i * 150)); },
  blocked() { tone(700, 420, .22, .1, 'sine'); },
  hurt() { tone(135, 27, .45, .34); tone(70, 38, .35, .5, 'sine'); hiss(700, .25, .2); },
  boom() { tone(154, 27, .32, .24); hiss(1800, .35, .2); },
  tick() { tone(480, 300, .1); },
  go() { tone(550, 980, .23); },
  charge() { tone(320, 720, .35, .1); },
  orb() { tone(720, 73, .48, .18); },
  guard() { tone(410, 1200, .21); },
  scope(up) { tone(up ? 460 : 790, up ? 970 : 410, .1); },
  found() { tone(620, 930, .12); setTimeout(() => tone(930, 1400, .14), 110); },
  pick() { tone(520, 1560, .3, .13); setTimeout(() => tone(1040, 2080, .2, .1), 140); },
  end(good = true) { if (good) tone(320, 950, .6); else tone(500, 110, .8); },
};
