// Escaneia um campo, envia ao outro aparelho e joga com itens escondidos.
// A câmera falsa passa por seis lugares reais, cada um em duas vistas (ângulo, foco ou luz diferentes).
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = 'tests/e2e/out/campo', plus = process.env.SOLTOS ? 40 : process.env.ARMAS ? 100 : 0, PORT = 5188 + plus, RELAY = 9028 + plus, SIGNAL = 9018 + plus;
mkdirSync(out, { recursive: true });
const shots = [1, 2].flatMap(n => ['leuven', 'boat', 'trees', 'ubc', 'bikes', 'wall'].map(s => [s, n]));
await Promise.all(shots.map(async ([s, n]) => {
  if (existsSync(`${out}/${s}${n}.png`)) return;
  const r = await fetch(`https://raw.githubusercontent.com/opencv/opencv_extra/4.x/testdata/cv/detectors_descriptors_evaluation/images_datasets/${s}/img${n}.png`);
  assert.ok(r.ok); writeFileSync(`${out}/${s}${n}.png`, Buffer.from(await r.arrayBuffer()));
}));
const film = `${out}/campo.y4m`;
if (!existsSync(film)) {
  const fit = 'scale=480:360:force_original_aspect_ratio=increase,crop=480:360,setsar=1,fps=5,format=yuv420p';
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...shots.flatMap(([s, n]) => ['-loop', '1', '-t', '2.4', '-i', `${out}/${s}${n}.png`]),
    '-filter_complex', shots.map((_, i) => `[${i}]${fit}[v${i}]`).join(';') + ';' + shots.map((_, i) => `[v${i}]`).join('') + `concat=n=${shots.length}`, film]);
}
const kids = [
  spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT, SINAL: `localhost:${SIGNAL}`, RELE: `localhost:${RELAY}` }, stdio: 'ignore' }),
  spawn('node', ['tests/e2e/broker.mjs', String(RELAY)], { stdio: 'inherit' }),
  spawn('node', ['node_modules/peer/dist/bin/peerjs.js', '--host', '0.0.0.0', '--port', String(SIGNAL)], { stdio: 'ignore' }),
];
const errors = [], pages = [], started = Date.now();
const url = `http://localhost:${PORT}/?sinal=localhost:${SIGNAL}` + (process.env.VIA === 'rele' ? `&rele=localhost:${RELAY}` : '');
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${film}`, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
async function player(name) {
  const page = await (await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, permissions: pages.length ? ['camera'] : ['camera', 'accelerometer', 'gyroscope', 'magnetometer'] })).newPage();
  // ARMAS=1: só armas escondidas, para testar a troca.
  if (process.env.ARMAS) await page.route('**/js/config.js', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('life: 3, ammo: 4, shield: 3, ', '').replace('first: 12', 'first: 5') }); });
  // SOLTOS=1: nenhum lugar gravado vale, como quando se joga longe de onde filmou. Os itens precisam aparecer mesmo assim.
  if (process.env.SOLTOS) await page.route('**/js/config.js', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('near: .4', 'near: 98') }); });
  await page.addInitScript(() => { window.spoken = []; Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], speak: u => window.spoken.push(u.text), cancel() {}, addEventListener() {} } }); });
  if (process.env.VIA === 'rele') await page.addInitScript(() => { delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection; });
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('INFO:')) errors.push(`${name}: ${m.text()}`); });
  pages.push(page);
  return page;
}
const shot = (p, name) => p.screenshot({ path: `${out}/${name}.png` });
const step = text => console.log(((Date.now() - started) / 1000).toFixed(0) + ' s', text);
try {
  await new Promise(r => setTimeout(r, 1200));
  const [ana, beto] = await Promise.all([player('ana'), player('beto')]);
  await ana.goto(url); await ana.click('#duel'); await ana.fill('#name', 'Ana'); await ana.click('#create');
  await ana.waitForSelector('#invite:not([hidden])');
  const code = await ana.textContent('#roomCode');
  // Escaneia enquanto o adversário entra.
  await ana.click('#scanField');
  await beto.goto(url + '&sala=' + code); await beto.click('#join');
  await beto.waitForFunction(() => document.getElementById('foeInfo').textContent.includes('escaneando'));
  await ana.waitForFunction(() => Number(document.getElementById('scanCount').textContent) >= 5, null, { timeout: 45000 });
  await shot(ana, '1-gravando'); step('gravou ' + await ana.textContent('#scanCount'));
  await ana.click('#scanNext');
  await ana.waitForFunction(() => parseInt(document.getElementById('scanCount').textContent) >= 5, null, { timeout: 45000 });
  await shot(ana, '2-conferindo'); step('reconheceu ' + await ana.textContent('#scanCount'));
  await ana.click('#scanNext');
  await beto.waitForFunction(() => /Campo pronto/.test(document.getElementById('fieldText').textContent), null, { timeout: 20000 });
  await shot(ana, '3-sala'); step('campo chegou ao outro aparelho');
  await Promise.all([ana.click('#skipPerson'), beto.click('#skipPerson')]);
  await Promise.all([ana.click('#ready'), beto.click('#ready')]);
  await Promise.all([ana, beto].map(p => p.waitForSelector('#arena.duel:not([hidden])', { timeout: 60000 })));
  step('partida');
  // Ana tem sensor de movimento: olha para o chão e varre os lados. Beto joga sem sensor.
  assert.ok(await ana.evaluate(async () => { const m = await import('./js/camera.js'); dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 180, beta: 61, gamma: 0 })); return !!m.attitude(); }), 'o duelo deveria ligar o sensor');
  await ana.evaluate(() => {
    let t = 0;
    setInterval(() => {
      if (document.getElementById('grab').hidden) t += .05;
      dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 180 + 50 * Math.sin(t * .8), beta: 61, gamma: 0 }));
    }, 50);
  });
  // Os dois encontram itens. Pente gasto de propósito: a reserva aparece na tela.
  for (const p of [ana, beto]) assert.equal(await p.textContent('#reserve'), '+2 pentes');
  const found = new Map(), seen = new Set();
  for (let i = 0; i < 330 && found.size < 2; i++) {
    for (const p of [ana, beto]) {
      // Item só é pego com a mira na caixa e um toque no botão da mão.
      if (await p.locator('#grab').isVisible()) {
        if (!seen.has(p)) { seen.add(p); await p.waitForTimeout(500); await shot(p, '4-caixa-' + (p === ana ? 'anfitriao' : 'convidado')); assert.ok(!/vida!|pentes!|pente de|escudo!|Você pegou/.test(await p.textContent('#hint')), 'não pode pegar sozinho'); }
        await p.locator('#grab').dispatchEvent('pointerdown');
      }
      const text = await p.textContent('#hint');
      if (!found.has(p) && /vida!|pentes!|pente de|escudo!|Você pegou/.test(text)) { found.set(p, text); await shot(p, '4-item-' + (p === ana ? 'anfitriao' : 'convidado')); step((p === ana ? 'Ana: ' : 'Beto: ') + text); }
    }
    await ana.waitForTimeout(150);
  }
  assert.equal(found.size, 2, 'os dois deveriam achar itens');
  if (process.env.ARMAS) for (const p of [ana, beto]) await p.waitForFunction(() => window.spoken.some(s => /(Eclipse|Supernova) no campo/.test(s)), null, { timeout: 15000 });
  // Troca de arma: pega uma e volta para a primeira.
  assert.ok(await ana.locator('#swap').isVisible());
  // O sorteio pode dar um pente da arma que ela já tem: espera a primeira arma diferente.
  if (process.env.ARMAS) await ana.waitForFunction(() => { document.getElementById('grab').hidden || document.getElementById('grab').dispatchEvent(new PointerEvent('pointerdown')); return !document.getElementById('swap').disabled; }, null, { timeout: 45000 });
  if (await ana.locator('#swap').isEnabled()) {
    const src = () => ana.getAttribute('#swapImg', 'src'), before = await src();
    await ana.click('#swap');
    await ana.waitForFunction(old => document.getElementById('swapImg').getAttribute('src') !== old, before, { timeout: 5000 });
    step('trocou de arma');
  }
  await shot(ana, '5-troca');
  const size = ana.viewportSize();
  await ana.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await ana.waitForTimeout(400);
  await ana.setViewportSize({ width: size.height, height: size.width }); await ana.waitForTimeout(900);
  await shot(ana, '5-troca-deitado');
  await ana.setViewportSize(size); await ana.waitForTimeout(400);
  await ana.click('#pause'); await ana.getByText('Sair da partida').click();
  await beto.waitForFunction(() => document.getElementById('heading').textContent === 'Fim do duelo');
  assert.deepEqual(errors, []);
  console.log('Campo completo: gravação, conferência, envio e itens para os dois.');
} catch (e) {
  for (const [i, p] of pages.entries()) await shot(p, `falha-${i}`).catch(() => {});
  console.error(e, errors); process.exitCode = 1;
} finally { await browser.close(); kids.forEach(k => k.kill()); }
