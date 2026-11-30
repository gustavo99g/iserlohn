# Manifestos de emuladores

Um arquivo por emulador. O app junta todos na hora do build (`apps/client/src/systems.ts`) e monta, para cada sistema, a lista de emuladores da tela "Emuladores".

| Campo | O que é |
|---|---|
| `id` | Nome curto, usado nas escolhas guardadas (`app:<id>`) |
| `packages` | Pacotes Android, do preferido para o alternativo. O primeiro instalado é o usado |
| `systems` | Sistemas que o emulador abre (ids do ES-DE) |
| `recommended` | Sistemas em que ele é o padrão |
| `launch` | Como abrir o jogo: `activity` (começando com `.` vem depois do pacote; sem ela e com `action`, o Android escolhe a activity do pacote), `action`, `category`, `data` e `extras` |
| `install` | Onde baixar (loja ou página de releases) |
| `bios` | Pastas onde o emulador procura a BIOS, a partir da memória interna (`RetroArch/system`). A tela "Emuladores" confere a BIOS de cada sistema nessas pastas |
| `noBios` | Sistemas em que ele roda sem BIOS (HLE), como o Redream no Dreamcast |
| `status` | `validado` (testado no Odin) ou `a conferir` |

Em `data` e nos `extras`, a ROM entra por modelos, como o `es_systems.xml` do ES-DE:

| Modelo | Vira | No ES-DE |
|---|---|---|
| `{path}` | `/storage/6637-3435/games/psx/jogo.chd` | `%ROM%` |
| `{file}` | `file:///storage/...` | |
| `{saf}` | `content://com.android.externalstorage.documents/document/6637-3435%3Agames%2F...` | `%ROMSAF%` (o emulador precisa ter acesso à pasta dos jogos) |
| `{provider}` | `content://app.iserlohn.client.iserlohn.roms/storage/...`, com permissão de leitura | `%ROMPROVIDER%` |

O RetroArch é especial (`"kind": "retroarch"`): abre com os extras `ROM`, `LIBRETRO` e `CONFIGFILE` e o núcleo escolhido.
