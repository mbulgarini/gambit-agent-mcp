#!/usr/bin/env node
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { INSTRUCTIONS, investigationPrompt } from "./director.js";
import { engine, tools } from "./tools.js";

function buildServer() {
  const server = new McpServer({ name: "gambit-agent", version: "0.1.0" }, { instructions: INSTRUCTIONS });
  for (const [name, t] of Object.entries(tools)) {
    server.registerTool(
      name,
      { description: t.description, inputSchema: t.schema, annotations: t.annotations ?? { readOnlyHint: true } },
      async (args) => {
        try {
          const { imagen, ...data } = await t.run(args);
          const content = [{ type: "text", text: JSON.stringify(data) }];
          if (imagen) content.push({ type: "image", data: imagen.png.toString("base64"), mimeType: "image/png" });
          return { content };
        } catch (e) {
          return { isError: true, content: [{ type: "text", text: e.message }] };
        }
      },
    );
  }
  server.registerPrompt(
    "investigar-apertura",
    {
      title: "Investigar una apertura",
      description: "Informe completo de una línea, un FEN o un objetivo: recomendación, práctica, motor y línea crítica",
      argsSchema: {
        linea: z.string().describe("1.e4 c5 2.Nf3 d6..., un FEN o un objetivo como «novedades en el Dragón Acelerado»"),
        color: z.string().optional().describe("blancas o negras"),
        busca: z.string().optional().describe("ventaja, solidez o sorpresa"),
        nivel: z.string().optional().describe("Elo y ritmo de la partida"),
      },
    },
    async (args) => ({ messages: [{ role: "user", content: { type: "text", text: await investigationPrompt(args) } }] }),
  );
  return server;
}

function startHttp() {
  const secret = process.env.MCP_AUTH_TOKEN;
  if (!secret || secret.length < 24) {
    console.error("Define MCP_AUTH_TOKEN con al menos 24 caracteres: el servidor no arranca sin autenticación.");
    process.exit(1);
  }
  const digest = (s) => createHash("sha256").update(s).digest();
  const expected = digest(`Bearer ${secret}`);
  const http = createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (path === "/health") return res.end("ok");
    if (path !== "/mcp") return res.writeHead(404).end();
    if (!timingSafeEqual(digest(req.headers.authorization ?? ""), expected)) return res.writeHead(401).end();
    if (req.method !== "POST") return res.writeHead(405, { Allow: "POST" }).end();
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => server.close());
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500).end();
    }
  });
  const port = Number(process.env.PORT) || 8080;
  http.listen(port, process.env.HOST ?? "0.0.0.0", () => console.error(`MCP en el puerto ${port}, ruta /mcp`));
}

process.on("exit", () => engine.close());
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(0));

if (process.argv.includes("--http")) startHttp();
else {
  process.stdin.on("end", () => process.exit(0));
  await buildServer().connect(new StdioServerTransport());
}
