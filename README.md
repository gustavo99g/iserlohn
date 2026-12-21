# Iserlohn

Um launcher para jogos emulados, feito para o portátil (Odin 3) e controlado por inteiro no controle. Ele mostra a sua biblioteca por sistema, abre cada jogo no emulador certo, guarda os saves num servidor seu para continuar em outro aparelho e tem uma loja (Explorar) com o catálogo de cada plataforma.

Projeto pessoal e privado. O servidor só aceita pedidos com o seu token, e o projeto não distribui ROMs nem BIOS: a loja não baixa nada, só mostra o catálogo e guarda a sua lista de desejos.

## Estado atual

| Versão | Situação |
|---|---|
| 0.1 | Validada no Odin: abre o RetroArch por intent, percebe a volta do jogo, acha o save `.srm` e recebe o controle na WebView |
| 0.2 | Launcher local que lê as ROMs do cartão SD e substitui o ES-DE |
| 0.3 e 0.4 | Artes, coleções, conquistas, dados dos jogos e emuladores standalone |
| 0.5 | Em teste: servidor na VPS com sync de saves, histórico e conflito, backup no Drive e a loja (Explorar) |

O plano completo está em [ROADMAP.md](ROADMAP.md).

## Como funciona

```
 Odin 3 (Android)
 ┌──────────────────────────────────────────────┐
 │  Interface React (WebView do Tauri)          │
 │        │ invoke                               │
 │  Rust (apps/client/src-tauri)                │──── HTTP ────▶ Servidor (apps/server)
 │        │ plugin                               │               Rust + Axum + Postgres
 │  Kotlin (plugins/android)                    │               saves e sessões
 │        │ intent                               │
 └────────┼─────────────────────────────────────┘
          ▼
   RetroArch, DuckStation, ...
```

- A **interface** é React com TypeScript e roda na WebView do Android através do Tauri 2.
- O **Rust** do app lê pastas, calcula hashes e conversa com o servidor.
- O **plugin Kotlin** faz o que só o Android faz: abrir emuladores por intent, listar volumes e apps, pedir permissões e avisar quando você volta do jogo.
- O **servidor** guarda os saves com hash e histórico, e a lista de desejos. Sem ele, o app funciona só no aparelho.
- A **loja** monta o catálogo de cada plataforma no próprio app, com o IGDB (notas, capas, resumo) e os DATs do No-Intro e do Redump (libretro-database), e guarda por 30 dias.

## Estrutura

```
apps/
  client/            interface React + Tauri (Android e desktop)
    src-tauri/       comandos Rust do app
  server/            servidor Axum + Postgres
crates/
  iserlohn-core/     modelos, hash e regras de sync usados pelo app e pelo servidor
plugins/
  android/           plugin Tauri em Kotlin
manifests/emulators/ manifestos dos emuladores (a partir da 0.4)
fixtures/saves/      saves de exemplo para testes
docs/                notas técnicas
```

## Instalar no Odin

O APK de teste é gerado pelo GitHub Actions a cada push na `main`, e também pode ser gerado à mão em **Actions → APK Android → Run workflow**.

1. Abra a release [`teste-android`](https://github.com/gustavo99g/iserlohn/releases/tag/teste-android) no navegador do Odin.
2. Baixe o `iserlohn-teste.apk` e instale.
3. No app, toque em **Acesso a todos os arquivos** e libere o Iserlohn.

Não é preciso adb nem Android Studio.

## Desenvolver

Requisitos: Rust estável, Node 22 e pnpm 10.

```bash
pnpm install
pnpm dev          # app no desktop
pnpm android      # app no Android (precisa do SDK e do NDK)
```

O projeto Android (`apps/client/src-tauri/gen/android`) não vai para o Git: o CI gera com `pnpm tauri android init`.

## Servidor

```bash
cp .env.example .env    # preencha POSTGRES_PASSWORD e API_TOKEN
docker compose up -d --build
```

O servidor fica em `127.0.0.1:8099`. O HTTPS vem do proxy que a VPS já tiver (nginx, Caddy, Traefik) ou, numa VPS só dele, do Caddy do compose (`docker compose --profile https up -d`, com `DOMAIN`). No app, o endereço e o token ficam em **Configurações → Servidor e saves**. Passo a passo, backup no Drive e a API em [docs/servidor.md](docs/servidor.md).

## Documentação

- [ROADMAP.md](ROADMAP.md): versões e o que entra em cada uma
- [docs/android.md](docs/android.md): armazenamento, intents dos emuladores e o plugin Kotlin
- [docs/saves.md](docs/saves.md): sync de saves, histórico, conflito e espaço
- [docs/servidor.md](docs/servidor.md): servidor na VPS, HTTPS, backup no Google Drive e a API

## Legal

Use apenas os seus próprios dumps e conteúdo liberado pelos autores.
