import { randomBytes, randomInt } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Chess } from "chess.js";
import { myAccount, userGames } from "./lichess.js";
import { toNotation } from "./notacion.js";
import { numbered } from "./rival.js";
import { boardPng } from "./tablero.js";

export const TEST_ID = /^[\w-]{1,60}$/;
export const ANSWERS = ["blancas", "igualado", "negras"];
export const LEVELS = ["facil", "media", "dificil"];

const SIZE = 10;
const GAMES = 100;
const FIRST_PLY = 20; // antes, la posición suele ser teoría de aperturas
const MIN_PIECES = 10;
const EQUAL = 0.35; // hasta aquí es igualdad; entre esto y 0,7 la respuesta sería discutible
const QUICK_SECONDS = 0.15;
const DEEP_SECONDS = 4;
const MAX_MS = 210000; // Claude Desktop corta las llamadas a los cuatro minutos
const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export const testsDir = () => process.env.TESTS_DIR || join(homedir(), ".gambit-agent-mcp", "tests");
const fileOf = (id) => join(testsDir(), `${id}.json`);

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** Diferencia de material en puntos, desde las blancas. */
export function material(fen) {
  let total = 0;
  for (const c of fen.split(" ")[0].replace(/[^a-z]/gi, "")) total += VALUES[c.toLowerCase()] * (c === c.toLowerCase() ? -1 : 1);
  return total;
}

/**
 * Respuesta correcta si la posición sirve para esa dificultad, o null.
 * Cuanto menos ayuda contar piezas, más difícil: en `dificil`, quien está mejor nunca tiene más material.
 */
export function classify(level, pawns, diff) {
  if (Math.abs(pawns) <= EQUAL) return level === "dificil" || diff === 0 ? "igualado" : null;
  const size = Math.abs(pawns);
  const extra = diff * Math.sign(pawns);
  const fits = {
    facil: size >= 2 && size <= 8 && extra >= 1,
    media: size >= 1.2 && size <= 3 && Math.abs(extra) <= 1,
    dificil: size >= 0.7 && size <= 2.5 && extra <= 0,
  }[level];
  return fits ? (pawns > 0 ? "blancas" : "negras") : null;
}

/** Posiciones tranquilas de una partida: sin jaque y sin una captura recién hecha. */
function quietPositions(game) {
  const chess = new Chess();
  const out = [];
  const sans = game.jugadas.split(" ").filter(Boolean);
  for (const [i, san] of sans.entries()) {
    let move;
    try {
      move = chess.move(san);
    } catch {
      return []; // una partida que no se puede leer no aporta posiciones
    }
    const ply = i + 1;
    if (ply < FIRST_PLY || ply >= sans.length || move.captured || move.promotion || chess.isCheck()) continue;
    const fen = chess.fen();
    if (fen.split(" ")[0].replace(/[^a-z]/gi, "").length < MIN_PIECES) continue;
    out.push({ game, ply, fen, next: sans[ply], lastMove: { from: move.from, to: move.to }, known: game.evaluaciones?.[i] });
  }
  return shuffle(out);
}

/** La misma posición puede salir en varias partidas con distinto contador de jugadas. */
const keyOf = (fen) => fen.split(" ").slice(0, 4).join(" ");

const analyze = (engine, fen, seconds) => engine.analyze({ fen, startFen: fen, moves: [], multipv: 1, seconds }).then((r) => ({ motor: r.motor, ...r.lineas[0] }));

