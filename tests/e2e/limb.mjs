// Adversário escondido com só um braço à mostra: leva dano de raspão. O braço de outra pessoa e a parede, não.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = 'tests/e2e/out', PORT = 5191, SIGNAL = 9021, film = `${out}/partes.y4m`;
mkdirSync(out, { recursive: true });
if (!existsSync(`${out}/pessoas.jpg`)) writeFileSync(`${out}/pessoas.jpg`, Buffer.from(await (await fetch('https://github.com/ultralytics/assets/releases/download/v0.0.0/bus.jpg')).arrayBuffer()));
if (!existsSync(film)) {
  // Um quadradinho no canto diz a cena: preto, adversário inteiro; verde, parede; azul, braço dele; branco, braço de outra pessoa; vermelho, outra pessoa de roupa parecida.
  const cut = (i, f, mark) => `[${i}]${f},scale=720:1280,setsar=1,fps=5,drawbox=0:0:60:300:${mark}:fill,format=yuv420p[v${i}]`;
  const image = t => ['-loop', '1', '-t', t, '-i', `${out}/pessoas.jpg`];
  const strip = (crop, x) => `crop=${crop},pad=560:996:${x}:(oh-ih)/2:0x8a8f94`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...image('24'), ...image('12'), ...image('12'), ...image('12'), ...image('12'),
    '-filter_complex', `${cut(0, 'crop=140:500:215:385,pad=560:996:210:248:0x8a8f94', 'black')};${cut(1, strip('8:8:0:0', 0) + ',drawbox=c=0x8a8f94:t=fill', 'green')};${cut(2, strip('42:165:228:490', 259), 'blue')};${cut(3, strip('50:125:58:515', 255), 'white')};${cut(4, 'crop=170:520:640:380,pad=560:996:150:298:0x8a8f94', 'red')};[v0][v1][v2][v3][v4]concat=n=5`, film]);
}
const kids = [
  spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT, SINAL: `localhost:${SIGNAL}` }, stdio: 'ignore' }),
  spawn('node', ['node_modules/peer/dist/bin/peerjs.js', '--host', '0.0.0.0', '--port', String(SIGNAL)], { stdio: 'ignore' }),
];
const errors = [], url = `http://localhost:${PORT}/?sinal=localhost:${SIGNAL}`;
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${film}`, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const player = async () => {
  const p = await (await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, serviceWorkers: 'block', permissions: ['camera'] })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.addInitScript(() => { window.locks = []; window.buzz = []; navigator.vibrate = v => { window.buzz.push([v].flat()); return true; }; screen.orientation.lock = async to => { window.locks.push(to); }; });
  await p.route('**/js/config.js', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('seconds: 75', 'seconds: 600').replace('memory: 15', 'memory: 90').replace('limit: 3', 'limit: 1').replace('wins: 2', 'wins: 1') }); });
  await p.route('**/js/limbs.js', async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('this.ready = true;', 'this.ready = window.limbsReady = true;') }); });
  await p.goto(url);
  return p;
};
const onScreen = p => p.evaluate(() => {
  const v = document.querySelector('video'), c = new OffscreenCanvas(1, 1).getContext('2d');
  c.drawImage(v, v.videoWidth * .02, v.videoHeight * .01, 8, 8, 0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return r > 150 && g < 90 ? 'parecido' : r > 150 ? 'outrobraco' : b > 130 ? 'braco' : g > 80 ? 'parede' : 'adversario';
});
const until = async (p, who) => { for (let i = 0; i < 450 && await onScreen(p) !== who; i++) await p.waitForTimeout(150); assert.equal(await onScreen(p), who); };
let ana, beto;
try {
  await new Promise(r => setTimeout(r, 1200));
  [ana, beto] = await Promise.all([player(), player()]);
  await ana.click('#duel'); await ana.click('#create'); await ana.waitForSelector('#invite:not([hidden])');
  await beto.goto(url + '&sala=' + await ana.textContent('#roomCode')); await beto.click('#join');
  await ana.waitForSelector('#match:not([hidden])');
  // Os dois tentam escanear juntos: quem criou a sala continua, o outro recebe as instruções.
  await beto.waitForSelector('#match:not([hidden])');
  await Promise.all([ana, beto].map(p => p.evaluate(() => { document.getElementById('scanPerson').click(); })));
  await beto.waitForSelector('#pose:not([hidden])'); await ana.waitForSelector('#scanner:not([hidden])');
  await ana.waitForFunction(() => document.getElementById('personText').textContent.includes('Escaneado'), null, { timeout: 60000 });
  await beto.waitForSelector('#pose', { state: 'hidden' }); assert.ok(!await beto.locator('#scanner').isVisible());
  await beto.click('#skipPerson'); await beto.click('#ready');
  await ana.click('#ready');
  await ana.waitForSelector('#arena.duel:not([hidden])', { timeout: 40000 });
  await ana.waitForFunction(() => document.getElementById('count').textContent === '');
  const hp = () => beto.locator('#hp').textContent().then(Number);
  // Espera a detecção de partes do corpo carregar.
  await ana.waitForFunction(() => window.limbsReady, null, { timeout: 40000 });
  const volley = async who => {
    await until(ana, who); await ana.waitForTimeout(1200);
    const before = await hp();
    for (let i = 0; i < 3; i++) { await ana.locator('#fire').click(); await ana.waitForTimeout(1100); }
    assert.equal(await onScreen(ana), who);
    await ana.screenshot({ path: `${out}/parte-${who}.png` });
    return before - await hp();
  };
  const harm = {};
  await until(ana, 'adversario'); await ana.waitForTimeout(1200);
  for (const who of ['parede', 'braco', 'outrobraco', 'parecido']) harm[who] = await volley(who);
  console.log('dano por cena:', harm);
  assert.equal(harm.parede, 0, 'parede não é gente');
  assert.equal(harm.outrobraco, 0, 'o braço de outra pessoa não pode causar dano');
  assert.equal(harm.parecido, 0, 'outra pessoa de roupa parecida não pode causar dano');
  assert.ok(harm.braco >= 9, 'o braço do adversário deveria levar dano');
  assert.equal(harm.braco % 9, 0, 'de raspão vale metade do tronco');
  // Quem leva o tiro sente uma vibração longa, que o próprio disparo não interrompe.
  assert.ok((await beto.evaluate(() => window.buzz)).some(v => v[0] >= 140), 'tomar tiro deveria vibrar forte');
  assert.ok(await beto.evaluate(async () => { const { vibrate } = await import('/js/dom.js'); buzz.length = 0; vibrate(300, true); vibrate(12); return buzz.length === 1; }));

  // Vitória; o adversário sai da sala e o resultado continua na tela.
  await until(ana, 'adversario');
  for (let i = 0; i < 25 && !await ana.locator('#overlay').isVisible(); i++) { await ana.locator('#fire').click({ timeout: 900 }).catch(() => {}); await ana.waitForTimeout(350); }
  assert.equal(await ana.textContent('#heading'), 'Você venceu!');
  await beto.getByText('Menu inicial').click();
  await ana.waitForSelector('#again');
  assert.equal(await ana.textContent('#heading'), 'Você venceu!'); assert.match(await ana.textContent('#again'), /saiu da sala/);
  assert.ok(await ana.getByRole('button', { name: 'Revanche' }).isDisabled());
  await ana.screenshot({ path: `${out}/parte-fim.png` });
  assert.deepEqual(errors, []);
  console.log('Partes completo: braço à mostra leva dano; braço de outro e parede, não.');
} catch (e) {
  for (const [i, p] of [ana, beto].entries()) await p?.screenshot({ path: `${out}/falha-partes-${i}.png` }).catch(() => {});
  console.error(e, errors); process.exitCode = 1;
} finally { await browser.close(); kids.forEach(k => k.kill()); }
