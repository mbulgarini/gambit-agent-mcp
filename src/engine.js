import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Chess } from "chess.js";
import { lineToSan } from "./position.js";

const require = createRequire(import.meta.url);
/** Binario que deja native.sh; si no existe se usa la versión WebAssembly. */
const NATIVE = fileURLToPath(new URL("../.stockfish/stockfish", import.meta.url));

function engineCommand() {
  const native = process.env.STOCKFISH_PATH || NATIVE;
  if (process.env.STOCKFISH_PATH || existsSync(native)) return [native, []];
  return [process.execPath, [require.resolve("stockfish/bin/stockfish-19.js")]];
}

/** El orden de los campos cambia entre motores, y algunos omiten `multipv` si dan una sola línea. */
export function parseInfo(line) {
  if (!line.startsWith("info ")) return null;
  const depth = line.match(/ depth (\d+)/);
  const score = line.match(/ score (cp|mate) (-?\d+)/);
  const pv = line.match(/ pv (.+)$/);
  if (!depth || !score || !pv || / (lower|upper)bound/.test(line)) return null;
  const wdl = line.match(/ wdl (\d+) (\d+) (\d+)/);
  return {
    depth: +depth[1],
    multipv: +(line.match(/ multipv (\d+)/)?.[1] ?? 1),
    type: score[1],
    value: +score[2],
    wdl: wdl ? wdl.slice(1).map(Number) : null,
    nodes: +(line.match(/ nodes (\d+)/)?.[1] ?? 0),
    pv: pv[1].trim().split(/\s+/),
  };
}

/** «option name UCI_Elo type spin default 1320 min 1320 max 3190» */
export function parseOption(line) {
  const m = line.match(/^option name (.+?) type (\w+)(.*)$/);
  if (!m) return null;
  const number = (key) => Number(m[3].match(new RegExp(` ${key} (-?\\d+)`))?.[1] ?? NaN);
  return { name: m[1], type: m[2], min: number("min"), max: number("max") };
}

/** Última profundidad con todas las líneas: mezclar profundidades puede repetir jugadas. */
export function lastCompleteDepth(infos, expected) {
  const byDepth = new Map();
  for (const i of infos) {
    if (!byDepth.has(i.depth)) byDepth.set(i.depth, new Map());
    byDepth.get(i.depth).set(i.multipv, i);
  }
  const best = [...byDepth.entries()]
    .filter(([, lines]) => new Set([...lines.values()].map((l) => l.pv[0])).size === lines.size)
    .sort(([da, a], [db, b]) => Math.min(b.size, expected) - Math.min(a.size, expected) || db - da)[0];
  return best ? [...best[1].values()].sort((a, b) => a.multipv - b.multipv) : [];
}

export class Engine {
  #proc = null;
  #name = null;
  #options = new Map();
  #listener = null;
  #queue = Promise.resolve();
  #command;
  threads = Number(process.env.ENGINE_THREADS) || Math.min(availableParallelism(), 16);
  hash = Number(process.env.ENGINE_HASH_MB) || 256;

  /** `command` ([programa, argumentos]) sustituye al motor configurado; lo usan las pruebas. */
  constructor(command = null) {
    this.#command = command;
  }

