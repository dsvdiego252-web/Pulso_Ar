// Controlador: estados da tela, laço de animação e comandos.
import { DUEL, SOLO, TEAM, WEAPONS } from './config.js';
import { $, clamp, closePopup, el, popup, store, vibrate } from './dom.js';
import { sfx, soundOn, toggleSound, unlock } from './audio.js';
import { camera, closeCamera, hasMotion, keepAwake, openCamera, startMotion, stopMotion } from './camera.js';
import { Detector } from './detector.js';
import { Duel } from './duel.js';
import { Limbs } from './limbs.js';
import { Field } from './field.js';
import { setupInstall } from './install.js';
import { PersonScan } from './person-scan.js';
import { askMotion, followTurn, stopTurn, turnNow } from './turn.js';
import { Lobby } from './lobby.js';
import { cleanCode } from './net.js';
import { Scan } from './scan.js';
import { Solo } from './solo.js';
import { Series } from './series.js';
import { hush, primeVoice, say } from './voice.js';
import * as hud from './hud.js';
import * as stage from './stage.js';

const arena = $('arena'), detector = new Detector(), field = new Field();
const limbs = new Limbs(() => {
  $('extra').hidden = !limbs.loading;
  $('extra').textContent = 'Baixando o tiro em braço à mostra: 16 MB, só na primeira vez. Dá para começar sem esperar.';
  if (limbs.ready && mode === 'duel' && state === 'play') hint('Tiro em braço à mostra liberado!', 2.5);
});
const view = { w: 1, h: 1, aimX: 0, aimY: 0, held: false };
let state = 'home', game = null, mode = null, useCamera = false, gyro = false;
let scoped = 0, zoom = 0, finger = null, countdown = 0, prev = 0, hintUntil = 0, token = 0;
let series = null, called = null, rest = 0, linkDown = false, scan = null;
let duelField = null;
const best = () => Number(store.get('pulsoBest', 0)) || 0;

const p = (...parts) => el('p', {}, ...parts), b = text => el('b', { textContent: text });

// ---------- Tela inicial ----------
function soundUI() {
  $('audioBtn').querySelector('use').setAttribute('href', soundOn() ? '#volume' : '#silent');
  $('audioBtn').setAttribute('aria-label', soundOn() ? 'Desligar som' : 'Ligar som');
}
function home() {
  token++;
  state = 'home';
  if (scan) { if (scan instanceof Scan) field.clear(); scan.stop(); scan = null; $('scanner').hidden = true; }
  stopTurn(); endSeries(); hush();
  dropGame(); closeCamera(); stopMotion(); leaveFullscreen();
  $('best').textContent = best();
  $('home').hidden = false; arena.hidden = true; closePopup(); lobby.hide();
}
function endSeries() { clearInterval(rest); series = called = null; linkDown = false; }
function dropGame() { game?.dispose(); game = null; view.held = false; finger = null; }

