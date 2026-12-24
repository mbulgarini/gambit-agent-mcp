import { setTimeout as sleep } from "node:timers/promises";
import { Chess } from "chess.js";
import { EnvHttpProxyAgent, fetch } from "undici";
import { tokenize } from "./position.js";

const dispatcher = new EnvHttpProxyAgent();
const apiUrl = () => process.env.CHESSCOM_API_URL ?? "https://api.chess.com";
const RETRY_MS = 60000;
const DRAWS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

/** Chess.com no tiene ritmo clásico: todo lo que dura 10 minutos o más es «rapid». */
export const CHESSCOM_SPEEDS = ["rapid", "blitz", "bullet", "correspondence"];

/** API pública de solo lectura, sin clave. Las consultas van de una en una: en paralelo devuelve 429. */
async function get(path, retry = true) {
  let res;
  try {
    res = await fetch(`${apiUrl()}/pub/${path}`, {
      headers: { "User-Agent": "gambit-agent-mcp/0.1", Accept: "application/json" },
      dispatcher,
      signal: AbortSignal.timeout(60000),
    });
  } catch (e) {
    throw new Error(`No se pudo conectar con Chess.com: ${e.cause?.message ?? e.message}`);
  }
  if (res.status === 429 && retry) {
    await res.body?.cancel();
    await sleep(RETRY_MS);
    return get(path, false);
  }
  const body = await res.text();
  if (res.status === 404) return null;
  if (res.status === 403) {
    throw new Error("Chess.com rechazó la consulta (403). Suele ser su protección contra tráfico automático: espera unos minutos antes de repetir.");
  }
  if (!res.ok) throw new Error(`Chess.com respondió ${res.status}: ${body.slice(0, 200)}`);
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("Chess.com devolvió una respuesta que no es JSON.");
  }
}

const missing = (cuenta) => new Error(`No existe la cuenta «${cuenta}» en Chess.com.`);

export async function chesscomPlayer(cuenta) {
  const user = cuenta.toLowerCase();
  const p = await get(`player/${user}`);
  if (!p) throw missing(cuenta);
  const s = (await get(`player/${user}/stats`)) ?? {};
  const elo = (k) => s[k]?.last?.rating ?? null;
  return {
    cuenta_chesscom: p.username,
    nombre: p.name ?? null,
    titulo: p.title ?? null,
    pais: p.country?.split("/").at(-1) ?? null,
    estado: p.status ?? null,
    elo_chesscom: { rapid: elo("chess_rapid"), blitz: elo("chess_blitz"), bullet: elo("chess_bullet"), correspondence: elo("chess_daily") },
    elo_fide_declarado: s.fide || null,
    url: p.url,
  };
}

const key = (fen) => fen.split(" ").slice(0, 4).join(" ");
const START = key(new Chess().fen());

/** Reproduce jugadas recordando las posiciones ya vistas: las partidas de un jugador comparten la apertura. */
function replayer() {
  const known = new Map();
  return (sans, maxPlies) => {
    const path = [];
    let fen = new Chess().fen();
    for (const token of sans.slice(0, maxPlies)) {
      const id = `${fen}|${token}`;
      let next = known.get(id);
      if (!next) {
        const chess = new Chess(fen);
        const move = chess.move(token);
        next = { san: move.san, fen: chess.fen() };
        known.set(id, next);
      }
      path.push([key(fen), next.san]);
      fen = next.fen;
    }
    path.push([key(fen), null]);
    return path;
  };
}

function readGame(g, user, color) {
  if (g[color]?.username?.toLowerCase() !== user) return null;
  const rival = g[color === "white" ? "black" : "white"];
  const fen = g.pgn?.match(/^\[FEN "([^"]+)"\]/m)?.[1];
  if (g.rules !== "chess" || (fen && key(fen) !== START)) return "omitida";
  const sans = tokenize((g.pgn ?? "").replace(/^\[.*\]\s*$/gm, ""));
  if (!sans.length) return "omitida";
  const result = g[color].result;
  return {
    sans,
    puntos: result === "win" ? 1 : DRAWS.has(result) ? 0.5 : 0,
    ritmo: g.time_class === "daily" ? "correspondence" : g.time_class,
    elo: rival.rating ?? null,
    fecha: new Date(g.end_time * 1000).toISOString().slice(0, 10),
    fin: g.end_time,
    blancas: g.white.username,
    negras: g.black.username,
    url: g.url,
  };
}

