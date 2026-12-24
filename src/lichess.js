import { EnvHttpProxyAgent, fetch } from "undici";

const dispatcher = new EnvHttpProxyAgent();
const explorerUrl = () => process.env.LICHESS_EXPLORER_URL ?? "https://explorer.lichess.org";
const apiUrl = () => process.env.LICHESS_API_URL ?? "https://lichess.org";

export class LichessError extends Error {
  /** Milisegundos que hay que esperar antes de repetir la consulta, si el fallo es por límite de uso. */
  retryMs = 0;
}

function limited(ms) {
  const e = new LichessError(`Lichess limitó las consultas; reintenta en ${Math.ceil(ms / 1000)} s.`);
  e.retryMs = ms;
  return e;
}

const cache = new Map();
const CACHE_MAX = 2000;
const INDEX_MS = 120000;
let queue = Promise.resolve();
let blockedUntil = 0;

/** Lichess pide una sola consulta a la vez y esperar un minuto tras un 429. */
function get(url, read) {
  if (cache.has(url)) return Promise.resolve(cache.get(url));
  const job = queue.then(() => request(url, read));
  queue = job.catch(() => {});
  return job;
}

async function request(url, read) {
  if (cache.has(url)) return cache.get(url);
  const wait = blockedUntil - Date.now();
  if (wait > 0) throw limited(wait);
  const headers = { "User-Agent": "gambit-agent-mcp/0.1", Accept: "application/json" };
  if (process.env.LICHESS_TOKEN) headers.Authorization = `Bearer ${process.env.LICHESS_TOKEN}`;
  let res;
  try {
    res = await fetch(url, { headers, dispatcher, signal: AbortSignal.timeout(read ? INDEX_MS : 20000) });
  } catch (e) {
    throw new LichessError(`No se pudo conectar con ${new URL(url).host}: ${e.cause?.message ?? e.message}`);
  }
  if (res.status === 429) {
    blockedUntil = Date.now() + 60000;
    throw limited(60000);
  }
  if (res.status === 401) {
    throw new LichessError(
      "Lichess exige un token personal válido para consultar partidas (401). Créalo sin permisos en " +
        "https://lichess.org/account/oauth/token y ponlo como LICHESS_TOKEN en el bloque env de tu cliente MCP.",
    );
  }
  let data = null;
  if (res.status !== 404) {
    const body = await (read ? read(res) : res.text());
    if (!res.ok) throw new LichessError(`Lichess respondió ${res.status}: ${body.slice(0, 200)}`);
    try {
      data = JSON.parse(body);
    } catch {
      throw new LichessError("Lichess devolvió una respuesta que no es JSON.");
    }
  } else if (!url.startsWith(apiUrl() + "/api/")) {
    throw new LichessError("Lichess respondió 404 en el explorador.");
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(url, data);
  return data;
}

export async function explorer(base, { startFen, moves, desde, hasta, ratings, ritmos, max_jugadas = 12, partidas = 4 }) {
  const q = new URLSearchParams({ fen: startFen, play: moves.join(","), moves: max_jugadas, topGames: partidas });
  if (desde) q.set("since", desde);
  if (hasta) q.set("until", hasta);
  if (base !== "masters") {
    if (ratings?.length) q.set("ratings", ratings.join(","));
    if (ritmos?.length) q.set("speeds", ritmos.join(","));
  }
  const d = await get(`${explorerUrl()}/${base}?${q}`);
  const games = (x) => x.white + x.draws + x.black;
  if (![d?.white, d?.draws, d?.black].every(Number.isFinite)) {
    throw new LichessError("El explorador devolvió datos incompletos.");
  }
  const pct = (n, t) => (t ? Math.round((1000 * n) / t) / 10 : null);
  const stats = (x) => ({
    partidas: games(x),
    blancas_pct: pct(x.white, games(x)),
    tablas_pct: pct(x.draws, games(x)),
    negras_pct: pct(x.black, games(x)),
  });
  return {
    base,
    apertura: d.opening ? `${d.opening.eco} ${d.opening.name}` : null,
    ...stats(d),
    jugadas: (d.moves ?? []).map((m) => ({ jugada: m.san, uci: m.uci, elo_medio: m.averageRating ?? null, ...stats(m) })),
    partidas_destacadas: (d.topGames ?? []).map((g) => ({
      blancas: g.white?.name,
      elo_blancas: g.white?.rating,
      negras: g.black?.name,
      elo_negras: g.black?.rating,
      resultado: g.winner === "white" ? "1-0" : g.winner === "black" ? "0-1" : "1/2-1/2",
      fecha: g.month ?? g.year,
      id: g.id,
    })),
  };
}

export function cloudEval(fen, multipv) {
  return get(`${apiUrl()}/api/cloud-eval?${new URLSearchParams({ fen, multiPv: multipv })}`);
}

export const fidePlayer = (id) => get(`${apiUrl()}/api/fide/player/${id}`);
export const searchFide = (name) => get(`${apiUrl()}/api/fide/player?${new URLSearchParams({ q: name })}`);

/** La base por cuenta responde con NDJSON mientras indexa: solo vale la última línea, la más completa. */
async function lastLine(res) {
  const body = await res.text().catch(() => {
    throw new LichessError("Lichess sigue indexando las partidas de esa cuenta; repite la consulta en unos minutos.");
  });
  return res.ok ? (body.trim().split("\n").at(-1) ?? "") : body;
}

/** Lichess reparte los enlaces entre tres listas y ninguna está completa. */
function links(games) {
  const byUrl = new Map();
  for (const g of games) {
    const url = g.url ?? `https://lichess.org/${g.id}`;
    byUrl.set(url, {
      blancas: g.white?.name,
      negras: g.black?.name,
      resultado: g.winner === "white" ? "1-0" : g.winner === "black" ? "0-1" : "1/2-1/2",
      ritmo: g.speed,
      fecha: String(g.month ?? g.year),
      evento: g.broadcastName,
      url,
    });
  }
  return [...byUrl.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));
}

