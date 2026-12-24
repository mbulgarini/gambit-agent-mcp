import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Chess } from "chess.js";
import { readMove, toNotation } from "./notacion.js";
import { moveFromUci } from "./position.js";
import { boardPng } from "./tablero.js";

export const DEFAULT_ELO = 2000;
export const GAME_ID = /^[\w-]{1,60}$/;

const DRAW_FROM_MOVE = 20;
const DRAW_MARGIN = 0.3;
const COLORS = { w: "blancas", b: "negras" };

export const gamesDir = () => process.env.PARTIDAS_DIR || join(homedir(), ".gambit-agent-mcp", "partidas");
const fileOf = (id) => join(gamesDir(), `${id}.pgn`);

/** Todo el estado está en el PGN: se puede abrir en cualquier programa y retomar desde otra sesión. */
function parse(id, text) {
  const chess = new Chess();
  try {
    chess.loadPgn(text);
  } catch (e) {
    throw new Error(`El archivo de la partida ${id} está dañado: ${e.message}`);
  }
  const h = chess.getHeaders();
  if (!["blancas", "negras"].includes(h.Jugador)) throw new Error(`El archivo ${id} no es una partida de este servidor.`);
  return {
    id,
    text,
    chess,
    player: h.Jugador === "blancas" ? "w" : "b",
    elo: h.Nivel === "maximo" ? null : Number(h.Nivel),
    seconds: Number(h.Segundos),
    blind: h.Modalidad === "ciega",
    notation: h.Notacion,
    result: h.Result ?? "*",
    reason: h.Motivo || null,
  };
}

