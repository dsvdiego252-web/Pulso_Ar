// Tudo que se ajusta para balancear o jogo fica aqui.

export const DUEL = {
  hp: 100,
  seconds: 180,       // duração da partida
  limit: 5,           // abates para vencer antes do tempo
  respawn: 5,         // segundos fora após ser abatido
  immunity: 2.5,      // proteção ao voltar
  shieldTime: 2.5,    // duração do escudo
  shieldCooldown: 14, // recarga do escudo
};

// tolerance: folga da mira, em fração da área analisada pela câmera.
// near: dano à queima-roupa; far: dano de longe. Só o canhão perde força com a distância.
export const WEAPONS = {
  pulse:   { name: 'Rifle de pulso', info: 'Rajada equilibrada',     near: 10, far: 10, head: 2, interval: .16, mag: 24, reload: 1.6, zoom: 1.6, tolerance: .03, auto: true },
  sniper:  { name: 'Precisão',       info: 'Longe, forte e lento',   near: 40, far: 40, head: 2.5, interval: 1.1, mag: 4, reload: 2.4, zoom: 2.6, tolerance: .008, auto: false },
  scatter: { name: 'Canhão',         info: 'Devastador de perto',    near: 34, far: 9,  head: 1.2, interval: .75, mag: 6, reload: 2,   zoom: 1.25, tolerance: .11, auto: false },
};

export const SOLO = {
  seconds: 60, hp: 100, damage: 20, interval: .19, zoom: 1.6,
};

export const DETECTOR = {
  minScore: .38,
  maxAge: 350,        // ms: detecção mais velha que isso não vale para acertar
  grace: 300,         // ms: um tiro pode ser confirmado pela análise seguinte
  nearSize: .62,      // altura do alvo, em fração da imagem, para contar como "perto"
};

// Alfabeto sem letras que se confundem (I, O, Q…).
export const ROOM = { prefix: 'pulso-ar-v3-', alphabet: 'ABCDEFGHJKLMNPRSTUVWXYZ', length: 5 };
export const VERSION = 3; // muda quando as mensagens entre aparelhos deixam de ser compatíveis
// Servidores públicos de mensagens usados quando a ligação direta não abre. Ao mudar, ajuste a CSP
// em index.html e vercel.json.
export const RELAYS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
