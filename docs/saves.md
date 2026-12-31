# Saves

Desde a 0.5 os saves vão para o seu servidor ([docs/servidor.md](servidor.md)). Sem servidor, tudo continua funcionando só no aparelho.

## Quando sincroniza

- **Antes de abrir o jogo** (tela "Abrindo"): o app pergunta ao servidor e baixa o save se ele for mais novo.
- **Ao fechar o jogo** (tela "Fim de sessão"): o app envia o save e até 2 save states novos.
- **Sem rede**: o jogo abre com o save do aparelho e o envio fica numa fila. Quando o servidor volta, a fila é enviada sozinha. Enquanto isso, a grade mostra o aviso "Servidor fora do ar" (17c).

## Modelo

Igual ao Git: cada aparelho lembra o **hash base**, o hash do último save que ele sincronizou de cada jogo (`sync-state.json`, na pasta de dados do app). A regra fica em `crates/iserlohn-core/src/sync.rs`.

| Local mudou? | Servidor mudou? | Ação |
|---|---|---|
| Não | Não | Nada |
| Não | Sim | Baixar o do servidor |
| Sim | Não | Enviar |
| Sim | Sim | Conflito: a tela 8 pergunta qual manter, e o outro vai para o histórico |

O envio leva o `base_hash`. Se ele não bater com o save atual do servidor, o servidor responde `409 Conflict` com a versão atual.

Antes de trocar um save do aparelho pelo do servidor, o app guarda uma cópia em `sync-backup/<jogo>/` (as 5 últimas). As dos states ficam em `sync-backup/<jogo>-states/`.

Os states seguem o mesmo hash base. A diferença é no conflito: vale o mais novo, sem perguntar, e o do aparelho fica nas cópias.

## O que sincroniza

| Emulador | Save | States |
|---|---|---|
| RetroArch | `.srm` (o mais recente das pastas de save) e, à parte, os extras que o núcleo grava: relógio (`.rtc`), memória do Sega CD (`.brm`) e do Saturn (`.bkr`, `.bcr`) e outros | `.state*`, até 2, só a versão mais recente |
| DuckStation | Cartão do jogo; o cartão compartilhado vai como um save à parte | Pelo código do disco |
| ARMSX2, NetherSX2 | Cada cartão de memória é um save à parte | Pelo código do disco |
| PPSSPP | As pastas de save do jogo (`PSP/SAVEDATA`), juntas num pacote | `PSP/PPSSPP_STATE` |

Cartões compartilhados (PS1 e PS2) usam a chave `psx-cartao-<nome>` e `ps2-cartao-<nome>`, para não brigar entre jogos.

**Aparelho novo**: sem save nenhum, o app baixa para a pasta que o emulador vai usar. No RetroArch é a mesma dos outros jogos do sistema, a do `retroarch.cfg` (quando o Android deixa ler) ou a padrão, sempre com o nome da ROM do aparelho. No PS2 baixa o cartão padrão (`Mcd001.ps2`); no PS1, o do jogo ou o compartilhado.

Os states podem ser desligados em **Configurações → Servidor e saves**. Um state de uma versão do emulador pode não abrir em outra.

Os saves do PSP são pastas: as do jogo vão juntas num pacote só (`iserlohn_core::pack`), com formato fixo para o hash não mudar se nada mudou. Ao baixar, o pacote é aberto de volta em `SAVEDATA`.

Ainda não sincroniza: cartões do Dolphin.

**Fila de envio**: o que ficou de sessões sem rede aparece em Configurações → Servidor e saves → Saves esperando o servidor, com o botão "Enviar agora".

## Favoritos, coleções e tempo de jogo

Com servidor, são iguais em todos os aparelhos e voltam depois de reinstalar o app. A mudança mais nova ganha. O tempo de jogo de cada aparelho é guardado separado e a tela mostra a soma. Um jogo da coleção que não está neste aparelho continua nela. A regra fica em `apps/client/src/libsync.ts`.

O tempo de jogo não conta o console dormindo.

## Histórico

A tela 13 (Detalhes → **Ver histórico**, ou Y) mostra as versões de cada jogo: quando, de qual aparelho, o tempo de jogo e o motivo (fim de sessão, sem rede, conflito ou restaurado). Restaurar uma versão antiga cria uma versão nova com ela; nada é apagado.

O servidor guarda `SAVE_HISTORY` versões de cada save (padrão 10) e só a mais recente de cada state.

## Espaço

| Sistema | Save | State |
|---|---|---|
| SNES, Mega Drive, GBA | 2 KB a 128 KB | 100 KB a 500 KB (comprimido pelo RetroArch) |
| Saturn | 32 KB a 512 KB | 1 MB a 4 MB |
| PS1 | 128 KB por memory card | 1 MB a 4 MB |
| PS2 | 8 MB por memory card | 5 MB a 20 MB |

Valores aproximados. Com 10 versões de save e 2 states por jogo, algumas centenas de jogos cabem em poucos GB.

## Backup

Backup diário do banco e da pasta de saves no Google Drive, pelo rclone. Passo a passo em [docs/servidor.md](servidor.md#backup-no-google-drive).