const within = (ym, desde, hasta) => (!desde || ym.slice(0, desde.length) >= desde) && (!hasta || ym.slice(0, hasta.length) <= hasta);

/**
 * Descarga las partidas de una cuenta con un color y devuelve una consulta con el mismo formato que `playerGames`.
 * Busca por posición, así que reúne transposiciones, igual que el explorador de Lichess.
 */
export async function loadChesscom({ cuenta, color, desde, hasta, maxPlies = Infinity }) {
  const user = cuenta.toLowerCase();
  const list = await get(`player/${user}/games/archives`);
  if (!list) throw missing(cuenta);
  if (!Array.isArray(list.archives)) throw new Error("Chess.com devolvió datos incompletos.");
  const months = list.archives.map((u) => u.split("/").slice(-2)).filter(([y, m]) => within(`${y}-${m}`, desde, hasta));

  const replay = replayer();
  const index = new Map();
  let omitidas = 0;
  for (const [y, m] of months) {
    const month = await get(`player/${user}/games/${y}/${m}`);
    if (!Array.isArray(month?.games)) throw new Error(`Chess.com no devolvió las partidas de ${y}-${m}.`);
    for (const raw of month.games) {
      const game = readGame(raw, user, color);
      if (!game) continue;
      let path;
      try {
        path = game !== "omitida" && replay(game.sans, maxPlies);
      } catch {
        // partida con jugadas ilegibles
      }
      if (!path) {
        omitidas++;
        continue;
      }
      delete game.sans;
      const visited = new Set();
      for (const [pos, san] of path) {
        if (visited.has(pos)) continue;
        visited.add(pos);
        if (!index.has(pos)) index.set(pos, []);
        index.get(pos).push({ game, san });
      }
    }
  }

  const count = (games) => ({ partidas: games.length, puntos: games.reduce((t, g) => t + g.puntos, 0) });
  const rating = (games) => {
    const rated = games.filter((g) => g.elo);
    if (!rated.length) return { elo_medio_oponentes: null, rendimiento: null };
    const mean = rated.reduce((t, g) => t + g.elo, 0) / rated.length;
    const { puntos } = count(rated);
    return { elo_medio_oponentes: Math.round(mean), rendimiento: Math.round(mean + 800 * (puntos / rated.length - 0.5)) };
  };

  function query(fen, { ritmos, desde: from, hasta: to } = {}) {
    const hits = (index.get(key(fen)) ?? []).filter(
      ({ game }) => (!ritmos?.length || ritmos.includes(game.ritmo)) && within(game.fecha.slice(0, 7), from, to),
    );
    const byMove = new Map();
    for (const { game, san } of hits) {
      if (!san) continue;
      if (!byMove.has(san)) byMove.set(san, []);
      byMove.get(san).push(game);
    }
    const games = hits.map((h) => h.game).sort((a, b) => b.fin - a.fin);
    return {
      apertura: null,
      ...count(games),
      ...rating(games),
      jugadas: [...byMove].map(([san, gs]) => ({ san, ...count(gs), ...rating(gs) })).sort((a, b) => b.partidas - a.partidas),
      enlaces: games.slice(0, 8).map((g) => ({
        blancas: g.blancas,
        negras: g.negras,
        resultado: g.puntos === 0.5 ? "1/2-1/2" : (g.puntos === 1) === (color === "white") ? "1-0" : "0-1",
        ritmo: g.ritmo,
        fecha: g.fecha,
        url: g.url,
      })),
      meses: [...new Set(games.map((g) => g.fecha.slice(0, 7)))].sort(),
    };
  }
  return { query, omitidas };
}
