#!/bin/sh
# Compila Stockfish 19 nativo para esta máquina en .stockfish/. Tarda alrededor de un minuto.
# Necesita git, make, g++ y acceso a github.com, tests.stockfishchess.org y data.stockfishchess.org.
set -e
cd "$(dirname "$0")"
[ -x .stockfish/stockfish ] && { echo "Ya está compilado." >&2; exit 0; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git -c advice.detachedHead=false clone -q --depth 1 -b sf_19 https://github.com/official-stockfish/Stockfish "$tmp/sf"
# El Makefile descarga la red neuronal y comprueba su SHA-256.
make -C "$tmp/sf/src" -j"$(nproc)" build ARCH=native COMP=gcc >"$tmp/log" 2>&1 || { tail -20 "$tmp/log" >&2; exit 1; }
printf 'uci\nquit\n' | "$tmp/sf/src/stockfish" | grep -q '^id name Stockfish 19'
mkdir -p .stockfish
mv "$tmp/sf/src/stockfish" .stockfish/stockfish
echo "Stockfish 19 nativo listo." >&2
