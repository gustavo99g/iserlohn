# Android

Notas sobre o que o app faz no Android e por quê. O código está em `plugins/android`.

## Armazenamento

| O quê | Onde fica | Como o app lê |
|---|---|---|
| ROMs | Cartão SD, `/storage/XXXX-XXXX/games/<sistema>` | Caminho direto, com "Acesso a todos os arquivos" |
| Mídias do ES-DE | Memória interna, `/storage/emulated/0/ES-DE/downloaded_media/<sistema>/<tipo>` | Caminho direto |
| Saves do RetroArch | Ao lado da ROM ou em `/storage/emulated/0/RetroArch/saves` | Caminho direto |
| Cartões de memória do DuckStation | `memcards` na pasta de dados do DuckStation (ver abaixo) | Caminho direto |

O app pede `MANAGE_EXTERNAL_STORAGE` ("Acesso a todos os arquivos"), que no Android 11 ou mais novo libera a leitura por caminho na memória interna e no SD. Se algum caminho for negado, o plano B é pedir a pasta pelo seletor do sistema (SAF).

O `XXXX-XXXX` muda de cartão para cartão. O comando `list_volumes` devolve o caminho de cada volume, e o app guarda o do SD.

## Saves do DuckStation

O DuckStation grava um cartão de memória por jogo em `<pasta de dados>/memcards/<título>_1.mcd` (e `_2.mcd`), com o título do banco de dados dele (sem região nem disco) ou o nome do arquivo, conforme a configuração "Tipo de cartão de memória". O Iserlohn compara os nomes sem o que vem entre parênteses, sem pontuação e sem diferença de maiúsculas, e procura em:

- `/storage/emulated/0/Android/data/com.github.stenzek.duckstation/files/memcards` (a pasta padrão; o Android 11 ou mais novo pode esconder `Android/data` dos outros apps, mesmo com o acesso a todos os arquivos)
- `memcards` em qualquer pasta da raiz da memória interna com "duck" no nome (`/storage/emulated/0/DuckStation`, por exemplo)

Se a aba de saves continuar vazia no Odin, a saída é mudar a pasta de dados do DuckStation (Configurações, Pasta de dados) para `/storage/emulated/0/DuckStation`. Com o tipo "um cartão por jogo (código)", o nome é o código do disco (`SCUS-94163_1.mcd`), achado como na seção seguinte.

## Saves dos outros standalone

A aba de saves dos Detalhes segue o emulador que abre o jogo:

- **PPSSPP**: lê o título de cada `PSP/SAVEDATA/*/PARAM.SFO` e compara com o nome do jogo do mesmo jeito do DuckStation. Os save states (`PSP/PPSSPP_STATE/<código>*.ppst`) aparecem pelo código do jogo tirado das pastas de save que bateram. Procura em `/storage/emulated/0/PSP` e em `Android/data/org.ppsspp.ppsspp(gold)/files/PSP`.
- **ARMSX2 e NetherSX2**: mostram os cartões de memória (`memcards/*.ps2`) das pastas de dados na raiz da memória interna. O cartão é um só para todos os jogos, por isso a aba avisa.
- **States com o código do disco** (DuckStation em `savestates/SLUS-01234_1.sav`, ARMSX2 e NetherSX2 em `sstates/SLUS-20946 (CRC).01.p2s`): o nome não diz qual jogo é. No fim da sessão, o Iserlohn pega os states dessas pastas que mudaram enquanto o jogo rodava, guarda o código do disco no jogo, e daí em diante os Detalhes acham os states por esse código. Os states antigos também aparecem sem sessão: o Iserlohn lê o código do disco no `SYSTEM.CNF` da imagem (`.iso`, `.bin`, `.cue`, `.m3u`; `.chd` é comprimido e não dá) e, no DuckStation, o título gravado no cabeçalho de cada `.sav`. Com o código, os cartões do DuckStation no modo "um cartão por jogo (código)" também aparecem.
- **Dolphin, Eden e os outros**: os dados ficam em `Android/data`, que o Android esconde. A aba explica isso em vez de ficar vazia.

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

## Resultado do teste no Odin 3 (28/11/2026)

| Teste | Resultado |
|---|---|
| Achar o cartão SD | OK: `/storage/6637-3435` (removível), memória interna em `/storage/emulated/0` |
| Ler as ROMs | OK: 356 itens em 18 pastas de `/storage/6637-3435/games` |
| Ler as mídias do ES-DE | OK: 14 sistemas em `/storage/emulated/0/ES-DE/downloaded_media` |
| DuckStation pelo caminho | OK: abre o jogo, inclusive `.m3u` de vários discos |
| DuckStation por `content://` | Abre só o emulador, sem o jogo. Não usar |
| Biblioteca 0.2: abrir pelo RetroArch | OK (28/11, build `4a9b9bf`) |
| Biblioteca 0.2: abrir pelo DuckStation | OK |
| Biblioteca 0.2: voltar ao Iserlohn ao sair do jogo | OK |

