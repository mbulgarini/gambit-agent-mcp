#!/bin/sh
# Instala las dependencias la primera vez; stdout queda reservado para MCP.
cd "$(dirname "$0")" || exit 1
[ -f node_modules/.package-lock.json ] || npm ci --omit=dev --no-audit --no-fund >&2 || exit 1
# En un proyecto de Claude, las partidas y los tests van a la carpeta compartida, que sobrevive al contenedor.
if [ -z "$PARTIDAS_DIR" ] && [ -d /mnt/project-files/ ]; then export PARTIDAS_DIR=/mnt/project-files/partidas; fi
if [ -z "$TESTS_DIR" ] && [ -d /mnt/project-files/ ]; then export TESTS_DIR=/mnt/project-files/tests; fi
# Los informes van al repertorio de esta copia.
export REPERTORIO_DIR="${REPERTORIO_DIR:-$PWD/repertorio}"
exec node src/server.js
