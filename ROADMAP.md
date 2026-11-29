# Roadmap

A prioridade é ter um launcher local no Odin que substitua o ES-DE no dia a dia. O servidor e o sync de saves vêm depois, em cima dele.

## 0.1: protótipo de risco (concluída)

- [x] Abrir um jogo no RetroArch por intent
- [x] Perceber quando o jogador volta ao app e medir o tempo de sessão
- [x] Encontrar o save `.srm` do jogo
- [x] Receber os botões do controle na WebView
- [x] Servidor com envio de saves, hash base e resposta `409` em conflito
- [x] APK de teste gerado pelo GitHub Actions

## 0.2: launcher local no Odin (em andamento)

Pronta quando dá para deixar o ES-DE de lado: escolher um jogo do SD no controle e abrir em poucos segundos.

As ROMs ficam no cartão SD na pasta `games`, com uma subpasta por sistema nos nomes do ES-DE (`games/snes`, `games/psx`...), e as mídias que o ES-DE já baixou ficam na memória interna, em `ES-DE/downloaded_media`.

1. [ ] Teste de risco: ler o SD, ler as mídias do ES-DE e abrir um jogo de PS1 no DuckStation
2. [ ] Scanner local: varrer `games/<sistema>` e guardar a biblioteca num SQLite no aparelho
3. [ ] Ligar cada ROM à capa, ao print e ao fanart do ES-DE (sem mídia, um cartão com o nome)
4. [ ] Telas do protótipo: carrossel de sistemas, grade do sistema e detalhes do jogo, todas no controle
5. [ ] Lançamento: RetroArch com o core certo para os sistemas do Saturn para trás, e DuckStation para PS1
6. [ ] Volta ao app no jogo em foco, com último jogado e tempo de sessão
7. [ ] Coleções automáticas: Continuar jogando e Todos os jogos

Fora da 0.2: servidor, sync, download de jogos, scraper próprio e Explorar.

## 0.3: artes próprias e coleções

- Scraper próprio (ScreenScraper, com SteamGridDB de apoio), sem depender do ES-DE
- Fanart de fundo e capas na proporção de cada console
- Coleções criadas por você

## 0.4: emuladores standalone

- Manifestos de PPSSPP, NetherSX2, Dolphin e Azahar em `manifests/emulators`
- Tela de emulador por sistema, com exceção por jogo e o estado de erro (emulador ausente)
- Saúde do aparelho: BIOS faltando, emulador não instalado, pasta sem permissão

## 0.5: servidor e sync de saves

- Servidor na VPS, com `API_TOKEN` obrigatório
- Envio do save ao fechar o jogo e download antes de abrir, com hash base
- Tela de conflito e histórico de saves
- Até 2 saves e 2 states por jogo: histórico só dos saves normais, state só na versão mais recente
- Backup diário no Google Drive (rclone, ou restic sobre rclone)

Detalhes em [docs/saves.md](docs/saves.md).

## Depois

- Catálogo (DATs do No-Intro e do Redump) e a área Explorar
- Cliente no desktop e no Steam Deck, atalhos na Steam
- Tailscale para acessar o servidor fora de casa
- RetroAchievements, instalação remota, patches e traduções
- Switch, PS3, Xbox 360 e jogos de PC pelo DroidDeck

## Riscos abertos

| Risco | Quando testar | Plano B |
|---|---|---|
| Ler `/storage/XXXX-XXXX` no SD | Início da 0.2 | Pedir a pasta via SAF |
| Ler `ES-DE/downloaded_media` na memória interna | Início da 0.2 | Pedir a pasta via SAF no primeiro uso |
| Passar a ROM do SD para o DuckStation | Início da 0.2 | `content://` em vez do caminho |
| Intents de PPSSPP, NetherSX2, Dolphin e Azahar | Início da 0.4 | Regras do `es_find_rules.xml` do ES-DE |
| Intents de Switch, PS3, 360 e Saturn standalone | Quando esses sistemas entrarem | Abrir só o emulador |
| DroidDeck abrir jogo direto | Quando os jogos de PC entrarem | Abrir o DroidDeck na tela inicial |
