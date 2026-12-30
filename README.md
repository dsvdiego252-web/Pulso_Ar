# Pulso AR

Laser tag em realidade aumentada no navegador do celular. Dois jogadores se enfrentam apontando a câmera um para o outro, sem instalar nada.

## Modos

- **Times, até 2 contra 2:** até quatro celulares na mesma sala, também em 2 contra 1. Quem cria monta os times. Vence a rodada o time com 5 abates primeiro ou mais abates em 90 segundos. Tiro no parceiro não conta.
- **Duelo 1 contra 1:** um jogador cria a sala, o outro entra pelo QR, pelo link ou pelo código. Melhor de 3 rodadas: vence a rodada quem fizer 3 abates primeiro ou tiver mais em 75 segundos.
- **Solo com câmera:** drones cercam o jogador por 60 segundos. Gire o celular para mirar.
- **Treino:** o mesmo solo, sem câmera, tocando nos drones.

No duelo há quatro armas iniciais, munição com recarga, luneta, escudo e dano por região: pernas metade, tronco normal, cabeça mais. Com o campo escaneado, munição, escudos e outras armas são achados no local, e o botão TROCAR alterna as armas. As armas raras (`FIELD.rare`) são anunciadas aos dois jogadores.

A partida é melhor de 3 rodadas (`series.js`): 3 abates ou 75 segundos cada, com ponto de ouro no empate. O anfitrião comanda e avisa o convidado. Os efeitos de acerto por arma ficam em `impact.js`, e o locutor (`voice.js`) usa a voz em português do próprio aparelho.

O jogo funciona com o celular em pé ou deitado, e dá para virar no meio da partida. No Android, `turn.js` gira a tela pelo sensor mesmo com a rotação automática desligada; o iPhone não permite isso.

Dá para instalar como aplicativo: botão **Instalar no celular** na tela inicial (no iPhone, Compartilhar > Adicionar à Tela de Início). Com internet, `sw.js` sempre busca o código mais novo; sem internet, o treino e o solo continuam funcionando.

## Armas

Os modelos vêm do pacote Pulso-Arsenal (`assets/Pulso-Arsenal.blend` e `.py`). Quatro são escolhidas na sala; Eclipse e Supernova só aparecem escondidas no campo; no solo, as seis vêm em progressão. Dano e cadência ficam em `config.js`, e a aparência em `arsenal.js`. Para trocar os modelos: `node scripts/weapons.mjs <pasta com os GLB>`.

## Rodar no computador

Não há etapa de compilação. Com o Node 20 ou mais novo:

```bash
npm start
```

Abra http://localhost:5173. No celular, a câmera só funciona em endereço **https**, então use a versão publicada.

## Publicar

- **GitHub Pages:** em *Settings > Pages > Source*, escolha *GitHub Actions*. A cada envio, `.github/workflows/pages.yml` testa e publica.
- **Vercel:** importe o repositório; `vercel.json` já traz a configuração.

## Como funciona

| Arquivo em `public/js` | Função |
| --- | --- |
| `config.js` | Dano, tempos, armas e alcance: o balanceamento fica todo aqui |
| `main.js` | Estados da tela, comandos e laço do jogo |
| `lobby.js`, `net.js`, `relay.js` | Sala, convite, conexão entre os aparelhos e reconexão |
| `duel-rules.js` | Regras do duelo, sem tela nem rede |
| `duel.js`, `solo.js` | Os dois modos de jogo |
| `detector.js`, `detector-worker.js`, `aim.js` | Detecção de pessoas e decisão de acerto |
| `stage.js`, `weapon-model.js`, `hud.js` | Cena 3D, arma e efeitos |
| `camera.js`, `audio.js`, `dom.js` | Câmera, sensores, som e utilidades |

**Acerto.** Um modelo EfficientDet-Lite0 roda no próprio aparelho e localiza pessoas no centro da imagem. Se a mira está sobre uma delas, o tiro é enviado ao adversário, que desconta a própria vida. O jogo reconhece *uma pessoa*, não *quem* ela é: joguem só os dois na área.

