// Queda e retomada da conexão entre dois aparelhos, sem câmera nem partida.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = 5183, SIGNAL = 9013;
const kids = [
  spawn('node', ['scripts/serve.mjs'], { env: { ...process.env, PORT, SINAL: `localhost:${SIGNAL}` }, stdio: 'ignore' }),
  spawn('node', ['node_modules/peer/dist/bin/peerjs.js', '--host', '0.0.0.0', '--port', String(SIGNAL)], { stdio: 'ignore' }),
];
await new Promise(r => setTimeout(r, 1200));
const browser = await chromium.launch();
const open = async code => {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${PORT}/?sinal=localhost:${SIGNAL}`);
  await page.evaluate(async c => {
    const { Room } = await import('/js/net.js');
    window.log = [];
    window.room = new Room(c);
    for (const t of ['open', 'join', 'message', 'lost', 'back', 'gone', 'fail']) room.addEventListener(t, e => log.push(t === 'message' ? e.detail.n : t));
    room.start();
  }, code);
  return page;
};
const saw = (page, what, timeout = 15000) => page.waitForFunction(w => log.includes(w), what, { timeout });
try {
  const host = await open();
  await saw(host, 'open');
  const guest = await open(await host.evaluate(() => room.code));
  await Promise.all([saw(host, 'join'), saw(guest, 'join')]);
  await guest.evaluate(() => room.conn.close());
  await Promise.all([saw(host, 'lost'), saw(guest, 'lost')]);
  await Promise.all([saw(host, 'back'), saw(guest, 'back')]);
  await guest.evaluate(() => room.send({ t: 'x', n: 41 })); await host.evaluate(() => room.send({ t: 'x', n: 42 }));
  await Promise.all([saw(host, 41), saw(guest, 42)]);
  await guest.evaluate(() => room.close(true));
  await saw(host, 'gone');

  // O convidado abre o link antes de o anfitrião voltar ao navegador.
  const early = await open('ABCDE');
  await early.waitForTimeout(3000);
  const late = await browser.newPage();
  await late.goto(`http://localhost:${PORT}/?sinal=localhost:${SIGNAL}`);
  await late.evaluate(async () => {
    const { Room } = await import('/js/net.js');
    window.log = []; window.room = new Room('ABCDE'); room.host = true;
    room.addEventListener('join', () => log.push('join')); room.start();
  });
  await Promise.all([saw(early, 'join'), saw(late, 'join')]);
  console.log('Rede completa: entrada, queda, retomada, saída e convidado adiantado.');
} catch (e) { console.error(e); process.exitCode = 1; }
finally { await browser.close(); kids.forEach(k => k.kill()); }
