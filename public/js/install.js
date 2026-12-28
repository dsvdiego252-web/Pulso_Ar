// Instalar o jogo como aplicativo.
import { $, closePopup, el, popup } from './dom.js';

const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
// O iPad se apresenta como Mac, mas tem tela de toque.
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let offer = null;

const steps = list => el('ol', {}, ...list.map(textContent => el('li', { textContent })));

export function setupInstall() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(async () => {
      const { active } = await navigator.serviceWorker.ready;
      const keep = () => active.postMessage({ keep: ['./', ...performance.getEntriesByType('resource').map(r => r.name)] });
      keep();
      setTimeout(keep, 4000); // de novo, para incluir o que ainda estava carregando
    }).catch(e => console.warn('Sem modo aplicativo:', e.message));
  }
  if (installed) return;
  $('install').hidden = !apple; // o iPhone não avisa que dá para instalar: mostramos o caminho
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; $('install').hidden = false; });
  addEventListener('appinstalled', () => { offer = null; $('install').hidden = true; });
  $('install').onclick = async () => {
    if (offer) {
      const asked = offer;
      offer = null; // cada convite só vale uma vez; o navegador manda outro se a pessoa recusar
      asked.prompt();
      if ((await asked.userChoice).outcome === 'accepted') $('install').hidden = true;
      return;
    }
    popup('Instalar o Pulso AR', apple ? steps([
      'Toque em Compartilhar, o quadrado com a seta para cima. Se não aparecer, abra o menu “…” do navegador.',
      'Escolha “Adicionar à Tela de Início”.',
      'Toque em “Adicionar”.',
    ]) : steps(['Abra o menu do navegador.', 'Escolha “Instalar app” ou “Adicionar à tela inicial”.']), [['Entendi', closePopup]]);
  };
}
