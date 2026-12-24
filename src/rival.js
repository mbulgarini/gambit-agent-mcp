import { setTimeout as sleep } from "node:timers/promises";
import { Chess } from "chess.js";
import { CHESSCOM_SPEEDS, chesscomPlayer, loadChesscom } from "./chesscom.js";
import { explorer, fidePlayer, LichessError, playerGames } from "./lichess.js";
import { buildPosition } from "./position.js";

const MIN_MASTERS = 30; // con menos partidas de maestros no hay práctica con la que comparar
const MIN_PERIOD = 8; // partidas necesarias en cada periodo para hablar de un cambio
const MIN_WEAK = 5;
const MAX_LIST = 10;
const RATED = [1600, 1800, 2000, 2200, 2500]; // sin el grupo de 1500, que incluye a los oponentes sin Elo

const pct = (n, total) => (total ? Math.round((1000 * n) / total) / 10 : null);

/** Intervalo de Wilson al 95 %. Con tablas de por medio es algo más ancho de lo necesario. */
export function interval(points, n) {
  if (!n) return null;
  const z = 1.96;
  const p = points / n;
  const mid = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const at = (x) => Math.round((1000 * x) / (1 + (z * z) / n)) / 10;
  return [Math.max(0, at(mid - half)), Math.min(100, at(mid + half))];
}

/** Diferencia entre dos proporciones, en desviaciones típicas. */
export function zScore(a, na, b, nb) {
  const p = (a + b) / (na + nb);
  const se = Math.sqrt(p * (1 - p) * (1 / na + 1 / nb));
  return se ? (a / na - b / nb) / se : 0;
}

const score = (x) => ({ partidas: x.partidas, puntuacion_pct: pct(x.puntos, x.partidas), intervalo_95: interval(x.puntos, x.partidas) });

