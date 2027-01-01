import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, beforeEach, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Chess } from "chess.js";

// Lichess simulado: estas pruebas comprueban la lógica, no los datos reales.
let handler;
const fake = createServer((req, res) => {
  const [status, body, before = ""] = handler(new URL(req.url, "http://x"), req);
  res.writeHead(status, { "Content-Type": "application/json" }).end(before + JSON.stringify(body));
});
fake.listen(0, "127.0.0.1");
await once(fake, "listening");
const base = `http://127.0.0.1:${fake.address().port}`;
process.env.LICHESS_EXPLORER_URL = process.env.LICHESS_API_URL = process.env.CHESSCOM_API_URL = base;
process.env.NO_PROXY = process.env.no_proxy = "127.0.0.1";
const partidas = (process.env.PARTIDAS_DIR = mkdtempSync(join(tmpdir(), "partidas-")));
const testsDir = (process.env.TESTS_DIR = mkdtempSync(join(tmpdir(), "tests-")));
const { callTool, engine } = await import("../src/tools.js");
const { readMove } = await import("../src/notacion.js");
const { newGame, playMove, viewGame } = await import("../src/partida.js");
const { userGames } = await import("../src/lichess.js");
const { arrange, classify, generateTests } = await import("../src/tests.js");
const { Engine, lastCompleteDepth, parseInfo } = await import("../src/engine.js");

const db = (n) => [200, { white: n, draws: 0, black: 0, moves: [], topGames: [] }];
beforeEach(() => (handler = () => [500, {}]));
after(() => { engine.close(); fake.close(); rmSync(partidas, { recursive: true, force: true }); rmSync(testsDir, { recursive: true, force: true }); });

test("SAN, UCI y PGN dan la misma posición", async () => {
  const a = await callTool("posicion", { jugadas: "1.e4 e5 2.Nf3 {com} Nc6 3.Bb5" });
  const b = await callTool("posicion", { jugadas: "e2e4 e7e5 g1f3 b8c6 f1b5" });
  assert.equal(a.fen, b.fen);
  assert.equal(a.turno, "negras");
  await assert.rejects(callTool("posicion", { jugadas: "1.e4 e4" }), /ilegal/);
});

test("ignora puntuaciones provisionales del motor", () => {
  assert.equal(parseInfo("info depth 9 seldepth 9 multipv 1 score cp 50 lowerbound nodes 9 pv e2e4"), null);
  assert.equal(parseInfo("info depth 9 seldepth 9 multipv 1 score cp 50 nodes 9 pv e2e4").value, 50);
});

test("no mezcla líneas de profundidades distintas", () => {
  const i = (depth, multipv, m) => ({ depth, multipv, pv: [m] });
  const r = lastCompleteDepth([i(26, 1, "f2f3"), i(26, 2, "c1e3"), i(27, 1, "c1e3")], 2);
  assert.deepEqual(r.map((l) => l.pv[0]), ["f2f3", "c1e3"]);
});