/** Evaluación a fondo; null si la respuesta depende de un golpe táctico o ya no encaja en la dificultad. */
async function verify(engine, level, answer, pos) {
  const line = await analyze(engine, pos.fen, DEEP_SECONDS);
  const { peones } = line.evaluacion;
  if (peones === undefined || classify(level, peones, material(pos.fen)) !== answer) return null;
  if (/[x+#=]/.test(line.jugada)) return null;
  // Si la línea gana o devuelve material, contar piezas engaña y el test sería de táctica.
  const chess = new Chess(pos.fen);
  const turno = chess.turn() === "w" ? "blancas" : "negras";
  const sans = line.variante.split(" ").slice(0, 8);
  for (const san of sans) chess.move(san);
  if (Math.abs(material(chess.fen()) - material(pos.fen)) > 1) return null;
  return {
    fen: pos.fen,
    ultima_jugada: pos.lastMove,
    respuesta: answer,
    evaluacion: peones,
    profundidad: line.profundidad,
    motor: line.motor,
    material: material(pos.fen),
    mejor_jugada: toNotation(line.jugada, "es"),
    linea: toNotation(numbered(pos.fen, sans), "es"),
    jugada_de_la_partida: toNotation(numbered(pos.fen, [pos.next]), "es"),
    partida: `https://lichess.org/${pos.game.id}#${pos.ply}`,
    fecha_partida: pos.game.fecha,
    ritmo: pos.game.ritmo,
    turno,
    contestada: null,
  };
}

/** Desordena las respuestas sin dejar tres iguales seguidas, para que el orden no dé pistas. */
export function arrange(positions) {
  const same = (l) => l.some((p, i) => i > 1 && p.respuesta === l[i - 1].respuesta && p.respuesta === l[i - 2].respuesta);
  do shuffle(positions);
  while (same(positions));
  return positions;
}

async function choose(engine, level, games, used, deadline) {
  const pending = Object.fromEntries(shuffle([...ANSWERS]).map((a, i) => [a, i ? 3 : 4]));
  const perGame = Math.max(1, Math.ceil((2 * SIZE) / games.length));
  const queues = shuffle(games.map((g) => ({ list: quietPositions(g), taken: [] })));
  const found = [];
  // Una posición de cada partida por vuelta: así el set sale de partidas distintas.
  while (found.length < SIZE && queues.some((q) => q.list.length)) {
    for (const q of queues) {
      if (found.length === SIZE) break;
      if (Date.now() > deadline) return found;
      const pos = q.list.pop();
      if (!pos || used.has(keyOf(pos.fen)) || q.taken.length >= perGame || q.taken.some((ply) => Math.abs(ply - pos.ply) < 12)) continue;
      // El análisis que ya trae Lichess ahorra la primera criba.
      const quick = pos.known ?? (await analyze(engine, pos.fen, QUICK_SECONDS)).evaluacion;
      if (quick.peones === undefined) continue;
      const answer = classify(level, quick.peones, material(pos.fen));
      if (!answer || !pending[answer]) continue;
      const good = await verify(engine, level, answer, pos);
      if (!good) continue;
      pending[answer]--;
      used.add(keyOf(pos.fen));
      q.taken.push(pos.ply);
      found.push(good);
    }
  }
  return found;
}

async function save(set, { create = false } = {}) {
  const text = JSON.stringify(set, null, 2) + "\n";
  await mkdir(testsDir(), { recursive: true });
  if (create) return writeFile(fileOf(set.id), text, { flag: "wx" });
  const temp = `${fileOf(set.id)}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(temp, text);
    await rename(temp, fileOf(set.id));
  } catch (e) {
    await rm(temp, { force: true });
    throw e;
  }
}

async function load(id) {
  let text;
  try {
    text = await readFile(fileOf(id), "utf8");
  } catch (e) {
    if (e.code === "ENOENT") throw new Error(`No existe el set ${id}. Usa test_ver sin id para ver los guardados.`);
    throw e;
  }
  try {
    const set = JSON.parse(text);
    if (set.posiciones.length) return set;
  } catch {}
  throw new Error(`El archivo del set ${id} está dañado.`);
}

async function loadAll() {
  const files = await readdir(testsDir()).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  const sets = [];
  const ilegibles = [];
  for (const file of files.filter((f) => f.endsWith(".json"))) {
    try {
      sets.push(await load(file.slice(0, -5)));
    } catch {
      ilegibles.push(file);
    }
  }
  return { sets: sets.sort((a, b) => b.creado.localeCompare(a.creado)), ilegibles };
}

const currentIndex = (set) => set.posiciones.findIndex((p) => !p.contestada);

function summary(set) {
  const done = set.posiciones.filter((p) => p.contestada);
  return {
    id: set.id,
    creado: set.creado.slice(0, 10),
    cuenta: set.cuenta,
    dificultad: set.dificultad,
    estado: done.length === set.posiciones.length ? "terminado" : done.length ? "en_curso" : "sin_empezar",
    contestadas: done.length,
    total: set.posiciones.length,
    aciertos: done.filter((p) => p.contestada === p.respuesta).length,
  };
}

export async function generateTests(engine, { cuenta_lichess, dificultad, ritmos }) {
  const deadline = Date.now() + MAX_MS;
  const cuenta = cuenta_lichess ?? (await myAccount());
  const games = await userGames(cuenta, { max: GAMES, ritmos });
  if (!games.length) throw new Error(`No encontré partidas normales de ${cuenta} en Lichess con esos filtros. Comprueba el nombre de la cuenta.`);
  const used = new Set((await loadAll()).sets.flatMap((s) => s.posiciones.map((p) => keyOf(p.fen))));
  const found = await choose(engine, dificultad, games, used, deadline);
  if (found.length < SIZE) {
    throw new Error(
      `Solo salieron ${found.length} de ${SIZE} posiciones con dificultad ${dificultad} en ${games.length} partidas de ${cuenta}, y no se guardó nada. ` +
        "Propón al usuario repetir, cambiar la dificultad o quitar el filtro de ritmos.",
    );
  }
  const creado = new Date().toISOString();
  const set = { id: `${creado.slice(0, 10)}-${randomBytes(3).toString("hex")}`, creado, cuenta, dificultad, posiciones: arrange(found) };
  await save(set, { create: true });
  return {
    ...summary(set),
    partidas_revisadas: games.length,
    archivo: fileOf(set.id),
    siguiente_paso: "Llama a test_siguiente con este id. No abras el archivo: contiene las respuestas.",
  };
}

export async function nextTest({ id }) {
  const set = id ? await load(id) : (await loadAll()).sets.find((s) => currentIndex(s) >= 0);
  if (!set) throw new Error("No hay ningún set pendiente. Usa test_generar.");
  const i = currentIndex(set);
  if (i < 0) return results(set);
  const p = set.posiciones[i];
  return {
    id: set.id,
    numero: i + 1,
    total: set.posiciones.length,
    pregunta: "¿Quién está mejor?",
    opciones: ANSWERS,
    turno: p.turno,
    fen: p.fen,
    imagen: { nombre: `${set.id}-${String(i + 1).padStart(2, "0")}`, png: await boardPng(p.fen, { lastMove: p.ultima_jugada }) },
  };
}

function verdict(p) {
  // Cuando el material apunta a otra respuesta, eso es lo que engaña.
  const byCount = p.material > 0 ? "blancas" : p.material < 0 ? "negras" : "igualado";
  return {
    tu_respuesta: p.contestada,
    acierto: p.contestada === p.respuesta,
    respuesta: p.respuesta,
    evaluacion: p.evaluacion,
    profundidad: p.profundidad,
    motor: p.motor,
    material_blancas: p.material,
    el_material_engaña: byCount !== p.respuesta,
    mejor_jugada: p.mejor_jugada,
    linea: p.linea,
    jugada_de_la_partida: p.jugada_de_la_partida,
    partida: p.partida,
    fecha_partida: p.fecha_partida,
    ritmo: p.ritmo,
  };
}

export async function answerTest({ id, numero, respuesta }) {
  const set = await load(id);
  const i = currentIndex(set);
  const p = set.posiciones[numero - 1];
  if (!p) throw new Error(`El set tiene ${set.posiciones.length} posiciones.`);
  // Repetir la llamada no cambia una respuesta ya dada.
  const repeated = Boolean(p.contestada);
  if (!repeated) {
    if (numero - 1 !== i) throw new Error(`Toca la posición ${i + 1}, no la ${numero}. Muéstrala con test_siguiente.`);
    p.contestada = respuesta;
    await save(set);
  }
  const state = summary(set);
  return {
    numero,
    ...(repeated && { aviso: "Esta posición ya estaba contestada; se mantiene la primera respuesta." }),
    ...verdict(p),
    marcador: `${state.aciertos} de ${state.contestadas}`,
    quedan: state.total - state.contestadas,
    ...(state.estado === "terminado" && { resultado: results(set) }),
  };
}

function results(set) {
  const done = set.posiciones.map((p, i) => ({ numero: i + 1, ...p })).filter((p) => p.contestada);
  return {
    ...summary(set),
    aciertos_por_respuesta: Object.fromEntries(
      ANSWERS.map((a) => [a, done.filter((p) => p.respuesta === a)]).map(([a, l]) => [a, `${l.filter((p) => p.contestada === a).length} de ${l.length}`]),
    ),
    fallos: done
      .filter((p) => p.contestada !== p.respuesta)
      .map((p) => ({ numero: p.numero, fen: p.fen, ...verdict(p) })),
    archivo: fileOf(set.id),
  };
}

export async function viewTests({ id }) {
  if (id) return results(await load(id));
  const { sets, ilegibles } = await loadAll();
  return { carpeta: testsDir(), sets: sets.map(summary), ...(ilegibles.length && { ilegibles }) };
}
