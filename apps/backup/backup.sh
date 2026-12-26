#!/bin/sh
# Backup do Iserlohn no Google Drive.
#   backup.sh       faz um backup agora
#   backup.sh loop  faz um por dia, às BACKUP_HOUR (horário de TZ)
#
# No Drive fica:
#   <BACKUP_REMOTE>/db/iserlohn-AAAA-MM-DD.sql.gz   um por dia, os de mais de BACKUP_DAYS dias saem
#   <BACKUP_REMOTE>/saves/                          espelho de /data/saves
#   <BACKUP_REMOTE>/apagados/AAAA-MM-DD/            o que saiu do espelho naquele dia, por
#                                                   DELETED_DAYS dias (0 guarda para sempre)
set -eu

: "${BACKUP_REMOTE:?defina BACKUP_REMOTE, por exemplo drive:iserlohn}"
BACKUP_HOUR="${BACKUP_HOUR:-4}"
BACKUP_DAYS="${BACKUP_DAYS:-30}"
DELETED_DAYS="${DELETED_DAYS:-90}"
# Onde fica anotado quando o backup deu certo e quando falhou (o app mostra nas Configurações).
STATUS_DIR="${STATUS_DIR:-/status}"

note() {
    [ -d "$STATUS_DIR" ] && date +%s > "$STATUS_DIR/$1" || echo "não anotei o resultado em $STATUS_DIR" >&2
}

once() {
    day=$(date +%F)
    echo "backup $day: banco"
    # Em dois passos: num "pg_dump | gzip" a falha do pg_dump se perde e subiria um arquivo vazio.
    pg_dump --no-owner -f "/tmp/iserlohn-$day.sql"
    tail -n 5 "/tmp/iserlohn-$day.sql" | grep -q "PostgreSQL database dump complete" || {
        echo "o pg_dump saiu incompleto" >&2
        return 1
    }
    gzip -f "/tmp/iserlohn-$day.sql"
    rclone copyto "/tmp/iserlohn-$day.sql.gz" "$BACKUP_REMOTE/db/iserlohn-$day.sql.gz"
    rm -f "/tmp/iserlohn-$day.sql.gz"
    rclone delete --min-age "${BACKUP_DAYS}d" "$BACKUP_REMOTE/db"

    echo "backup $day: saves"
    if [ -d /data/saves ]; then
        rclone sync /data/saves "$BACKUP_REMOTE/saves" --backup-dir "$BACKUP_REMOTE/apagados/$day"
    fi

    # As pastas de "apagados" levam a data no nome. Pela data dos arquivos não dá: o Drive guarda a
    # do save, que pode ser de anos atrás.
    if [ "$DELETED_DAYS" -gt 0 ]; then
        limit=$(date -d "$DELETED_DAYS days ago" +%Y%m%d)
        for dir in $(rclone lsf --dirs-only "$BACKUP_REMOTE/apagados" 2>/dev/null || true); do
            dir=${dir%/}
            case "$dir" in
                [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]) ;;
                *) continue ;;
            esac
            if [ "$(echo "$dir" | tr -d -)" -lt "$limit" ]; then
                echo "backup $day: apagados de $dir saem (mais de $DELETED_DAYS dias)"
                rclone purge "$BACKUP_REMOTE/apagados/$dir"
            fi
        done
    fi
    note ok
    echo "backup $day: pronto"
}

if [ "${1:-}" != "loop" ]; then
    trap '[ $? -eq 0 ] || note falhou' EXIT
    once
    exit 0
fi

echo "backup diário às ${BACKUP_HOUR}h para $BACKUP_REMOTE"
while true; do
    now=$(date +%s)
    next=$(date -d "today ${BACKUP_HOUR}:00" +%s)
    [ "$next" -le "$now" ] && next=$(date -d "tomorrow ${BACKUP_HOUR}:00" +%s)
    sleep $((next - now))
    # Processo à parte: dentro de "once || ..." o shell ignora o "set -e" e seguiria depois do erro.
    "$0" || echo "BACKUP FALHOU em $(date '+%F %H:%M'); tento de novo amanhã" >&2
done
