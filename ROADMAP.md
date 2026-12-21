# Roadmap

A prioridade é ter um launcher local no Odin que substitua o ES-DE no dia a dia. O servidor e o sync de saves vêm depois, em cima dele.

## 0.1: protótipo de risco (concluída)

- [x] Abrir um jogo no RetroArch por intent
- [x] Perceber quando o jogador volta ao app e medir o tempo de sessão
- [x] Encontrar o save `.srm` do jogo
- [x] Receber os botões do controle na WebView
- [x] Servidor com envio de saves, hash base e resposta `409` em conflito
- [x] APK de teste gerado pelo GitHub Actions

## 0.2: launcher local no Odin (concluída)

Pronta quando dá para deixar o ES-DE de lado: escolher um jogo do SD no controle e abrir em poucos segundos.

As ROMs ficam no cartão SD na pasta `games`, com uma subpasta por sistema nos nomes do ES-DE (`games/snes`, `games/psx`...), e as mídias que o ES-DE já baixou ficam na memória interna, em `ES-DE/downloaded_media`.

1. [x] Teste de risco: ler o SD, ler as mídias do ES-DE e abrir um jogo de PS1 no DuckStation ([resultado](docs/android.md#resultado-do-teste-no-odin-3-28112026))
2. [x] Scanner local: varrer `games/<sistema>`, juntar discos (`.m3u` e `(Disc N)`) e guardar a última leitura para abrir na hora
3. [x] Ligar cada ROM à capa, ao print, ao fanart, ao vídeo e ao gamelist do ES-DE (sem mídia, um cartão com o nome)
4. [x] Telas do protótipo: carrossel de sistemas e grade com o painel do jogo, tudo no controle, com fotos dos consoles
5. [x] Lançamento: RetroArch com o core certo (trocável nas configurações) e DuckStation para psx
6. [x] Volta ao app no jogo em foco, com último jogado e tempo de sessão
7. [x] Favoritos, ordem, filtros de gênero e década, jogos escondidos e pulo por letra
8. [x] Extras do jogo (manual, artes e pasta própria), prévia em vídeo com som, proteção de tela e sons de navegação
9. [x] Iserlohn como tela inicial do Android

Fora da 0.2: servidor, sync, download de jogos, scraper próprio e Explorar.

Faltam só confirmar no Odin: a tela inicial (HOME) e os cores alternativos das configurações.

## 0.3: artes próprias e coleções (concluída)

1. [x] Scraper próprio, sem depender do ES-DE: capas, prints e telas de título do libretro (sem chave), ScreenScraper (tirado na 0.4) e SteamGridDB com as credenciais nas Configurações. As artes ficam na memória do app e passam na frente das do ES-DE
2. [x] Fanart de fundo (grade e detalhes) e capas na proporção de cada console
3. [x] Coleções: automáticas (Jogados recentemente, Todos os jogos) e criadas por você, pelo menu do Start
4. [x] Telas do protótipo: Abrindo o jogo (4), Fim da sessão (5), Detalhes do jogo (3), Biblioteca e sistema vazios (17a, 17b), Primeiro uso (10) e Abertura (19a)
5. [x] Cada sessão fica guardada (números da semana) e os save states do RetroArch aparecem nos detalhes

Enquanto o servidor não chega (0.5), o que essas telas falam de servidor e sync aparece como o equivalente local ("Só neste aparelho", sem o passo Servidor no primeiro uso).

Falta confirmar no Odin: o scraper (a rede deste ambiente não alcança as fontes).

## 0.4: o que faltava da 0.3 e emuladores standalone (em andamento)

A primeira parte fecha as pontas que a 0.3 deixou. A segunda tira o "Em breve" dos sistemas que não abrem pelo RetroArch nem pelo DuckStation.

### Parte 1: conquistas, dados dos jogos e saves do PS1 (em teste)

1. [x] Conquistas do RetroAchievements nos Detalhes (tela 3b): progresso, pontos, última conquista e a lista com filtros. O jogo é achado pelo hash da ROM (cartuchos) ou pelo nome; sem rede, mostra a última leitura
2. [x] Descrição, ano, gênero, desenvolvedora e editora pelo scraper: IGDB (descrição em inglês, gêneros traduzidos). O ScreenScraper saiu do app na 0.4. Completam o gamelist do ES-DE no que faltar
3. [x] Saves do PS1: os cartões de memória do DuckStation (`memcards/<título>_1.mcd`) aparecem na aba de saves
4. [x] "Jogos para revisar" (Configurações, Artes): os jogos que o "Baixar as artes que faltam" deixou sem capa ou baixou de uma busca com outro nome, para escolher o certo na lista de resultados
5. [x] Nome oficial do jogo pelo scraper (RetroAchievements, que acha pelo arquivo, ou IGDB), no lugar do nome do arquivo ou do gamelist. Escolher uma capa na tela Capas também troca o nome pelo daquela fonte
6. [x] Tela "Capas" nos Detalhes: as capas que as fontes têm, numa grade, para escolher a que fica

Para confirmar no Odin: as conquistas (chave e usuário do RA no build), a descrição pelo IGDB e onde o DuckStation guarda os cartões (a pasta padrão fica em `Android/data`, que o Android pode esconder dos outros apps; ver [docs/android.md](docs/android.md#saves-do-duckstation)).

### Parte 2: emuladores standalone (em teste)

1. [ ] Teste de risco no Odin: abrir um jogo pelo PPSSPP, ARMSX2, NetherSX2, Dolphin, Azahar e Eden (as intents vieram do ES-DE e estão marcadas "a conferir" nos manifestos)
2. [x] Manifestos em `manifests/emulators`: pacote, activity, como passa a ROM (`{path}`, `{file}`, `{saf}`, `{provider}`) e os sistemas de cada um
3. [x] Tela "9. Emuladores por sistema" (Configurações, Emuladores por sistema), com exceção por jogo, e "9b. Escolher emulador ao jogar"
4. [x] "9c. Emulador não encontrado": instalar, escolher outro ou voltar
5. [x] Saúde do aparelho na tela 9: BIOS de cada emulador (na pasta que ele lê, só em `games/BIOS` ou faltando), emulador não instalado e acesso aos arquivos
6. [x] Mais emuladores por sistema, a conferir no Odin: ePSXe, Flycast, Redream, Yaba Sanshiro 2, Pizza Boy GB/GBA, Snes9x EX+ e Citron. Na configuração inicial só aparecem os padrões e os instalados
7. [x] Saves dos standalone nos Detalhes: PPSSPP (saves pelo `PARAM.SFO` e states pelo código), cartões do ARMSX2/NetherSX2. States do DuckStation e do PCSX2 pelo código do disco, aprendido no fim da sessão. Falta: cartões do Dolphin (`Android/data` escondido)

Novos sistemas: PSP, GameCube e Wii saem do "Em breve" (PPSSPP e Dolphin, com os núcleos do RetroArch como opção), PS2 abre pelo ARMSX2 (NetherSX2 de opção), Switch pelo Eden e entra o 3DS (Azahar).

Fora da 0.4: servidor e sync (0.5), PS3, Xbox 360 e PC.

## 0.5: servidor, sync de saves e loja (em teste)

### Servidor e saves

1. [x] Servidor na VPS com `API_TOKEN` obrigatório e HTTPS pelo Caddy (sslip.io quando não há domínio). Passo a passo em [docs/servidor.md](docs/servidor.md)
2. [x] Save enviado ao fechar o jogo e baixado antes de abrir, com hash base; sem rede, fila de envio
3. [x] Tela de conflito (8), histórico de saves com restaurar (13) e aviso de servidor fora do ar (17c)
4. [x] Saves com histórico (`SAVE_HISTORY`, padrão 10) e até 2 states por jogo, só a versão mais recente
5. [x] Backup diário no Google Drive (rclone): banco e pasta de saves, com o que foi apagado guardado à parte
6. [x] Servidor e nome do aparelho nas Configurações, com "Testar conexão"

7. [x] Saves do PPSSPP (pastas) num pacote só, e a fila de envio nas Configurações com "Enviar agora"

Detalhes em [docs/saves.md](docs/saves.md). Ainda não sincroniza: cartões do Dolphin.

### Loja (Explorar)

1. [x] Catálogo de cada plataforma montado no app: IGDB (notas, capas, resumo, gêneros) e os DATs do No-Intro e do Redump, juntados pelo nome. Sem IGDB, só os DATs. Guardado por 30 dias
2. [x] Tela 1 (Explorar): "Continue de onde parou" e as vitrines "Porque você jogou", "Na sua lista de desejos", "Clássicos" de cada plataforma, "Joias escondidas" e "Só saíram no Japão"
3. [x] Tela 1c (jogo do catálogo): se você tem a ROM, Jogar; se não tem, lista de desejos. Nada é baixado
4. [x] Tela 1b (lista de desejos), igual em todos os aparelhos quando há servidor, e no menu do START
5. [x] Tela 7 (busca) com filtros de plataforma, gênero, ano, região e "Só o que tenho"; "Ver tudo" abre a busca já na plataforma
6. [x] Abas Explorar e Biblioteca (L1/R1)
7. [x] Sem jogos repetidos: o mesmo jogo em várias plataformas (mesmo id do IGDB ou mesmo nome) aparece uma vez, na versão que você tem ou, se não tem, na original (a que saiu antes). Coletâneas, DLCs, mods e pacotes do IGDB ficam de fora. Filtrando por uma plataforma, aparecem todos os jogos dela
8. [x] "Atualizar o catálogo" nas Configurações (Loja) e aviso quando um jogo da lista de desejos aparece na biblioteca

O jogo é reconhecido pelo nome do arquivo (sem hash). Ficaram de fora: as vitrines "Traduções PT-BR" e "Neste dia", downloads (0.6) e capas no cartão SD.

Para confirmar no Odin: o catálogo pelo IGDB (a rede deste ambiente não alcança o IGDB; os DATs foram testados) e o sync entre dois aparelhos de verdade.

## Depois

- Downloads na loja (0.6)
- Cliente no desktop e no Steam Deck, atalhos na Steam
- Tailscale para acessar o servidor fora de casa
- RetroAchievements, instalação remota, patches e traduções
- Switch, PS3, Xbox 360 e jogos de PC pelo DroidDeck

## Riscos abertos

Os riscos da 0.2 (ler o SD, ler as mídias do ES-DE e abrir o DuckStation) foram fechados no teste de 28/11/2026.

| Risco | Quando testar | Plano B |
|---|---|---|
| Intents de PPSSPP, NetherSX2, ARMSX2, Dolphin e Azahar | Início da 0.4 | Regras do `es_find_rules.xml` do ES-DE |
| Intents de Switch, PS3, 360 e Saturn standalone | Quando esses sistemas entrarem | Abrir só o emulador |
| DroidDeck abrir jogo direto | Quando os jogos de PC entrarem | Abrir o DroidDeck na tela inicial |
