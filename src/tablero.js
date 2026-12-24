import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { Chess } from "chess.js";
import { PIECES } from "./piezas.js";

const require = createRequire(import.meta.url);
const SQUARE = 45;
const MARGIN = 20;
const SIDE = 8 * SQUARE + 2 * MARGIN;

/** Letras y números como trazos en una caja de 6x10: así no hace falta ninguna fuente instalada. */
const GLYPHS = {
  a: "M5.5 4V10M5.5 7A2.5 3 0 1 1 .5 7A2.5 3 0 1 1 5.5 7",
  b: "M.5 0V10M.5 7A2.5 3 0 1 1 5.5 7A2.5 3 0 1 1 .5 7",
  c: "M5.3 5.2A2.6 3 0 1 0 5.3 8.8",
  d: "M5.5 0V10M5.5 7A2.5 3 0 1 1 .5 7A2.5 3 0 1 1 5.5 7",
  e: "M.5 7H5.5A2.5 3 0 1 0 4.9 9",
  f: "M5 .3Q2.5 -.5 2.5 2.5V10M.7 4H4.7",
  g: "M5.5 4V10.5Q5.5 13 3 13Q1.5 13 .8 12.300M5.5 7A2.5 3 0 1 1 .5 7A2.5 3 0 1 1 5.5 7",
  h: "M.5 0V10M.5 7Q.5 4 3 4Q5.5 4 5.5 6.500V10",
  1: "M1 2L3.5 0V10",
  2: "M.6 2.500Q.8 0 3 0Q5.4 0 5.4 2.600Q5.4 4.5 .5 10H5.6",
  3: "M.6 1.500Q1.3 0 3 0Q5.3 0 5.3 2.400Q5.3 4.7 2.3 4.700Q5.6 4.7 5.6 7.300Q5.6 10 3 10Q1 10 .4 8.3",
  4: "M4.3 10V0L.3 7H5.8",
  5: "M5.2 0H1.200L.8 4.500Q1.8 3.7 3 3.700Q5.6 3.7 5.6 6.800Q5.6 10 2.9 10Q1.1 10 .4 8.6",
  6: "M4.9 .8Q4.2 0 3.2 0Q.5 0 .5 6A2.55 3.2 0 1 0 5.6 6.800A2.55 3.2 0 1 0 .5 6.8",
  7: "M.4 0H5.600L2.2 10",
  8: "M3 4.600A2.2 2.3 0 1 1 3 0A2.2 2.3 0 1 1 3 4.600A2.6 2.7 0 1 1 3 10A2.6 2.7 0 1 1 3 4.6",
};

function glyph(char, cx, cy) {
  return `<path d="${GLYPHS[char]}" transform="translate(${cx - 3} ${cy - 5})" fill="none" stroke="#4a4a4a" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** Tablero en SVG. `lastMove` ({ from, to }) y el jaque se resaltan. */
export function boardSvg(fen, { orientation = "blancas", lastMove = null } = {}) {
  const chess = new Chess(fen);
  const flip = orientation === "negras";
  const checked = chess.isCheck() ? chess.findPiece({ type: "k", color: chess.turn() })[0] : null;
  const out = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = flip ? 7 - col : col;
      const rank = flip ? row + 1 : 8 - row;
      const square = "abcdefgh"[file] + rank;
      const [x, y] = [MARGIN + col * SQUARE, MARGIN + row * SQUARE];
      const rect = (fill) => out.push(`<rect x="${x}" y="${y}" width="${SQUARE}" height="${SQUARE}" fill="${fill}"/>`);
      const dark = (file + rank) % 2 === 1;
      const marked = lastMove && (square === lastMove.from || square === lastMove.to);
      if (square === checked) rect("#e0665a");
      else if (marked) rect(dark ? "#aaa23a" : "#cdd26a");
      else rect(dark ? "#b58863" : "#f0d9b5");
      const piece = chess.get(square);
      if (piece) out.push(`<g transform="translate(${x} ${y})">${PIECES[piece.color + piece.type]}</g>`);
    }
  }
  for (let i = 0; i < 8; i++) {
    const middle = MARGIN + (i + 0.5) * SQUARE;
    out.push(glyph("abcdefgh"[flip ? 7 - i : i], middle, SIDE - MARGIN / 2 - 1));
    out.push(glyph(String(flip ? i + 1 : 8 - i), MARGIN / 2, middle));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIDE} ${SIDE}"><rect width="${SIDE}" height="${SIDE}" fill="#fff"/>${out.join("")}</svg>`;
}

let ready = null;

/** WebAssembly en vez de un módulo nativo: funciona igual en Linux, Windows y macOS sin compilar nada. */
export async function boardPng(fen, options) {
  ready ??= readFile(require.resolve("@resvg/resvg-wasm/index_bg.wasm")).then(initWasm);
  await ready;
  const resvg = new Resvg(boardSvg(fen, options), { fitTo: { mode: "width", value: 800 }, font: { loadSystemFonts: false } });
  try {
    return Buffer.from(resvg.render().asPng());
  } finally {
    resvg.free();
  }
}
