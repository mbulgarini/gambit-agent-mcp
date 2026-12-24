import { Chess } from "chess.js";

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export function moveFromUci(chess, uci) {
  return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

/** Admite SAN o UCI, con o sin números de jugada, comentarios y resultado de PGN. */
export function tokenize(text = "") {
  return text
    .replace(/\{[^}]*\}/g, " ")
    .replace(/\d+\.(\.\.)?/g, " ")
    .split(/\s+/)
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*|\$\d+|\.+)$/.test(t));
}

export function buildPosition({ fen, jugadas } = {}) {
  let chess;
  try {
    chess = fen ? new Chess(fen) : new Chess();
  } catch (e) {
    throw new Error(`FEN no válido: ${e.message}`);
  }
  const startFen = chess.fen();
  const steps = [];
  for (const token of tokenize(jugadas)) {
    const fenBefore = chess.fen();
    let move;
    try {
      move = UCI.test(token) ? moveFromUci(chess, token) : chess.move(token);
    } catch {
      throw new Error(`Jugada ilegal o ambigua «${token}» en la posición ${fenBefore}`);
    }
    steps.push({ san: move.san, uci: move.from + move.to + (move.promotion ?? ""), fenBefore, fen: chess.fen() });
  }
  return { chess, startFen, steps, fen: chess.fen() };
}

/** Lichess escribe el enroque como rey captura torre (e1h1); aquí se pasa a UCI estándar. */
export function normalizeCastling(chess, uci) {
  const target = { e1h1: "e1g1", e1a1: "e1c1", e8h8: "e8g8", e8a8: "e8c8" }[uci];
  return target && chess.get(uci.slice(0, 2))?.type === "k" ? target : uci;
}

export function lineToSan(fen, uciMoves) {
  const chess = new Chess(fen);
  return uciMoves.map((uci) => moveFromUci(chess, normalizeCastling(chess, uci)).san);
}
