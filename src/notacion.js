const EN = { K: "k", Q: "q", R: "r", B: "b", N: "n" };
// En español la R es el rey; las letras inglesas que no chocan también se aceptan.
const LETTERS = { en: EN, es: { ...EN, R: "k", D: "q", T: "r", A: "b", C: "n" } };
const TO_SPANISH = { K: "R", Q: "D", R: "T", B: "A", N: "C" };

export const toNotation = (san, notation) => (notation === "es" ? san.replace(/[KQRBN]/g, (l) => TO_SPANISH[l]) : san);

const MOVE = /^([A-Z])?([a-h])?([1-8])?[x:]?([a-h][1-8])(?:=?\(?([A-Za-z])\)?)?$/;

function matches(legal, text, letters) {
  const m = text.match(MOVE);
  if (!m) return [];
  const [, letter, file, rank, to, promotion] = m;
  if (letter && !letters[letter]) return [];
  if (!letter && !rank && file === to[0]) return []; // «cc3» no es de peón: es «Cc3» sin mayúscula
  // Sin letra es un peón, salvo que se dé la casilla de origen completa (g1f3).
  const piece = letter ? letters[letter] : file && rank ? null : "p";
  const up = promotion?.toUpperCase();
  const promoted = up && (up === "R" ? "r" : letters[up]);
  if (up && !promoted) return [];
  return legal.filter(
    (l) =>
      l.to === to &&
      !(letter && l.san.startsWith("O-O")) && // «Rg1» no es el enroque: se escribe 0-0
      (!piece || l.piece === piece) &&
      (!file || l.from[0] === file) &&
      (!rank || l.from[1] === rank) &&
      (!up || l.promotion === promoted),
  );
}

/** Traduce lo que escribe una persona («Cf3», «0-0», «E4», «e8=D», «g1f3») a una jugada legal. */
export function readMove(chess, input, notation = "es") {
  const text = input
    .trim()
    .replace(/^\d+\s*\.+\s*/, "")
    .replace(/\s*(e\.?\s?p\.?)?[\s+#!?]*$/i, "")
    .replace(/(?<=[a-h][1-8])-(?=[a-h][1-8])/i, "");
  const legal = chess.moves({ verbose: true });
  const castling = text.match(/^[o0]-?[o0](-?[o0])?$/i);
  let found;
  if (castling) found = legal.filter((l) => l.san.replace(/[+#]/, "") === (castling[1] ? "O-O-O" : "O-O"));
  else {
    const letters = LETTERS[notation];
    found = matches(legal, text, letters);
    // El teclado del teléfono pone mayúscula inicial: «E4», «Exd5». «Cd5» no se toca, porque es un caballo.
    if (!found.length && /^[A-H]([1-8]|[x:])/.test(text)) found = matches(legal, text[0].toLowerCase() + text.slice(1), letters);
    if (!found.length && /^[a-z]/.test(text)) found = matches(legal, text[0].toUpperCase() + text.slice(1), letters);
  }
  if (found.length === 1) return found[0];
  if (!found.length) throw new Error(`Jugada ilegal o no reconocida: «${input}». La partida no ha cambiado.`);
  const options = found.map((l) => toNotation(l.san, notation)).join(", ");
  throw new Error(`Jugada ambigua: «${input}» puede ser ${options}. La partida no ha cambiado.`);
}
