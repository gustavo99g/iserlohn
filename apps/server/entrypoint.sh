#!/bin/sh
# O contêiner começa como root só para acertar o dono da pasta de dados (as versões até a 0.5
# gravavam como root) e passa para um usuário sem privilégios antes de abrir o servidor.
set -eu
if [ "$(id -u)" = 0 ]; then
    mkdir -p /data/saves
    chown iserlohn:iserlohn /data
    chown -R iserlohn:iserlohn /data/saves
    exec setpriv --reuid=iserlohn --regid=iserlohn --clear-groups "$@"
fi
exec "$@"
