export const $ = id => document.getElementById(id);
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Cria um elemento. Textos entram sempre como texto, nunca como HTML. */
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(c => c != null));
  return node;
}

export const store = {
  get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* navegação privada */ } },
};

/** Janela central. content: elemento ou lista; actions: [[rótulo, função], …], a primeira em destaque. */
export function popup(title, content, actions) {
  $('heading').textContent = title;
  $('desc').replaceChildren(...[content].flat());
  $('options').replaceChildren(...actions.map(([label, run], i) =>
    el('button', { textContent: label, onclick: run, className: i ? '' : 'primary' })));
  $('overlay').hidden = false;
  $('options').firstChild?.focus({ preventScroll: true });
}
export const closePopup = () => { $('overlay').hidden = true; };

let strongUntil = 0;
/** strong: tomar tiro. Enquanto dura, as vibrações leves (como a do próprio disparo) não o interrompem. */
export function vibrate(pattern, strong = false) {
  const now = performance.now();
  if (!strong && now < strongUntil) return;
  if (strong) strongUntil = now + [pattern].flat().reduce((a, b) => a + b, 0);
  try { navigator.vibrate?.(pattern); } catch { /* sem suporte: iPhone */ }
}
