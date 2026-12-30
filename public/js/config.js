// Tudo que se ajusta para balancear o jogo fica aqui.

export const DUEL = {
  hp: 100,
  rounds: 3, wins: 2, // melhor de 3: quem vence 2 rodadas leva a partida
  seconds: 75,        // duração da rodada
  limit: 3,           // abates para vencer a rodada antes do tempo
  golden: 25,         // empate no tempo: segundos de ponto de ouro, em que o próximo abate decide
  pause: 6,           // intervalo entre rodadas
  respawn: 5,         // segundos fora após ser abatido
  immunity: 2.5,      // proteção ao voltar
  shieldTime: 2.5,    // duração do escudo
  shieldCooldown: 14, // recarga do escudo
};

// Times: até 2 contra 2. O resto das regras vem de DUEL.
export const TEAM = {
  size: 2,       // jogadores por time
  seconds: 90,   // duração da rodada
  limit: 5,      // abates do time para vencer a rodada
  margin: .04,   // quanto alguém precisa parecer mais com o adversário do que com o parceiro; na dúvida o tiro não conta
  alike: .74,    // semelhança a partir da qual o jogo avisa que duas roupas se confundem
};

// tolerance: folga da mira, em fração da área analisada pela câmera; spread: a mesma folga desenhada na tela.
// zooms: aproximações do botão MIRA. head: quanto o dano multiplica na cabeça (nas pernas vale LEGS).
// near: dano à queima-roupa; far: dano de longe. burst: tiros por toque; pause: espera entre rajadas.
// item: só aparece escondida no campo. Toda arma achada vale até o jogador ser abatido.
export const WEAPONS = {
  spark:   { name: 'Faísca',    info: 'Leve, recarga rápida',  near: 17, far: 17, head: 2, interval: .27, mag: 12, reload: 1.1, zooms: [1.8, 3.2], tolerance: .035, spread: 0, auto: false },
  ion:     { name: 'Íon',       info: 'Rajadas de três',       near: 12, far: 12, head: 2, interval: .09, burst: 3, pause: .4, mag: 24, reload: 1.7, zooms: [1.8, 3.2], tolerance: .03, spread: 0, auto: true },
  vortex:  { name: 'Vórtice',   info: 'Devastadora de perto',  near: 34, far: 9, head: 1.6, interval: .6, mag: 6, reload: 2, zooms: [1.4, 2.5], tolerance: .11, spread: 22, auto: false },
  prism:   { name: 'Prisma',    info: 'Longe, forte e lenta',  near: 34, far: 40, head: 2.5, interval: 1.1, mag: 4, reload: 2.4, zooms: [2.6, 5], tolerance: .008, spread: 0, auto: false },
  eclipse: { name: 'Eclipse',   info: 'Achada no campo',       near: 50, far: 36, head: 1.5, interval: .7, mag: 8, reload: 2.2, zooms: [1.6, 3], tolerance: .1, spread: 20, auto: false, item: true },
  nova:    { name: 'Supernova', info: 'Achada no campo',       near: 60, far: 60, head: 1.5, interval: .9, mag: 5, reload: 2.6, zooms: [1.8, 3.2], tolerance: .15, spread: 32, auto: false, item: true },
};
export const LEGS = .5;       // parte do dano que vale nas pernas e em um braço à mostra
export const BASIC = 'spark'; // usada quando a arma pedida não existe

