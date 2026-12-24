// Empaqueta el proyecto y lo arranca con npx en una carpeta vacía, como lo haría el cliente MCP de un tercero.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const npm = process.env.npm_execpath;
assert.ok(npm, "Ejecuta esta prueba con «npm run test:package».");

const dir = mkdtempSync(join(tmpdir(), "gambit-agent-mcp-"));
const empty = join(dir, "vacia");
mkdirSync(empty);

// Lichess simulado: solo responde si llega el token del bloque env.
const fake = createServer((req, res) => {
  const ok = req.headers.authorization === "Bearer token-de-prueba";
  res.writeHead(ok ? 200 : 401).end(JSON.stringify({ white: 1, draws: 1, black: 1, moves: [], topGames: [] }));
});
fake.listen(0, "127.0.0.1");
await once(fake, "listening");

async function withServer(tarball, env, run) {
  const client = new Client({ name: "prueba-paquete", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: "npx",
    args: ["-y", `--package=${tarball}`, "gambit-agent-mcp"],
    cwd: empty,
    env: {
      ...process.env,
      LICHESS_TOKEN: "",
      PARTIDAS_DIR: join(dir, "partidas"),
      LICHESS_EXPLORER_URL: `http://127.0.0.1:${fake.address().port}`,
      NO_PROXY: "127.0.0.1",
      no_proxy: "127.0.0.1",
      ...env,
    },
  });
  try {
    await client.connect(transport, { timeout: 300000 });
    await run(client);
  } finally {
    await client.close();
  }
}

const call = async (client, name, args) => {
  const r = await client.callTool({ name, arguments: args });
  return { error: r.isError ?? false, text: r.content[0].text };
};

try {
  const out = execFileSync(process.execPath, [npm, "pack", "--json", "--pack-destination", dir], { cwd: root });
  const packed = JSON.parse(out);
  const [info] = Array.isArray(packed) ? packed : Object.values(packed);
  const extra = info.files.map((f) => f.path).filter((p) => !/^(src\/|package\.json$|README\.md$|LICENSE$)/.test(p));
  assert.deepEqual(extra, [], "El paquete lleva archivos que no debe");
  assert.ok(info.files.some((f) => f.path === "LICENSE"), "Falta la licencia");
  const tarball = join(dir, info.filename);

  await withServer(tarball, { LICHESS_TOKEN: "token-de-prueba" }, async (client) => {
    assert.equal((await client.listTools()).tools.length, 15);
    const db = await call(client, "explorar_partidas", { jugadas: "1.e4", base: "lichess" });
    assert.equal(db.error, false, db.text);
    const engine = await call(client, "analizar_motor", { jugadas: "1.e4 c5", segundos: 2, lineas: 1 });
    assert.equal(engine.error, false, engine.text);
    const { motor, lineas } = JSON.parse(engine.text);
    assert.ok(lineas.length, "El motor no devolvió líneas");
    const game = await client.callTool({ name: "partida_nueva", arguments: { color: "negras", segundos: 1 } });
    assert.equal(game.isError ?? false, false, game.content[0].text);
    assert.equal(game.content[1].mimeType, "image/png");
    assert.ok(readdirSync(join(dir, "partidas")).length, "La partida no se guardó");
    console.log(`Motor: ${motor}, profundidad ${lineas[0].profundidad}`);
  });
  await withServer(tarball, {}, async (client) => {
    const db = await call(client, "explorar_partidas", { jugadas: "1.e4", base: "lichess" });
    assert.equal(db.error, true);
    assert.match(db.text, /LICHESS_TOKEN/);
  });
  console.log(`Paquete correcto en ${process.platform}: ${info.filename}, ${info.files.length} archivos`);
} finally {
  fake.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
