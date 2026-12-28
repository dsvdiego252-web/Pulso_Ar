// Aplicativo instalável: botão, uso sem internet e troca de versão, com o cache de 10 minutos do GitHub Pages.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = 'tests/e2e/out/app', PORT = 5194, FRONT = 5195, url = `http://localhost:${FRONT}/Pulso_Ar/`;
mkdirSync(out, { recursive: true });
const kid = spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT, BASE: '/Pulso_Ar' }, stdio: 'ignore' });
let release = 4;
const front = createServer(async (req, res) => {
  const r = await fetch(`http://localhost:${PORT}${req.url}`);
  let body = Buffer.from(await r.arrayBuffer());
  if (req.url.endsWith('config.js')) body = String(body).replace(/VERSION = \d+/, `VERSION = ${release}`);
  res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') ?? 'text/plain', 'Cache-Control': 'max-age=600' });
  res.end(body);
}).listen(FRONT);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
try {
  await new Promise(r => setTimeout(r, 800));
  const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1 }), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(url);
  // O navegador precisa considerar o site instalável.
  const cdp = await ctx.newCDPSession(p);
  await p.evaluate(() => navigator.serviceWorker.ready);
  const { errors: manifest } = await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest, []);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors.filter(e => e.errorId !== 'in-incognito'), []);

  await p.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.asked = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' });
    dispatchEvent(e);
  });
  await p.waitForSelector('#install:not([hidden])');
  await p.screenshot({ path: `${out}/inicio.png` });
  await p.setViewportSize({ width: 740, height: 340 }); await p.screenshot({ path: `${out}/deitado.png` });
  await p.setViewportSize({ width: 360, height: 640 }); await p.screenshot({ path: `${out}/pequeno.png` });
  await p.click('#install');
  await p.waitForSelector('#install', { state: 'hidden' });
  assert.equal(await p.evaluate(() => window.asked), true);

  // Guardou tudo da primeira visita? Sem rede, o treino abre e roda.
  await p.waitForFunction(async () => (await Promise.all(['./', 'models/drone.glb', 'js/solo.js', 'js/relay.js', 'css/game.css'].map(f => caches.match(new URL(f, location.href).href)))).every(Boolean), null, { timeout: 15000 });
  await p.waitForTimeout(1500);
  await ctx.setOffline(true);
  await p.goto(url + '?sala=ABCDE');
  await p.click('#lobbyBack'); await p.click('#train');
  await p.waitForFunction(() => !document.getElementById('arena').hidden && document.getElementById('count').textContent === '', null, { timeout: 30000 });
  await ctx.setOffline(false);

  // Versão nova publicada: a próxima abertura já usa, apesar do cache do servidor.
  release = 99;
  await p.goto(url);
  assert.equal(await p.evaluate(async () => (await import('./js/config.js')).VERSION), 99);
  assert.deepEqual(errors, []);

  // iPhone: sem convite do navegador, o botão mostra o passo a passo.
  const phone = await (await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 })).newPage();
  await phone.goto(url); await phone.click('#install');
  assert.match(await phone.textContent('#desc'), /Tela de Início/);
  await phone.screenshot({ path: `${out}/iphone.png` });
  console.log('Aplicativo completo: instalável, sem internet, atualização e iPhone.');
} catch (e) { console.error(e, errors); process.exitCode = 1; }
finally { await browser.close(); front.close(); front.closeAllConnections(); kid.kill(); }
