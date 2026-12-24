import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { explorer } from "./lichess.js";
import { buildPosition } from "./position.js";

export const REPORT_ID = /^[\w-]{1,120}$/;
export const NOVELTY = "posible novedad";
export const REPORT_TYPES = [NOVELTY, "rareza prometedora", "arma práctica", "variante crítica", "línea principal"];

export const reportsDir = () => process.env.REPERTORIO_DIR || join(homedir(), ".gambit-agent-mcp", "repertorio");
const fileOf = (id) => join(reportsDir(), `${id}.md`);

const slug = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** Numera la línea según el turno y la jugada del FEN de partida. */
function numbered(startFen, steps) {
  const [, turn, , , , first] = startFen.split(" ");
  let n = Number(first) || 1;
  let white = turn === "w";
  return steps.map(({ san }) => {
    const label = white ? `${n}.${san}` : `${n}...${san}`;
    if (!white) n++;
    white = !white;
    return label;
  });
}

const lineText = (labels) => labels.map((l, i) => (i && l.includes("...") ? l.split("...")[1] : l)).join(" ");

function header(text) {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
  return Object.fromEntries(
    [...block.matchAll(/^(\w+):[ \t]*(.*)$/gm)].map(([, k, v]) => [k, v.trim()]),
  );
}

async function readReport(id) {
  try {
    return await readFile(fileOf(id), "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

/** La etiqueta de novedad no depende de la memoria del modelo: se comprueba al guardar. */
async function gamesByBase(p) {
  const q = { startFen: p.startFen, moves: p.steps.map((s) => s.uci) };
  const counts = {};
  for (const [base, extra] of [["masters", {}], ["broadcasts", {}], ["lichess", { ratings: [2200, 2500] }]]) {
    counts[base] = (await explorer(base, { ...q, ...extra })).partidas;
  }
  return counts;
}

export async function saveReport({ apertura, color, tipo, informe, reemplazar, ...pos }) {
  const p = buildPosition(pos);
  const labels = numbered(p.startFen, p.steps);
  const key = labels.at(-1);
  if (tipo === NOVELTY && !key) throw new Error("Una posible novedad necesita la línea en jugadas, terminada en la jugada nueva.");
  const id = slug(key ? `${apertura}-${key}` : apertura).slice(0, 120);
  if (!id) throw new Error("La apertura necesita un nombre con letras o números.");
  if (!reemplazar && (await readReport(id)) !== null) {
    throw new Error(`Ya existe el informe ${id}. Léelo con informe_ver, conserva su historial y repite con reemplazar: true.`);
  }

  let counts = null;
  if (tipo === NOVELTY) {
    counts = await gamesByBase(p);
    const found = Object.entries(counts).filter(([, n]) => n > 0);
    if (found.length) {
      throw new Error(`No es una posible novedad: ${found.map(([b, n]) => `${n} en ${b}`).join(", ")}. Usa otra etiqueta.`);
    }
  }

  const fecha = new Date().toISOString().slice(0, 10);
  const lines = [
    "---",
    `apertura: ${apertura}`,
    ...(key ? [`jugada_clave: ${key}`] : []),
    `color: ${color}`,
    `tipo: ${tipo}`,
    `fecha: ${fecha}`,
    "---",
    "",
    `# ${apertura}${key ? `, ${key}` : ""}`,
    "",
    ...(key ? [`- **Línea:** ${lineText(labels)}`] : []),
    `- **FEN:** \`${p.fen}\``,
    ...(counts ? [`- **Comprobación de novedad (${fecha}):** 0 partidas en masters, broadcasts y lichess de 2200 o más. Es un indicio, no una prueba.`] : []),
    "",
    informe.trim(),
    "",
  ];
  await mkdir(reportsDir(), { recursive: true });
  try {
    await writeFile(fileOf(id), lines.join("\n"), { flag: reemplazar ? "w" : "wx" });
  } catch (e) {
    if (e.code === "EEXIST") throw new Error(`Ya existe el informe ${id}.`);
    throw e;
  }
  return { id, archivo: fileOf(id), fen: p.fen, ...(counts && { partidas_en_bases: counts }) };
}

export async function viewReports({ id }) {
  if (id) {
    const texto = await readReport(id);
    if (texto === null) throw new Error(`No existe el informe ${id}. Usa informe_ver sin id para ver los guardados.`);
    return { id, archivo: fileOf(id), texto };
  }
  let names = [];
  try {
    names = (await readdir(reportsDir())).filter((f) => f.endsWith(".md"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const informes = await Promise.all(
    names.map(async (f) => {
      const text = await readFile(join(reportsDir(), f), "utf8");
      const { apertura = null, jugada_clave = null, color = null, tipo = null, fecha = null } = header(text);
      const linea = text.match(/^- \*\*Línea:\*\* (.+)$/m)?.[1] ?? null;
      return { id: f.slice(0, -3), apertura, jugada_clave, color, tipo, fecha, linea };
    }),
  );
  informes.sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? "") || a.id.localeCompare(b.id));
  return { carpeta: reportsDir(), informes };
}
