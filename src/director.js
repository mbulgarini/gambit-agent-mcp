import { readFile } from "node:fs/promises";

const method = () => readFile(new URL("./director.md", import.meta.url), "utf8");

/** Lo que recibe el cliente al conectarse. Debe ser corto: algunos lo recortan. */
export const INSTRUCTIONS = `Servidor de ajedrez: aperturas, preparación de rivales y partidas contra Stockfish.

Qué usar:
- Un dato suelto: una herramienta y respuesta breve.
- Investigar una línea, un FEN o buscar novedades: llama primero a director_metodo y sigue sus fases. Orden: posicion, informe_ver, explorar_partidas, evaluacion_nube, analizar_motor con candidatas, buscar_novedad, informe_guardar.
- Un rival: buscar_jugador, preparar_rival y después investiga la línea que vayas a recomendar.
- Jugar: partida_nueva y partida_jugar, sin evaluaciones ni consejos salvo que los pidan.

Reglas:
- No des jugadas, evaluaciones ni estadísticas de memoria: solo lo que devuelvan las herramientas.
- Si posicion da error, detente y dilo.
- «Posible novedad» exige 0 partidas en masters, broadcasts y lichess. Una jugada rara no es una novedad.
- Un fallo de consulta no equivale a cero partidas. Lichess admite una consulta a la vez.
- Separa lo que dice el motor, lo que muestran las partidas y tu interpretación.`;

export const directorMethod = async () => ({ metodo: await method() });

export async function investigationPrompt({ linea, color, busca, nivel }) {
  const data = [
    `Línea, FEN u objetivo: ${linea}`,
    color && `Juego con: ${color}`,
    busca && `Busco: ${busca}`,
    nivel && `Nivel y ritmo: ${nivel}`,
  ].filter(Boolean);
  return `${await method()}\n---\n\n# Encargo\n\n${data.join("\n")}\n\nEmpieza por la fase que corresponda y entrega el informe.`;
}
