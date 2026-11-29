# Saves

O sync entra na 0.5. Esta página guarda as decisões já tomadas.

## Modelo

Igual ao Git: cada aparelho lembra o **hash base**, o hash do último save que ele sincronizou de cada jogo. A regra fica em `crates/iserlohn-core/src/sync.rs`.

| Local mudou? | Servidor mudou? | Ação |
|---|---|---|
| Não | Não | Nada |
| Não | Sim | Baixar o do servidor |
| Sim | Não | Enviar |
| Sim | Sim | Conflito: perguntar qual manter, e o outro vai para o histórico |

O envio leva o `base_hash`. Se ele não bater com o save atual do servidor, o servidor responde `409 Conflict`.

## O que sincronizar

- Sempre o save de dentro do jogo (`.srm`, `.sav`, memory card do PS1).
- Save states como extras, marcados com o emulador e a versão do core, porque um state de uma versão pode não abrir em outra.

## Espaço

Uso esperado: até 2 saves e 2 states por jogo.

| Sistema | Save | State |
|---|---|---|
| SNES, Mega Drive, GBA | 2 KB a 128 KB | 100 KB a 500 KB (comprimido pelo RetroArch) |
| Saturn | 32 KB a 512 KB | 1 MB a 4 MB |
| PS1 | 128 KB por memory card | 1 MB a 4 MB |

Valores aproximados. Para caber em 1 GB com folga, o servidor guarda várias versões só dos saves normais, e de cada state apenas a mais recente.

## Backup

Backup diário da pasta de saves da VPS no Google Drive:

- **rclone** para uma cópia simples, ou
- **restic** gravando no Drive através do rclone, para ter versões e criptografia.

Os saves cabem com folga nos 15 GB grátis do Drive.