export const FIELD = {
  min: 4, max: 15,    // lugares para esconder itens
  first: 4,           // segundos até o primeiro item
  every: 12,          // segundos para repor um item pego
  near: .4, close: 3, // distância aceita: tamanho do lugar na imagem em relação ao gravado
  // Item que ninguém achou se solta do lugar e aparece na próxima cena nova que o jogador olhar.
  loose: { after: 7, every: 5, aside: [.5, .95] }, // segundos até se soltar e entre aparições; quanto fica para o lado de onde o jogador olha (radianos)
  keep: 9,            // segundos que o item fica no chão sem o lugar ser reconhecido de novo
  calm: 2,            // segundos sem combate antes de um item novo aparecer
  ground: { distance: 2.2, eye: 1.35, box: .3 }, // metros: distância do item, altura do celular e tamanho da caixa
  focal: .77,         // distância focal da câmera em relação ao lado maior da imagem
  life: 50, mags: 2,  // vida e pentes de cada item (arma rara recebe só 1 pente)
  reserve: 2,         // pentes no começo; acabou, só achando munição ou outra arma
  shields: 1,         // escudos no começo; os outros são achados no campo
  kinds: { life: 3, ammo: 4, shield: 3, spark: 1, ion: 1, vortex: 1, prism: 1 }, // chance de cada item
  // Arma rara: uma por vez, anunciada aos dois jogadores.
  rare: { kinds: ['eclipse', 'nova'], first: 12, every: 25 },
};

export const SOLO = {
  seconds: 60, hp: 100, damage: 20, zooms: [1.6, 2.6],
  // Progressão: a arma melhora com os abates. blast: alcance da explosão, em pixels.
  levels: [
    { kills: 0, weapon: 'spark', interval: .19, blast: 0 },
    { kills: 4, weapon: 'ion', interval: .14, blast: 0 },
    { kills: 9, weapon: 'vortex', interval: .24, blast: 70 },
    { kills: 15, weapon: 'prism', interval: .14, blast: 50 },
    { kills: 22, weapon: 'eclipse', interval: .24, blast: 120 },
    { kills: 30, weapon: 'nova', interval: .28, blast: 190 },
  ],
};

export const DETECTOR = {
  minScore: .38,      // certeza mínima de que é uma pessoa
  faint: .2,          // de longe ou tremida: vale só se as cores forem do adversário
  maxAge: 350,        // ms: detecção mais velha que isso não vale para acertar
  grace: 300,         // ms: um tiro pode ser confirmado pela análise seguinte
  same: .72,          // semelhança mínima com o adversário escaneado (0 a 1): menor aceita mais, maior confunde menos
  keep: .12,          // folga de semelhança para quem já vinha sendo reconhecido
  guess: .06,         // semelhança a mais exigida de quem aparece só em parte
  boost: 2.2,         // quanto a análise pode aproximar além do que a tela mostra, para achar quem está longe
  nearSize: .62,      // altura do alvo, em fração da imagem, para contar como "perto"
};

// Tiro em parte do corpo à mostra, com o resto escondido.
export const LIMB = {
  memory: 30,         // segundos desde que o adversário foi visto; depois disso, não procura mais
  stranger: .65,      // pedaço de pessoa perto da mira com semelhança menor que esta é de outra
  wary: 700,          // ms sem raspão depois de ver outra pessoa perto da mira
  sure: .35,          // quanto a mira precisa estar sobre pele ou roupa (0 a 1)
  slack: 10,          // folga em volta da mira, em pontos de uma imagem de 256
  same: .7,           // quanto da roupa precisa ter as cores do adversário (0 a 1)
  hold: 700,          // ms que um braço visto continua valendo depois da resposta
  wait: 1500,         // ms que um tiro espera a confirmação
  still: .05,         // giro do celular (radianos) que desfaz um braço visto
  gap: 250,           // ms de descanso entre uma procura e outra
};

// Alfabeto sem letras que se confundem (I, O, Q…).
export const ROOM = { prefix: 'pulso-ar-v3-', alphabet: 'ABCDEFGHJKLMNPRSTUVWXYZ', length: 5 };
export const VERSION = 11; // muda quando as mensagens entre aparelhos deixam de ser compatíveis
// Servidores públicos de mensagens usados quando a ligação direta não abre. Ao mudar, ajuste a CSP
// em index.html e vercel.json.
export const RELAYS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
