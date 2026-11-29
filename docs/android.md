# Android

Notas sobre o que o app faz no Android e por quê. O código está em `plugins/android`.

## Armazenamento

| O quê | Onde fica | Como o app lê |
|---|---|---|
| ROMs | Cartão SD, `/storage/XXXX-XXXX/games/<sistema>` | Caminho direto, com "Acesso a todos os arquivos" |
| Mídias do ES-DE | Memória interna, `/storage/emulated/0/ES-DE/downloaded_media/<sistema>/<tipo>` | Caminho direto |
| Saves do RetroArch | Ao lado da ROM ou em `/storage/emulated/0/RetroArch/saves` | Caminho direto |

O app pede `MANAGE_EXTERNAL_STORAGE` ("Acesso a todos os arquivos"), que no Android 11 ou mais novo libera a leitura por caminho na memória interna e no SD. Se algum caminho for negado, o plano B é pedir a pasta pelo seletor do sistema (SAF).

O `XXXX-XXXX` muda de cartão para cartão. O comando `list_volumes` devolve o caminho de cada volume, e o app guarda o do SD.

## Comandos do plugin

| Comando | O que faz |
|---|---|
| `launch_retroarch` | Abre uma ROM no RetroArch com o core indicado |
| `launch_intent` | Abre qualquer emulador por intent: pacote, activity, action, data e extras |
| `list_volumes` | Memória interna e cartões SD, com caminho e estado |
| `list_emulators` | Emuladores conhecidos que estão instalados |
| `list_installed_apps` | Todos os apps instalados pelo usuário |
| `storage_access` | Confere e pede o "Acesso a todos os arquivos" |
| `haptic_tick` | Vibração curta ao mover o foco |

Eventos enviados ao JavaScript: `gameExited` (o jogador voltou ao app, com a duração) e `gamepadKey` (botões do controle, plano B se a WebView não entregar algum).

Cada comando novo precisa entrar em três lugares: `build.rs` (gera a permissão), `permissions/default.toml` e o `generate_handler!` em `src/lib.rs`.

## Intents dos emuladores

A referência é o `es_systems.xml` e o `es_find_rules.xml` do ES-DE.

| Emulador | Pacote | Activity | Como passa a ROM | Status |
|---|---|---|---|---|
| RetroArch (64 bits) | `com.retroarch.aarch64` | `com.retroarch.browser.retroactivity.RetroActivityFuture` | Extras `ROM`, `LIBRETRO`, `CONFIGFILE` | Validado na 0.1 |
| DuckStation | `com.github.stenzek.duckstation` | `.EmulationActivity` | Extra `bootPath` (caminho ou `content://`) | Em teste na 0.2 |
| PPSSPP | `org.ppsspp.ppsspp` | `.PpssppActivity` | `data` com a ROM | 0.4 |
| NetherSX2 | `xyz.aethersx2.android` | `.EmulationActivity` | Extra `bootPath` | 0.4 |
| Dolphin | `org.dolphinemu.dolphinemu` | `.ui.main.MainActivity` | Extra `AutoStartFile` | 0.4 |

As linhas da 0.4 são uma primeira anotação: precisam ser conferidas no `es_find_rules.xml` do ES-DE e testadas no Odin.

## Volta do jogo

Ao abrir um jogo, o plugin grava a ROM e a hora em `SharedPreferences`. Quando o Iserlohn volta ao primeiro plano (`onResume`), ele dispara `gameExited` e limpa o registro. Assim a sessão é registrada mesmo que o Android tenha fechado o Iserlohn enquanto o emulador rodava.