/** Partidas de un jugador con un color: por id FIDE (retransmisiones) o por cuenta de Lichess. */
export async function playerGames({ fideId, cuenta, color }, { startFen, moves, desde, hasta, ratings, ritmos, historial }) {
  const q = new URLSearchParams({ player: fideId ?? cuenta, color, fen: startFen, play: moves.join(","), moves: 50, recentGames: 4 });
  if (fideId) q.set("topGames", 4);
  if (desde) q.set("since", desde);
  if (hasta) q.set("until", hasta);
  if (ratings?.length) q.set("ratings", ratings.join(","));
  if (ritmos?.length) q.set("speeds", ritmos.join(","));
  if (historial) q.set("history", true);
  const d = await get(`${explorerUrl()}/${fideId ? "broadcasts" : "player"}?${q}`, fideId ? undefined : lastLine);
  if (![d?.white, d?.draws, d?.black].every(Number.isFinite)) {
    throw new LichessError("El explorador devolvió datos incompletos.");
  }
  const count = (x) => ({
    partidas: x.white + x.draws + x.black,
    puntos: (color === "white" ? x.white : x.black) + x.draws / 2,
  });
  return {
    apertura: d.opening ? `${d.opening.eco} ${d.opening.name}` : null,
    ...count(d),
    jugadas: (d.moves ?? []).map((m) => ({
      san: m.san,
      ...count(m),
      elo_medio_oponentes: m.averageOpponentRating ?? null,
      rendimiento: m.performance ?? null,
    })),
    enlaces: links([...(d.recentGames ?? []), ...(d.topGames ?? []), ...(d.moves ?? []).map((m) => m.game).filter(Boolean)]),
    meses: (d.history ?? []).filter((h) => h.white + h.draws + h.black).map((h) => h.month),
  };
}
