// Permite instalar o jogo e abri-lo sem internet.
// O código vem sempre da rede quando há conexão: os dois celulares precisam da mesma versão.
const APP = 'pulso-app', HEAVY = 'pulso-pesados-1'; // mude o número ao trocar arquivos de models/
const heavy = url => /\/(vendor|models)\//.test(url.pathname);
const mine = url => url.origin === location.origin && url.href.startsWith(registration.scope);
// O convite (?sala=…) abre a mesma página.
const keyOf = (request, url) => request.mode === 'navigate' ? registration.scope : url.origin + url.pathname;

// O GitHub Pages marca tudo como válido por 10 minutos; o navegador reusaria da memória um código velho.
function unmarked(response) {
  if (response.status !== 200 || response.redirected) return response;
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-cache');
  return new Response(response.body, { status: 200, headers });
}

async function store(name, key, response) {
  if (response.status !== 200 || response.redirected) return;
  try { await (await caches.open(name)).put(key, response); } catch { /* sem espaço: segue só pela rede */ }
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('pulso-') && name !== APP && name !== HEAVY) await caches.delete(name);
  await clients.claim();
})()));

self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET' || !mine(url)) return;
  const key = keyOf(request, url);
  e.respondWith((async () => {
    if (heavy(url)) {
      const saved = await (await caches.open(HEAVY)).match(key);
      if (saved) return saved;
      const fresh = await fetch(request);
      e.waitUntil(store(HEAVY, key, fresh.clone()));
      return fresh;
    }
    try {
      const fresh = unmarked(await fetch(request.mode === 'navigate' ? request.url : request, { cache: 'no-cache' }));
      e.waitUntil(store(APP, key, fresh.clone()));
      return fresh;
    } catch (error) {
      const saved = await (await caches.open(APP)).match(key);
      if (saved) return saved;
      throw error;
    }
  })());
});

// Na primeira visita a página carrega antes deste arquivo; ela manda a lista do que usou.
self.addEventListener('message', e => {
  if (!Array.isArray(e.data?.keep)) return;
  e.waitUntil((async () => {
    for (const href of e.data.keep.slice(0, 100)) {
      const url = new URL(href, registration.scope);
      if (!mine(url)) continue;
      const name = heavy(url) ? HEAVY : APP, key = url.href === registration.scope ? url.href : url.origin + url.pathname;
      if (await (await caches.open(name)).match(key)) continue;
      try { await store(name, key, name === APP ? unmarked(await fetch(url.href, { cache: 'no-cache' })) : await fetch(url.href)); } catch { /* fica para a próxima visita */ }
    }
  })());
});