function howTo() {
  popup('Como jogar', [
    p(b('Duelo'), ' · Um cria a sala e o outro entra pelo QR ou pelo código. Aponte a câmera para o adversário e toque em ATIRAR a cada tiro; com a Íon, dá para segurar. Nas pernas ou em um braço à mostra tira pouca vida, no tronco mais e na cabeça mais ainda.'),
    p(b('Vitória'), ` · Melhor de ${DUEL.rounds} rodadas. Vence a rodada quem fizer ${DUEL.limit} abates primeiro ou tiver mais em ${DUEL.seconds} segundos. Se empatar, vale o ponto de ouro: o próximo abate decide. Abatido, você volta em ${DUEL.respawn} segundos.`),
    p(b('Times'), ` · Até ${TEAM.size} contra ${TEAM.size}. Quem cria a sala monta os times. Cada jogador escaneia outro, e o jogo passa as cores da roupa aos quatro celulares. Usem roupas bem diferentes. Tiro no parceiro não conta. Vence a rodada o time que fizer ${TEAM.limit} abates ou tiver mais em ${TEAM.seconds} segundos.`),
    p(b('Itens escondidos'), ' · Na sala, quem criou pode escanear o campo filmando o local. Na partida, aponte para os lugares filmados: aparecem vida, munição, escudos e outras armas. Eles ficam em caixas no chão: siga a seta, ponha a mira na caixa e toque no botão da mão para pegar. Toque em TROCAR para mudar de arma. Com campo, munição e escudo acabam: é preciso achar mais. As armas raras são anunciadas aos dois: corra para achar primeiro. O que ninguém acha muda de lugar: ande e olhe em volta.'),
    p(b('Em pé ou deitado'), ' · Segure o celular como preferir e vire quando quiser. Se a tela não girar, use o botão de girar, no alto.'),
    p(b('Escudo e mira'), ' · O escudo bloqueia tudo por instantes, mas você não atira. A MIRA tem dois níveis: toque de novo para aproximar mais e acertar de longe.'),
    p(b('Atenção'), ' · Antes do duelo, escaneie o adversário de corpo inteiro, dos pés à cabeça: o jogo reconhece as cores da roupa e só ele leva dano. Roupas parecidas podem confundir.'),
    p(b('Solo'), ` · Derrube drones por ${SOLO.seconds} segundos. A arma melhora conforme você abate. Com a câmera, gire o celular para mirar; no treino, toque nos drones.`),
    p(b('Segurança'), ' · Jogue em local aberto e plano, longe de ruas e escadas. As imagens da câmera não saem do seu aparelho.'),
  ], [['Entendi', closePopup]]);
}

// ---------- Tela cheia ----------
function enterFullscreen() {
  askMotion();
  if (!matchMedia('(pointer:coarse)').matches || document.fullscreenElement) return;
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
    .catch(() => {});
}
function leaveFullscreen() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }

function cameraMessage(e) {
  if (e?.name === 'NotAllowedError') return 'A câmera está bloqueada. Permita o uso nas configurações do site e tente de novo.';
  if (e?.name === 'NotReadableError') return 'Outro aplicativo está usando a câmera. Feche-o e tente de novo.';
  if (e?.name === 'NotFoundError') return 'Nenhuma câmera foi encontrada neste aparelho.';
  return 'Não foi possível abrir a câmera. Use o Chrome ou o Safari atualizado, em endereço https.';
}

// ---------- Partida ----------
function enterArena(kind) {
  mode = kind;
  $('home').hidden = true; closePopup(); lobby.hide(); arena.hidden = false;
  arena.className = kind + (gyro ? ' gyro' : '');
  camera.video.hidden = $('sky').hidden = false;
  if (useCamera) $('sky').hidden = true; else camera.video.hidden = true;
  $('downed').hidden = true; $('align').hidden = !gyro;
  setScope(0, true); zoom = 0; view.zoomLevel = 1;
  resize();
  followTurn(() => hint('Para jogar deitado, ligue a rotação automática do celular.', 5));
}
function beginCount(message) {
  state = 'count'; countdown = 3; hintUntil = Infinity;
  $('count').textContent = '3'; $('hint').textContent = message;
  prev = performance.now(); sfx.tick();
  hud.clearHud();
  paintClock();
}