Tudo com o "Acesso a todos os arquivos" liberado, sem SAF.

### Pastas em `games`

As subpastas usam os nomes do ES-DE. Nem todas são sistemas: `BIOS`, `emulators`, `screensavers`, `settings` e `themes` são do ES-DE e o scanner ignora.

| Sistema | Emulador | Versão |
|---|---|---|
| snes, gb, gba, segacd, saturn, wonderswancolor, dreamcast | RetroArch | 0.2 |
| psx | DuckStation | 0.2 |
| ps2, psp, gc, wii, switch | Standalone | 0.4 |

### Mídias do ES-DE

Cada sistema tem uma pasta por tipo, com o mesmo nome do arquivo da ROM (sem extensão):

| Pasta | Uso no Iserlohn |
|---|---|
| `covers` | Capa na grade de jogos |
| `fanart` | Fundo |
| `screenshots` | Painel lateral e detalhes |
| `marquees` | Logo do jogo |
| `titlescreens` | Painel, quando não há capa nem print |
| `videos` | Prévia com som, 2 s depois de parar num jogo |
| `manuals` (PDF), `backcovers`, `3dboxes`, `physicalmedia`, `miximages` | Extras do jogo (botão X) |

Nem todo jogo tem mídia: sem capa, o app mostra um cartão com o nome.

## Emuladores instalados no Odin

| Emulador | Pacote | Activity | Como passa a ROM | Status |
|---|---|---|---|---|
| RetroArch (AArch64) | `com.retroarch.aarch64` | `com.retroarch.browser.retroactivity.RetroActivityFuture` | Extras `ROM`, `LIBRETRO`, `CONFIGFILE` | Validado na 0.1 |
| DuckStation | `com.github.stenzek.duckstation` | `.EmulationActivity` | Extra `bootPath` com o caminho do arquivo | Validado na 0.2 |
| PPSSPP | `org.ppsspp.ppsspp(gold)` | `org.ppsspp.ppsspp.PpssppActivity` | VIEW, `data` com `{saf}` | A conferir (0.4) |
| NetherSX2 | `xyz.aethersx2.tturnip` (e `cturnip`, `android`) | `xyz.aethersx2.android.EmulationActivity` | MAIN, extra `bootPath` com `{saf}` | A conferir (0.4) |
| ARMSX2 | `com.armsx2` (e `come.nanodata.armsx2`, `com.armsx2.nightly`) | `com.armsx2.MainActivity` | VIEW, `data` com `{provider}` | A conferir (0.4), padrão do PS2. Sem activity, deu "activity não encontrada" (30/11); com `{saf}`, abriu na tela inicial (01/12). O código dele (`MainActivityRuntime.extractLaunchUri`) lê o `data`, então vai o URI do Iserlohn, com a permissão repassada |
| Dolphin | `org.dolphinemu.dolphinemu` | `.ui.main.TvMainActivity` | MAIN + LEANBACK_LAUNCHER, `data` com `{provider}` e extra `AutoStartFile` com `{path}` | A conferir (0.4). Com `{saf}` em `AutoStartFile` abria e voltava (30/11): o Dolphin lê primeiro o `data` (`StartupHandler.kt`) e não conseguia abrir o `content://` |
| Eden (Switch) | `dev.eden.eden_emulator` (e `dev.legacy.eden_emulator`) | `org.yuzu.yuzu_emu.activities.EmulationActivity` | Ação `android.nfc.action.TECH_DISCOVERED`, `data` com `{provider}` | A conferir (0.4) |
| Azahar (3DS) | `org.azahar_emu.azahar` (e `io.github.lime3ds.android`) | `org.citra.citra_emu.activities.EmulationActivity` | `data` com `{saf}` | A conferir (0.4) |
| ePSXe | `com.epsxe.ePSXe` | `.ePSXe` | MAIN, extra `com.epsxe.ePSXe.isoName` com `{path}` | A conferir (0.4) |
| Flycast | `com.flycast.emulator` | `com.flycast.emulator.MainActivity` | VIEW, `data` com `{saf}` | A conferir (0.4) |
| Redream | `io.recompiled.redream` | `.MainActivity` | VIEW, `data` com `{saf}` | A conferir (0.4) |
| Yaba Sanshiro 2 | `org.devmiyax.yabasanshioro2(.pro)` | `org.uoyabause.android.Yabause` | VIEW, extra `org.uoyabause.android.FileNameUri` com `{saf}` | A conferir (0.4) |
| Pizza Boy GB / GBA | `it.dbtecno.pizzaboy(gba)(pro)` | `.MainActivity` | Extra `rom_uri` com `{saf}` | A conferir (0.4) |
| Snes9x EX+ | `com.explusalpha.Snes9xPlus` | `com.imagine.BaseActivity` | `data` com `{saf}` | A conferir (0.4) |
| Citron (Switch) | `org.citron.citron_emu` | (pela ação VIEW) | `data` com `{provider}` | A conferir (0.4), não está no ES-DE |
| Vita3K | `org.vita3k.emulator` | ? | ? | A conferir |
| Cemu (Wii U) | `info.cemu.cemu` | ? | ? | A conferir |
| Lemon | `dev.lemon.lemon_emulator` | ? | ? | A conferir |
| GameNative (Steam) | `app.gamenative` | — | Intent `app.gamenative.LAUNCH_GAME` com `app_id` | Depois |
| DroidDeck | `com.droiddeck.launcher` | — | — | Depois |

