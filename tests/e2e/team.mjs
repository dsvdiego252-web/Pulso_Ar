// Quatro celulares jogam 2 contra 2: escaneamento repartido, fogo amigo, abates somados, rodada, queda e saída.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const relayOnly = process.env.VIA === 'rele', shift = relayOnly ? 1 : 0;
const out = 'tests/e2e/out', PORT = 5190 + shift, SIGNAL = 9040 + shift, RELAY = 9050 + shift;
mkdirSync(out, { recursive: true });
if (!existsSync(`${out}/pessoas.jpg`)) writeFileSync(`${out}/pessoas.jpg`, Buffer.from(await (await fetch('https://github.com/ultralytics/assets/releases/download/v0.0.0/bus.jpg')).arrayBuffer()));
// Três pessoas da foto, cada uma na câmera de alguém.
const cam = (name, crop) => {
  const file = `${out}/time-${name}.y4m`;
  if (!existsSync(file)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-i', `${out}/pessoas.jpg`, '-t', '1', '-r', '5', '-vf', `${crop},scale=720:1280`, '-pix_fmt', 'yuv420p', file]);
  return file;
};
const one = cam('a', 'crop=140:500:215:385,pad=560:996:210:248:0x8a8f94'), two = cam('b', 'crop=200:530:48:390,pad=600:1067:200:268:0x8a8f94'), none = cam('vazio', 'crop=330:586:400:40');
const kids = [
  spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT, SINAL: `localhost:${SIGNAL}`, RELE: `localhost:${RELAY}` }, stdio: 'ignore' }),
  spawn('node', ['tests/e2e/broker.mjs', String(RELAY)], { stdio: 'ignore' }),
  spawn('node', ['node_modules/peer/dist/bin/peerjs.js', '--host', '0.0.0.0', '--port', String(SIGNAL)], { stdio: 'ignore' }),
];
const errors = [], browsers = [], pages = {};
const url = `http://localhost:${PORT}/?sinal=localhost:${SIGNAL}${relayOnly ? `&rele=localhost:${RELAY}` : ''}`;
async function player(name, film) {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${film}`, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  browsers.push(browser);
  const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, permissions: ['camera'] });
  if (relayOnly) await ctx.addInitScript(() => { delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection; });
  const p = pages[name] = await ctx.newPage();
  p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  // Rodada longa, poucos abates e sem os 16 MB do tiro em braço: quatro navegadores dividem o mesmo processador.
  await p.route('**/js/config.js', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('seconds: 90', 'seconds: 600').replace('limit: 5', 'limit: 2').replace('respawn: 5', 'respawn: 2').replace('immunity: 2.5', 'immunity: .5') }); });
  await p.route('**/js/net.js', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('    this.host = !code;', '    window.testRoom = this; this.host = !code;') }); });
  await p.route('**/selfie_multiclass*', r => r.abort());
  await p.goto(url);
  await p.click('#duel'); await p.fill('#name', name); await p.locator('#name').blur();
  return p;
}
const num = (p, id) => p.locator(id).textContent().then(Number);
const shot = (p, n) => p.screenshot({ path: `${out}/time-${relayOnly ? 'rele-' : ''}${n}.png`, fullPage: true });
const has = (p, id, text, timeout = 40000) => p.waitForFunction(([i, t]) => document.getElementById(i).textContent.includes(t), [id, text], { timeout });
const row = (p, name) => p.locator('.mate', { hasText: name });
const leaveFull = p => p.evaluate(() => document.fullscreenElement && document.exitFullscreen());
const fire = async (p, n, gap = 350) => { for (let i = 0; i < n; i++) { await p.locator('#fire').dispatchEvent('pointerdown', { pointerId: 1, button: 0 }).catch(() => {}); await p.evaluate(() => dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }))); await p.waitForTimeout(gap); } };
try {
  await new Promise(r => setTimeout(r, 1200));
  // Ana e Duda veem a mesma pessoa (Beto); Caio vê outra (Ana); Beto não vê ninguém.
  const [ana, beto] = await Promise.all([player('Ana', one), player('Beto', none)]);
  const [caio, duda] = await Promise.all([player('Caio', two), player('Duda', one)]);
  const all = [ana, beto, caio, duda];
  await ana.click('#createTeam'); await ana.waitForSelector('#invite:not([hidden])');
  const code = await ana.textContent('#roomCode');
  for (const [i, p] of [beto, caio, duda].entries()) { await p.fill('#code', code); await p.click('#join'); await ana.waitForFunction(n => document.querySelectorAll('.mate').length === n, i + 2, { timeout: 30000 }); }
  await Promise.all(all.map(p => p.waitForFunction(() => document.querySelectorAll('.mate').length === 4, null, { timeout: 20000 })));
  assert.equal(await ana.locator('#invite').isHidden(), true);
  const side = (p, box) => p.locator(`#${box} .mate b`).allTextContents().then(t => t.map(x => x.replace(' (você)', '')));
  assert.deepEqual([await side(ana, 'teamMine'), await side(ana, 'teamFoes')], [['Ana', 'Caio'], ['Beto', 'Duda']]);
  assert.deepEqual([await side(beto, 'teamMine'), await side(beto, 'teamFoes')], [['Beto', 'Duda'], ['Ana', 'Caio']]);
  await shot(ana, '1-sala');
  // Trocar times e voltar.
  await row(ana, 'Beto').getByText('Trocar de time').click();
  await beto.waitForFunction(() => document.getElementById('teamMine').textContent.includes('Ana'));
  while (!(await side(ana, 'teamMine')).includes('Caio')) { await row(ana, 'Caio').getByText('Trocar de time').click(); await ana.waitForTimeout(200); }
  assert.deepEqual((await side(ana, 'teamFoes')).sort(), ['Beto', 'Duda']);
  assert.equal(await ana.locator('#ready').isDisabled(), true);

  // Cada pessoa é escaneada uma vez, e o resumo chega aos quatro. Quem não tem câmera de verdade aqui recebe uma aparência pronta.
  await row(ana, 'Beto').getByText('Escanear', { exact: true }).click();
  await beto.waitForSelector('#pose:not([hidden])', { timeout: 40000 });
  assert.match(await beto.textContent('#poseWho'), /Ana está escaneando você/);
  await has(duda, 'rosterText', 'escaneados'); await duda.waitForFunction(() => [...document.querySelectorAll('.mate')].some(m => m.textContent.includes('Ana está escaneando')));
  await row(caio, 'Ana').getByText('Escanear', { exact: true }).click({ timeout: 5000 }).catch(() => {}); // Ana está ocupada: não começa
  await ana.waitForFunction(() => [...document.querySelectorAll('.mate')].some(m => m.textContent.includes('Beto') && m.querySelector('.ok')), null, { timeout: 90000 });
  await row(caio, 'Ana').getByText('Escanear', { exact: true }).click();
  await caio.waitForFunction(() => [...document.querySelectorAll('.mate')].some(m => m.textContent.includes('Ana') && m.querySelector('.ok')), null, { timeout: 90000 });
  await Promise.all(all.map(p => p.waitForFunction(() => document.querySelectorAll('.mate .ok').length === 2, null, { timeout: 15000 })));
  assert.match(await duda.textContent('#status'), /Falta escanear: Caio, você/);
  // Caio e Duda: cores inventadas, bem diferentes, enviadas pelo caminho normal da sala.
  await ana.evaluate(async () => {
    const [{ pack, describe }] = await Promise.all([import('./js/appearance.js')]);
    const look = (a, b) => { const w = 60, h = 160, d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set([...(y < h * .52 ? a : b), 255], (y * w + x) * 4); return describe(d, w, h, { x: 0, y: 0, w, h }, 110); };
    window.packed = { 2: pack([look([20, 200, 60], [230, 30, 200])]), 3: pack([look([250, 220, 20], [30, 60, 240])]) };
  });
  const packed = await ana.evaluate(() => window.packed);
  await beto.evaluate(async packed => { for (const [who, views] of Object.entries(packed)) window.testRoom.send({ t: 'looks', who: +who, views }); }, packed);
  await Promise.all([ana, caio, duda].map(p => p.waitForFunction(() => document.querySelectorAll('.mate .ok').length === 4, null, { timeout: 15000 })));
  await shot(ana, '2-escaneados');

  for (const p of [beto, caio, duda]) await p.click('#ready', { timeout: 20000 });
  await ana.waitForFunction(() => !document.getElementById('ready').disabled, null, { timeout: 60000 });
  await ana.click('#ready');
  await Promise.all(all.map(p => p.waitForSelector('#arena.duel:not([hidden])', { timeout: 60000 })));
  await Promise.all(all.map(p => p.waitForFunction(() => document.getElementById('count').textContent === '', null, { timeout: 30000 })));
  await Promise.all(all.map(leaveFull));
  assert.deepEqual([await ana.textContent('#foeBox span'), await ana.textContent('#foeBox2 span'), await ana.textContent('#mateBox span')], ['Beto', 'Duda', 'Caio']);

  // Duda mira o parceiro Beto: nada acontece.
  await duda.waitForTimeout(2500); await shot(duda, '3-parceiro');
  await fire(duda, 4);
  assert.equal(await num(beto, '#hp'), 100, 'fogo amigo não pode tirar vida');
  // Ana mira Beto: o tiro conta e os quatro veem o abate.
  await shot(ana, '4-mira');
  for (let i = 0; i < 25 && await num(ana, '#myKills') < 1; i++) { await fire(ana, 1); if (await num(ana, '#ammo') < 1) await ana.waitForTimeout(1500); }
  await Promise.all([[ana, '#myKills'], [caio, '#myKills'], [beto, '#foeKills'], [duda, '#foeKills']].map(([p, id]) => p.waitForFunction(i => document.querySelector(i).textContent === '1', id, { timeout: 8000 })));
  assert.match(await beto.textContent('#downBy'), /^Ana · /);
  // Caio (mesmo time) mira Ana: nada.
  await fire(caio, 3); assert.equal(await num(ana, '#hp'), 100);

  // Duda perde a conexão de vez: o jogo segue 2 contra 1.
  await duda.close();
  await has(ana, 'hint', 'Duda', 15000);
  // Segundo abate fecha a rodada para todos.
  for (let i = 0; i < 40 && await ana.locator('#overlay').isHidden(); i++) { await fire(ana, 1); }
  await Promise.all([ana, caio].map(p => has(p, 'heading', 'Rodada vencida'))); await has(beto, 'heading', 'Rodada perdida');
  await has(caio, 'desc', '1 × 0'); await has(beto, 'desc', '0 × 1');
  await Promise.all([ana, beto, caio].map(p => p.waitForFunction(() => document.getElementById('overlay').hidden, null, { timeout: 25000 })));

  // Beto sai: o outro time ficou vazio, e a partida acaba com um aviso.
  await beto.click('#pause'); await beto.getByText('Sair da partida').click();
  await Promise.all([ana, caio].map(p => has(p, 'heading', 'Fim da partida', 45000)));
  assert.deepEqual(errors, []);
  console.log((relayOnly ? '[só retransmissão] ' : '') + 'Times completo: sala de quatro, troca de time, escaneamento repartido, fogo amigo, abates somados, rodada, queda e saída.');
} catch (e) {
  for (const [n, p] of Object.entries(pages)) await p.screenshot({ path: `${out}/falha-time-${n}.png` }).catch(() => {});
  console.error(e, errors); process.exitCode = 1;
} finally { await Promise.all(browsers.map(b => b.close().catch(() => {}))); kids.forEach(k => k.kill()); }