async function startSolo(withCamera, resume = false, motionWanted = true) {
  unlock();
  const key = ++token;
  state = 'loading'; useCamera = withCamera; gyro = false;
  if (!resume) dropGame();
  if (withCamera) {
    popup('Preparando a câmera', [p('Permita o acesso à câmera e, se solicitado, ao movimento. Segure o celular à frente, em um espaço livre.'), p('As imagens ficam no aparelho.')], [['Cancelar', home]]);
  } else popup('Carregando', p('Preparando os drones…'), [['Cancelar', home]]);
  // O pedido de movimento vem primeiro: só vale dentro do toque, e a tela cheia consome esse toque.
  const moving = withCamera && motionWanted ? startMotion() : Promise.resolve(false);
  if (withCamera) enterFullscreen();
  const loading = stage.loadWeapon(SOLO.levels[0].weapon).then(() => null, e => e);
  if (withCamera) {
    try { if (!await openCamera(pauseSolo)) return; }
    catch (e) {
      if (key !== token) return;
      const message = cameraMessage(e);
      home();
      popup('Câmera indisponível', [p(message), p('Também dá para treinar tocando nos drones.')],
        [['Treinar sem câmera', () => startSolo(false)], ['Tentar novamente', () => startSolo(true)], ['Voltar', closePopup]]);
      return;
    }
  }
  // Só depois de carregar tudo: com o aparelho ocupado, as leituras do sensor atrasam.
  const [failed, allowed] = await Promise.all([loading, moving]);
  const sensed = allowed && !failed && await hasMotion();
  if (key !== token) return;
  if (failed) { console.error(failed); home(); popup('Não foi possível iniciar', p('O navegador não conseguiu carregar os gráficos 3D. Verifique a internet ou atualize o navegador.'), [['Voltar', closePopup]]); return; }
  if (document.hidden) { home(); return; }
  gyro = sensed;
  enterArena('solo');
  if (resume && game) { game.gyro = gyro; } else game = new Solo(view, { gyro });
  if (gyro) game.center();
  beginCount(gyro ? 'Gire para mirar. Segure ATIRAR para disparar.' : 'Toque nos drones. Defenda-se dos vermelhos!');
}

function pauseSolo() {
  if (mode !== 'solo' || (state !== 'play' && state !== 'count')) return;
  token++; state = 'pause'; view.held = false; finger = null;
  closeCamera(); stopMotion();
  const wasGyro = gyro, actions = [['Continuar', () => startSolo(useCamera, true, wasGyro)]];
  if (useCamera) actions.push([wasGyro ? 'Usar mira por toque' : 'Tentar mira por movimento', () => startSolo(true, true, !wasGyro)]);
  actions.push(['Sair da partida', home]);
  popup('Pausa', p('Você fez ', b(game.points + ' pontos'), `. Restam ${Math.ceil(game.left)} segundos.`), actions);
}

function finishSolo() {
  token++; state = 'end'; view.held = false;
  closeCamera(); stopMotion();
  const { points, hp, t, blocks, kills, shots } = game, record = points > best(), again = gyro;
  if (record) store.set('pulsoBest', points);
  $('best').textContent = best();
  sfx.end(hp > 0);
  popup(hp === 0 ? 'Você ficou sem vida' : record ? 'Novo recorde!' : 'Você sobreviveu!', results(points + ' pontos', [
    ['Tempo em jogo', Math.min(SOLO.seconds, Math.floor(t)) + ' s'], ['Drones abatidos', kills], ['Defesas', blocks],
    ['Precisão', Math.min(100, Math.round(100 * (kills + blocks) / Math.max(shots, 1))) + '%'], ['Recorde', best()],
  ]), [['Jogar novamente', () => startSolo(useCamera, false, !useCamera || again)], ['Menu inicial', home]]);
}
const results = (headline, rows) => [
  el('p', { className: 'headline', textContent: headline }),
  el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])),
];