const monthsBefore = (ym, n) => {
  const [y, m] = ym.split("-").map(Number);
  const k = y * 12 + (m - 1) - n;
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`;
};

/** Numera una línea desde la posición de partida: «1.e4 c5 2.Nf3». */
export function numbered(startFen, sans) {
  const f = startFen.split(" ");
  let white = f[1] === "w";
  let n = Number(f[5]);
  return sans
    .map((san, i) => {
      const text = white ? `${n}.${san}` : i ? san : `${n}...${san}`;
      if (!white) n++;
      white = !white;
      return text;
    })
    .join(" ");
}

export async function prepareRival(pos, a) {
  const color = a.color_rival === "blancas" ? "white" : "black";
  const who = { fideId: a.fide_id, cuenta: a.cuenta_lichess, color };
  const now = new Date().toISOString().slice(0, 7);
  const end = a.hasta ? (a.hasta.length === 4 ? `${a.hasta}-12` : a.hasta) : now;
  const cut = a.cambios_desde ?? monthsBefore(end < now ? end : now, 12);
  const mastersSince = a.maestros_desde ?? String(Number(now.slice(0, 4)) - 10);
  const filters = { desde: a.desde, hasta: a.hasta, ritmos: a.ritmos, ratings: a.ratings };
  // Sin filtro, Lichess cuenta como 1500 a quien no tiene Elo y falsea las medias.
  const eloIsReal = Boolean(a.cuenta_lichess || a.cuenta_chesscom || (a.ratings?.length && !a.ratings.includes(1400)));

  let calls = 0;
  const ask = async (fn) => {
    calls++;
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof LichessError) || !e.retryMs) throw e;
      await sleep(e.retryMs + 500);
      return fn();
    }
  };
  // Chess.com no tiene explorador: se descargan las partidas una vez y las consultas se resuelven en memoria.
  const chesscom = a.cuenta_chesscom
    ? await loadChesscom({
        cuenta: a.cuenta_chesscom,
        color,
        desde: a.desde,
        hasta: a.hasta,
        maxPlies: a.fen ? Infinity : Math.max(2 * a.hasta_jugada, pos.steps.length) + 2,
      })
    : null;
  const fenAfter = (moves) => buildPosition({ fen: pos.startFen, jugadas: moves.join(" ") }).fen;
  const played = async (moves, extra) =>
    chesscom ? chesscom.query(fenAfter(moves), { ...filters, ...extra }) : ask(() => playerGames(who, { startFen: pos.startFen, moves, ...filters, ...extra }));
  const masters = (moves) => ask(() => explorer("masters", { startFen: pos.startFen, moves, desde: mastersSince, max_jugadas: 50, partidas: 0 }));

  const root = { moves: pos.steps.map((s) => s.uci), sans: pos.steps.map((s) => s.san), fen: pos.fen };
  const total = await played(root.moves, { historial: Boolean(a.fide_id) });
  const jugador = a.fide_id ? await ask(() => fidePlayer(a.fide_id)) : null;
  const result = {
    rival: a.fide_id
      ? { fide_id: a.fide_id, nombre: jugador?.name ?? null, titulo: jugador?.title ?? null, elo: { clasico: jugador?.standard ?? null, rapido: jugador?.rapid ?? null, blitz: jugador?.blitz ?? null } }
      : a.cuenta_chesscom
        ? await chesscomPlayer(a.cuenta_chesscom)
        : { cuenta_lichess: a.cuenta_lichess },
    color_rival: a.color_rival,
    posicion: { linea: numbered(pos.startFen, root.sans) || "inicial", fen: pos.fen },
    filtros: { ...filters, cambios_desde: cut, maestros_desde: mastersSince },
  };
  if (!total.partidas) {
    return {
      ...result,
      muestra: { partidas: 0 },
      avisos: ["No hay partidas con estos filtros en esta base. No significa que el rival no juegue la línea."],
    };
  }

  const speeds = a.ritmos ?? (chesscom ? CHESSCOM_SPEEDS : ["classical", "rapid", "blitz", "bullet"]);
  const porRitmo = {};
  for (const r of speeds) {
    const s = speeds.length === 1 ? total : await played(root.moves, { ritmos: [r] });
    if (s.partidas) porRitmo[r] = score(s);
  }
  const rated = eloIsReal ? total : await played(root.moves, { ratings: RATED });
  const muestra = {
    ...score(total),
    primera: total.meses[0] ?? null,
    ultima: [total.meses.at(-1), total.enlaces[0]?.fecha].filter(Boolean).sort().at(-1) ?? null,
    por_ritmo: porRitmo,
    elo_medio_oponentes: rated.partidas
      ? Math.round(rated.jugadas.reduce((t, m) => t + m.elo_medio_oponentes * m.partidas, 0) / rated.jugadas.reduce((t, m) => t + m.partidas, 0))
      : null,
    partidas_con_elo_del_oponente: rated.partidas,
    // variantes (960 y otras), posiciones de inicio distintas y partidas sin jugadas
    ...(chesscom && { partidas_omitidas: chesscom.omitidas }),
  };

  // Recorrido: siempre se abre la posición pendiente con más partidas del rival.
  const base = total.puntos / total.partidas;
  const pending = [{ ...root, n: total.partidas }];
  const seen = new Set();
  const repertorio = [];
  const deviations = [];
  const cambios = [];
  const weak = [];
  let corte = null;
  while (pending.length && calls < a.max_consultas) {
    pending.sort((x, y) => y.n - x.n);
    const node = pending.shift();
    const key = node.fen.split(" ").slice(0, 4).join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    const chess = new Chess(node.fen);
    if (chess.isGameOver() || chess.moveNumber() > a.hasta_jugada) continue;
    const rivalToMove = (chess.turn() === "w") === (color === "white");
    let all, recent, theory;
    try {
      all = await played(node.moves);
      if (rivalToMove) {
        recent = await played(node.moves, { desde: a.desde && a.desde > cut ? a.desde : cut });
        theory = await masters(node.moves);
      }
    } catch (e) {
      if (!(e instanceof LichessError)) throw e;
      corte = e.message;
      pending.push(node);
      break;
    }
    const moves = all.jugadas.filter((m) => m.partidas >= a.min_partidas);
    if (!moves.length) continue;
    const linea = numbered(pos.startFen, node.sans) || "inicial";
    const older = all.partidas - (recent?.partidas ?? 0);
    const entry = { linea, apertura: all.apertura ?? theory?.apertura ?? null, juega: rivalToMove ? "rival" : "oponente", partidas: all.partidas, jugadas: [] };
    if (rivalToMove) entry.partidas_maestros = theory.partidas;

    for (const m of moves) {
      const next = chess.move(m.san);
      const child = {
        moves: [...node.moves, next.from + next.to + (next.promotion ?? "")],
        sans: [...node.sans, next.san],
        fen: chess.fen(),
        n: m.partidas,
      };
      chess.undo();
      pending.push(child);
      const line = numbered(pos.startFen, child.sans);
      const row = { jugada: m.san, uso_pct: pct(m.partidas, all.partidas), ...score(m) };
      if (eloIsReal) Object.assign(row, { elo_medio_oponentes: m.elo_medio_oponentes, rendimiento: m.rendimiento });
      if (rivalToMove) {
        const inMasters = theory.jugadas.find((x) => x.jugada === m.san)?.partidas ?? 0;
        row.maestros_pct = theory.partidas >= MIN_MASTERS ? pct(inMasters, theory.partidas) : null;
        const nRecent = recent.jugadas.find((x) => x.san === m.san)?.partidas ?? 0;
        row.partidas_recientes = nRecent;
        if (row.maestros_pct !== null && row.maestros_pct < a.umbral_maestros_pct) {
          deviations.push({ child, linea: line, ...row, principal_de_maestros: theory.jugadas[0]?.jugada, theory: theory.partidas });
        }
        if (recent.partidas >= MIN_PERIOD && older >= MIN_PERIOD) {
          const z = zScore(nRecent, recent.partidas, m.partidas - nRecent, older);
          if (Math.abs(z) >= 1.96) {
            cambios.push({
              linea: line,
              antes: { uso_pct: pct(m.partidas - nRecent, older), partidas_en_la_posicion: older },
              reciente: { uso_pct: pct(nRecent, recent.partidas), partidas_en_la_posicion: recent.partidas },
              z: Math.round(z * 10) / 10,
            });
          }
        }
      }
      // Diferencia con su media en errores típicos: así una muestra enorme casi igual a la media no encabeza la lista.
      const gap = (base - m.puntos / m.partidas) / Math.sqrt((base * (1 - base)) / m.partidas || Infinity);
      if (m.partidas >= MIN_WEAK && m.partidas < all.partidas && gap >= 1) {
        weak.push({ gap, linea: line, ...score(m), por_debajo_de_su_media: row.intervalo_95[1] < 100 * base ? "claro" : "indicio" });
      }
      entry.jugadas.push(row);
    }
    repertorio.push(entry);
  }

  // Cada desvío se contrasta con la posición resultante: una jugada rara puede ser solo otro orden de jugadas.
  deviations.sort((x, y) => y.partidas - x.partidas);
  const desvios = [];
  for (const { child, theory, ...d } of deviations.slice(0, MAX_LIST)) {
    try {
      const after = await masters(child.moves);
      const games = await played(child.moves);
      desvios.push({
        ...d,
        tipo: after.partidas >= (theory * a.umbral_maestros_pct) / 100 ? "otro_orden_de_jugadas" : "desvio",
        partidas_maestros_tras_la_jugada: after.partidas,
        partidas_enlazadas: games.enlaces.slice(0, 5),
      });
    } catch (e) {
      if (!(e instanceof LichessError)) throw e;
      corte ??= e.message;
      desvios.push({ ...d, tipo: "sin_comprobar" });
    }
  }

  const left = pending.filter((p) => p.n >= a.min_partidas && Number(p.fen.split(" ")[5]) <= a.hasta_jugada && !seen.has(p.fen.split(" ").slice(0, 4).join(" "))).length;
  return {
    ...result,
    muestra,
    repertorio,
    desvios_de_maestros: desvios,
    cambios_recientes: cambios.sort((x, y) => Math.abs(y.z) - Math.abs(x.z)).slice(0, MAX_LIST),
    donde_puntua_peor: weak.sort((x, y) => y.gap - x.gap).slice(0, MAX_LIST).map(({ gap, ...w }) => w),
    recorrido: {
      completo: !left && !corte,
      consultas: calls,
      posiciones_pendientes: left,
      desvios_no_listados: Math.max(0, deviations.length - MAX_LIST),
      ...(corte && { interrumpido_por: corte }),
    },
    avisos: [
      a.fide_id
        ? "Solo cuenta partidas retransmitidas por Lichess, incluidas algunas jugadas en línea; faltan torneos no retransmitidos y partidas antiguas."
        : `Solo cuenta partidas de esa cuenta de ${chesscom ? "Chess.com" : "Lichess"}; en línea se suele jugar de otra forma que en torneo.`,
      ...(chesscom
        ? ["Chess.com publica sus datos con hasta 24 horas de retraso, y las partidas clásicas en vivo figuran como rapid."]
        : []),
      "La puntuación depende también del nivel de los oponentes y del ritmo. «Indicio» significa que la diferencia puede ser azar.",
      "Se comparan muchas líneas a la vez, así que algún cambio o punto débil puede aparecer por casualidad: revisa las partidas.",
    ],
  };
}