async function load(id) {
  try {
    return parse(id, await readFile(fileOf(id), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") throw new Error(`No existe la partida ${id}. Usa partida_ver sin id para ver las guardadas.`);
    throw e;
  }
}

async function save(game) {
  const text = game.chess.pgn({ maxWidth: 80 }) + "\n";
  await mkdir(gamesDir(), { recursive: true });
  if (game.text === null) await writeFile(fileOf(game.id), text, { flag: "wx" });
  else {
    // Otra sesión puede haber jugado mientras el motor pensaba.
    if ((await readFile(fileOf(game.id), "utf8")) !== game.text) {
      throw new Error("La partida cambió desde otra sesión y esta jugada no se guardó. Consulta partida_ver.");
    }
    const temp = `${fileOf(game.id)}.${randomBytes(4).toString("hex")}.tmp`;
    try {
      await writeFile(temp, text);
      await rename(temp, fileOf(game.id));
    } catch (e) {
      await rm(temp, { force: true });
      throw e;
    }
  }
  game.text = text;
}

function finish(game, result, reason) {
  game.result = result;
  game.reason = reason;
  game.chess.setHeader("Result", result);
  if (reason) game.chess.setHeader("Motivo", reason);
  else game.chess.removeHeader("Motivo");
}

function checkEnd(game) {
  const { chess } = game;
  if (chess.isCheckmate()) finish(game, chess.turn() === "w" ? "0-1" : "1-0", "jaque mate");
  else if (chess.isStalemate()) finish(game, "1/2-1/2", "ahogado");
  else if (chess.isInsufficientMaterial()) finish(game, "1/2-1/2", "material insuficiente");
  else if (chess.isThreefoldRepetition()) finish(game, "1/2-1/2", "triple repetición");
  else if (chess.isDrawByFiftyMoves()) finish(game, "1/2-1/2", "regla de las 50 jugadas");
}

function engineQuery({ chess }) {
  const history = chess.history({ verbose: true });
  return {
    fen: chess.fen(),
    startFen: history[0]?.before ?? chess.fen(),
    moves: history.map((m) => m.from + m.to + (m.promotion ?? "")),
  };
}

const CHANGE_LEVEL =
  "Para jugar con nivel, usa Stockfish: quita STOCKFISH_PATH y se usará el incluido.";
const rivalName = (name, elo) => `${name.replace(/["\\]/g, " ")} (${elo ? `${elo} Elo` : "plena fuerza"})`;

/** Elo con el que jugará de verdad este motor. Si se pidió uno que no puede cumplir, es un error y no un detalle. */
function chooseLevel({ name, elo: range }, asked) {
  if (asked === "maximo") return {};
  if (!range) {
    if (asked === undefined) return { aviso: `${name} no permite ajustar el nivel: juega a plena fuerza. ${CHANGE_LEVEL}` };
    throw new Error(`${name} no permite ajustar el nivel, así que no puede jugar a ${asked} Elo. Usa elo «maximo» para jugar a plena fuerza. ${CHANGE_LEVEL}`);
  }
  if (asked === undefined) return { elo: Math.min(Math.max(DEFAULT_ELO, range.min), range.max) };
  if (asked < range.min || asked > range.max) {
    throw new Error(`${name} admite un nivel de ${range.min} a ${range.max} Elo, o «maximo»; ${asked} queda fuera.`);
  }
  return { elo: asked };
}

/** La partida puede retomarse con otro motor: el PGN debe decir cuál juega y no perder el nivel sin avisar. */
async function checkEngine(engine, game) {
  const { name, elo: range } = await engine.info();
  if (game.elo && !(range && game.elo >= range.min && game.elo <= range.max)) {
    throw new Error(
      `Esta partida se juega a ${game.elo} Elo y ${name} no puede jugar a ese nivel. La partida no ha cambiado. ` +
        `${CHANGE_LEVEL} También puedes seguir a plena fuerza con partida_nueva, el FEN actual y elo «maximo».`,
    );
  }
  const side = game.player === "w" ? "Black" : "White";
  const before = game.chess.getHeaders()[side];
  const now = rivalName(name, game.elo);
  if (before === now) return {};
  game.chess.setHeader(side, now);
  return { aviso: `Cambió el motor de esta partida: antes ${before}, ahora ${now}.` };
}

async function engineReply(engine, game) {
  const uci = await engine.play({ ...engineQuery(game), elo: game.elo, seconds: game.seconds });
  const move = moveFromUci(game.chess, uci);
  checkEnd(game);
  return toNotation(move.san, game.notation);
}

function movetext(game) {
  const history = game.chess.history({ verbose: true });
  return history
    .map((m, i) => {
      const number = m.before.split(" ")[5];
      const prefix = m.color === "w" ? `${number}.` : i === 0 ? `${number}...` : "";
      return prefix + toNotation(m.san, game.notation);
    })
    .join(" ");
}

function outcome({ result, player }) {
  if (result === "*") return "en_curso";
  if (result === "1/2-1/2") return "tablas";
  return (result === "1-0") === (player === "w") ? "ganada" : "perdida";
}

const summary = (game) => ({
  id: game.id,
  estado: outcome(game),
  resultado: game.result,
  motivo: game.reason,
  tu_color: COLORS[game.player],
  motor: game.chess.getHeaders()[game.player === "w" ? "Black" : "White"],
  nivel: game.elo ?? "maximo",
  modalidad: game.blind ? "ciega" : "tablero",
});

/** `image`: true o false manda sobre la modalidad; sin valor, a la ciega no hay tablero. */
async function describe(game, image, extra = {}) {
  const { chess } = game;
  const last = chess.history({ verbose: true }).at(-1);
  const out = {
    ...summary(game),
    ...extra,
    turno: game.result === "*" ? COLORS[chess.turn()] : null,
    jugadas: movetext(game),
    fen: chess.fen(),
    archivo: fileOf(game.id),
  };
  if (image ?? !game.blind) {
    // La jugada va en el nombre para que, tras deshacer, no se pise una imagen ya enviada.
    const san = last ? `-${last.san.replace(/[^\w-]/g, "")}` : "";
    out.imagen = {
      nombre: `${game.id}-${String(chess.history().length).padStart(3, "0")}${san}`,
      png: await boardPng(chess.fen(), { orientation: COLORS[game.player], lastMove: last }),
    };
  }
  return out;
}

export async function newGame(engine, a) {
  const chess = a.fen ? new Chess(a.fen) : new Chess();
  if (chess.isGameOver()) throw new Error("La partida ya terminó en esa posición.");
  const now = new Date().toISOString().slice(0, 10);
  const info = await engine.info();
  const { elo = null, aviso } = chooseLevel(info, a.elo);
  const rival = rivalName(info.name, elo);
  // El PGN no admite comillas ni barras inversas sin escapar.
  const player = a.jugador.replace(/["\\\r\n]/g, " ").trim() || "Jugador";
  const headers = {
    Event: "Partida contra el motor",
    Site: "gambit-agent-mcp",
    Date: now.replaceAll("-", "."),
    Round: "-",
    White: a.color === "blancas" ? player : rival,
    Black: a.color === "blancas" ? rival : player,
    Result: "*",
    Jugador: a.color,
    Nivel: String(elo ?? "maximo"),
    Segundos: String(a.segundos),
    Modalidad: a.modalidad,
    Notacion: a.notacion,
  };
  for (const [k, v] of Object.entries(headers)) chess.setHeader(k, v);
  const id = `${now}-${randomBytes(3).toString("hex")}`;
  const game = { ...parse(id, chess.pgn()), text: null };
  const reply = game.chess.turn() === game.player ? null : await engineReply(engine, game);
  await save(game);
  return describe(game, a.imagen, { ...(aviso && { aviso }), respuesta_motor: reply });
}

export async function playMove(engine, { id, jugada, imagen }) {
  const game = await load(id);
  if (game.result !== "*") throw new Error(`La partida ya terminó: ${game.result} (${game.reason}).`);
  // Si una sesión se cortó o el archivo se editó, puede tocarle al motor.
  if (game.chess.turn() !== game.player) throw new Error("No es tu turno. Usa partida_gestionar con «continuar».");
  const move = game.chess.move(readMove(game.chess, jugada, game.notation));
  checkEnd(game);
  const change = game.result === "*" ? await checkEngine(engine, game) : {};
  const reply = game.result === "*" ? await engineReply(engine, game) : null;
  // Se guardan las dos jugadas juntas: si el motor falla, basta con repetir la llamada.
  await save(game);
  return describe(game, imagen, { ...change, tu_jugada: toNotation(move.san, game.notation), respuesta_motor: reply });
}

export async function viewGame({ id, imagen }) {
  if (id) {
    const game = await load(id);
    return { ...(await describe(game, imagen)), pgn: game.text };
  }
  const files = await readdir(gamesDir()).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  const partidas = [];
  const ilegibles = [];
  for (const file of files.filter((f) => f.endsWith(".pgn")).sort().reverse()) {
    const name = file.slice(0, -4);
    try {
      const game = await load(name);
      partidas.push({ ...summary(game), jugadas: Math.ceil(game.chess.history().length / 2) });
    } catch {
      ilegibles.push(file);
    }
  }
  return { carpeta: gamesDir(), partidas, ...(ilegibles.length && { ilegibles }) };
}

export async function manageGame(engine, { id, accion, imagen }) {
  const game = await load(id);
  const { chess, player } = game;
  const over = game.result !== "*";
  const extra = {};
  if (accion === "deshacer") {
    // Un abandono o unas tablas pactadas no son una jugada: solo se reabre la partida.
    if (over && !chess.isGameOver()) finish(game, "*", null);
    else {
      const history = chess.history({ verbose: true });
      const own = history.findLastIndex((m) => m.color === player);
      if (own < 0) throw new Error("Todavía no has hecho ninguna jugada.");
      for (let n = history.length; n > own; n--) chess.undo();
      finish(game, "*", null);
      extra.retiradas = history.slice(own).map((m) => toNotation(m.san, game.notation));
    }
  } else if (over) throw new Error(`La partida ya terminó: ${game.result} (${game.reason}).`);
  else if (accion === "abandonar") finish(game, player === "w" ? "0-1" : "1-0", "abandono");
  else if (accion === "continuar") {
    if (chess.turn() === player) throw new Error("Es tu turno.");
    Object.assign(extra, await checkEngine(engine, game));
    extra.respuesta_motor = await engineReply(engine, game);
  } else {
    const number = Number(chess.fen().split(" ")[5]);
    if (number < DRAW_FROM_MOVE) extra.tablas = `rechazadas: el motor no las acepta antes de la jugada ${DRAW_FROM_MOVE}`;
    else {
      const { lineas } = await engine.analyze({ ...engineQuery(game), multipv: 1, seconds: Math.max(game.seconds, 2) });
      const { peones, mate_en } = lineas[0].evaluacion;
      const white = peones ?? (mate_en > 0 ? 100 : -100);
      const engineAdvantage = player === "w" ? -white : white;
      if (engineAdvantage <= DRAW_MARGIN) {
        finish(game, "1/2-1/2", "tablas acordadas");
        extra.tablas = "aceptadas";
      } else extra.tablas = "rechazadas: el motor cree que está mejor";
    }
  }
  await save(game);
  return describe(game, imagen, extra);
}
