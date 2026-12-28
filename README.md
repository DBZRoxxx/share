# Tavernly

App desktop para Windows para jogar RPG de mesa com os amigos: voz, vídeo, tela compartilhada (Full HD, com áudio), dados, fichas e mapa. Sem conta: cria a sala, manda o link, pronto.

> Antes se chamava **Share**. O nome antigo continua nos identificadores internos (`Share.exe`, a pasta `%APPDATA%\Share`, o link `share://`, o `appId` e os pacotes `@share/*`), para que as instalações, os atalhos, os dados e os convites que já existem continuem funcionando.

- Tela em até **1920×1080 @ 60 fps** (modo _Movimento_) ou 30 fps com texto nítido (modo _Nitidez_)
- **Áudio do que está sendo compartilhado, sem eco**: ao compartilhar uma janela, só o som daquele app vai junto; ao compartilhar a tela inteira, vai todo o som do PC menos o próprio Tavernly (Windows 11 / build ≥ 20348)
- Câmera em 1080p, microfone opcional
- Várias telas ao mesmo tempo: grade automática, modo destaque, tela cheia e **abrir em outra janela** (bom para 2 monitores)
- Lista de quem está na sala, volume individual por tela/pessoa, estatísticas de vídeo
- **Chat da sala** com emojis (busca em português), GIFs, prints (cole com `Ctrl+V`) e arquivos de até 100 MB; reações, respostas citando a mensagem, editar e apagar. O histórico e os anexos ficam guardados por 7 dias depois da última mensagem, mesmo com a sala vazia
- **Música e watch party (YouTube e Spotify)**: na aba _Música_, cole o link de um vídeo ou playlist do YouTube, ou de uma música, álbum ou playlist pública do Spotify (sem login nem Premium: toca a versão do YouTube), e escolha **Só áudio** (um player pequeno aparece no canto da tela de todos) ou **Áudio e vídeo** (abre uma watch party no palco, como uma tela compartilhada, com destaque e tela cheia). Toca para todos ao mesmo tempo; qualquer um pausa, pula, volta, arrasta a barra ou mexe na fila, e o volume de cada um é só dele. Quem entra no meio cai na mesma música e no mesmo ponto, e a música continua se quem começou sair — mesmo que sobre uma pessoa só na sala, inclusive quando o app dela atualiza ou a conexão cai
- **Painel de sons**: em qualquer voz ou mesa de um Portal, o botão de ondas na barra abre os sons do Portal e os 14 sons padrão do app (buzina, ba dum tss, aplausos, grilos, trombone triste…); um clique toca para todos na chamada e o emoji do som aparece no quadro de quem tocou. Qualquer membro sobe áudios próprios, como os MP3 do MyInstants (MP3, OGG, WAV, WebM, M4A ou FLAC, até 10 s e 2 MB, até 60 por Portal; de um áudio mais longo ou mais pesado, escolhe o trecho e o app envia só ele), com nome, emoji e volume; quem adicionou ou um admin edita e apaga. Cada som tem um botão de prévia (🎧) para ouvir só para si antes de tocar para todos. Cada um tem o próprio volume do painel, pode desligá-lo, parar o que está tocando — e não ouve os sons de quem silenciou
- **Perfil ao passar o mouse**: parar o mouse sobre a foto ou o nome de alguém (no chat, nos membros do Portal, em quem está na voz, nos amigos e na mesa) mostra o cartão do perfil, como no Discord: banner, status, bio, desde quando é membro e Portais em comum. Se a pessoa está num canal de voz que você vê, o cartão diz qual; se está transmitindo a tela, mostra uma prévia — ao vivo quando você está na mesma chamada, senão o último quadro (atualizado a cada 20 s). Clicar na prévia entra na voz para assistir
- **Notificações e sons**: cada mensagem do chat (respostas incluídas) e cada reação a uma mensagem **sua** avisa com um som curto — reações entre outras pessoas não notificam — notificação do Windows quando o Tavernly está na bandeja, minimizado ou atrás de outras janelas, e aviso dentro do app quando o chat está fechado. Entrada e saída de pessoas também tocam um som para todos. Tudo configurável (por usuário, vale para todas as salas) na engrenagem do topo
- **Microfone desligado à vista**: selo vermelho no avatar de quem está sem microfone e ícone ao lado do nome na aba Pessoas, para todos
- **Fechar não sai da sala**: o Tavernly continua rodando na bandeja do Windows (perto do relógio), com câmera e tela no ar
- **Suas salas**: a tela inicial lista as salas que você criou e as recentes, com quantas pessoas estão dentro de cada uma agora (atualiza sozinho); clicar entra na sala
- **Salas privadas com senha**: a senha fica no servidor só como hash; quem entra uma vez pode marcar "Lembrar neste computador" (o app guarda uma chave da sala, nunca a senha). Só quem criou a sala troca ou tira a senha, de dentro da sala; trocar a senha invalida as chaves lembradas
- **Salas com nome** (até 45 caracteres), definido ao criar e editável por quem está na sala — todos veem a mudança na hora; o nome aparece também nas salas recentes e na página do convite
- Link de convite que abre direto no app (`share://`), instalador sem pedir admin
- **Atualização sem sair da sala**: atualizações só de interface são aplicadas sem reiniciar (a tela recarrega e você volta para a sala em ~2 s, com câmera, mic, tela e chat); as completas reiniciam e também voltam sozinhas para a sala. Dá para adiar para quando sair da sala. O app procura versões novas ao abrir, a cada 30 min e sempre que você volta para a janela (ex.: pela bandeja); o botão ⟳ no topo procura na hora.