// ---------- Duelo ----------
const lobby = new Lobby({
  async prepare() {
    unlock(); primeVoice();
    startMotion(); // prende os itens ao chão e corrige a mira quando o celular gira; só vale dentro do toque, antes da tela cheia
    enterFullscreen();
    useCamera = true; gyro = false;
    const vision = Promise.all([detector.load(), stage.loadWeapon(lobby.weapon)]).then(() => null, e => e);
    try { if (!camera.on || camera.lost) await openCamera(); } catch (e) { throw new Error(cameraMessage(e)); }
    const failed = await vision;
    limbs.load(); // em segundo plano: não atrasa a partida
    if (failed) { console.error(failed); throw new Error('Não foi possível carregar a detecção de jogadores. Verifique a internet e tente de novo.'); }
  },
  begin(withField) {
    endSeries();
    series = new Series(lobby.room.host, lobby.withHost); duelField = withField ? field : null;
    if (withField) for (const key of Object.keys(WEAPONS)) stage.loadWeapon(key).catch(() => {});
    startRound();
  },
  message(msg) {
    if (mode !== 'duel' || !game) return;
    if (msg.t === 'again') { if (state === 'end') { again(`${game.nameOf(msg._from)} quer revanche!`); sfx.found(); vibrate(60); } return; }
    if (msg.t === 'series') { if (!lobby.room.host) followSeries(msg); return; }
    if (['play', 'count', 'lost'].includes(state)) game.receive(msg);
  },
  lost(id) {
    // Em times, quem criou a sala segue jogando sem um convidado que caiu.
    if (lobby.team && lobby.room.host) { if (state === 'play' || state === 'count') hint(`${lobby.nameOf(id)} perdeu a conexão. Tentando voltar…`, 4); return; }
    linkDown = true;
    if (state !== 'play' && state !== 'count') return;
    state = 'lost'; game.freeze(true);
    popup('Reconectando…', p(lobby.team ? 'Sua conexão caiu. Os outros continuam jogando.' : 'A conexão com o adversário caiu. A partida está parada.'), [['Sair da partida', quitDuel]]);
  },
  back(id) {
    linkDown = false;
    if (called && lobby.room.host) lobby.room.send(called, id); // o convidado pode ter perdido o aviso
    if (state !== 'lost') return;
    closePopup(); game.freeze(false); beginCount('Conexão restabelecida!');
  },
  /** Em times, alguém saiu e a partida continua. */
  missing(name) { if (state === 'end') again(`${name} saiu da sala.`); else hint(`${name} saiu da partida.`, 4); },
  gone(reason) {
    if (state === 'home') return;
    const team = game?.team; // a sala já foi desfeita
    // No resultado, a tela fica: só a revanche deixa de valer.
    if (state === 'end') { again(team ? reason : `${game?.foeName ?? 'O adversário'} saiu da sala.`); $('options').firstChild.disabled = true; return; }
    home(); popup(team ? 'Fim da partida' : 'Fim do duelo', p(reason), [['Menu inicial', closePopup]]);
  },
  left() {
    if (scan) lobby.hide(); // termina de escanear antes de voltar à sala
    else if (state === 'home') closeCamera();
  },
  scan: () => startScan(new Scan(field, () => endScan())),
  scanPerson: name => startScan(new PersonScan(detector, name, views => endScan(views), side => lobby.personSide(side))),
  stopScan: () => { if (scan) cancelScan(); else { token++; closeCamera(); lobby.personDone(null); } }, // a câmera ainda podia estar abrindo
  warm: () => limbs.load(),
  home,
}, field);

// ---------- Escaneamento do campo e do adversário ----------
async function startScan(next) {
  unlock(); primeVoice(); enterFullscreen();
  const key = ++token;
  lobby.status('Abrindo a câmera…');
  try { if (!await openCamera()) return; }
  catch (e) { if (key === token) { scanDone(next, null); lobby.status(cameraMessage(e), true); } return; }
  if (key !== token) { closeCamera(); return; }
  gyro = false; useCamera = true;
  enterArena('scan');
  state = 'scan'; $('scanner').hidden = false;
  scan = next;
  try { await scan.start(); } catch (e) { console.error(e); cancelScan(); lobby.status('Não foi possível escanear. Verifique a internet e tente de novo.', true); }
}
const scanDone = (kind, views) => kind instanceof Scan ? lobby.fieldChanged() : lobby.personDone(views);
function endScan(views = null) {
  const kind = scan;
  scan?.stop(); scan = null; state = 'home';
  $('scanner').hidden = arena.hidden = true; $('home').hidden = false;
  closeCamera(); stopTurn();
  scanDone(kind, views);
}
function cancelScan() { if (scan instanceof Scan) field.clear(); endScan(); }
$('scanNext').onclick = async () => { try { await scan?.next(); } catch (e) { console.error(e); cancelScan(); } };
$('scanCancel').onclick = cancelScan;

