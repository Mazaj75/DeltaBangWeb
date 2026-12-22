// The online tables on Cloudflare: free, always on, nothing to look after.
//
//   npx wrangler deploy        (settings in wrangler.jsonc)
//
// Every table is a Durable Object named after its code: one small program that holds the game and
// the players' connections. It sleeps while nothing happens and is saved as it goes, so a table
// survives a restart or an update. The site itself stays where it is (GitHub Pages).

import { DurableObject } from "cloudflare:workers";
import { newCode, newId, noTable, readQuestion, TableHost } from "../shared/host";
import { EMPTY_GRACE } from "../shared/room";

interface Env {
  TABLES: DurableObjectNamespace<Table>;
  /** Sites whose pages may use this server, separated by commas. */
  SITES: string;
}

/** Saves go out at once, but no closer together than this (the free plan counts them). */
const SAVE_EVERY = 1_000;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const sites = env.SITES.split(",").map((s) => s.trim()).filter(Boolean);
    if (url.pathname === "/health") return Response.json({ ok: true });
    if (url.pathname === "/table" && request.method === "POST") {
      const { code, name, key } = readQuestion(await request.text());
      const open = /^[A-Z]{4}$/.test(code) && (await env.TABLES.getByName(code).canReturn(name, key));
      return Response.json({ open }, { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });
    }
    if (url.pathname !== "/ws") return Response.redirect(sites[0], 302);
    if (request.headers.get("Upgrade") !== "websocket") return new Response("This address is for the game.", { status: 426 });
    const origin = request.headers.get("Origin") ?? "";
    const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    if (!local && !sites.some((s) => new URL(s).origin === origin)) return new Response("Not from here.", { status: 403 });

    const wanted = (url.searchParams.get("table") ?? "").toUpperCase();
    if (/^[A-Z]{4}$/.test(wanted)) return env.TABLES.getByName(wanted).fetch(request);
    // A new table: a code nobody is using.
    for (let i = 0; i < 10; i++) {
      const code = newCode();
      const headers = new Headers(request.headers);
      headers.set("X-New-Table", "1");
      const answer = await env.TABLES.getByName(code).fetch(new Request(request, { headers }));
      if (answer.status !== 409) return answer;
    }
    return new Response("No free code.", { status: 503 });
  },
} satisfies ExportedHandler<Env>;

export class Table extends DurableObject<Env> {
  private host: TableHost | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private savedAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered without waking the table up.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    void ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<{ code: string; room: string }>("table");
      if (!saved) return;
      const host = this.open(saved.code);
      for (const ws of ctx.getWebSockets()) {
        const id = idOf(ws);
        if (id) host.sockets.set(id, ws);
      }
      try {
        host.room.restore(saved.room, (id) => host.sockets.has(id));
      } catch (e) {
        // Saved by a version too different from this one.
        console.error("restore failed", e);
        for (const ws of ctx.getWebSockets()) {
          ws.send(JSON.stringify({ t: "closed", reason: "The game was updated and this table could not be continued. Open a new one." }));
          ws.close();
        }
        this.host = null;
        await ctx.storage.deleteAll();
      }
    });
  }

  private open(code: string): TableHost {
    const host = new TableHost(code, {
      onChange: () => this.saveSoon(),
      onEmpty: () => {
        this.host = null;
        void this.ctx.storage.deleteAlarm();
        void this.ctx.storage.deleteAll();
      },
    });
    host.room.emptyGrace = 0; // see alarm()
    this.host = host;
    return host;
  }

  canReturn(name: string, key: string): boolean {
    return this.host?.room.canReturn(name, key) ?? false;
  }

  async fetch(request: Request): Promise<Response> {
    const isNew = request.headers.get("X-New-Table") === "1";
    if (isNew && this.host) return new Response("taken", { status: 409 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: newId(), isNew });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    if (typeof data !== "string") return;
    const { id, isNew } = ws.deserializeAttachment() as { id: string; isNew: boolean };
    if (!this.host) {
      const first = parse(data);
      if (!isNew || first.t !== "create") {
        ws.send(JSON.stringify(noTable(String(first.code ?? "").toUpperCase())));
        ws.close(1000);
        return;
      }
      this.open(this.ctx.id.name!);
    }
    const first = this.host!.sockets.size === 0;
    this.host!.sockets.set(id, ws);
    this.host!.receive(id, data);
    // The last one left, or someone was turned away from a table that is waiting.
    if (this.host?.sockets.size === 0) await this.empty();
    else if (this.host && first) await this.ctx.storage.deleteAlarm();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.gone(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.gone(ws);
  }

  private async gone(ws: WebSocket): Promise<void> {
    const id = idOf(ws);
    if (!this.host || !id || !this.host.sockets.has(id)) return;
    this.host.lost(id);
    if (this.host?.sockets.size === 0) await this.empty();
  }

  /** Nobody is here: the table is paused, and deleted by alarm() unless someone comes back. */
  private async empty(): Promise<void> {
    await this.save();
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + EMPTY_GRACE);
  }

  /** Nobody has come back. */
  async alarm(): Promise<void> {
    if (this.host && this.host.sockets.size > 0) return;
    if (this.host) this.host.room.close("Everyone left.");
    else await this.ctx.storage.deleteAll();
  }

  private saveSoon(): void {
    // After the current step, so that one move with several changes is one save.
    this.saveTimer ??= setTimeout(() => void this.save(), Math.max(0, this.savedAt + SAVE_EVERY - Date.now()));
  }

  private async save(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.savedAt = Date.now();
    if (this.host) await this.ctx.storage.put("table", { code: this.host.room.code, room: this.host.room.save() });
  }
}

function idOf(ws: WebSocket): string {
  return (ws.deserializeAttachment() as { id?: string } | null)?.id ?? "";
}

function parse(text: string): { t?: unknown; code?: unknown } {
  try {
    return JSON.parse(text) ?? {};
  } catch {
    return {};
  }
}
