// Dois navegadores jogam um duelo de verdade: detecção real sobre câmeras falsas e WebRTC local.
// Precisa de: npm install, Playwright com Chromium e ffmpeg. As imagens de teste são baixadas na primeira vez.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
// VIA=rele desliga o WebRTC, como numa rede que impede a ligação direta.
const relayOnly = process.env.VIA === 'rele';
const out = 'tests/e2e/out', shift = relayOnly ? 5 : 0, PORT = 5180 + shift, SIGNAL = 9010 + shift, RELAY = 9020 + shift;
mkdirSync(out, { recursive: true });
const photo = process.env.FOTO ?? `${out}/pessoas.jpg`;
if (!existsSync(photo)) {
  const r = await fetch('https://github.com/ultralytics/assets/releases/download/v0.0.0/bus.jpg');
  writeFileSync(photo, Buffer.from(await r.arrayBuffer()));
}
const cam = (name, crop) => {
  const file = `${out}/${name}.y4m`;
  if (!existsSync(file)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-i', photo, '-t', '1', '-r', '10', '-vf', `${crop},scale=720:1280`, '-pix_fmt', 'yuv420p', file]);
  return file;
};
const person = cam('corpo-inteiro', 'crop=140:500:215:385,pad=560:996:210:248:0x8a8f94'), empty = cam('vazio', 'crop=330:586:400:40');

const kids = [
  spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT, SINAL: `localhost:${SIGNAL}`, RELE: `localhost:${RELAY}` }, stdio: 'inherit' }),
  spawn('node', ['tests/e2e/broker.mjs', String(RELAY)], { stdio: 'inherit' }),
  spawn('node', ['node_modules/peer/dist/bin/peerjs.js', '--host', '0.0.0.0', '--port', String(SIGNAL)], { stdio: 'ignore' }),
];
const browsers = [];
const errors = [];
async function player(name, camera) {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${camera}`, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  browsers.push(browser);
  const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, permissions: ['camera'] });
  ctx.on('request', r => { if (/^http/.test(r.url()) && new URL(r.url()).hostname !== 'localhost') external.push(r.url()); });
  if (relayOnly) await ctx.addInitScript(() => { delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection; });
  await ctx.addInitScript(() => { window.spoken = []; Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], speak: u => window.spoken.push(u.text), cancel() {}, addEventListener() {} } }); });
  const page = await ctx.newPage();
  // Volta mais rápida, para o teste não demorar.
  await page.route('**/js/config.js', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('respawn: 5', 'respawn: 2') }); });
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('INFO:')) errors.push(`${name}: ${m.text()}`); });
  return page;
}
const external = [];
const url = `http://localhost:${PORT}${process.env.BASE ?? ''}/?sinal=localhost:${SIGNAL}${relayOnly ? `&rele=localhost:${RELAY}` : ''}`;
// O navegador de teste não muda de tamanho em tela cheia.
const leaveFull = page => page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
const num = (page, id) => page.locator(id).textContent().then(Number);
const shot = (page, name) => page.screenshot({ path: `${out}/${relayOnly ? 'rele-' : ''}${name}.png` });

try {
  await new Promise(r => setTimeout(r, 1500));
  const [ana, beto] = await Promise.all([player('ana', person), player('beto', empty)]);
  await Promise.all([ana.goto(url), beto.goto(url)]);
  await shot(ana, '1-inicio');

  await ana.click('#duel'); await ana.fill('#name', 'Ana'); await ana.locator('#name').blur();
  await ana.click('#create');
  await ana.waitForSelector('#invite:not([hidden])');
  await shot(ana, '2-sala');
  const code = await ana.textContent('#roomCode');
  await beto.goto(url + '&sala=' + code);
  await beto.fill('#name', '<b>Beto</b>'); await beto.locator('#name').blur();
  assert.equal(await beto.inputValue('#code'), code);
  await beto.click('#join');
  await Promise.all([ana, beto].map(p => p.waitForSelector('#match:not([hidden])')));
  assert.match(await ana.textContent('#foeInfo'), /<b>Beto/); // nome entra como texto
  await ana.click('#w-prism');
  await shot(ana, '3-armas');

  // Um terceiro aparelho não entra.
  const intruder = await player('intruso', empty);
  await intruder.goto(url + '&sala=' + code); await intruder.click('#join');
  await intruder.waitForFunction(() => document.getElementById('status').textContent.includes('dois jogadores'));
  await intruder.context().browser().close();

  // Ana escaneia Beto pelos quatro lados; Beto não vê ninguém e joga sem escanear.
  await beto.click('#skipPerson');
  await ana.click('#ready');
  // O celular de quem é escaneado diz o que fazer, e ele não pode escanear ao mesmo tempo.
  await beto.waitForSelector('#pose:not([hidden])'); assert.match(await beto.textContent('#poseWho'), /Ana está escaneando você/);
  assert.equal(await beto.textContent('#poseText'), 'Fique de frente'); assert.ok(!await beto.locator('#ready').isVisible());
  await ana.waitForFunction(() => document.getElementById('scanCount').textContent === '1/4', null, { timeout: 40000 });
  await beto.waitForFunction(() => document.getElementById('poseText').textContent === 'Vire de lado');
  await shot(ana, '3-escaneando'); await shot(beto, '3b-virar');
  await beto.waitForFunction(() => document.getElementById('poseText').textContent === 'Vire de costas', null, { timeout: 40000 });
  await ana.waitForFunction(() => document.getElementById('personText').textContent.includes('Escaneado'), null, { timeout: 40000 });
  await beto.waitForSelector('#pose', { state: 'hidden' });
  const told = await beto.evaluate(() => window.spoken);
  for (const line of ['Fique de frente', 'Vire de costas', 'Vire para o outro lado', 'Pronto, pode se mexer']) assert.ok(told.includes(line), line + ' / ' + told);
  await Promise.all([ana.click('#ready'), beto.click('#ready')]);
  await Promise.all([ana, beto].map(p => p.waitForSelector('#arena.duel:not([hidden])', { timeout: 60000 })));
  await ana.waitForFunction(() => document.getElementById('count').textContent === '');
  if (relayOnly) { await leaveFull(ana); await ana.setViewportSize({ width: 780, height: 360 }); } // Ana joga com o celular deitado
  await ana.waitForTimeout(2500);
  await shot(ana, '4-mira');

  // Beto não vê ninguém: atira e não acerta.
  await beto.dispatchEvent('#fire', 'pointerdown', { pointerId: 1, button: 0 }).catch(() => {});
  await beto.locator('#fire').click();
  // Ana vê uma pessoa no centro: acerta até abater.
  for (let i = 0; i < 8 && await num(ana, '#myKills') < 1; i++) { await ana.locator('#fire').click(); await ana.waitForTimeout(1300); }
  assert.equal(await num(ana, '#myKills'), 1, 'Ana deveria ter 1 abate');
  await beto.waitForSelector('#downed:not([hidden])');
  assert.match(await beto.textContent('#downBy'), /Prisma (na cabeça|no tronco|nas pernas) · −\d+/);
  await shot(beto, '5-abatido'); await shot(ana, '6-abate');
  assert.equal(await num(beto, '#foeKills'), 1);
  assert.equal(await num(ana, '#hp'), 100);

  // Escudo de Beto depois que ele volta.
  await beto.waitForSelector('#downed', { state: 'hidden' });
  await beto.waitForTimeout(2700);
  await beto.locator('#shield').dispatchEvent('pointerdown');
  await beto.waitForTimeout(150); await shot(beto, '7-escudo');
  const before = await num(beto, '#hp');
  await ana.locator('#fire').click(); await ana.waitForTimeout(700);
  assert.equal(await num(beto, '#hp'), before, 'o escudo deveria bloquear');

  // Fim da partida e revanche.
  await ana.locator('#fire').hover().catch(() => {});
  const shoot = async done => {
    for (let i = 0; i < 80 && !await done(); i++) {
      if (await num(ana, '#ammo') === 0) await ana.locator('#reload').dispatchEvent('pointerdown');
      await ana.locator('#fire').click({ timeout: 1000 }).catch(() => {});
      await ana.waitForTimeout(700);
    }
  };
  const title = p => p.textContent('#heading');
  await shoot(() => ana.locator('#overlay').isVisible());
  assert.equal(await title(ana), 'Rodada vencida!'); await beto.waitForSelector('#overlay:not([hidden])'); assert.equal(await title(beto), 'Rodada perdida');
  await shot(ana, '7b-rodada');
  await Promise.all([ana, beto].map(p => p.waitForSelector('#overlay', { state: 'hidden', timeout: 15000 })));
  assert.deepEqual([await num(ana, '#myKills'), await num(beto, '#foeKills')], [0, 0]);
  assert.deepEqual([await ana.locator('#myRounds .on').count(), await beto.locator('#foeRounds .on').count()], [1, 1]);
  await ana.waitForFunction(() => document.getElementById('count').textContent === '');
  let burst = 0;
  await shoot(async () => { if (burst++ === 1) await shot(ana, '7c-impacto'); return ana.locator('#overlay').isVisible(); });
  assert.equal(await ana.textContent('#heading'), 'Você venceu!');
  await beto.waitForFunction(() => document.getElementById('heading').textContent === 'Você perdeu');
  const spoken = await ana.evaluate(() => window.spoken);
  for (const line of ['Rodada 1', 'Valendo!', 'Adversário abatido!', 'Rodada vencida!', 'Rodada 2', 'Vitória! Você venceu a partida!']) assert.ok(spoken.includes(line), line + ' / ' + spoken);
  await shot(ana, '8-vitoria');
  await ana.getByRole('button', { name: 'Revanche' }).click(); await beto.waitForFunction(() => document.getElementById('again')?.textContent.includes('quer revanche')); await shot(beto, '8b-revanche'); await ana.click('#ready');
  await beto.getByRole('button', { name: 'Revanche' }).click(); await beto.click('#ready');
  await Promise.all([ana, beto].map(p => p.waitForSelector('#arena:not([hidden])')));
  assert.equal(await num(ana, '#myKills'), 0);

  // Adversário sai: o outro é avisado.
  await beto.click('#pause'); await beto.getByText('Sair da partida').click();
  await ana.waitForFunction(() => document.getElementById('heading').textContent === 'Fim do duelo');
  assert.deepEqual(external, [], 'nada pode sair para outros servidores');
  assert.deepEqual(errors, []);
  console.log((relayOnly ? '[só retransmissão, celular deitado] ' : '') + 'Duelo completo: sala, QR, sala cheia, detecção, abate, escudo, fim, revanche e saída.');
} catch (e) {
  for (const [i, b] of browsers.entries()) for (const c of b.contexts()) for (const p of c.pages()) await shot(p, `falha-${i}`).catch(() => {});
  console.error(e, errors); process.exitCode = 1;
} finally {
  await Promise.all(browsers.map(b => b.close().catch(() => {})));
  kids.forEach(k => k.kill());
}