function openLobby(code) { unlock(); lobby.show(code); }
function quitDuel() { lobby.reset(); home(); }
function askQuit() {
  // O duelo não pausa: o adversário continua jogando.
  popup('Sair do duelo?', [p('A partida continua enquanto esta janela estiver aberta.'), el('small', { textContent: `Reconhecimento: ${game.sight}. Tiro em braço à mostra: ${limbs.status}.` })], [['Voltar ao duelo', closePopup], ['Sair da partida', quitDuel]]);
}
function startRound(round = 1) {
  clearInterval(rest);
  dropGame(); hush();
  if (round > 1) series.next(round);
  enterArena('duel');
  game = new Duel(view, { room: lobby.room, detector, limbs, weapon: lobby.weapon, others: lobby.others, team: lobby.team, onhint: hint, field: duelField, round });
  showRounds();
  beginCount(`Rodada ${round}. ` + (duelField ? 'Ande e olhe em volta para achar itens!' : 'Mire no adversário e ' + (WEAPONS[lobby.weapon].auto ? 'segure' : 'toque em') + ' ATIRAR.'));
  say(`Rodada ${round}`, 2);
  if (series.host) call();
}
/** Anfitrião conta ao convidado em que pé está a disputa. */
function call(final) { called = series.message(final); lobby.room.send(called); }
function showRounds() {
  for (const [id, n] of [['myRounds', series.won], ['foeRounds', series.lost]]) $(id).replaceChildren(...Array.from({ length: DUEL.wins }, (_, i) => el('i', { className: i < n ? 'on' : '' })));
}
/** final: abates vindos do anfitrião; sem ele, o próprio anfitrião está encerrando. */
function endRound(final, score) {
  if (!series || series.ended || !['play', 'count', 'lost'].includes(state)) return;
  const outcome = game.rules.finish(final);
  series.close(outcome, game.stats());
  if (score) series.adopt(score); else call(game.rules.final);
  view.held = false; finger = null;
  if (series.over) { finishDuel(); return; }
  state = 'between';
  sfx.round(outcome !== 'lose');
  say({ win: 'Rodada vencida!', lose: 'Rodada perdida', draw: 'Rodada empatada' }[outcome], 4);
  vibrate(outcome === 'win' ? [60, 50, 120] : 200);
  let left = DUEL.pause;
  const next = p();
  const tell = () => { next.textContent = linkDown ? 'Esperando a conexão voltar…' : left > 0 ? `Rodada ${series.round + 1} em ${left}…` : 'Começando…'; };
  tell(); showRounds();
  popup({ win: 'Rodada vencida!', lose: 'Rodada perdida', draw: 'Rodada empatada' }[outcome],
    [el('p', { className: 'headline', textContent: `${series.won} × ${series.lost}` }), p(`Nesta rodada: ${game.rules.kills} × ${game.rules.losses} em abates.`), next], [['Sair da partida', quitDuel]]);
  $('options').firstChild.className = ''; // sem destaque, para não sair sem querer
  clearInterval(rest);
  rest = setInterval(() => {
    if (!linkDown) left--;
    tell();
    if (left <= 0 && !linkDown && series.host) startRound(series.round + 1);
  }, 1000);
}
/** Convidado segue o anfitrião, mesmo que tenha perdido algum aviso. */
function followSeries(msg) {
  if (!series || state === 'end' || !Number.isInteger(msg.r) || msg.r < series.round || msg.r > DUEL.rounds) return;
  if (msg.r > series.round && !msg.live) return;
  if (msg.live) {
    if (msg.r === series.round) return;
    if (!series.ended) series.close('draw', game.stats());
    series.adopt(msg); startRound(msg.r);
  } else endRound(msg.final ?? {}, msg);
}
/** Recado sobre a revanche na tela de resultado. */
function again(text) {
  let note = $('again');
  if (!note) $('desc').append(note = el('p', { id: 'again' }));
  note.textContent = text;
}
function finishDuel() {
  const outcome = series.outcome, s = series.totals, withField = !!duelField;
  state = 'end'; clearInterval(rest);
  lobby.settle();
  sfx.end(outcome !== 'lose'); vibrate(outcome === 'win' ? [80, 60, 80, 60, 200] : 300);
  const { team } = game;
  say({ win: `Vitória! ${team ? 'Seu time' : 'Você'} venceu a partida!`, lose: `Fim de jogo. O ${team ? 'outro time' : 'rival'} venceu`, draw: 'Fim de jogo. Empate' }[outcome], 5);
  popup({ win: team ? 'Seu time venceu!' : 'Você venceu!', lose: team ? 'Seu time perdeu' : 'Você perdeu', draw: 'Empate' }[outcome], results(`${series.won} × ${series.lost}`, [
    ['Seus abates', s.kills], [team ? 'Vezes que caiu' : 'Abates de ' + game.foeName, s.deaths], ['Acertos na cabeça', s.heads], ['Precisão', Math.min(100, Math.round(100 * s.hits / Math.max(1, s.shots))) + '%'],
    ...(withField ? [['Itens encontrados', s.picks]] : []),
  ]), [['Revanche', () => { closePopup(); endSeries(); dropGame(); arena.hidden = true; $('home').hidden = false; state = 'home'; lobby.room.send({ t: 'again' }); lobby.rematch(); }], ['Menu inicial', quitDuel]]);
}

