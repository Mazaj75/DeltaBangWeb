// One online table and the connections to it: what arrives on a socket goes to the room, what the
// room says goes back out. The same for the Node server (src/server) and Cloudflare (src/worker).

import { Room, type ClientMessage, type ServerMessage } from "./room";

export interface Socket {
  send(text: string): void;
  close(): void;
}

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const MAX_MESSAGE = 16 * 1024;

/** Four letters, without I and O, which look like digits. */
export function newCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => LETTERS[b % LETTERS.length]).join("");
}

export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** What a page asks at /table: is the table I was at still there for me? */
export interface TableQuestion {
  code: string;
  name: string;
  key: string;
}

export function readQuestion(text: string): TableQuestion {
  let q: Partial<Record<keyof TableQuestion, unknown>> | null = null;
  try {
    q = JSON.parse(text.slice(0, 1024));
  } catch {
    /* an empty question */
  }
  return { code: String(q?.code ?? "").toUpperCase(), name: String(q?.name ?? ""), key: String(q?.key ?? "").slice(0, 64) };
}

export function noTable(code: string): ServerMessage {
  return { t: "closed", reason: `There is no table with the code ${code || "(empty)"}. Check the code and try again.` };
}

export class TableHost {
  readonly room: Room;
  readonly sockets = new Map<string, Socket>();

  constructor(code: string, options: { botDelay?: number; onEmpty?: () => void; onChange?: () => void } = {}) {
    this.room = new Room(code, (id, msg) => this.send(id, msg), undefined, options.botDelay, options.onEmpty, options.onChange);
  }

  send(id: string, msg: ServerMessage): void {
    try {
      this.sockets.get(id)?.send(JSON.stringify(msg));
    } catch {
      /* It is closing; the page asks again when it is back. */
    }
  }

  /** Something arrived from a socket. */
  receive(id: string, text: string): void {
    if (text.length > MAX_MESSAGE) return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    const room = this.room;
    let error = "";
    switch (msg.t) {
      case "create":
      case "join": {
        if (room.members.some((m) => m.id === id)) return;
        const key = String(msg.key ?? "").slice(0, 64);
        // The same page on a new connection: the old one may not know yet that it is dead.
        const old = key ? room.members.find((m) => m.key === key)?.id : undefined;
        const refused = room.join(id, msg.name, key);
        if (refused) {
          this.send(id, { t: "closed", reason: refused });
          this.hangUp(id);
        } else if (old) this.hangUp(old);
        return;
      }
      case "settings":
        error = room.changeSettings(id, msg.seats, Array.isArray(msg.sets) ? msg.sets : []);
        break;
      case "rename":
        error = room.rename(id, String(msg.name ?? ""));
        break;
      case "start":
        error = room.start(id);
        break;
      case "again":
        error = room.again(id);
        break;
      case "chat":
        room.say(id, msg.text);
        break;
      case "action":
        if (msg.action && typeof msg.action === "object") room.act(id, msg.action);
        break;
      case "leave":
        room.leave(id);
        this.hangUp(id);
        break;
    }
    if (error) this.send(id, { t: "error", message: error });
  }

  /** A socket closed. */
  lost(id: string): void {
    this.sockets.delete(id);
    this.room.drop(id);
  }

  private hangUp(id: string): void {
    const socket = this.sockets.get(id);
    this.sockets.delete(id);
    try {
      socket?.close();
    } catch {
      /* already closed */
    }
  }
}
