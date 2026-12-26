#!/bin/sh
# Teste do backup.sh com pg_dump e rclone de mentira: sh apps/backup/backup.test.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
mkdir -p "$tmp/bin" "$tmp/status"
cat > "$tmp/bin/pg_dump" <<'EOF'
#!/bin/sh
echo "$DUMP_END" > "$3"
EOF
cat > "$tmp/bin/rclone" <<'EOF'
#!/bin/sh
echo "$*" >> "$RCLONE_LOG"
[ "$1" != lsf ] || printf '2020-01-01/\n2999-01-01/\noutra/\n'
[ "$1" != "${RCLONE_FAIL:-}" ]
EOF
chmod +x "$tmp/bin/pg_dump" "$tmp/bin/rclone"
export PATH="$tmp/bin:$PATH" BACKUP_REMOTE=drive:x STATUS_DIR="$tmp/status" RCLONE_LOG="$tmp/log"
fail() {
    echo "FALHOU: $1" >&2
    exit 1
}
has() { grep -qF -- "$1" "$tmp/log"; }

: > "$tmp/log"
DUMP_END="cortado no meio" sh "$here/backup.sh" 2> /dev/null && fail "dump incompleto passou"
has copyto && fail "subiu um dump incompleto"
[ -f "$tmp/status/falhou" ] && [ ! -f "$tmp/status/ok" ] || fail "não anotou a falha"

export DUMP_END="-- PostgreSQL database dump complete"
RCLONE_FAIL=copyto sh "$here/backup.sh" && fail "envio com erro passou"
[ ! -f "$tmp/status/ok" ] || fail "anotou sucesso com o envio falhando"

: > "$tmp/log"
sh "$here/backup.sh"
[ -f "$tmp/status/ok" ] || fail "não anotou o sucesso"
has "purge drive:x/apagados/2020-01-01" || fail "não limpou os apagados antigos"
has "purge drive:x/apagados/2999-01-01" && fail "limpou apagados novos"
has "purge drive:x/apagados/outra" && fail "limpou uma pasta que não é dele"

: > "$tmp/log"
DELETED_DAYS=0 sh "$here/backup.sh"
has purge && fail "DELETED_DAYS=0 deveria guardar para sempre"
rm -r "$tmp"
echo "backup.sh: tudo certo"