  #send(cmd) {
    this.#proc.stdin.write(cmd + "\n");
  }

  /** Orden para fijar una opción, o nada si este motor no la tiene. Los nombres no distinguen mayúsculas. */
  #set(name, value) {
    const option = this.#options.get(name.toLowerCase());
    return option ? [`setoption name ${option.name} value ${value}`] : [];
  }

  /** Nombre del motor y rango de Elo que admite; `elo` es null si no permite ajustar el nivel. */
  info() {
    return this.#enqueue(async () => {
      await this.#start();
      const elo = this.#options.get("uci_elo");
      return {
        // El nativo y el WebAssembly son el mismo motor: una partida puede pasar de uno a otro.
        name: (this.#name ?? "Motor UCI").replace(/ WASM.*$/, ""),
        elo: elo && elo.min <= elo.max ? { min: elo.min, max: elo.max } : null,
      };
    });
  }

  /** Envía órdenes y lee líneas hasta que `done` devuelva true. */
  #talk(cmds, done, timeoutMs) {
    return new Promise((resolve, reject) => {
      const finish = (err) => {
        clearTimeout(timer);
        this.#listener = null;
        err ? reject(err) : resolve();
      };
      const timer = setTimeout(() => {
        this.close();
        finish(new Error("El motor no respondió a tiempo"));
      }, timeoutMs);
      this.#listener = { line: (l) => done(l) && finish(), fail: finish };
      cmds.forEach((c) => this.#send(c));
    });
  }

  async #start() {
    if (this.#proc) return;
    const [cmd, args] = this.#command ?? engineCommand();
    const proc = spawn(cmd, args, { stdio: ["pipe", "pipe", "ignore"] });
    this.#proc = proc;
    this.#name = null;
    this.#options.clear();
    const lost = (why) => {
      if (this.#proc !== proc) return;
      this.#proc = null;
      this.#listener?.fail(new Error(`El motor se detuvo: ${why}`));
    };
    proc.on("error", (e) => lost(e.message));
    proc.on("exit", (code) => lost(`código ${code}`));
    proc.stdin.on("error", () => {});
    createInterface({ input: proc.stdout }).on("line", (l) => this.#proc === proc && this.#listener?.line(l));
    await this.#talk(["uci"], (l) => {
      if (l.startsWith("id name ")) this.#name = l.slice(8).trim();
      const option = parseOption(l);
      if (option) this.#options.set(option.name.toLowerCase(), option);
      return l === "uciok";
    }, 30000);
    await this.#talk(
      [
        ...this.#set("Threads", this.threads),
        ...this.#set("Hash", this.hash),
        ...this.#set("UCI_ShowWDL", true),
        "isready",
      ],
      (l) => l === "readyok",
      30000,
    );
  }

  /** Las búsquedas van de una en una: el motor usa todos los hilos. */
  #enqueue(run) {
    const job = this.#queue.then(run);
    this.#queue = job.catch(() => {});
    return job;
  }

  analyze(opts) {
    return this.#enqueue(() => this.#analyze(opts));
  }

  /** Elige una jugada (UCI) para una partida. Con `elo` juega limitado; sin él, a plena fuerza. */
  play(opts) {
    return this.#enqueue(() => this.#play(opts));
  }

  async #play({ startFen, moves, elo, seconds }) {
    await this.#start();
    let best = null;
    await this.#talk(
      [
        "ucinewgame",
        ...this.#set("MultiPV", 1),
        ...this.#set("UCI_LimitStrength", Boolean(elo)),
        ...(elo ? this.#set("UCI_Elo", elo) : []),
        `position fen ${startFen}${moves.length ? " moves " + moves.join(" ") : ""}`,
        `go movetime ${Math.round(seconds * 1000)}`,
      ],
      (l) => {
        // No sirve la primera línea de `info`: con la fuerza limitada puede no ser la jugada elegida.
        best = l.match(/^bestmove (\S+)/)?.[1] ?? null;
        return best !== null;
      },
      seconds * 1000 + 30000,
    );
    if (best === "(none)") throw new Error("El motor no encontró ninguna jugada legal.");
    return best;
  }

  async #analyze({ fen, startFen, moves, multipv, seconds, depth, candidates = [] }) {
    await this.#start();
    const infos = [];
    const go = ["go", `movetime ${Math.round(seconds * 1000)}`];
    if (depth) go.push(`depth ${depth}`);
    if (candidates.length) go.push(`searchmoves ${candidates.join(" ")}`);
    await this.#talk(
      [
        "ucinewgame",
        ...this.#set("UCI_LimitStrength", false),
        ...this.#set("MultiPV", multipv),
        `position fen ${startFen}${moves.length ? " moves " + moves.join(" ") : ""}`,
        go.join(" "),
      ],
      (l) => {
        const info = parseInfo(l);
        if (info) infos.push(info);
        return l.startsWith("bestmove");
      },
      seconds * 1000 + 30000,
    );
    const sign = fen.split(" ")[1] === "w" ? 1 : -1;
    const sorted = lastCompleteDepth(infos, Math.min(multipv, new Chess(fen).moves().length));
    return {
      motor: this.#name,
      hilos: this.threads,
      hash_mb: this.hash,
      nodos: infos.at(-1)?.nodes ?? 0,
      lineas: sorted.map((l) => ({
        jugada: lineToSan(fen, l.pv.slice(0, 1))[0],
        uci: l.pv[0],
        evaluacion: l.type === "cp" ? { peones: (sign * l.value) / 100 } : { mate_en: sign * l.value },
        ganar_tablas_perder_blancas: l.wdl && (sign === 1 ? l.wdl : [...l.wdl].reverse()),
        profundidad: l.depth,
        variante: lineToSan(fen, l.pv).join(" "),
      })),
    };
  }

  close() {
    const proc = this.#proc;
    this.#proc = null;
    proc?.kill();
  }
}