## Arquitetura

```
apps/desktop   Electron + React + TypeScript + Tailwind (electron-vite)
apps/web       Next.js na Vercel: landing/download, página de convite /r/<id>, APIs /api/token, /api/gifs e /api/chat
packages/shared  IDs de sala, parse de links, schema do token e protocolo do chat (zod)
```

A mídia passa pelo **LiveKit Cloud** (SFU): cada pessoa envia a tela uma vez e o servidor distribui, mandando para cada um só a resolução que o tile dele precisa (simulcast + adaptive stream). A Vercel gera os tokens de acesso e faz de proxy para a API de GIFs do [KLIPY](https://klipy.com) (a chave fica só no servidor).

### Como funciona o chat

É _local-first_: o que você envia aparece na hora, fica salvo no IndexedDB do app e segue por dois caminhos ao mesmo tempo — pelo data channel do LiveKit (os outros recebem em tempo real) e por uma fila de envio para o servidor, que tenta de novo sozinha se a internet cair (a mensagem mostra um relógio até o servidor confirmar, depois ✓). Ao abrir a sala, o app mostra o que já tinha guardado e busca no servidor só o que é novo.

- **Mensagens:** um log de eventos por sala no **Upstash Redis** (São Paulo). Reações, edições e exclusões são eventos sobre a mensagem original; o servidor confere que só o autor edita ou apaga. Tudo expira 7 dias depois da última mensagem.
- **Anexos:** vão direto do app para um store **privado do Vercel Blob** (São Paulo, `gru1`), com upload em partes; a API só assina o envio e entrega links de download que valem 15 minutos. Os arquivos são apagados 7 dias após o envio (ou quando a mensagem é apagada).
- **Acesso:** sem contas — a API aceita o mesmo token do LiveKit que dá entrada na sala, então só quem está na sala lê e escreve o chat dela.

### Como funciona a música

Nada de áudio é baixado ou retransmitido: cada app toca o vídeo no **player oficial do YouTube** e a sala só combina o que tocar e onde, pelo data channel do LiveKit (tópico `share.music`). Um participante é o _host_ da música: recebe os comandos de todos (tocar, pausar, pular, adicionar…), aplica e manda o estado novo para a sala, mais um aviso de posição a cada 5 s enquanto toca. Cada app compara com a própria posição e corrige se passar de 1,5 s de diferença. Quem entra pede o estado ao host; se o host sai, quem tem a menor identidade assume com a cópia que já tinha (se ninguém ouviu o host sair, quem sobrou percebe no próximo aviso e assume também). Antes de uma atualização ou quando a conexão cai, o app guarda o que estava tocando; ao voltar, se ninguém na sala responde com a música, ele retoma de onde ela estaria agora.

- **Player:** o YouTube não toca embutido numa página `file://` (de onde o app carrega), então o player fica em `/player.html` no site e o app o embute num iframe, conversando por `postMessage`.
- **Títulos e playlists:** `/api/music/<sala>/resolve` consulta a YouTube Data API (exige o token da sala, como o chat) e tira da lista o que é privado ou não pode ser tocado fora do YouTube. Uma playlist inteira custa ~9 das 10 000 unidades grátis por dia. Link de vídeo dentro de playlist toca a playlist a partir dele; mixes automáticos (`list=RD…`) tocam só o vídeo.
- **Links do Spotify:** a mesma rota lê nome, artistas e duração na página pública de embed do Spotify e procura cada música no YouTube (`lib/spotify.ts` e `lib/youtube-match.ts`), escolhendo pela duração, pelo título e pelo artista; o que não tem correspondência fica de fora. Só as três primeiras são procuradas ao colar o link; as outras entram na fila sem vídeo e o host pede o da atual e o das duas próximas (`/api/music/<sala>/match`) conforme a fila anda. Na fila aparecem o nome e o artista do Spotify, com o ícone. Os vídeos achados ficam até 30 dias no Redis (`music:spotify:v2`), então repetir uma música não busca de novo.

### Como funciona o painel de sons

Os arquivos ficam no **Blob privado** (`sounds/<portal>/<som>/`), registrados na tabela `portal_sounds`; o app pede URLs assinadas (12 h) e baixa os sons do Portal em segundo plano ao entrar na voz. Tocar um som não passa pelo microfone: o app manda só o id do som pelo data channel do LiveKit (tópico `share.soundboard`) e cada participante toca a própria cópia, com o volume do som × o volume do painel dele. Assim a supressão de ruído não come o som e silenciar alguém também silencia os sons dessa pessoa. Os sons padrão não são arquivos: cada um é uma receita de WebAudio (`soundboard/builtin-sounds.ts`) que o app renderiza na primeira vez com um `OfflineAudioContext` e uma semente fixa, então soam iguais em todos os computadores, sem download nem licença de terceiros; no data channel eles vão como `share:<nome>`. Um áudio enviado acima de 10 s (ou 2 MB) é cortado no app no trecho escolhido e sobe como WAV mono de 16 bits. Para ninguém inundar a chamada, cada pessoa toca no máximo 3 sons a cada 5 s — o app de quem envia respeita o limite, e o de quem recebe confere de novo.

### Como funciona a prévia da transmissão

Enquanto alguém compartilha a tela numa voz ou mesa de um Portal, o app tira um quadro do vídeo a cada 20 s (WebP de 480 px, ~20 KB) e envia para `/api/channels/<canal>/stream-preview`, que guarda só o último no **Upstash Redis** por 70 s; parar de compartilhar apaga na hora. Quem passa o mouse sobre a pessoa busca o quadro na mesma rota, que só responde a quem vê o canal (as mesmas regras de Classe da lista de quem está na voz). Quem está na mesma chamada não usa a miniatura: o cartão mostra a própria trilha de vídeo do LiveKit.

### Como funcionam as atualizações

Cada release publica, além do instalador, um `hot.json` e um `renderer-<versão>.asar` (a interface). O build grava em `out/shell.json` um hash do processo principal, do preload, do Electron e dos módulos nativos. Se o hash de uma release nova é igual ao do app instalado, só a interface mudou: o app baixa o `.asar`, confere o sha512 e o carrega no lugar da interface embutida, sem reinstalar. Se a interface nova não sinalizar que iniciou em 20 s, o app volta para a embutida e nunca mais tenta aquela versão. Quando o hash muda, vale o instalador completo (electron-updater). Em ambos os casos o app salva a sala, câmera, mic, tela e chat antes, e volta para eles depois.

## Colocando no ar (uma vez)

1. **LiveKit Cloud** — crie um projeto em <https://cloud.livekit.io> e pegue `URL`, `API Key` e `API Secret` (Settings → Keys).
2. **Vercel** — importe este repositório, defina **Root Directory = `apps/web`** e cadastre as variáveis:
   - `LIVEKIT_URL` (ex.: `wss://seu-projeto.livekit.cloud`)
   - `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
   - `GITHUB_REPO` = `DBZRoxxx/share` (de onde a landing pega o instalador)
   - `KLIPY_API_KEY` — chave da API de GIFs ([partner.klipy.com](https://partner.klipy.com/api-keys)); sem ela o chat funciona, só os GIFs ficam desativados
   - `YOUTUBE_API_KEY` — chave da **YouTube Data API v3** ([Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com) → ativar a API → _Credenciais_ → _Criar chave de API_; dá para restringi-la só à YouTube Data API). Sem ela a aba Música avisa que não está configurada
   - `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` — opcionais, de um app em [developer.spotify.com](https://developer.spotify.com/dashboard) (a conta dona precisa de Premium). Leem playlists públicas do Spotify inteiras, até 500 músicas; sem elas entram só as 100 primeiras
   - Em _Storage_, crie um **Upstash for Redis** (região São Paulo) e um **Blob store privado** (região `gru1`) ligados ao projeto — eles cadastram `KV_REST_API_URL`, `KV_REST_API_TOKEN` e `BLOB_READ_WRITE_TOKEN`. Pela CLI: `vercel integration add upstash/upstash-kv -m primaryRegion=gru1` e `vercel blob create-store share-chat-files --access private --region gru1`. As functions rodam em `gru1` (`apps/web/vercel.json`)
3. **GitHub** — o repositório precisa ser **público** (para o download e o auto-update funcionarem sem token). Em _Settings → Secrets and variables → Actions → Variables_, crie `SHARE_WEB_URL` com a URL da Vercel (ex.: `https://share-xyz.vercel.app`).
4. **Lançar uma versão** — crie e envie uma tag:
   ```bash
   git tag v0.1.0 && git push origin v0.1.0
   ```
   O workflow `Release` gera `Share-Setup-0.1.0.exe` e o pacote de interface, sobe tudo num rascunho e só então publica no GitHub Releases. A landing passa a oferecer o download e os apps instalados mostram o botão **Atualizar**.

> **Aviso do Windows (SmartScreen):** o instalador ainda não é assinado, então na primeira instalação aparece "O Windows protegeu o computador". É só clicar em **Mais informações → Executar assim mesmo**. Para remover o aviso, dá para ativar o Azure Trusted Signing (~US$10/mês) — o `electron-builder.yml` e o workflow já têm os campos comentados.

## Desenvolvimento

Requisitos: Node 22+, Windows 10/11.

```bash
npm install
cp apps/web/.env.example apps/web/.env.local   # preencha com as chaves do LiveKit
npm run dev:web        # http://localhost:3000 (landing + /api/token)
npm run dev:desktop    # abre o app (usa http://localhost:3000 por padrão)
npm run dev:desktop:2  # segunda instância isolada, para testar uma chamada na mesma máquina
```

Para o app de desenvolvimento apontar para outro servidor, crie `apps/desktop/.env.local` com `VITE_SHARE_WEB_URL=...`.

| Comando                                           | O que faz                                          |
| ------------------------------------------------- | -------------------------------------------------- |
| `npm run lint` / `npm run typecheck` / `npm test` | ESLint, TypeScript e testes (Vitest)               |
| `npm run dist`                                    | gera o instalador local em `apps/desktop/release/` |
| `npm run build:web`                               | build de produção do site                          |

Atalhos na sala: `Ctrl+Shift+S` compartilhar/parar tela · `Ctrl+Shift+V` câmera · `Ctrl+Shift+M` microfone · `Ctrl+Shift+C` chat · `Ctrl+Shift+P` música · `Ctrl+Shift+L` grade/destaque · duplo clique num vídeo destaca (e, se já destacado, tela cheia).

### Problemas conhecidos

- **Windows 10 (build < 20348)** não suporta captura de áudio por processo. Lá o app cai para o áudio do sistema inteiro, que inclui as vozes da chamada/Discord (eco para os outros). O seletor de tela avisa quando isso acontece.
- **Compartilhar a tela inteira** envia todo o som do PC exceto o Tavernly — inclusive o Discord, se a voz estiver lá. Para não vazar, compartilhe a **janela** do jogo/app.
- **Builds no Git Bash**: o Vite enxerga o drive como `d:` e `D:` e duplica módulos (renderer maior e hash de shell diferente). Gere instaladores/pacotes pelo PowerShell (o CI já faz assim).
- **Atualização rápida x completa:** tudo o que o processo principal (`src/main`) e o preload importam, mais a pasta `resources/` (ícones da bandeja e da janela), entra no hash de shell; mudar qualquer coisa ali transforma a release numa atualização completa. Por isso o main importa só `@share/shared/room` (`room.ts`) — mexer nesse arquivo também conta. Desde a v0.4 o resto de `packages/shared` pode mudar à vontade.
- **`next build` com Turbopack falha no Windows** (`ModuleGraph::from_graphs_inner was canceled`); na Vercel (Linux) funciona. Para testar o build localmente use `npx next build --webpack`.
- **Builds de teste empacotados** (`release/win-unpacked`): rode sempre com `--multi-instance --profile=<nome>`. Assim eles não se registram no Windows (link `share://`, atalhos, nome das notificações, ID do app) e não tomam o lugar do Tavernly instalado.
- Para testar atualizações localmente, aponte o app para uma pasta com `hot.json` + `.asar`: `$env:SHARE_UPDATE_FEED="C:\pasta\release-hot"` antes de abrir o `Share.exe` de `release/win-unpacked`.
- Rodando a partir do terminal de extensões do VS Code, a variável `ELECTRON_RUN_AS_NODE=1` pode estar definida e faz o Electron abrir como Node puro. Rode `unset ELECTRON_RUN_AS_NODE` (bash) antes de `npm run dev:desktop`.
- **Música "só áudio"** esconde o vídeo do player do YouTube. As regras do player embutido pedem o vídeo visível; para um app entre amigos o risco é baixo (nada é baixado e as propagandas continuam), mas fica registrado. Propagandas do YouTube aparecem para cada pessoa e não dá para pulá-las, porque o player não recebe cliques (play, pausa e posição passam pela sala).
- **Links do Spotify** dependem de duas páginas que não são APIs oficiais (o embed do Spotify e a busca do site do YouTube): podem mudar ou bloquear o servidor sem aviso, e aí só esses links param. A busca do YouTube recusou pedidos (`403`) depois de umas 300 em poucos minutos, por isso as músicas são procuradas aos poucos; quando recusa, o servidor a deixa quieta por 10 min e usa a busca oficial (~100 por dia). Se as duas falham, a sala pausa e tenta de novo ao apertar tocar. Quem está numa versão do app sem isso não recebe filas com músicas do Spotify ainda não procuradas. As políticas do Spotify também restringem integrar o conteúdo dele com outro serviço. Playlists privadas não funcionam, listas entram só até a 100ª música e algumas podem tocar em outra versão.
- **Custos:** várias telas 1080p para 6–10 pessoas consomem banda rápido. Acompanhe o uso no painel do LiveKit Cloud; se passar do plano gratuito, dá para hospedar o LiveKit numa VPS própria trocando só `LIVEKIT_URL` e as chaves na Vercel (passo a passo para a Oracle Cloud grátis em [docs/livekit-oracle.md](docs/livekit-oracle.md)).
