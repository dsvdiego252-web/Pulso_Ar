// Locutor: usa a voz em português do próprio aparelho, sem baixar nada nem mandar texto para fora.
import { soundOn } from './audio.js';

const synth = window.speechSynthesis;
let voice, rank = 0, until = 0, primed = false;

function choose() {
  const all = synth?.getVoices() ?? [], pt = all.filter(v => /^pt/i.test(v.lang) && v.localService !== false);
  voice = pt.find(v => /br/i.test(v.lang)) ?? pt[0] ?? (all.length ? null : undefined); // null: aparelho sem voz em português
}
choose();
synth?.addEventListener?.('voiceschanged', choose);

/** O iPhone só libera a voz se a primeira fala vier de um toque. */
export function primeVoice() {
  if (primed || !synth || !soundOn()) return;
  primed = true;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0; synth.speak(u);
}

/** priority: uma fala só interrompe outra de importância igual ou menor. */
export function say(text, priority = 1) {
  if (!synth || !soundOn() || voice === null) return;
  const now = performance.now();
  if (now < until && priority < rank) return;
  if (now < until) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.lang = 'pt-BR'; u.rate = 1.15; u.pitch = .9;
  rank = priority; until = now + 500 + text.length * 65;
  synth.speak(u);
}
export function hush() { synth?.cancel(); until = 0; }
