import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gamesDir } from "./partida.js";
import { callTool, engine } from "./tools.js";

const [name, json = "{}"] = process.argv.slice(2);
try {
  const { imagen, ...result } = await callTool(name, JSON.parse(json));
  if (imagen) {
    // Por terminal no se puede mostrar una imagen: se guarda y se da la ruta.
    const dir = join(gamesDir(), "tableros");
    await mkdir(dir, { recursive: true });
    result.imagen = join(dir, `${imagen.nombre}.png`);
    await writeFile(result.imagen, imagen.png);
  }
  console.log(JSON.stringify(result, null, 2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  engine.close();
}
