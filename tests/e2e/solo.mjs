// Solo no navegador: treino por toque, câmera com sensor simulado, pausa, dano e fim.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const out = 'tests/e2e/out', PORT = 5181;
mkdirSync(out, { recursive: true });
const server = spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT }, stdio: 'inherit' });
const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ args });
const errors = [];
async function open() {
  const page = await (await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, permissions: ['camera', 'accelerometer', 'gyroscope', 'magnetometer'] })).newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/`);
  return page;
}
const text = (p, id) => p.locator(id).textContent();
const playing = p => p.waitForFunction(() => !document.getElementById('arena').hidden && document.getElementById('count').textContent === '', null, { timeout: 30000 });

async function training() {
  const p = await open();
  await p.click('#train'); await playing(p); await p.waitForTimeout(700);
  await p.screenshot({ path: `${out}/solo-treino.png` });
  // O primeiro drone nasce perto do centro: varre a área até pontuar.
  for (let i = 0; i < 40 && await text(p, '#score') === '0'; i++) await p.mouse.click(110 + (i % 6) * 38, 300 + Math.floor(i / 6) * 34);
  assert.ok(Number(await text(p, '#score')) >= 100, 'deveria pontuar por toque');
  await p.click('#pause');
  assert.equal(await text(p, '#heading'), 'Pausa');
  const score = await text(p, '#score');
  await p.getByText('Continuar').click(); await playing(p);
  assert.equal(await text(p, '#score'), score);
  // Sem defesa, cinco impactos encerram a partida.
  await p.waitForSelector('#overlay:not([hidden])', { timeout: 90000 });
  assert.equal(await text(p, '#heading'), 'Você ficou sem vida');
  await p.screenshot({ path: `${out}/solo-fim.png` });
}
async function withSensor() {
  const p = await open();
  const turn = alpha => p.evaluate(a => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: a, beta: 90, gamma: 0 })), alpha);
  const feed = setInterval(() => turn(5).catch(() => {}), 40);
  await p.click('#ar'); await playing(p); clearInterval(feed);
  assert.ok(await p.locator('#align').isVisible(), 'mira por movimento deveria estar ativa');
  await p.waitForTimeout(900); await p.screenshot({ path: `${out}/solo-camera.png` });
  await turn(-60); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/solo-girado.png` });
  // Virar o celular no meio da partida: tudo continua, com a tela inteira ocupada.
  await turn(5); await p.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(700);
  await p.screenshot({ path: `${out}/solo-deitado.png` });
  const box = await p.locator('#arena').boundingBox();
  assert.deepEqual([box.width, box.height], [844, 390]);
  const clock = await text(p, '#timer'); await p.waitForTimeout(1200);
  assert.notEqual(await text(p, '#timer'), clock, 'a partida deveria continuar deitada');
  await p.locator('#fire').click();
  await p.locator('#scope').dispatchEvent('pointerdown'); await p.waitForTimeout(500);
  assert.equal(await text(p, '#scopeText'), '1,6×');
  await p.click('#pause'); await p.getByText('Sair da partida').click();
  assert.ok(await p.locator('#home').isVisible());
  assert.equal(await p.evaluate(() => document.querySelector('video').srcObject), null);
}
// A arma melhora com os abates, e as mais fortes atingem os drones em volta do alvo.
async function progress() {
  const p = await open();
  const seen = await p.evaluate(async () => {
    const [{ Solo }, stage, { SOLO }] = await Promise.all([import('./js/solo.js'), import('./js/stage.js'), import('./js/config.js')]);
    await stage.loadStage(); stage.resizeStage(400, 800);
    const view = { w: 400, h: 800, aimX: 200, aimY: 400 }, s = new Solo(view, { gyro: false }), out = [];
    const drone = x => ({ at: { x, y: 400 }, size: 60, body: { remove() {} } });
    for (const { kills } of SOLO.levels) {
      s.kills = kills; s.upgrade(); s.t += 5;
      await stage.loadWeapon(s.gear.weapon);
      s.drones = [drone(200), drone(245), drone(310), drone(385)];
      s.fire();
      out.push([s.gear.weapon, 4 - s.drones.length]);
    }
    return out;
  });
  assert.deepEqual(seen, [['spark', 1], ['ion', 1], ['vortex', 2], ['prism', 2], ['eclipse', 3], ['nova', 4]]);
}
try {
  await Promise.all([training(), withSensor(), progress()]);
  assert.deepEqual(errors, []);
  console.log('Solo completo: treino, pausa, dano, fim, sensor, luneta, armas e saída.');
} catch (e) { console.error(e, errors); process.exitCode = 1; }
finally { await browser.close(); server.kill(); }
