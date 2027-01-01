import { z } from "zod";
import { CHESSCOM_SPEEDS, chesscomPlayer } from "./chesscom.js";
import { directorMethod } from "./director.js";
import { Engine } from "./engine.js";
import { REPORT_ID, REPORT_TYPES, saveReport, viewReports } from "./informes.js";
import { cloudEval, explorer, searchFide } from "./lichess.js";
import { DEFAULT_ELO, GAME_ID, manageGame, newGame, playMove, viewGame } from "./partida.js";
import { buildPosition, lineToSan } from "./position.js";
import { prepareRival } from "./rival.js";
import { boardPng } from "./tablero.js";
import { ANSWERS, answerTest, generateTests, LEVELS, nextTest, TEST_ID, viewTests } from "./tests.js";
import { measure } from "./valoracion.js";

export const engine = new Engine();

const position = {
  fen: z.string().optional().describe("Posición de partida en FEN. Si falta, la posición inicial."),
  jugadas: z.string().optional().describe("Jugadas desde esa posición, en SAN o UCI: «1.e4 c5 2.Nf3 d6»"),
};
const month = z.string().regex(/^\d{4}(-\d{2})?$/).optional();
const account = z.string().regex(/^[\w-]{2,30}$/).optional();
const RATINGS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500];
const SPEEDS = ["ultraBullet", "bullet", "blitz", "rapid", "classical", "correspondence"];

const gameId = z.string().regex(GAME_ID);
const image = z
  .boolean()
  .optional()
  .describe("Incluir el tablero como imagen. Por defecto, según la modalidad: sí con tablero, no a la ciega");
const WRITES = { readOnlyHint: false, destructiveHint: false };

const query = (pos) => ({ startFen: pos.startFen, moves: pos.steps.map((s) => s.uci) });

const LIMITS =
  "Que no haya partidas en estas bases es un indicio, no una prueba de novedad: pueden faltar partidas recientes, " +
  "por correspondencia o de motores. Contrástalo con una base profesional actualizada.";