// ---------- Comandos ----------
function hint(message, seconds) { $('hint').textContent = message; hintUntil = performance.now() + seconds * 1000; }
function setScope(on, silent) {
  scoped = on;
  $('scope').setAttribute('aria-pressed', String(on > 0));
  $('scopeText').textContent = on ? String(game.zooms[on - 1]).replace('.', ',') + '×' : 'MIRA';
  if (!silent) sfx.scope(on > 0);
}
/** Cada toque aproxima mais; depois do último nível, volta ao normal. */
const nextScope = () => setScope((scoped + 1) % (game.zooms.length + 1));
const canAct = () => state === 'play';
function point(e) {
  const r = arena.getBoundingClientRect();
  view.aimX = clamp(e.clientX - r.left, 0, view.w); view.aimY = clamp(e.clientY - r.top, 0, view.h);
}
const freeAim = () => mode === 'solo' && !gyro;
function down(e) {
  if (!canAct() || finger !== null || e.button > 0) return;
  e.preventDefault();
  if (freeAim() && e.currentTarget !== $('fire')) point(e);
  finger = e.pointerId;
  e.currentTarget.setPointerCapture(finger);
  view.held = !freeAim() || e.currentTarget === $('fire');
  if (game.press) game.press(); else game.fire();
}
$('fx').onpointerdown = $('fire').onpointerdown = down;
$('fx').onpointermove = e => { if (freeAim() && (e.pointerType === 'mouse' || e.pointerId === finger)) point(e); };
for (const type of ['pointerup', 'pointercancel', 'blur']) {
  addEventListener(type, e => { if (type === 'blur' || e.pointerId === finger) { view.held = false; finger = null; } });
}
// pointerdown: responde na hora, mesmo com outro dedo segurando ATIRAR.
$('scope').onpointerdown = () => { if (canAct()) nextScope(); };
$('reload').onpointerdown = () => { if (canAct()) game.reload?.(); };
$('shield').onpointerdown = () => { if (canAct()) game.shield?.(); };
$('grab').onpointerdown = e => { e.preventDefault(); if (canAct()) game.grab?.(); };
$('swap').onpointerdown = () => { if (canAct() && game.swap) { game.swap(); setScope(scoped, true); } };
$('turn').onclick = async () => { if (!await turnNow()) hint(/iPhone|iPad/.test(navigator.userAgent) ? 'Vire o celular. Se a tela não girar, desligue o bloqueio de rotação na Central de Controle.' : 'Vire o celular e ligue a rotação automática do aparelho.', 5); };
$('align').onclick = () => { if (game?.center) { game.center(); hint('Mira centralizada', 1); } };
$('pause').onclick = () => mode === 'duel' ? askQuit() : pauseSolo();
$('duel').onclick = () => openLobby();
$('ar').onclick = () => startSolo(true);
$('train').onclick = () => startSolo(false);
$('info').onclick = howTo;
$('audioBtn').onclick = () => { toggleSound(); if (!soundOn()) hush(); soundUI(); };
addEventListener('contextmenu', e => { if (!arena.hidden) e.preventDefault(); });
addEventListener('keydown', e => {
  if (arena.hidden) return;
  if (state === 'scan') { if (e.key === 'Escape') cancelScan(); return; }
  if (e.key === 'Escape') mode === 'duel' ? askQuit() : pauseSolo();
  if (!canAct() || !$('overlay').hidden) return;
  const k = e.key.toLowerCase();
  if (k === 'm' && !e.repeat) nextScope();
  if (k === 'r') game.reload?.();
  if (k === 'e') game.shield?.();
  if (k === 'e') game.grab?.();
  if (k === 'q' && game.swap) { game.swap(); setScope(scoped, true); }
  if (e.code === 'Space') { e.preventDefault(); if (game.press && !e.repeat) game.press(); else game.fire(); }
});