**Rede.** A sala usa duas vias ao mesmo tempo. A preferida é a ligação direta entre os celulares (WebRTC), apresentada pelo servidor público do [PeerJS](https://peerjs.com). Se a rede impedir, a partida segue por retransmissão em servidores MQTT públicos (`relay.js`), cifrada com uma chave derivada do código da sala. São serviços gratuitos, sem garantia de disponibilidade; para muitos jogadores, vale hospedar os próprios (`RELAYS` em `config.js`, `endpoints` em `net.js` e a CSP em `vercel.json` e `index.html`).

**Quem é o adversário.** Antes do duelo, cada um escaneia o outro por quatro lados (`person-scan.js`). `appearance.js` resume as cores por faixa do corpo, sem usar o rosto nem guardar imagem, e `identity.js` decide qual pessoa vale como alvo. No 1 contra 1 o resumo fica só no aparelho; em times ele vai para os celulares da mesma sala, para cada pessoa ser escaneada uma vez só. Some ao sair da sala. `DETECTOR.same` ajusta o rigor. Em vídeos reais de rua, com a luz alterada, o limiar 0,72 aceitou a pessoa certa em 92% dos quadros e outra pessoa em 6%. Roupas parecidas ainda confundem. O escaneamento exige o corpo inteiro: com o corpo cortado, o acerto medido caía de 93% para 34%. Quando a borda da imagem corta alguém na partida, `aim.js` estima a altura que falta, e `detector.js` aproxima ou afasta a área analisada conforme a distância.

**Times.** Quem cria a sala fica no centro: os convidados falam só com ele, que repassa aos demais (`net.js`). Cada celular manda na própria vida, e o placar é a soma de abates de cada lado (`TEAM`, no `config.js`). Se um convidado cai, os outros continuam; se quem criou a sala sai, a partida acaba. Na dúvida entre um adversário e o parceiro (`TEAM.margin`), o tiro não conta. A sala avisa quando duas roupas de times opostos se confundem (`TEAM.alike`).

**Parte do corpo à mostra.** A detecção de pessoas não vê um braço sozinho. Quando um tiro sai sem alvo, `limbs.js` separa pele e roupa do fundo em volta da mira e confere as cores com o adversário escaneado. Vale como tiro de raspão, com metade do dano, e só até 15 segundos depois de ele ter sido visto. Pele sozinha não diz de quem é. Os ajustes ficam em `LIMB`, no `config.js`.

**Sala em passos.** Arma, adversário e itens escondidos vêm antes de “Estou pronto”. Enquanto um escaneia, o celular do outro mostra e fala para que lado virar; só um escaneia por vez.

**Campo de batalha (protótipo).** Quem cria a sala pode escanear o local. `places.js` guarda de 4 a 15 lugares como pontos marcantes da imagem (FAST + BRIEF, conferidos por geometria), sem mapa 3D. O resumo numérico vai ao outro celular (`field.js`); fotos e vídeo não são guardados nem enviados. O anfitrião sorteia e entrega os itens (`items.js`). O reconhecimento só funciona perto do ponto e do ângulo filmados; por isso, um item que ninguém acha se solta (`Loose`, em `places.js`) e aparece na próxima cena nova que um jogador olhar. O item é uma caixa presa ao chão pelo sensor de movimento (`ground.js`), pega com a mira e o botão da mão. Os ajustes ficam em `FIELD`, no `config.js`. Com campo, munição e escudos são limitados. Não reconhece paredes lisas, mudanças fortes de luz nem ângulos muito diferentes do gravado.

**Privacidade.** As imagens da câmera nunca saem do aparelho. A política de segurança da página (em `index.html` e `vercel.json`) só libera conexões com o próprio site e com os servidores da sala, e `local-only.js` bloqueia a telemetria da biblioteca de visão.

## Testes

```bash
npm install
npm test
npm run test:e2e
```

O segundo comando testa regras e mira. O terceiro abre navegadores reais com câmeras falsas e joga partidas completas; precisa de Playwright com Chromium e de ffmpeg.

## Modelo do drone e bibliotecas

`assets/Pulso-AR-Drone1.blend` é o original editável. Depois de alterá-lo, gere o arquivo do jogo:

```bash
pip install bpy && python scripts/export-drone.py
```

`public/vendor` é gerado por `npm run vendor` a partir das versões do `package.json`. Ao trocar uma versão, atualize também o nome do arquivo nos `import`.

Terceiros: three.js, PeerJS e qrcode-generator (MIT); MediaPipe Tasks, EfficientDet-Lite0 e Selfie Multiclass (Apache 2.0).
