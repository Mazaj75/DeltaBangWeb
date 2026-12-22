// DELTA BANG web server: serves the built site and runs online tables over WebSocket.
//
//   npm run build && npm start        (PORT, default 8080)
//
// Every table lives here: the server deals, checks every move and sends each player
// only what they may see. Players reach a table with its four-letter code.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { newCode, newId, noTable, readQuestion, TableHost } from "../shared/host";

const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? "0.0.0.0";
const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../dist/client");
const BOT_DELAY = Number(process.env.BOT_DELAY_MS ?? 1000);
/** How long a seat waits for a lost connection (the tests shorten it). */
const DROP_GRACE = Number(process.env.DROP_GRACE_MS ?? 0);
const MAX_MESSAGE_BYTES = 16 * 1024;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

const tables = new Map<string, TableHost>();

function makeTable(): TableHost {
  let code = newCode();
  while (tables.has(code)) code = newCode();
  const table = new TableHost(code, { botDelay: BOT_DELAY, onEmpty: () => tables.delete(code) });
  if (DROP_GRACE) table.room.dropGrace = DROP_GRACE;
  tables.set(code, table);
  return table;
}

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: tables.size }));
    return;
  }
  if (url.pathname === "/table" && req.method === "POST") {
    let text = "";
    for await (const chunk of req) if (text.length < 1024) text += chunk;
    const { code, name, key } = readQuestion(text);
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" });
    res.end(JSON.stringify({ open: tables.get(code)?.room.canReturn(name, key) ?? false }));
    return;
  }
  let path = decodeURIComponent(url.pathname);
  if (path.endsWith("/")) path += "index.html";
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error("not a file");
    const body = await readFile(file);
    const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
    const cache = path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    res.writeHead(200, { "content-type": type, "cache-control": cache });
    res.end(body);
  } catch {
    // Unknown paths get the app (it has a single page).
    try {
      const body = await readFile(join(ROOT, "index.html"));
      res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-cache" });
      res.end(body);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("The site is not built yet: run npm run build.");
    }
  }
}

const server = createServer((req, res) => {
  serveStatic(req, res).catch(() => res.writeHead(500).end());
});

const wss = new WebSocketServer({ server, path: "/ws", maxPayload: MAX_MESSAGE_BYTES });

wss.on("connection", (ws) => {
  const id = newId();
  let table: TableHost | null = null;
  let alive = true;
  ws.on("pong", () => (alive = true));
  const ping = setInterval(() => {
    if (!alive) {
      ws.terminate();
      return;
    }
    alive = false;
    ws.ping();
  }, 20_000);

  ws.on("message", (data) => {
    const text = String(data);
    if (text === "ping") {
      ws.send("pong");
      return;
    }
    if (!table) {
      // The first message says which table: a new one, or one with a code.
      let first: { t?: unknown; code?: unknown };
      try {
        first = JSON.parse(text) ?? {};
      } catch {
        return;
      }
      if (first.t === "create") table = makeTable();
      else if (first.t === "join") {
        const code = String(first.code ?? "").trim().toUpperCase();
        table = tables.get(code) ?? null;
        if (!table) {
          ws.send(JSON.stringify(noTable(code)));
          ws.close();
          return;
        }
      } else return;
      table.sockets.set(id, ws);
    }
    table.receive(id, text);
  });

  ws.on("close", () => {
    clearInterval(ping);
    table?.lost(id);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`DELTA BANG is up on http://localhost:${PORT} (tables over ws://.../ws)`);
});