// ---------- Sair e voltar ao navegador ----------
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    view.held = false;
    if (mode === 'solo') { if (state === 'loading') home(); else pauseSolo(); }
    return;
  }
  if (!camera.on) return;
  keepAwake();
  if (!camera.lost) return;
  try { await camera.video.play(); } catch { /* reabre abaixo */ }
  if (camera.lost) openCamera().catch(() => hint('A câmera parou. Saia e entre de novo.', 5));
});
addEventListener('pagehide', () => { lobby.room?.send({ t: 'ping' }); if (mode === 'solo') pauseSolo(); });

// ---------- Laço ----------
function resize() {
  if (arena.hidden) return;
  // No computador a partida fica em uma coluna; no celular deitado ocupa a tela toda.
  arena.classList.toggle('landscape', innerWidth > innerHeight && matchMedia('(pointer:coarse)').matches);
  view.held = false; finger = null;
  view.w = arena.clientWidth; view.h = arena.clientHeight;
  view.aimX = view.w / 2; view.aimY = view.h / 2;
  hud.resizeHud(view.w, view.h); stage.resizeStage(view.w, view.h);
  if (!useCamera) hud.paintSkyline($('sky'), view.w, view.h);
}
addEventListener('resize', resize);

function paintClock() {
  $('timer').classList.toggle('golden', !!game.golden);
  const total = mode === 'duel' ? game.rules.seconds : SOLO.seconds, left = Math.ceil(game.left);
  $('timer').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  if (game.golden) $('timer').textContent = 'OURO';
  $('timebar').style.transform = `scaleX(${game.left / total})`;
}

function loop(now) {
  requestAnimationFrame(loop);
  if (state !== 'count' && state !== 'play') return;
  const real = Math.max(0, (now - prev) / 1000);
  prev = now;
  if (now > hintUntil) { $('hint').textContent = ''; hintUntil = Infinity; }
  if (state === 'count') {
    const n = Math.ceil(countdown);
    countdown -= real;
    if (countdown <= 0) { state = 'play'; $('count').textContent = ''; hintUntil = now + 2300; sfx.go(); if (mode === 'duel') say('Valendo!', 2); }
    else { if (n !== Math.ceil(countdown)) { $('count').textContent = Math.ceil(countdown); sfx.tick(); } return; }
  }
  // Solo limita o passo para não pular colisões; o duelo segue o tempo real, igual ao do adversário.
  const dt = mode === 'solo' ? Math.min(real, .08) : real;
  zoom += ((scoped ? 1 : 0) - zoom) * (1 - Math.exp(-dt * 18));
  if (scoped) { const to = game.zooms[scoped - 1]; view.zoomLevel = zoom < .05 ? to : view.zoomLevel + (to - view.zoomLevel) * (1 - Math.exp(-dt * 18)); }
  const mag = 1 + zoom * (view.zoomLevel - 1);
  (useCamera ? camera.video : $('sky')).style.transform = `scale(${mag})`;
  hud.clearHud();
  const result = game.frame(dt, zoom);
  paintClock();
  if (result === 'end') mode === 'duel' ? endRound() : finishSolo();
}

setupInstall();
soundUI();
$('best').textContent = best();
const invited = cleanCode(new URLSearchParams(location.search).get('sala'));
if (invited) openLobby(invited);
requestAnimationFrame(loop);
stage.loadWeapon(SOLO.levels[0].weapon).catch(() => {}); // adianta o carregamento; startSolo mostra o erro se falhar
