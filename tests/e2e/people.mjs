// O adversário escaneado leva dano; outra pessoa na mira, não. Também: girar a tela com a rotação automática desligada.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = 'tests/e2e/out', PORT = 5187, SIGNAL = 9017, film = `${out}/tres-cenas.y4m`;
mkdirSync(out, { recursive: true });
if (!existsSync(`${out}/pessoas.jpg`)) writeFileSync(`${out}/pessoas.jpg`, Buffer.from(await (await fetch('https://github.com/ultralytics/assets/releases/download/v0.0.0/bus.jpg')).arrayBuffer()));
if (!existsSync(film)) {
  // Um quadradinho no canto diz quem está em cena: preto, adversário; branco, outra pessoa; azul, adversário longe.
  const cut = (i, f, mark) => `[${i}]${f},scale=720:1280,setsar=1,fps=5,drawbox=0:0:60:300:${mark}:fill,format=yuv420p[v${i}]`;
  const image = t => ['-loop', '1', '-t', t, '-i', `${out}/pessoas.jpg`];
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...image('20'), ...image('14'), ...image('16'),
    '-filter_complex', `${cut(0, 'crop=140:500:215:385,pad=560:996:210:248:0x8a8f94', 'black')};${cut(1, 'crop=200:530:48:390,pad=600:1067:200:268:0x8a8f94', 'white')};${cut(2, 'crop=140:500:215:385,pad=2200:3911:1030:1705:0x8a8f94', 'blue')};[v0][v1][v2]concat=n=3`, film]);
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
  await p.route('**/js/config.js', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('seconds: 75', 'seconds: 600') }); });
  await p.goto(url);
  return p;
};
const onScreen = p => p.evaluate(() => {
  const v = document.querySelector('video'), c = new OffscreenCanvas(1, 1).getContext('2d');
  c.drawImage(v, v.videoWidth * .02, v.videoHeight * .01, 8, 8, 0, 0, 1, 1);
  const [r, , b] = c.getImageData(0, 0, 1, 1).data;
  return r > 150 ? 'outra' : b > 130 ? 'longe' : 'adversario';
});
const until = async (p, who) => { for (let i = 0; i < 450 && await onScreen(p) !== who; i++) await p.waitForTimeout(150); assert.equal(await onScreen(p), who); };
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

  // O celular gira para o lado: a mira apaga na hora, sem esperar a análise seguinte da câmera.
  const turn = alpha => ana.evaluate(a => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: a, beta: 90, gamma: 0 })), alpha);
  const moved = await ana.evaluate(async () => {
    const [{ aimAt, shifted }, { axes, project }] = await Promise.all([import('./js/aim.js'), import('./js/ground.js')]);
    const a = axes({ a: 0, b: Math.PI / 2, g: 0 }), b = axes({ a: -.2, b: Math.PI / 2, g: 0 }), p = project(b, a.forward);
    const box = { x: .4, y: .2, w: .2, h: .7 };
    return [!!aimAt([box], .035), !!aimAt(shifted([box], p.x * 1.37, p.y * 1.37), .035), p.x < 0];
  });
  assert.deepEqual(moved, [true, false, true]); // girou para a direita: a pessoa vai para a esquerda
  await turn(0);

  // De longe, com a luneta no segundo nível.
  await until(ana, 'longe');
  await ana.waitForFunction(() => document.getElementById('downed').hidden);
  await ana.locator('#scope').dispatchEvent('pointerdown'); await ana.waitForTimeout(300);
  const one = await ana.textContent('#scopeText');
  await ana.locator('#scope').dispatchEvent('pointerdown'); await ana.waitForTimeout(1500);
  assert.notEqual(await ana.textContent('#scopeText'), one);
  await ana.screenshot({ path: `${out}/pessoa-longe.png` });
  const far = [await hp(), Number(await ana.textContent('#myKills'))];
  await ana.locator('#fire').click(); await ana.waitForTimeout(700); await ana.locator('#fire').click(); await ana.waitForTimeout(700);
  assert.equal(await onScreen(ana), 'longe');
  assert.notDeepEqual([await hp(), Number(await ana.textContent('#myKills'))], far, 'o adversário distante deveria levar dano');

  // Celular deitado na mão com a tela ainda em pé: o jogo gira sozinho; o botão também gira.
  const tilt = (x, y) => ana.evaluate(async ([x, y]) => { for (let i = 0; i < 9; i++) { dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x, y, z: 1 } })); await new Promise(r => setTimeout(r, 90)); } }, [x, y]);
  await tilt(0, 9.8); assert.deepEqual(await ana.evaluate(() => window.locks), []);
  await tilt(9.7, .5); assert.deepEqual(await ana.evaluate(() => window.locks), ['landscape-primary']);
  await ana.click('#turn'); assert.equal(await ana.evaluate(() => window.locks.at(-1)), 'landscape');
  await ana.click('#pause'); assert.match(await ana.textContent('#desc'), /Reconhecimento: \d,\d s por olhada, câmera \d+×\d+, (com|sem) sensor, semelhança \d+%/);
  assert.deepEqual(errors, []);
  console.log('Pessoas completo: só o adversário escaneado leva dano, e a tela gira.');
} catch (e) {
  for (const [i, p] of [ana, beto].entries()) await p?.screenshot({ path: `${out}/falha-pessoas-${i}.png` }).catch(() => {});
  console.error(e, errors); process.exitCode = 1;
} finally { await browser.close(); kids.forEach(k => k.kill()); }
