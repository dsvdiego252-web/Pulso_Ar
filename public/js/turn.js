// Jogar deitado mesmo com a rotação automática do aparelho desligada.
let manual = false, since = 0, side = null, locked = null, onfail = () => {}, listening = false;

export const landscape = () => innerWidth > innerHeight;
async function lock(to) {
  if (locked === to) return true;
  try { await screen.orientation.lock(to); locked = to; return true; } catch { return false; }
}

// Gravidade ao longo da tela: diz como o celular está na mão, girando a tela ou não.
function sense({ accelerationIncludingGravity: g }) {
  if (manual || !g || g.x == null) return;
  const now = Math.abs(g.x) > 6 && Math.abs(g.y) < 5 ? (g.x > 0 ? 'landscape-primary' : 'landscape-secondary') : Math.abs(g.y) > 6 && Math.abs(g.x) < 4 ? 'portrait-primary' : null;
  if (now !== side) { side = now; since = performance.now(); return; }
  if (!now || performance.now() - since < 500 || landscape() === now.startsWith('landscape')) return;
  since = Infinity; // uma tentativa por virada
  lock(now).then(ok => { if (!ok && now !== 'portrait-primary') onfail(); });
}

/** Pede o sensor de movimento onde é preciso. Chame dentro de um toque. */
export function askMotion() {
  if (screen.orientation?.lock) window.DeviceMotionEvent?.requestPermission?.().catch(() => {});
}
/** Começa a acompanhar. Só no Android: o iPhone não deixa o jogo girar a tela. */
export function followTurn(fail) {
  onfail = fail; manual = false; side = null;
  if (listening || !window.DeviceMotionEvent || !screen.orientation?.lock) return;
  addEventListener('devicemotion', sense); listening = true;
}
export function stopTurn() {
  removeEventListener('devicemotion', sense); listening = false; locked = null;
  try { screen.orientation?.unlock?.(); } catch { /* sem suporte */ }
}
/** Botão de girar. Devolve false se o aparelho não permitir. */
export async function turnNow() {
  manual = true;
  // O navegador só deixa girar em tela cheia.
  if (!document.fullscreenElement) try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch { /* o aplicativo instalado já é tela cheia */ }
  return screen.orientation?.lock ? lock(landscape() ? 'portrait' : 'landscape') : false;
}
