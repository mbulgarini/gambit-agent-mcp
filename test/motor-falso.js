// Motor UCI mínimo para las pruebas: juega la primera jugada legal. Uso: motor-falso.js <nombre> [opción UCI...]
// Como algunos motores reales, no declara UCI_ShowWDL y omite `multipv` en la salida.
import { createInterface } from "node:readline";
import { Chess } from "chess.js";

const [name, ...options] = process.argv.slice(2);
const known = new Set(["hash", ...options.map((o) => o.split(" type ")[0].toLowerCase())]);
let chess = new Chess();
createInterface({ input: process.stdin }).on("line", (line) => {
  if (line === "uci") {
    console.log(`id name ${name}`);
    for (const o of ["Hash type spin default 16 min 1 max 1024", ...options]) console.log(`option name ${o}`);
    console.log("uciok");
  } else if (line === "isready") console.log("readyok");
  else if (line.startsWith("setoption ")) {
    const option = line.match(/^setoption name (.+?) value /)[1];
    if (!known.has(option.toLowerCase())) process.exit(3); // el servidor no debe enviar opciones desconocidas
  } else if (line.startsWith("position fen ")) {
    const [fen, moves = ""] = line.slice(13).split(" moves ");
    chess = new Chess(fen);
    for (const m of moves.split(" ").filter(Boolean)) chess.move(m);
  } else if (line.startsWith("go ")) {
    const { lan } = chess.moves({ verbose: true })[0];
    console.log(`info depth 5 nodes 10 score cp 12 pv ${lan}`);
    console.log(`bestmove ${lan}`);
  } else if (line === "quit") process.exit(0);
});
