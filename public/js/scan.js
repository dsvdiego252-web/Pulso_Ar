// Tela de escaneamento: primeiro grava os lugares, depois confere quais o jogo reconhece de novo.
import { FIELD } from './config.js';
import { $, vibrate } from './dom.js';
import { sfx } from './audio.js';
import { camera } from './camera.js';

const TIPS = {
  look: 'Segure firme um instante…', moving: 'Devagar: pare um instante em cada lugar.',
  plain: 'Aqui há pouco detalhe. Procure portas, árvores, objetos, cantos.',
  known: 'Este lugar já está gravado. Siga para outro.', view: 'Mais um ângulo gravado!', full: 'Limite de lugares atingido. Toque em Conferir.',
};

export class Scan {
  constructor(field, onfinish) { this.field = field; this.onfinish = onfinish; this.seen = new Set(); this.phase = 'record'; }

  async start() {
    await this.field.begin();
    this.count = 0;
    this.show();
    this.tip('Ande pelo local filmando. Pare um instante em cada lugar marcante.');
    this.timer = setInterval(() => this.step(), 250);
  }
  tip(text, good = false) { $('scanTip').textContent = text; $('scanTip').classList.toggle('good', good); }

  show() {
    const checking = this.phase === 'check';
    $('scanCount').textContent = checking ? `${this.seen.size}/${this.count}` : this.count;
    $('scanLabel').textContent = checking ? 'lugares reconhecidos' : 'lugares gravados';
    $('scanNext').textContent = checking ? 'Usar este campo' : 'Conferir';
    $('scanNext').disabled = (checking ? this.seen.size : this.count) < FIELD.min;
    $('scanHelp').textContent = (checking ? this.seen.size : this.count) < FIELD.min ? `Mínimo: ${FIELD.min}` : checking ? 'Só os reconhecidos escondem itens' : `Ideal: 8 ou mais`;
  }

  async step() {
    const phase = this.phase, r = await this.field.see(phase === 'check' ? 'look' : 'scan', camera.video);
    if (!r || this.over || phase !== this.phase) return;
    if (phase === 'record') {
      this.count = r.count;
      if (r.event === 'new') { this.tip(`Lugar ${r.index + 1} gravado!`, true); sfx.found(); vibrate(40); this.quiet = performance.now() + 1200; }
      else if (r.event === 'view') { this.tip(TIPS.view, true); this.quiet = performance.now() + 700; }
      else if (performance.now() > (this.quiet ?? 0)) this.tip(TIPS[r.event]);
    } else if (r.index >= 0) {
      if (!this.seen.has(r.index)) { this.seen.add(r.index); sfx.pick(); vibrate(40); }
      this.tip(`Lugar ${r.index + 1} reconhecido (força ${r.strength})`, true);
      this.quiet = performance.now() + 900;
    } else if (performance.now() > (this.quiet ?? 0)) this.tip('Aponte para os lugares que você gravou, também de outros ângulos e distâncias.');
    this.show();
  }

  async next() {
    if (this.phase === 'record') { this.phase = 'check'; this.quiet = 0; this.tip('Agora volte aos lugares, com o celular do jeito que vai jogar: em pé ou deitado.'); this.show(); return; }
    this.stop();
    await this.field.finish([...this.seen]);
    this.onfinish();
  }
  stop() { this.over = true; clearInterval(this.timer); }
}
