import { Chess, SQUARES } from "chess.js";

const FILES = "abcdefgh";
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const HOME = { w: { n: ["b1", "g1"], b: ["c1", "f1"] }, b: { n: ["b8", "g8"], b: ["c8", "f8"] } };
const other = (c) => (c === "w" ? "b" : "w");
const file = (s) => FILES.indexOf(s[0]);
/** Fila vista desde el bando: 1 es su primera fila. */
const rank = (s, c) => (c === "w" ? +s[1] : 9 - s[1]);
const isLight = (s) => (file(s) + +s[1]) % 2 === 0;

/** El mismo tablero con el turno del otro bando, o null si quien mueve está en jaque. */
function swapTurn(chess) {
  if (chess.inCheck()) return null;
  const [board, turn, castling, , , number] = chess.fen().split(" ");
  return `${board} ${other(turn)} ${castling} - 0 ${number}`;
}

/**
 * Hechos de una posición para no contarlos a ojo: peones, casillas, actividad, reyes y objetivos.
 * No valora ni ordena por importancia; de eso se ocupa quien siga el método de valorar.md.
 */
export function measure(chess) {
  const pieces = chess.board().flat().filter(Boolean);
  const kings = Object.fromEntries(pieces.filter((p) => p.type === "k").map((p) => [p.color, p.square]));
  const mover = chess.turn();
  if (chess.isAttacked(kings[other(mover)], mover)) throw new Error("La posición no es legal: está en jaque el bando que no mueve.");

  const name = (s) => {
    const { type } = chess.get(s);
    return type === "p" ? s : type.toUpperCase() + s;
  };
  const attackers = { w: {}, b: {} }; // attackers[color][casilla]: casillas desde las que ese bando la ataca o defiende
  const reach = {}; // reach[casilla]: casillas que ataca la pieza de esa casilla
  for (const color of ["w", "b"])
    for (const s of SQUARES)
      for (const from of (attackers[color][s] = chess.attackers(s, color))) (reach[from] ??= []).push(s);
  const byPawn = (s, color) => attackers[color][s].some((q) => chess.get(q).type === "p");
  const pawns = Object.fromEntries(["w", "b"].map((c) => [c, pieces.filter((p) => p.type === "p" && p.color === c).map((p) => p.square)]));
  const onFile = (c, f) => pawns[c].filter((s) => file(s) === f);
  const beside = (c, s) => pawns[c].filter((q) => Math.abs(file(q) - file(s)) === 1);

  // Quitar y poner piezas altera los derechos de enroque: se hace en una copia.
  const scratch = new Chess(chess.fen());
  /** Clavada al rey: al quitar la pieza, el rey queda atacado desde una casilla nueva. */
  const pinned = (s, c) => {
    const p = chess.get(s);
    if (p.type === "k") return false;
    scratch.remove(s);
    const now = scratch.attackers(kings[c], other(c));
    scratch.put(p, s);
    return now.some((q) => !attackers[other(c)][kings[c]].includes(q));
  };

  const side = (c) => {
    const rival = other(c);
    const own = pawns[c];
    const mine = pieces.filter((p) => p.color === c);
    const front = (s) => s[0] + (+s[1] + (c === "w" ? 1 : -1));

    const peones = {
      casillas: own,
      islas: [...FILES].filter((_, f) => onFile(c, f).length && !onFile(c, f - 1).length).length,
      aislados: own.filter((s) => !beside(c, s).length),
      doblados_en_columna: [...FILES].filter((_, f) => onFile(c, f).length > 1),
      // Sus vecinos ya lo han pasado y un peón rival domina la casilla de delante.
      retrasados: own.filter((s) => {
        const near = beside(c, s);
        return near.length && near.every((q) => rank(q, c) > rank(s, c)) && !own.includes(front(s)) && byPawn(front(s), rival);
      }),
      pasados: own.filter((s) => !pawns[rival].some((q) => Math.abs(file(q) - file(s)) <= 1 && rank(q, c) > rank(s, c))),
    };

    const casillas = {
      // De la cuarta a la sexta fila, apoyadas por un peón propio y a salvo de los peones rivales para siempre.
      puestos_avanzados: SQUARES.filter(
        (s) => rank(s, c) >= 4 && rank(s, c) <= 6 && byPawn(s, c) && !beside(rival, s).some((q) => rank(q, c) > rank(s, c)),
      ),
      // En la tercera o cuarta fila propia y sin peón que pueda llegar a defenderlas.
      debiles: SQUARES.filter(
        (s) => rank(s, c) >= 3 && rank(s, c) <= 4 && !own.includes(s) && !beside(c, s).some((q) => rank(q, c) < rank(s, c)),
      ),
      controladas_en_campo_rival: SQUARES.filter((s) => rank(s, c) >= 5 && attackers[c][s].length && !byPawn(s, rival)).length,
      columnas_semiabiertas: [...FILES].filter((_, f) => !onFile(c, f).length && onFile(rival, f).length),
    };

    const piezas = mine
      .filter((p) => !"pk".includes(p.type))
      .map((p) => {
        const free = (reach[p.square] ?? []).filter((q) => chess.get(q)?.color !== c && !byPawn(q, rival));
        const out = { pieza: name(p.square), casillas_utiles: free.length, en_campo_rival: free.filter((q) => rank(q, c) >= 5).length };
        if (HOME[c][p.type]?.includes(p.square)) out.en_su_casilla_inicial = true;
        if (p.type === "b") {
          const same = own.filter((s) => isLight(s) === isLight(p.square)).length;
          out.peones_propios_en_su_color = `${same} de ${own.length}`;
        }
        return out;
      })
      .sort((a, b) => a.casillas_utiles - b.casillas_utiles);

    const objetivos = mine
      .filter((p) => p.type !== "k")
      .map((p) => ({
        pieza: name(p.square),
        atacada_por: attackers[rival][p.square].map(name),
        defendida_por: attackers[c][p.square].map(name),
        clavada: pinned(p.square, c),
      }))
      .filter((o) => o.atacada_por.length || o.clavada || (!o.defendida_por.length && o.pieza.length === 3));

    const k = kings[c];
    const files = [file(k) - 1, file(k), file(k) + 1].filter((f) => f >= 0 && f < 8);
    const zone = [k, ...reach[k]];
    const rights = chess.getCastlingRights(c);
    const rey = {
      casilla: k,
      puede_enrocar: [rights.k && "corto", rights.q && "largo"].filter(Boolean),
      peones_delante: own.filter((s) => files.includes(file(s)) && [1, 2].includes(rank(s, c) - rank(k, c))),
      columnas_sin_peon_propio: files.filter((f) => !onFile(c, f).length).map((f) => FILES[f]),
      piezas_rivales_que_miran_su_zona: [...new Set(zone.flatMap((s) => attackers[rival][s]))]
        .filter((q) => !"pk".includes(chess.get(q).type))
        .map(name),
    };
    return { peones, casillas, piezas_de_menos_a_mas_activa: piezas, atacadas_clavadas_o_sin_defensa: objetivos, rey };
  };

  const points = (c) => pieces.filter((p) => p.color === c).reduce((sum, p) => sum + VALUE[p.type], 0);
  const list = (c) => [..."qrbnp"].map((t) => t.toUpperCase().repeat(pieces.filter((p) => p.color === c && p.type === t).length)).join("");
  return {
    fen: chess.fen(),
    turno: mover === "w" ? "blancas" : "negras",
    jaque: chess.inCheck(),
    material: { blancas: list("w"), negras: list("b"), diferencia_en_puntos_para_blancas: points("w") - points("b") },
    columnas_abiertas: [...FILES].filter((_, f) => !onFile("w", f).length && !onFile("b", f).length),
    blancas: side("w"),
    negras: side("b"),
    fen_con_el_otro_turno: swapTurn(chess),
  };
}
