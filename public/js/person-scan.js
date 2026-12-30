// Escaneia um jogador por quatro lados. Guarda só o resumo das cores, até a sala fechar.
import { $, vibrate } from './dom.js';
import { sfx } from './audio.js';
import { camera } from './camera.js';
import { DETECTOR } from './config.js';
import { cutBottom, cutTop } from './aim.js';

const SIDES = ['de frente', 'de lado', 'de costas', 'do outro lado'], SHOTS = 5, TURN = 2600, GAP = 160;

export class PersonScan {
  /** name: quem está sendo escaneado. */
  constructor(detector, name, onfinish, onside = () => {}) { Object.assign(this, { detector, name, onfinish, onside, views: [], side: 0, shots: 0, wait: 0, last: 0 }); }

  async start() {
    this.show();
    this.tip('Carregando a detecção de pessoas…');
    await this.detector.load();
    if (this.over) return;
    this.detector.reset();
    this.detector.onresult = () => this.look();
    this.wait = performance.now() + 1200;
    this.timer = setInterval(() => this.detector.feed(camera.video, 1), 60);
  }
  tip(text, good = false) { $('scanTip').textContent = text; $('scanTip').classList.toggle('good', good); }

  show() {
    $('scanCount').textContent = `${this.side}/${SIDES.length}`;
    $('scanLabel').textContent = `lados de ${this.name}`;
    $('scanNext').textContent = 'Concluir';
    $('scanNext').disabled = this.side < 2;
    $('scanHelp').textContent = 'Dos pés à cabeça, a uns 3 ou 4 metros, sem outras pessoas na imagem';
  }

  look() {
    if (this.over) return;
    const now = performance.now(), people = this.detector.boxes.filter(b => b.sure >= DETECTOR.minScore), side = SIDES[this.side];
    // A pessoa escaneada é quem está no centro e maior.
    const one = people.filter(b => Math.abs(b.x + b.w / 2 - .5) < .3).sort((a, b) => b.h - a.h)[0];
    const crowd = one && people.some(b => b !== one && b.h > one.h * .6);
    // Corpo cortado estraga o reconhecimento: as cores ficam na altura errada.
    const cut = one && (cutTop(one) || cutBottom(one) || one.h < one.w * 1.6), small = one && one.h < .35;
    const good = one && !crowd && !cut && !small && one.looks;
    $('scanFrame').classList.toggle('good', !!good);
    if (now < this.wait) { this.tip(`O celular de ${this.name} avisa: ${side}`); return; }
    if (!one) { this.tip(`Aponte para ${this.name}, ${side}`); return; }
    if (crowd) { this.tip(`Há mais alguém na imagem. Deixe só ${this.name}.`); return; }
    if (cut) { this.tip('Afaste-se: precisa aparecer dos pés à cabeça'); return; }
    if (!good) { this.tip('Chegue um pouco mais perto'); return; }
    this.tip('Segure firme…');
    if (now - this.last < GAP) return;
    this.last = now;
    this.views.push(one.looks[0]);
    if (++this.shots < SHOTS) return;
    this.shots = 0; this.side++; this.wait = now + TURN;
    sfx.found(); vibrate(40); this.show();
    if (this.side === SIDES.length) this.next();
    else { this.onside(this.side); this.tip(`Pronto! Agora ${SIDES[this.side]}`, true); }
  }

  next() { this.stop(); sfx.pick(); this.onfinish(this.views); }
  stop() { this.over = true; clearInterval(this.timer); this.detector.onresult = null; $('scanFrame').classList.remove('good'); }
}
