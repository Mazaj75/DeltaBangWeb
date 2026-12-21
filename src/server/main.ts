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
import { randomBytes } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { Room, type ClientMessage, type ServerMessage } from "../shared/room";

const PORT = Number(process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? "0.0.0.0";
const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../dist/client");
const BOT_DELAY = Number(process.env.BOT_DELAY_MS ?? 1000);
/** Keep a table whose players all dropped out this long, so they can come back. */
const EMPTY_GRACE_MS = 10 * 60_000;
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

const rooms = new Map<string, Room>();
const sockets = new Map<string, WebSocket>();

function newCode(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  for (;;) {
    const bytes = randomBytes(4);
    const code = Array.from(bytes, (b) => letters[b % letters.length]).join("");
    if (!rooms.has(code)) return code;
  }
}

function send(memberId: string, msg: ServerMessage): void {
  const ws = sockets.get(memberId);
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function makeRoom(): Room {
  const code = newCode();
  const room = new Room(code, send, undefined, BOT_DELAY, () => rooms.delete(code));
  rooms.set(code, room);
  return room;
}

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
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
  const memberId = randomBytes(8).toString("hex");
  sockets.set(memberId, ws);
  let room: Room | null = null;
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

  const fail = (message: string) => send(memberId, { t: "closed", reason: message });

  ws.on("message", (data) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    switch (msg.t) {
      case "create": {
        if (room) return;
        const created = makeRoom();
        created.join(memberId, msg.name);
        room = created;
        break;
      }
      case "join": {
        if (room) return;
        const code = String(msg.code ?? "").trim().toUpperCase();
        const target = rooms.get(code);
        if (!target) {
          fail(`There is no table with the code ${code || "(empty)"}. Check the code and try again.`);
          return;
        }
        cancelGrace(target);
        const error = target.join(memberId, msg.name);
        if (error) {
          fail(error);
          return;
        }
        room = target;
        break;
      }
      case "settings": {
        const error = room?.changeSettings(memberId, msg.seats, Array.isArray(msg.sets) ? msg.sets : []);
        if (error) send(memberId, { t: "error", message: error });
        break;
      }
      case "start": {
        const error = room?.start(memberId);
        if (error) send(memberId, { t: "error", message: error });
        break;
      }
      case "action":
        if (msg.action && typeof msg.action === "object") room?.act(memberId, msg.action);
        break;
      case "leave":
        room?.leave(memberId);
        room = null;
        break;
    }
  });

  ws.on("close", () => {
    clearInterval(ping);
    sockets.delete(memberId);
    if (!room) return;
    const r = room;
    room = null;
    // A running game keeps its table for a while, so dropped players can come back.
    if (r.inGame && r.members.length === 1 && r.members[0].id === memberId) {
      r.members = [];
      const seat = r.seatOwners.indexOf(memberId);
      if (seat !== -1) {
        r.seatOwners[seat] = "";
        r.leftSeats.set(r.state!.players[seat].name.toLowerCase(), seat);
        r.state!.addLog(`${r.state!.players[seat].name} left; a bot plays their seat until they rejoin.`);
        r.publish();
      }
      startGrace(r);
      return;
    }
    r.disconnect(memberId);
  });
});

const graceTimers = new Map<string, ReturnType<typeof setTimeout>>();

function startGrace(room: Room): void {
  cancelGrace(room);
  graceTimers.set(room.code, setTimeout(() => {
    graceTimers.delete(room.code);
    if (room.members.length === 0) room.close("Everyone left.");
  }, EMPTY_GRACE_MS));
}

function cancelGrace(room: Room): void {
  const t = graceTimers.get(room.code);
  if (t) clearTimeout(t);
  graceTimers.delete(room.code);
}

server.listen(PORT, HOST, () => {
  console.log(`DELTA BANG is up on http://localhost:${PORT} (tables over ws://.../ws)`);
});