export const tools = {
  director_metodo: {
    description:
      "Método de investigación: qué herramienta usar, cuándo, con qué parámetros y el formato del informe. " +
      "Llámala una vez antes de investigar una línea, buscar novedades o preparar un informe, y con tema «valorar» antes de " +
      "explicar los puntos fuertes y débiles de una posición.",
    schema: { tema: z.enum(["investigar", "valorar"]).default("investigar") },
    run: directorMethod,
  },

  posicion: {
    description: "Valida jugadas y devuelve FEN, turno y jugadas legales. Úsala para no calcular posiciones a mano.",
    schema: position,
    async run(a) {
      const p = buildPosition(a);
      return {
        fen: p.fen,
        turno: p.chess.turn() === "w" ? "blancas" : "negras",
        jugadas: p.steps.map((s) => s.san),
        legales: p.chess.moves(),
        final: p.chess.isGameOver(),
      };
    },
  },

  analizar_motor: {
    description:
      "Analiza con el motor configurado, por defecto Stockfish 19; `motor` dice cuál fue. Evaluación siempre desde el punto de vista de las blancas. " +
      "Con `candidatas` compara solo esas jugadas. Para conclusiones serias usa 60 s o más.",
    schema: {
      ...position,
      segundos: z.number().min(0.1).max(300).default(10),
      profundidad: z.number().int().min(1).max(100).optional().describe("Se detiene antes si alcanza esta profundidad"),
      lineas: z.number().int().min(1).max(10).default(3),
      candidatas: z.array(z.string()).max(10).optional().describe("Jugadas en SAN o UCI que se quieren comparar"),
    },
    async run(a) {
      const p = buildPosition(a);
      if (p.chess.isGameOver()) throw new Error("La partida ya terminó en esa posición.");
      const candidates = [
        ...new Set((a.candidatas ?? []).map((c) => buildPosition({ fen: p.fen, jugadas: c }).steps[0]?.uci)),
      ];
      if (candidates.includes(undefined)) throw new Error("Hay una candidata vacía.");
      const res = await engine.analyze({
        fen: p.fen,
        ...query(p),
        multipv: candidates.length || a.lineas,
        seconds: a.segundos,
        depth: a.profundidad,
        candidates,
      });
      return { fen: p.fen, ...res };
    },
  },

  valorar_posicion: {
    description:
      "Mide los rasgos de una posición para los dos bandos: peones, casillas débiles, actividad de cada pieza, reyes y piezas " +
      "atacadas o sin defensa. Úsala para explicar quién está mejor y por qué. Son hechos, no un veredicto: compruébalos con analizar_motor.",
    schema: position,
    async run(a) {
      const { chess } = buildPosition(a);
      if (chess.isGameOver()) throw new Error("La partida ya terminó en esa posición.");
      return measure(chess);
    },
  },

  explorar_partidas: {
    description:
      "Estadísticas y partidas de una posición. Bases: masters (maestros OTB), broadcasts (retransmisiones OTB, " +
      "experimental) y lichess (partidas en línea; filtra por ratings y ritmos).",
    schema: {
      ...position,
      base: z.enum(["masters", "broadcasts", "lichess"]).default("masters"),
      desde: month.describe("AAAA o AAAA-MM"),
      hasta: month.describe("AAAA o AAAA-MM"),
      ratings: z.array(z.number().refine((r) => RATINGS.includes(r))).optional().describe(`Grupos: ${RATINGS.join(", ")}`),
      ritmos: z.array(z.enum(SPEEDS)).optional(),
      max_jugadas: z.number().int().min(1).max(50).default(12),
    },
    async run(a) {
      const p = buildPosition(a);
      if (a.base === "masters" && (a.ratings || a.ritmos)) throw new Error("La base masters no admite ratings ni ritmos.");
      return { fen: p.fen, ...(await explorer(a.base, { ...a, ...query(p) })) };
    },
  },

  evaluacion_nube: {
    description:
      "Evaluación ya guardada en Lichess, sin gastar cómputo. Suele existir en posiciones comunes; si falta, usa analizar_motor.",
    schema: { ...position, lineas: z.number().int().min(1).max(5).default(3) },
    async run(a) {
      const p = buildPosition(a);
      const d = await cloudEval(p.fen, a.lineas);
      if (!d) return { fen: p.fen, disponible: false };
      return {
        fen: p.fen,
        disponible: true,
        profundidad: d.depth,
        lineas: d.pvs.map((v) => {
          const san = lineToSan(p.fen, v.moves.split(" "));
          return {
            jugada: san[0],
            evaluacion: v.mate === undefined ? { peones: v.cp / 100 } : { mate_en: v.mate },
            variante: san.join(" "),
          };
        }),
      };
    },
  },

  buscar_novedad: {
    description:
      "Recorre una línea y localiza la primera posición sin partidas en la base de maestros; luego la busca en " +
      "retransmisiones y en Lichess 2200+. Cuenta posiciones, así que detecta transposiciones. Hace una consulta por jugada.",
    schema: {
      fen: position.fen,
      jugadas: z.string().describe("Línea completa en SAN o UCI"),
      desde_media_jugada: z.number().int().min(1).default(1).describe("Omite las primeras medias jugadas ya conocidas"),
    },
    async run(a) {
      const p = buildPosition(a);
      if (a.desde_media_jugada > p.steps.length) throw new Error("La línea no llega a desde_media_jugada.");
      const at = (n) => ({ startFen: p.startFen, moves: p.steps.slice(0, n).map((s) => s.uci) });
      const recorrido = [];
      for (let n = a.desde_media_jugada; n <= p.steps.length; n++) {
        const { partidas } = await explorer("masters", at(n));
        recorrido.push({ media_jugada: n, jugada: p.steps[n - 1].san, partidas_maestros: partidas });
        if (partidas) continue;
        const before = await explorer("masters", at(n - 1));
        const otras = {};
        for (const [base, extra] of [["broadcasts", {}], ["lichess", { ratings: [2200, 2500] }]]) {
          try {
            otras[base] = (await explorer(base, { ...at(n), ...extra })).partidas;
          } catch (e) {
            otras[base] = { error: e.message };
          }
        }
        const counts = Object.values(otras);
        return {
          estado: counts.some((c) => c > 0)
            ? "jugada_en_otras_bases"
            : counts.every((c) => c === 0)
              ? "sin_partidas_en_bases_consultadas"
              : "verificacion_incompleta",
          media_jugada: n,
          jugada: p.steps[n - 1].san,
          fen: p.steps[n - 1].fen,
          partidas_en_otras_bases: otras,
          alternativas_de_maestros: before.jugadas,
          recorrido,
          advertencia: LIMITS,
        };
      }
      return { estado: "toda_la_linea_tiene_partidas", recorrido };
    },
  },

  informe_guardar: {
    description:
      "Guarda un informe de apertura en un archivo Markdown. Valida la línea y añade el FEN y la cabecera. Con el tipo " +
      "«posible novedad» vuelve a consultar las tres bases y lo rechaza si hay partidas. No sobrescribe salvo con reemplazar.",
    annotations: { readOnlyHint: false, destructiveHint: true },
    schema: {
      apertura: z.string().min(3).max(80).regex(/^[^\r\n]+$/).describe("Nombre de la apertura y la variante, sin la jugada clave"),
      fen: position.fen,
      jugadas: z.string().optional().describe("Línea completa en SAN o UCI, terminada en la jugada clave"),
      color: z.enum(["blancas", "negras"]).describe("Bando para el que es la recomendación"),
      tipo: z.enum(REPORT_TYPES),
      informe: z.string().min(50).max(50000).describe("Cuerpo en Markdown, con el formato de director_metodo"),
      reemplazar: z.boolean().default(false),
    },
    run: (a) => {
      if (!a.jugadas && !a.fen) throw new Error("Indica jugadas o fen.");
      return saveReport(a);
    },
  },

  informe_ver: {
    description: "Sin id, lista los informes de apertura guardados. Con id, devuelve el texto. Consúltala antes de investigar.",
    schema: { id: z.string().regex(REPORT_ID).optional() },
    run: viewReports,
  },

  buscar_jugador: {
    description:
      "Busca jugadores por nombre y devuelve su id FIDE, país, título y Elo, o comprueba de quién es una cuenta de " +
      "Chess.com. Úsala antes de preparar_rival.",
    schema: {
      nombre: z.string().min(3).optional().describe("Apellido o «Apellido, Nombre»; busca en la lista FIDE"),
      cuenta_chesscom: account.describe("Usuario exacto; Chess.com no permite buscar por nombre"),
    },
    async run(a) {
      if (!a.nombre === !a.cuenta_chesscom) throw new Error("Indica nombre o cuenta_chesscom, uno de los dos.");
      if (a.cuenta_chesscom) return { jugadores: [await chesscomPlayer(a.cuenta_chesscom)] };
      const found = (await searchFide(a.nombre)) ?? [];
      return {
        jugadores: found.slice(0, 10).map((p) => ({
          fide_id: p.id,
          nombre: p.name,
          titulo: p.title ?? null,
          federacion: p.federation,
          nacimiento: p.year ?? null,
          elo: { clasico: p.standard ?? null, rapido: p.rapid ?? null, blitz: p.blitz ?? null },
        })),
      };
    },
  },

  preparar_rival: {
    description:
      "Repertorio de un rival con un color: qué juega, con qué resultados, dónde se aparta de los maestros, qué ha " +
      "cambiado hace poco y dónde puntúa peor. Usa fide_id (partidas retransmitidas), cuenta_lichess o " +
      "cuenta_chesscom (partidas en línea). Hace muchas consultas: con los valores por defecto tarda cerca de medio minuto.",
    schema: {
      fide_id: z.number().int().positive().optional().describe("Id FIDE; se obtiene con buscar_jugador"),
      cuenta_lichess: account.describe("Solo si se sabe que la cuenta es del rival"),
      cuenta_chesscom: account.describe("Usuario de Chess.com; descarga sus partidas públicas"),
      color_rival: z.enum(["blancas", "negras"]).describe("Color con el que juega el rival"),
      ...position,
      desde: month.describe("AAAA o AAAA-MM"),
      hasta: month.describe("AAAA o AAAA-MM"),
      ritmos: z.array(z.enum(SPEEDS)).optional().describe("Para una partida lenta conviene classical y rapid"),
      ratings: z
        .array(z.number().refine((r) => RATINGS.includes(r)))
        .optional()
        .describe(`Elo de los oponentes, solo con fide_id. Grupos: ${RATINGS.join(", ")}`),
      cambios_desde: z.string().regex(/^\d{4}-\d{2}$/).optional().describe("AAAA-MM que separa lo reciente de lo anterior; por defecto, hace 12 meses"),
      maestros_desde: z.string().regex(/^\d{4}$/).optional().describe("Primer año de la base de maestros; por defecto, hace 10 años"),
      min_partidas: z.number().int().min(1).default(3).describe("Mínimo de partidas para seguir una línea o señalar una jugada"),
      umbral_maestros_pct: z.number().min(0).max(50).default(5).describe("Es un desvío si los maestros la eligen menos que esto"),
      hasta_jugada: z.number().int().min(1).max(30).default(12),
      max_consultas: z.number().int().min(10).max(600).default(150),
    },
    async run(a) {
      if ([a.fide_id, a.cuenta_lichess, a.cuenta_chesscom].filter(Boolean).length !== 1) {
        throw new Error("Indica solo uno de los tres: fide_id, cuenta_lichess o cuenta_chesscom.");
      }
      if (a.cuenta_chesscom && a.ratings) throw new Error("Las partidas de Chess.com no admiten el filtro ratings.");
      if (a.cuenta_chesscom && a.ritmos && !a.ritmos.some((r) => CHESSCOM_SPEEDS.includes(r))) {
        throw new Error(`Chess.com no usa esos ritmos. Hay: ${CHESSCOM_SPEEDS.join(", ")}; las partidas clásicas en vivo figuran como rapid.`);
      }
      if (a.cuenta_lichess && a.ratings) throw new Error("La base por cuenta de Lichess no admite ratings.");
      return prepareRival(buildPosition(a), a);
    },
  },

  tablero: {
    description: "Dibuja una posición como imagen PNG, con la última jugada y el jaque resaltados.",
    schema: { ...position, orientacion: z.enum(["blancas", "negras"]).default("blancas").describe("Quién queda abajo") },
    async run(a) {
      const p = buildPosition(a);
      const last = p.steps.at(-1);
      const lastMove = last && { from: last.uci.slice(0, 2), to: last.uci.slice(2, 4) };
      const name = `${p.fen.split(" ")[0].replaceAll("/", "_")}-${a.orientacion}`;
      return { fen: p.fen, imagen: { nombre: name, png: await boardPng(p.fen, { orientation: a.orientacion, lastMove }) } };
    },
  },

  partida_nueva: {
    description:
      "Empieza una partida del usuario contra el motor (Stockfish, salvo que se haya configurado otro) y la guarda en un archivo PGN que se puede retomar días después. " +
      "Si le toca al motor, juega primero. Devuelve el id que piden las demás herramientas partida_*. " +
      "A la ciega, no muestres el tablero, el FEN ni la lista de piezas salvo que el usuario lo pida.",
    annotations: WRITES,
    schema: {
      color: z.enum(["blancas", "negras"]).default("blancas").describe("Color del usuario"),
      elo: z
        .union([z.number().int().min(1).max(5000), z.literal("maximo")])
        .optional()
        .describe(
          `Fuerza aproximada, o «maximo» sin límite. Stockfish admite de 1320 a 3190; por defecto, ${DEFAULT_ELO}. ` +
            "Algunos motores no permiten ajustarla: indícala solo si el usuario la pidió y transmítele el error o el aviso",
        ),
      modalidad: z.enum(["tablero", "ciega"]).default("tablero"),
      notacion: z.enum(["es", "en"]).default("es").describe("es: Cf3, Rg1 es rey. en: Nf3, Rg1 es torre"),
      segundos: z.number().min(0.1).max(120).default(3).describe("Lo que piensa el motor en cada jugada"),
      jugador: z.string().max(60).default("Jugador").describe("Nombre para el PGN"),
      fen: position.fen,
      imagen: image,
    },
    run: (a) => {
      if (a.fen) buildPosition(a);
      return newGame(engine, a);
    },
  },

  partida_jugar: {
    description:
      "Hace la jugada del usuario en una partida guardada y devuelve la respuesta del motor. Pasa la jugada tal como la " +
      "escribió. Si es ilegal o ambigua, da un error y la partida no cambia: pregunta al usuario, no la corrijas tú. " +
      "No reveles evaluaciones ni sugieras jugadas durante la partida salvo que lo pida.",
    annotations: WRITES,
    schema: { id: gameId, jugada: z.string().min(2).max(20).describe("Cf3, exd5, 0-0, e8=D o g1f3"), imagen: image },
    run: (a) => playMove(engine, a),
  },

  partida_ver: {
    description: "Sin id, lista las partidas guardadas. Con id, devuelve el estado, las jugadas y el PGN para retomarla.",
    schema: { id: gameId.optional(), imagen: image },
    run: viewGame,
  },

  partida_gestionar: {
    description:
      "Acciones sobre una partida: deshacer (retira tu última jugada y la respuesta, o anula un abandono), abandonar, " +
      "ofrecer_tablas (el motor decide) o continuar (hace jugar al motor si le toca).",
    annotations: { readOnlyHint: false, destructiveHint: true },
    schema: {
      id: gameId,
      accion: z.enum(["deshacer", "abandonar", "ofrecer_tablas", "continuar"]),
      imagen: image,
    },
    run: (a) => manageGame(engine, a),
  },

  test_generar: {
    description:
      "Crea un set de 10 tests «¿Quién está mejor?» con posiciones de las partidas del propio usuario en Lichess y lo guarda en " +
      "su equipo. Antes, pregúntale la dificultad y su cuenta; no las elijas tú. Tarda de uno a cuatro minutos: avísale. " +
      "Después sirve los tests de uno en uno con test_siguiente.",
    annotations: WRITES,
    schema: {
      cuenta_lichess: account.describe("Cuenta del usuario. Si falta, la del token conectado"),
      dificultad: z
        .enum(LEVELS)
        .describe(
          "La elige el usuario. facil: ventaja grande y con más material. media: ventaja clara que apenas se ve contando piezas. " +
            "dificil: ventaja pequeña, sin más material o incluso con menos",
        ),
      ritmos: z.array(z.enum(SPEEDS)).optional().describe("Solo partidas de estos ritmos"),
    },
    run: (a) => generateTests(engine, a),
  },

  test_siguiente: {
    description:
      "Devuelve el primer test sin contestar de un set, con el tablero; sin id, el del set pendiente más reciente. Muestra el " +
      "tablero, di a quién le toca, pregunta quién está mejor (blancas, igualado o negras) y espera la respuesta. No des pistas " +
      "ni analices la posición antes.",
    schema: { id: z.string().regex(TEST_ID).optional() },
    run: nextTest,
  },

  test_responder: {
    description:
      "Guarda la respuesta del usuario a un test y devuelve la solución, la línea del motor y el enlace a su partida. Explícale " +
      "en pocas frases por qué, solo con esos datos, y sigue con test_siguiente hasta que diga que quiere salir o no quede " +
      "ninguno. Si sale, usa test_ver con el id y dile que puede retomarlo.",
    annotations: WRITES,
    schema: {
      id: z.string().regex(TEST_ID),
      numero: z.number().int().min(1).max(10).describe("El número que dio test_siguiente"),
      respuesta: z.enum(ANSWERS).describe("Lo que contestó el usuario, nunca una respuesta tuya"),
    },
    run: answerTest,
  },

  test_ver: {
    description: "Sin id, lista los sets de tests guardados y sus aciertos. Con id, da el resultado hasta ahora y los fallos, para salir o repasar.",
    schema: { id: z.string().regex(TEST_ID).optional() },
    run: viewTests,
  },
};

export async function callTool(name, args = {}) {
  const tool = tools[name];
  if (!tool) throw new Error(`Herramienta desconocida: ${name}. Hay: ${Object.keys(tools).join(", ")}`);
  return tool.run(z.object(tool.schema).strict().parse(args));
}
