// O adversário escaneado leva dano; outra pessoa na mira, não. Também: girar a tela com a rotação automática desligada.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = 'tests/e2e/out', PORT = 5187, SIGNAL = 9017, film = `${out}/duas-pessoas.y4m`;
mkdirSync(out, { recursive: true });
if (!existsSync(`${out}/pessoas.jpg`)) writeFileSync(`${out}/pessoas.jpg`, Buffer.from(await (await fetch('https://github.com/ultralytics/assets/releases/download/v0.0.0/bus.jpg')).arrayBuffer()));
if (!existsSync(film)) {
  const cut = (i, c) => `[${i}]crop=${c},scale=360:640,setsar=1,fps=5,format=yuv420p[v${i}]`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-t', '22', '-i', `${out}/pessoas.jpg`, '-loop', '1', '-t', '18', '-i', `${out}/pessoas.jpg`,
    '-filter_complex', `${cut(0, '230:408:170:440')};${cut(1, '250:444:22:440')};[v0][v1]concat=n=2`, film]);
}
const kids = [
  spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT, SINAL: `localhost:${SIGNAL}` }, stdio: 'ignore' }),
  spawn('node', ['node_modules/peer/dist/bin/peerjs.js', '--host', '0.0.0.0', '--port', String(SIGNAL)], { stdio: 'ignore' }),
];
const errors = [], url = `http://localhost:${PORT}/?sinal=localhost:${SIGNAL}`;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${film}`, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const player = async () => {
  const p = await (await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, permissions: ['camera'] })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.addInitScript(() => { window.locks = []; screen.orientation.lock = async to => { window.locks.push(to); }; });
  await p.goto(url);
  return p;
};
// Casaco preto (adversário) ou bege (outra pessoa): brilho do centro do vídeo.
const onScreen = p => p.evaluate(() => {
  const v = document.querySelector('video'), c = new OffscreenCanvas(1, 1).getContext('2d');
  c.drawImage(v, v.videoWidth * .42, v.videoHeight * .35, v.videoWidth * .16, v.videoHeight * .1, 0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return (r + g + b) / 3 > 95 ? 'outra' : 'adversario';
});
const until = async (p, who) => { for (let i = 0; i < 300 && await onScreen(p) !== who; i++) await p.waitForTimeout(150); assert.equal(await onScreen(p), who); };
let ana, beto;
try {
  await new Promise(r => setTimeout(r, 1200));
  [ana, beto] = await Promise.all([player(), player()]);
  await ana.click('#duel'); await ana.click('#create'); await ana.waitForSelector('#invite:not([hidden])');
  await beto.goto(url + '&sala=' + await ana.textContent('#roomCode')); await beto.click('#join');
  await ana.waitForSelector('#match:not([hidden])');
  await beto.click('#skipPerson'); await beto.click('#ready');
  await ana.click('#scanPerson');
  await ana.waitForFunction(() => document.getElementById('personText').textContent.includes('Escaneado'), null, { timeout: 60000 });
  await ana.click('#ready');
  await ana.waitForSelector('#arena.duel:not([hidden])', { timeout: 40000 });
  await ana.waitForFunction(() => document.getElementById('count').textContent === '');
  const hp = () => beto.locator('#hp').textContent().then(Number);
  await until(ana, 'adversario'); await until(ana, 'outra'); await ana.waitForTimeout(1500);
  const before = await hp();
  await ana.screenshot({ path: `${out}/pessoa-errada.png` });
  for (let i = 0; i < 5; i++) { await ana.locator('#fire').click(); await ana.waitForTimeout(400); }
  assert.equal(await onScreen(ana), 'outra');
  assert.equal(await hp(), before, 'outra pessoa não pode causar dano');
  await until(ana, 'adversario'); await ana.waitForTimeout(1500);
  for (let i = 0; i < 4; i++) { await ana.locator('#fire').click(); await ana.waitForTimeout(400); }
  assert.ok(await hp() < before, 'o adversário escaneado deveria levar dano');
  await ana.screenshot({ path: `${out}/pessoa-certa.png` });

  // Celular deitado na mão com a tela ainda em pé: o jogo gira sozinho; o botão também gira.
  const tilt = (x, y) => ana.evaluate(async ([x, y]) => { for (let i = 0; i < 9; i++) { dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x, y, z: 1 } })); await new Promise(r => setTimeout(r, 90)); } }, [x, y]);
  await tilt(0, 9.8); assert.deepEqual(await ana.evaluate(() => window.locks), []);
  await tilt(9.7, .5); assert.deepEqual(await ana.evaluate(() => window.locks), ['landscape-primary']);
  await ana.click('#turn'); assert.equal(await ana.evaluate(() => window.locks.at(-1)), 'landscape');
  assert.deepEqual(errors, []);
  console.log('Pessoas completo: só o adversário escaneado leva dano, e a tela gira.');
} catch (e) {
  for (const [i, p] of [ana, beto].entries()) await p?.screenshot({ path: `${out}/falha-pessoas-${i}.png` }).catch(() => {});
  console.error(e, errors); process.exitCode = 1;
} finally { await browser.close(); kids.forEach(k => k.kill()); }