test("el motor da el mate y el signo desde las blancas", async () => {
  const w = await callTool("analizar_motor", { fen: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", segundos: 1, lineas: 1 });
  assert.equal(w.lineas[0].jugada, "Ra8#");
  assert.deepEqual(w.lineas[0].evaluacion, { mate_en: 1 });
  const b = await callTool("analizar_motor", { fen: "r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1", segundos: 1, lineas: 1 });
  assert.deepEqual(b.lineas[0].evaluacion, { mate_en: -1 });
});

test("compara solo las candidatas pedidas", async () => {
  const r = await callTool("analizar_motor", { segundos: 1, candidatas: ["e4", "a4"] });
  assert.deepEqual(r.lineas.map((l) => l.jugada).sort(), ["a4", "e4"]);
});

test("novedad: distingue ausencia, otras bases y fallos", async () => {
  const plies = (u) => u.searchParams.get("play").split(",").filter(Boolean).length;
  const run = (otras, id) => {
    handler = (u) => (u.pathname === "/masters" ? db(plies(u) < 3 ? 10 : 0) : otras(u));
    // cada caso usa otra línea para no compartir caché
    return callTool("buscar_novedad", { jugadas: `1.e4 e5 2.${id} Nc6` });
  };
  const none = await run(() => db(0), "Nf3");
  assert.equal(none.estado, "sin_partidas_en_bases_consultadas");
  assert.equal(none.media_jugada, 3);
  assert.equal((await run((u) => db(u.pathname === "/lichess" ? 4 : 0), "Bc4")).estado, "jugada_en_otras_bases");
  assert.equal((await run(() => [500, {}], "Nc3")).estado, "verificacion_incompleta");
});

test("un fallo de la base de maestros nunca se lee como 0 partidas", async () => {
  handler = () => [401, {}];
  await assert.rejects(callTool("buscar_novedad", { jugadas: "1.c4 e5" }), /token/);
  handler = () => [200, {}];
  await assert.rejects(callTool("buscar_novedad", { jugadas: "1.d4 f5" }), /incompletos/);
});

test("evaluación en la nube: enroque de Lichess y ausencia", async () => {
  const jugadas = "1.e4 e5 2.Nf3 Nc6 3.Bb5 Nf6";
  handler = () => [200, { depth: 60, pvs: [{ moves: "e1h1 f6e4", cp: 18 }] }];
  const r = await callTool("evaluacion_nube", { jugadas });
  assert.equal(r.lineas[0].variante, "O-O Nxe4");
  assert.equal(r.lineas[0].evaluacion.peones, 0.18);
  handler = () => [404, { error: "Not found" }];
  assert.equal((await callTool("evaluacion_nube", { jugadas: "1.a4 a5" })).disponible, false);
});

// Rival simulado con negras: 20 partidas tras 1.e4; hace un año jugaba siempre e5 y ahora siempre a6.
const mv = (san, uci, white, draws, black) => ({ san, uci, white, draws, black, averageOpponentRating: 2600, performance: 2600 });
const pos = (moves) => {
  const t = (k) => moves.reduce((s, m) => s + m[k], 0);
  return [200, { white: t("white"), draws: t("draws"), black: t("black"), moves, recentGames: [], topGames: [] }];
};
const rival = (transpone) => (u) => {
  const play = u.searchParams.get("play");
  if (u.pathname.startsWith("/api/fide")) return [200, { id: 1, name: "Rival, Uno" }];
  if (u.pathname === "/masters") {
    if (play === "e2e4") return pos([mv("e5", "e7e5", 500, 400, 95), mv("a6", "a7a6", 5, 0, 0)]);
    return pos([mv("d4", "d2d4", transpone ? 900 : 5, 0, 0)]);
  }
  if (play === "") return pos([mv("e4", "e2e4", 12, 0, 8)]);
  if (play === "e2e4") {
    const now = mv("a6", "a7a6", 10, 0, 0);
    return pos(u.searchParams.get("since") ? [now] : [mv("e5", "e7e5", 2, 0, 8), now]);
  }
  return pos([]);
};

test("rival: puntuación, desvío, cambio reciente y punto débil", async () => {
  handler = rival(false);
  const r = await callTool("preparar_rival", { fide_id: 1, color_rival: "negras" });
  assert.equal(r.muestra.partidas, 20);
  assert.equal(r.muestra.puntuacion_pct, 40); // puntos de las negras, no de las blancas
  assert.deepEqual(r.desvios_de_maestros.map((d) => [d.linea, d.tipo, d.maestros_pct]), [["1.e4 a6", "desvio", 0.5]]);
  assert.deepEqual(r.cambios_recientes.map((c) => [c.linea, c.antes.uso_pct, c.reciente.uso_pct]).sort(), [["1.e4 a6", 0, 100], ["1.e4 e5", 100, 0]]);
  assert.deepEqual(r.donde_puntua_peor.map((d) => [d.linea, d.por_debajo_de_su_media]), [["1.e4 a6", "claro"]]);
  assert.equal(r.recorrido.completo, true);
});

test("rival: una jugada rara que transpone no se da como desvío", async () => {
  handler = rival(true);
  const r = await callTool("preparar_rival", { fide_id: 2, color_rival: "negras", maestros_desde: "2000" });
  assert.equal(r.desvios_de_maestros[0].tipo, "otro_orden_de_jugadas");
});

test("rival: sin partidas, con fallos y con parámetros incompatibles", async () => {
  handler = (u) => (u.pathname.startsWith("/api") ? [404, {}] : pos([]));
  const none = await callTool("preparar_rival", { fide_id: 3, color_rival: "blancas" });
  assert.equal(none.muestra.partidas, 0);
  handler = () => [500, {}];
  await assert.rejects(callTool("preparar_rival", { fide_id: 4, color_rival: "blancas" }), /500/);
  const ok = rival(false);
  handler = (u) => (u.pathname === "/masters" ? [500, {}] : ok(u));
  const cut = await callTool("preparar_rival", { fide_id: 5, color_rival: "negras", maestros_desde: "2001" });
  assert.equal(cut.recorrido.completo, false);
  assert.match(cut.recorrido.interrumpido_por, /500/);
  await assert.rejects(callTool("preparar_rival", { color_rival: "blancas" }), /uno de los tres/);
});

test("rival por cuenta: usa la última línea del NDJSON", async () => {
  handler = (u) => {
    const [status, body] = rival(false)(u);
    return [status, body, u.pathname === "/player" ? JSON.stringify(pos([])[1]) + "\n" : ""];
  };
  const r = await callTool("preparar_rival", { cuenta_lichess: "uno", color_rival: "negras" });
  assert.equal(r.muestra.partidas, 20);
});

// Cuenta de Chess.com simulada, con el formato de su API pública.
const cc = (moves, white, black, extra = {}) => ({
  url: `https://www.chess.com/game/live/${moves.length}`,
  pgn: `[Event "Live Chess"]\n[Site "Chess.com"]\n${extra.fen ? `[FEN "${extra.fen}"]\n` : ""}\n${moves} 1-0\n`,
  end_time: Date.UTC(2020, 0, 15) / 1000,
  time_class: "blitz",
  rules: "chess",
  white: { username: white, rating: 1500, result: "win" },
  black: { username: black, rating: 1700, result: "resigned" },
  ...extra,
});
const chesscom = (games) => (u) => {
  if (u.pathname === "/masters") return db(0);
  if (u.pathname === "/pub/player/yo/games/archives") return [200, { archives: ["https://api.chess.com/pub/player/yo/games/2020/01"] }];
  if (u.pathname === "/pub/player/yo/games/2020/01") return [200, { games }];
  if (u.pathname === "/pub/player/yo/stats") return [200, { chess_blitz: { last: { rating: 1600 } } }];
  if (u.pathname === "/pub/player/yo") return [200, { username: "Yo", country: "https://api.chess.com/pub/country/CL" }];
  return [404, {}];
};

test("Chess.com: color, resultado, transposiciones, ritmos y variantes", async () => {
  const draw = { white: { username: "Yo", rating: 1600, result: "repetition" }, black: { username: "C", rating: 1800, result: "repetition" } };
  handler = chesscom([
    cc("1. d4 {[%clk 0:03:00]} 1... Nf6 {[%clk 0:02:59.1]} 2. c4 e6", "Yo", "A"),
    cc("1. c4 Nf6 2. d4 g6", "Yo", "B", { time_class: "rapid" }),
    cc("1. d4 Nf6 2. c4 e6 3. Nc3", "Yo", "C", { ...draw, time_class: "daily" }),
    cc("1. e4 e5", "D", "Yo"),
    cc("1. e4 e5", "Yo", "E", { rules: "chess960" }),
    cc("1. e4 e5", "Yo", "F", { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w Qkq - 0 1" }),
  ]);
  const ask = (x) => callTool("preparar_rival", { cuenta_chesscom: "yo", color_rival: "blancas", min_partidas: 1, ...x });
  const r = await ask({});
  assert.equal(r.rival.pais, "CL");
  assert.equal(r.muestra.partidas, 3);
  assert.equal(r.muestra.puntuacion_pct, 83.3);
  assert.equal(r.muestra.partidas_omitidas, 2);
  assert.equal(r.muestra.elo_medio_oponentes, 1733);
  assert.deepEqual(Object.keys(r.muestra.por_ritmo), ["rapid", "blitz", "correspondence"]);
  const t = await ask({ jugadas: "1.d4 Nf6 2.c4" });
  assert.equal(t.muestra.partidas, 3); // incluye 1.c4 Nf6 2.d4
  const b = await ask({ color_rival: "negras" });
  assert.equal(b.muestra.partidas, 1);
  assert.equal(b.muestra.puntuacion_pct, 0);
  assert.equal((await ask({ ritmos: ["classical", "rapid"] })).muestra.partidas, 1);
  assert.equal((await ask({ desde: "2021" })).muestra.partidas, 0);
  await assert.rejects(ask({ ritmos: ["classical"] }), /rapid/);
  await assert.rejects(ask({ cuenta_lichess: "yo" }), /uno de los tres/);
});

test("Chess.com: cuenta inexistente y fallos no se leen como 0 partidas", async () => {
  handler = chesscom([]);
  await assert.rejects(callTool("preparar_rival", { cuenta_chesscom: "nadie", color_rival: "blancas" }), /No existe/);
  await assert.rejects(callTool("buscar_jugador", { cuenta_chesscom: "nadie" }), /No existe/);
  assert.equal((await callTool("buscar_jugador", { cuenta_chesscom: "yo" })).jugadores[0].elo_chesscom.blitz, 1600);
  const ok = handler;
  handler = (u) => (u.pathname.endsWith("/2020/01") ? [500, {}] : ok(u));
  await assert.rejects(callTool("preparar_rival", { cuenta_chesscom: "yo", color_rival: "blancas" }), /500/);
  handler = () => [403, "<!DOCTYPE html>"];
  await assert.rejects(callTool("buscar_jugador", { cuenta_chesscom: "yo" }), /rechazó/);
});

test("lee jugadas como se escriben en un teléfono, en español y en inglés", () => {
  const read = (moves, input, notation) => {
    const chess = new Chess();
    moves.split(" ").filter(Boolean).forEach((m) => chess.move(m));
    return readMove(chess, input, notation).san;
  };
  const italian = "e4 e5 Nf3 Nc6 Bc4 Bc5";
  for (const [input, san] of [
    ["0-0", "O-O"], ["o-o", "O-O"], ["Rf1", "Kf1"], ["Re2", "Ke2"], ["Tg1", "Rg1"], ["De2", "Qe2"], ["de2", "Qe2"],
    ["cc3", "Nc3"], ["C3", "c3"], ["b2-b4", "b4"], ["b1c3", "Nc3"], ["4. Axf7+!", "Bxf7+"], ["Nc3", "Nc3"],
  ]) assert.equal(read(italian, input), san, input);
  assert.equal(read(italian, "Rg1", "en"), "Rg1");
  assert.throws(() => read(italian, "Rg1"), /ilegal/); // en español es el rey: no se cambia por la torre
  assert.throws(() => read("e4 d5", "Cd5"), /ilegal/); // caballo imposible: no se convierte en cxd5
  assert.equal(read("e4 d5", "Exd5"), "exd5");
  assert.equal(read("e4 a6 e5 d5", "exd6 e.p."), "exd6");
  assert.throws(() => read("d4 d5 Nf3 Nf6", "Cd2"), /Cbd2.*Cfd2|Cfd2.*Cbd2/);
  const promo = new Chess("7k/4P3/8/8/8/8/8/K7 w - - 0 1");
  assert.equal(readMove(promo, "e8=D").promotion, "q");
  assert.equal(readMove(promo, "e8T").promotion, "r");
  assert.equal(readMove(promo, "e7e8c").promotion, "n");
  assert.throws(() => readMove(promo, "e8"), /ambigua/);
});

const fast = { segundos: 0.1 };
const play = (id, jugada, x) => callTool("partida_jugar", { id, jugada, ...x });
const manage = (id, accion) => callTool("partida_gestionar", { id, accion });

test("partida: se guarda en PGN, se retoma y se deshace", async () => {
  const g = await callTool("partida_nueva", { ...fast, jugador: 'Ana "la\\ Torre"' });
  assert.equal(g.respuesta_motor, null);
  assert.equal(g.imagen.png.subarray(1, 4).toString(), "PNG");
  const r = await play(g.id, "e4");
  assert.equal(r.tu_jugada, "e4");
  assert.ok(r.respuesta_motor);
  assert.equal(r.turno, "blancas");
  await assert.rejects(play(g.id, "Dh8"), /no ha cambiado/);
  const seen = await callTool("partida_ver", { id: g.id });
  assert.equal(seen.fen, r.fen);
  assert.match(seen.pgn, /\[Nivel "2000"\]/);
  const back = await manage(g.id, "deshacer");
  assert.equal(back.jugadas, "");
  assert.equal(back.retiradas.length, 2);
  await assert.rejects(manage(g.id, "deshacer"), /ninguna jugada/);
  assert.match((await manage(g.id, "ofrecer_tablas")).tablas, /rechazadas/);
  const lost = await manage(g.id, "abandonar");
  assert.deepEqual([lost.estado, lost.resultado, lost.motivo], ["perdida", "0-1", "abandono"]);
  await assert.rejects(play(g.id, "e4"), /terminó/);
  assert.equal((await manage(g.id, "deshacer")).estado, "en_curso");
  assert.ok((await callTool("partida_ver", {})).partidas.some((p) => p.id === g.id));
  assert.deepEqual(readdirSync(partidas).filter((f) => f.endsWith(".tmp")), []);
  await assert.rejects(callTool("partida_ver", { id: "../secreto" }));
  await assert.rejects(callTool("partida_ver", { id: "nada" }), /No existe/);
});

test("partida a la ciega con negras: el motor empieza y no hay tablero si no se pide", async () => {
  const g = await callTool("partida_nueva", { ...fast, color: "negras", modalidad: "ciega", elo: 1320 });
  assert.ok(g.respuesta_motor);
  assert.equal(g.turno, "negras");
  assert.equal(g.imagen, undefined);
  assert.ok((await callTool("partida_ver", { id: g.id, imagen: true })).imagen);
});

test("partida: detecta el final y permite deshacer un mate", async () => {
  const g = await callTool("partida_nueva", { ...fast, fen: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1" });
  const r = await play(g.id, "Ta8");
  assert.deepEqual([r.estado, r.motivo, r.respuesta_motor, r.jugadas], ["ganada", "jaque mate", null, "1.Ta8#"]);
  const back = await manage(g.id, "deshacer");
  assert.deepEqual([back.estado, back.fen], ["en_curso", "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"]);
});

test("partida: el motor acepta tablas si no está mejor", async () => {
  const draw = async (fen) => {
    const g = await callTool("partida_nueva", { ...fast, fen });
    return manage(g.id, "ofrecer_tablas");
  };
  assert.equal((await draw("4k3/4p3/8/8/8/8/4P3/4K3 w - - 0 40")).estado, "tablas");
  assert.match((await draw("3qk3/8/8/8/8/8/8/4K3 w - - 0 40")).tablas, /mejor/);
});

const fakeEngine = (...args) => new Engine([process.execPath, ["test/motor-falso.js", ...args]]);
const LEVEL = ["UCI_LimitStrength type check default false", "UCI_Elo type spin default 1500 min 1000 max 2500"];
const base_game = { color: "negras", modalidad: "ciega", notacion: "es", segundos: 0.1, jugador: "Ana" };

test("partida con otro motor: nombre real y nivel solo si lo permite", async (t) => {
  const plain = fakeEngine("Otro Motor 1.0");
  const leveled = fakeEngine("Motor Graduable 2", ...LEVEL);
  t.after(() => [plain, leveled].forEach((e) => e.close()));

  await assert.rejects(newGame(plain, { ...base_game, elo: 1800 }), /Otro Motor 1.0 no permite ajustar el nivel.*1800/);
  const auto = await newGame(plain, base_game); // sin pedir nivel: juega, pero avisa
  assert.match(auto.aviso, /plena fuerza/);
  assert.equal(auto.nivel, "maximo");
  const { pgn } = await viewGame({ id: auto.id });
  assert.match(pgn, /\[White "Otro Motor 1.0 \(plena fuerza\)"\]/);
  assert.doesNotMatch(pgn, /Stockfish/);
  assert.equal((await newGame(plain, { ...base_game, elo: "maximo" })).aviso, undefined);

  const g = await newGame(leveled, { ...base_game, elo: 1800 });
  assert.deepEqual([g.nivel, g.motor, g.aviso], [1800, "Motor Graduable 2 (1800 Elo)", undefined]);
  await assert.rejects(newGame(leveled, { ...base_game, elo: 2600 }), /1000 a 2500/);

  // Al retomarla con otro motor, no se pierde el nivel en silencio.
  await assert.rejects(playMove(plain, { id: g.id, jugada: "e5" }), /1800 Elo y Otro Motor/);
  assert.equal((await viewGame({ id: g.id })).fen, g.fen);
  const other = await playMove(leveled, { id: auto.id, jugada: "e5" });
  assert.match(other.aviso, /antes Otro Motor 1.0.*ahora Motor Graduable 2/);
  assert.equal((await playMove(leveled, { id: auto.id, jugada: "d5" })).aviso, undefined);
});

test("analiza con un motor sin WDL ni multipv", async (t) => {
  const e = fakeEngine("Otro Motor 1.0");
  t.after(() => e.close());
  const fen = new Chess().fen();
  const r = await e.analyze({ fen, startFen: fen, moves: [], multipv: 3, seconds: 0.1 });
  assert.equal(r.motor, "Otro Motor 1.0");
  assert.equal(r.lineas[0].ganar_tablas_perder_blancas, null);
  assert.equal(r.lineas[0].evaluacion.peones, 0.12);
});

test("partida: no pisa los cambios de otra sesión", async () => {
  const g = await callTool("partida_nueva", { segundos: 1 });
  const slow = play(g.id, "e4");
  await new Promise((r) => setTimeout(r, 300));
  writeFileSync(g.archivo, readFileSync(g.archivo, "utf8").replace("Jugador]", "Otro]") + "\n");
  await assert.rejects(slow, /otra sesión/);
});

test("el rango de Elo es el del motor y el análisis vuelve a plena fuerza", async () => {
  const bin = createRequire(import.meta.url).resolve("stockfish/bin/stockfish-19.js");
  const p = spawn(process.execPath, [bin], { stdio: ["pipe", "pipe", "ignore"] });
  p.stdin.write("uci\n");
  for await (const l of createInterface({ input: p.stdout })) {
    const m = l.match(/name UCI_Elo .*min (\d+) max (\d+)/);
    if (m) {
      assert.deepEqual(m.slice(1).map(Number), [1320, 3190]);
      break;
    }
    assert.notEqual(l, "uciok", "El motor no ofrece UCI_Elo");
  }
  p.kill();
  await callTool("partida_nueva", { ...fast, color: "negras", elo: 1320 });
  const r = await callTool("analizar_motor", { fen: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", segundos: 0.5, lineas: 1 });
  assert.equal(r.lineas[0].jugada, "Ra8#");
});

test("el director solo nombra herramientas que existen", async () => {
  const { tools } = await import("../src/tools.js");
  const { INSTRUCTIONS } = await import("../src/director.js");
  const { metodo } = await callTool("director_metodo");
  const { metodo: valorar } = await callTool("director_metodo", { tema: "valorar" });
  assert.match(valorar, /valorar_posicion/);
  const named = (metodo + valorar + INSTRUCTIONS).match(/\b(?:partida|informe|director|analizar|explorar|evaluacion|buscar|preparar|valorar)_[a-z]+/g);
  assert.deepEqual([...new Set(named)].filter((n) => n !== "partida_" && !tools[n]), []);
  assert.ok(INSTRUCTIONS.length < 2000, "Las instrucciones deben ser cortas");
});

test("valorar: peones, casillas y puestos avanzados", async () => {
  // Blancas: c3 retrasado y f2 aislado. Negras: todos aislados, h4 pasado y doblados en «f».
  const r = await callTool("valorar_posicion", { fen: "6k1/5p2/5p2/3p4/1P5p/2P5/P4P2/6K1 w - - 0 1" });
  assert.deepEqual(r.negras.peones.aislados.sort(), ["d5", "f6", "f7", "h4"]);
  assert.deepEqual(r.negras.peones.doblados_en_columna, ["f"]);
  assert.deepEqual(r.negras.peones.pasados, ["h4"]);
  assert.equal(r.negras.peones.islas, 3);
  assert.deepEqual(r.blancas.peones.aislados, ["f2"]);
  assert.deepEqual(r.blancas.peones.retrasados, ["c3"]);
  assert.equal(r.material.diferencia_en_puntos_para_blancas, 0);
  const s = await callTool("valorar_posicion", { jugadas: "1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 e5" });
  assert.deepEqual(s.negras.peones.retrasados, ["d6"]);
  assert.deepEqual(s.blancas.casillas.puestos_avanzados, ["d5"]);
  assert.ok(s.negras.casillas.debiles.includes("d5"));
});

test("valorar: ataques, clavadas y turno cambiado, sin alterar la posición", async () => {
  const jugadas = "1.e4 e5 2.Nf3 d6 3.Bb5 Nc6 4.d4";
  const r = await callTool("valorar_posicion", { jugadas });
  assert.equal(r.fen, (await callTool("posicion", { jugadas })).fen);
  const knight = r.negras.atacadas_clavadas_o_sin_defensa.find((o) => o.pieza === "Nc6");
  assert.deepEqual(knight, { pieza: "Nc6", atacada_por: ["Bb5"], defendida_por: ["b7"], clavada: true });
  assert.deepEqual(r.negras.rey.puede_enrocar, ["corto", "largo"]);
  assert.match(r.fen_con_el_otro_turno, / w KQkq - /);
  const check = await callTool("valorar_posicion", { jugadas: "1.e4 e5 2.f4 Qh4" });
  assert.equal(check.jaque, true);
  assert.equal(check.fen_con_el_otro_turno, null);
  await assert.rejects(callTool("valorar_posicion", { fen: "4k3/8/8/8/8/8/8/4RK2 w - - 0 1" }), /no es legal/);
  await assert.rejects(callTool("valorar_posicion", { fen: "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1" }), /ya terminó/);
});

test("informes: guarda, no pisa y conserva la línea", async () => {
  process.env.REPERTORIO_DIR = await mkdtemp(join(tmpdir(), "repertorio-"));
  try {
    assert.deepEqual((await callTool("informe_ver")).informes, []);
    const args = { apertura: "Española, Morphy", jugadas: "e4 e5 Nf3 Nc6 Bb5 a6", color: "negras", tipo: "línea principal", informe: "Texto ".repeat(20) };
    const saved = await callTool("informe_guardar", args);
    assert.equal(saved.id, "espanola-morphy-3-a6");
    await assert.rejects(callTool("informe_guardar", args), /Ya existe/);
    await callTool("informe_guardar", { ...args, reemplazar: true });
    const [r] = (await callTool("informe_ver")).informes;
    assert.equal(r.jugada_clave, "3...a6");
    assert.equal(r.linea, "1.e4 e5 2.Nf3 Nc6 3.Bb5 a6");
    assert.ok((await callTool("informe_ver", { id: saved.id })).texto.includes(saved.fen));
    await assert.rejects(callTool("informe_guardar", { ...args, jugadas: "e4 e4" }), /ilegal/);
    await assert.rejects(callTool("informe_ver", { id: "../secreto" }));
  } finally {
    await rm(process.env.REPERTORIO_DIR, { recursive: true, force: true });
    delete process.env.REPERTORIO_DIR;
  }
});

test("informes: el servidor comprueba la etiqueta de novedad", async () => {
  process.env.REPERTORIO_DIR = await mkdtemp(join(tmpdir(), "repertorio-"));
  try {
    const args = (jugadas) => ({ apertura: "Prueba", jugadas, color: "blancas", tipo: "posible novedad", informe: "Texto ".repeat(20) });
    handler = (u) => db(u.pathname === "/lichess" ? 3 : 0);
    await assert.rejects(callTool("informe_guardar", args("1.h4 h5")), /3 en lichess/);
    handler = () => [500, {}];
    await assert.rejects(callTool("informe_guardar", args("1.h4 a5")));
    assert.deepEqual((await callTool("informe_ver")).informes, []);
    handler = () => db(0);
    assert.equal((await callTool("informe_guardar", args("1.h4 g5"))).partidas_en_bases.masters, 0);
  } finally {
    await rm(process.env.REPERTORIO_DIR, { recursive: true, force: true });
    delete process.env.REPERTORIO_DIR;
  }
});

test("tests: la dificultad depende de la ventaja y del material", () => {
  assert.equal(classify("facil", 3, 2), "blancas");
  assert.equal(classify("facil", 3, 0), null);
  assert.equal(classify("media", -1.5, 0), "negras");
  assert.equal(classify("media", -2.5, 6), null, "Una pieza de más que no cuenta es para difícil");
  assert.equal(classify("dificil", -1, 1), "negras");
  assert.equal(classify("dificil", 1, 1), null);
  assert.equal(classify("media", 0.5, 0), null, "La zona discutible se descarta");
  assert.equal(classify("media", 0.2, 0), "igualado");
  const order = arrange("BBBBIIINNN".split("").map((respuesta) => ({ respuesta }))).map((p) => p.respuesta).join("");
  assert.ok(!/(.)\1\1/.test(order), order);
});

/** Partidas de maniobras, sin capturas ni jaques, con una evaluación fija cada una; `evals` da la de cada posición. */
function quietGames(n) {
  const evals = new Map();
  let seed = 7;
  const random = (max) => (seed = (seed * 48271) % 2147483647) % max;
  const games = Array.from({ length: n }, (_, i) => {
    const cp = [150, 0, -150][i % 3];
    const chess = new Chess();
    for (let ply = 0; ply < 40; ply++) {
      const quiet = chess.moves().filter((m) => !/[x+#=]/.test(m));
      if (!quiet.length) break;
      chess.move(quiet[random(quiet.length)]);
      evals.set(chess.fen(), cp);
    }
    const moves = chess.history();
    return { id: `partida${i}`, variant: "standard", speed: "rapid", createdAt: 1700000000000, moves: moves.join(" "), analysis: moves.map(() => ({ eval: cp })) };
  });
  const analyze = async ({ fen }) => {
    const jugada = new Chess(fen).moves().find((m) => !/[x+#=]/.test(m)) ?? "x";
    return { motor: "Simulado", lineas: [{ jugada, variante: jugada, profundidad: 20, evaluacion: { peones: evals.get(fen) / 100 } }] };
  };
  return { games, engine: { analyze } };
}
const ndjson = (list) => [200, list.at(-1), list.slice(0, -1).map((g) => JSON.stringify(g) + "\n").join("")];

test("tests: se generan con las partidas del usuario, se sirven de uno en uno y se retoman", async () => {
  const { games, engine: simulated } = quietGames(30);
  handler = (u) => (u.pathname === "/api/games/user/Usuario" ? ndjson(games) : [500, {}]);
  const made = await generateTests(simulated, { cuenta_lichess: "Usuario", dificultad: "media" });
  assert.equal(made.total, 10);
  assert.ok(!JSON.stringify(made).includes("respuesta\""), "La respuesta no se adelanta");
  const saved = JSON.parse(readFileSync(made.archivo, "utf8")).posiciones;
  const count = (a) => saved.filter((p) => p.respuesta === a).length;
  assert.deepEqual([count("blancas"), count("igualado"), count("negras")].sort(), [3, 3, 4]);
  assert.equal(new Set(saved.map((p) => p.partida.split("#")[0])).size, 10, "Una posición por partida");

  const first = await callTool("test_siguiente");
  assert.equal(first.numero, 1);
  assert.equal(first.fen, saved[0].fen);
  assert.deepEqual(Object.keys(first).sort(), ["fen", "id", "imagen", "numero", "opciones", "pregunta", "total", "turno"]);
  assert.equal(first.imagen.png.subarray(1, 4).toString(), "PNG");
  await assert.rejects(callTool("test_responder", { id: made.id, numero: 2, respuesta: "blancas" }), /Toca la posición 1/);

  const wrong = ["blancas", "igualado", "negras"].find((a) => a !== saved[0].respuesta);
  const bad = await callTool("test_responder", { id: made.id, numero: 1, respuesta: wrong });
  assert.equal(bad.acierto, false);
  assert.equal(bad.respuesta, saved[0].respuesta);
  const again = await callTool("test_responder", { id: made.id, numero: 1, respuesta: saved[0].respuesta });
  assert.equal(again.acierto, false, "Repetir no cambia la respuesta");
  // Salir y volver: el estado está en el archivo.
  assert.equal((await callTool("test_ver", { id: made.id })).estado, "en_curso");
  assert.equal((await callTool("test_siguiente")).numero, 2);

  let last;
  for (let n = 2; n <= 10; n++) last = await callTool("test_responder", { id: made.id, numero: n, respuesta: saved[n - 1].respuesta });
  assert.equal(last.quedan, 0);
  assert.equal(last.resultado.aciertos, 9);
  assert.deepEqual(last.resultado.fallos.map((f) => f.numero), [1]);
  assert.equal((await callTool("test_siguiente", { id: made.id })).estado, "terminado");
  await assert.rejects(callTool("test_siguiente"), /ningún set pendiente/);

  const second = await generateTests(simulated, { cuenta_lichess: "Usuario", dificultad: "media" });
  const fens = JSON.parse(readFileSync(second.archivo, "utf8")).posiciones.map((p) => p.fen);
  assert.ok(!fens.some((f) => saved.some((p) => p.fen === f)), "Un set nuevo no repite posiciones");
  assert.equal((await callTool("test_ver")).sets.length, 2);
});

test("tests: no usa más partidas de las pedidas ni repite una", async () => {
  const { games } = quietGames(8);
  handler = () => ndjson([games[0], ...games]);
  assert.deepEqual((await userGames("Usuario", { max: 5 })).map((g) => g.id), games.slice(0, 5).map((g) => g.id));
});

test("tests: si la API da 404, toma las partidas del explorador; sin bastantes, no guarda nada", async () => {
  const { games, engine: simulated } = quietGames(30);
  let exported;
  handler = (u, req) => {
    if (u.pathname.startsWith("/api/games/user/")) return [404, {}];
    if (u.pathname === "/player") {
      return [200, { white: 30, draws: 0, black: 0, moves: [], recentGames: games.map((g) => ({ id: g.id, month: "2023-11" })) }];
    }
    exported = req.method;
    return ndjson(games);
  };
  const before = (await callTool("test_ver")).sets.length;
  assert.equal((await generateTests(simulated, { cuenta_lichess: "Otra", dificultad: "media" })).partidas_revisadas, 30);
  assert.equal(exported, "POST");
  await assert.rejects(generateTests(simulated, { cuenta_lichess: "Otra", dificultad: "facil" }), /Solo salieron/);
  assert.equal((await callTool("test_ver")).sets.length, before + 1);
  handler = () => [401, {}];
  await assert.rejects(callTool("test_generar", { cuenta_lichess: "Otra", dificultad: "media" }), /401/);
  await assert.rejects(callTool("test_generar", { dificultad: "media" }), /pregunta al usuario/);
  await assert.rejects(callTool("test_generar", { cuenta_lichess: "Otra" }), /dificultad/);
  await assert.rejects(callTool("test_ver", { id: "../secreto" }));
});

test("MCP por stdio", async () => {
  const c = new Client({ name: "t", version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: ["src/server.js"] }));
  assert.equal((await c.listTools()).tools.length, 20);
  assert.match(c.getInstructions(), /director_metodo/);
  const prompt = await c.getPrompt({ name: "investigar-apertura", arguments: { linea: "1.e4 c5", color: "negras" } });
  assert.match(prompt.messages[0].content.text, /1\.e4 c5\nJuego con: negras/);
  const r = await c.callTool({ name: "analizar_motor", arguments: { jugadas: "1.d4", segundos: 1 } });
  assert.equal(JSON.parse(r.content[0].text).lineas.length, 3);
  assert.equal((await c.callTool({ name: "posicion", arguments: { fen: "x" } })).isError, true);
  const board = await c.callTool({ name: "tablero", arguments: { jugadas: "1.e4" } });
  assert.deepEqual(board.content.map((x) => x.type), ["text", "image"]);
  assert.equal(board.content[1].mimeType, "image/png");
  await c.close();
});

test("MCP por HTTP exige el secreto", async () => {
  const secret = "s".repeat(32);
  const p = spawn(process.execPath, ["src/server.js", "--http"], {
    env: { ...process.env, MCP_AUTH_TOKEN: secret, PORT: "18080", HOST: "127.0.0.1" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  try {
    await once(p.stderr, "data");
    const url = new URL("http://127.0.0.1:18080/mcp");
    assert.equal((await fetch(url, { method: "POST" })).status, 401);
    const c = new Client({ name: "t", version: "1" });
    await c.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${secret}` } } }));
    const r = await c.callTool({ name: "posicion", arguments: { jugadas: "1.e4" } });
    assert.match(r.content[0].text, /negras/);
    await c.close();
  } finally {
    p.kill();
  }
});