As linhas "a conferir" foram copiadas do `es_find_rules.xml` (pacote e activity) e do `es_systems.xml` (ação, `data` e extras) do ES-DE para Android, em 01/12/2026, e estão nos manifestos (`manifests/emulators`, ver o README de lá). Precisam ser testadas no Odin.

Como a ROM chega no emulador:

- `{saf}` (quase todos): um `content://` do armazenamento do Android, como o `%ROMSAF%` do ES-DE, no formato de árvore (`.../tree/<pasta>/document/<arquivo>`). O Iserlohn não repassa permissão: o emulador abre pela permissão que ele mesmo tem na pasta dos jogos, liberada dentro dele. Essa permissão só cobre URIs com a árvore igual à pasta liberada, então o Iserlohn pergunta ao Android (`checkUriPermission` com o uid do emulador) qual pasta acima da ROM o emulador liberou. Um URI de documento solto (sem árvore) fazia o PPSSPP dizer que o arquivo não existe (01/12).
- `{provider}` (Dolphin, Eden, Citron): um `content://` do próprio Iserlohn (`FileProvider`, `res/xml/iserlohn_roms.xml`), com permissão de leitura dada na intent.
- Sem activity e com a ação VIEW: a intent vai para o pacote e o Android escolhe a tela que abre o arquivo. Usado quando a activity não é conhecida.
- Pacote em branco com `data`: o Android abre o link (usado em "Instalar", para a loja ou a página de releases).

### BIOS

A tela "Emuladores" lê a pasta comum (`games/BIOS`) e as pastas de BIOS de cada emulador (campo `bios` do manifesto). Para cada opção ela diz: BIOS encontrada, BIOS só em `games/BIOS` (falta copiar para a pasta do emulador), BIOS faltando ou "não dá para conferir" quando a pasta fica em `Android/data`, que o Android esconde dos outros apps.

## Volta do jogo

Ao abrir um jogo, o plugin grava a ROM e a hora em `SharedPreferences`. Quando o Iserlohn volta ao primeiro plano (`onResume`), ele dispara `gameExited` e limpa o registro. Assim a sessão é registrada mesmo que o Android tenha fechado o Iserlohn enquanto o emulador rodava.

## Extras do jogo

Além do que o ES-DE baixa, o Iserlohn lê uma pasta por jogo com qualquer material (guias, livros, artes):

```
<mídias do ES-DE>/<sistema>/extras/<nome da ROM sem extensão>/
```

Por exemplo, `/storage/emulated/0/ES-DE/downloaded_media/snes/extras/Chrono Trigger (USA)/Guia.pdf`.
Vale PDF e imagem (PNG, JPG, WebP). O nome do arquivo vira o título no app.

## Controles

| Botão | Sistemas | Jogos | Extras |
|---|---|---|---|
| ◀ ▶ | Trocar sistema | Andar na grade | Trocar material |
| ▲ ▼ | | Andar na grade | Virar página do PDF |
| A | Abrir | Jogar | |
| B | | Voltar | Fechar |
| X | | Extras | Fechar |
| Y | | Favorito | |
| L1 R1 | Trocar sistema | Trocar sistema | 10 páginas |
| L2 R2 | | Letra anterior ou seguinte | |
| Select | | Opções: ordem, filtro de gênero e década, esconder o jogo | |
| Start | Configurações | Configurações | |

## Jogos de vários discos

Discos soltos com `(Disc N)`, `(Disco N)`, `(Disk N)` ou `(CD N)` no nome viram um jogo só, que abre sempre no disco 1.
A troca de disco é feita no emulador. Com um `.m3u`, vale o `.m3u` (os discos citados nele somem da lista).

## Cache

- A última leitura da biblioteca fica guardada: o app abre com ela e lê o cartão de novo por trás.
- As miniaturas das capas ficam no cache do app (`thumbs/`). Depois de ler a biblioteca, o app prepara as de todos os sistemas por trás, uma por vez. Trocar uma capa gera outra miniatura.
- Jogos escondidos, favoritos e tempo de jogo ficam no armazenamento da WebView (somem se os dados do app forem apagados).
