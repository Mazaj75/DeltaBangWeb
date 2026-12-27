// How the page talks to a table: a WebSocket to the server for online games, or a
// Room running right here in the browser for games against bots.

import { Phase, type View } from "../shared/game";
import { Room, type ClientMessage, type ServerMessage } from "../shared/room";

export interface Conn {
  readonly online: boolean;
  send(msg: ClientMessage): void;
  close(): void;
}

/** A table that runs in this browser tab. Nothing goes over the network. */
export class OfflineConn implements Conn {
  readonly online = false;
  private room: Room;
  private readonly me = "me";
  /** They went back to the menu: nothing more to say. */
  private left = false;

  constructor(private onMessage: (msg: ServerMessage) => void, testCharacter = "") {
    // ?botdelay=50 in the address speeds the bots up (for testing).
    const delay = Number(new URLSearchParams(location.search).get("botdelay"));
    this.room = new Room("LOCAL", (_id, msg) => queueMicrotask(() => !this.left && this.onMessage(msg)), undefined, delay > 0 ? delay : undefined);
    this.room.testCharacter = testCharacter;
    this.room.touchyBots = true;
  }

  send(msg: ClientMessage): void {
    switch (msg.t) {
      case "create":
      case "join":
        this.room.join(this.me, msg.name);
        break;
      case "settings": {
        const error = this.room.changeSettings(this.me, msg.seats, msg.sets);
        if (error) this.onMessage({ t: "error", message: error });
        break;
      }
      case "start": {
        const error = this.room.start(this.me);
        if (error) this.onMessage({ t: "error", message: error });
        break;
      }
      case "action":
        this.room.act(this.me, msg.action);
        break;
      case "chat":
        this.room.say(this.me, msg.text);
        break;
      case "leave":
        this.close();
        break;
    }
  }

  close(): void {
    this.left = true;
    this.room.close("You left the table.");
  }
}

/** Several people at one device. Whoever holds it sees their own view of the table and nothing else;
 *  when someone else has to do something, the table is put away until that person has taken over. */
export class HotSeatConn implements Conn {
  readonly online = false;
  private room: Room;
  private views = new Map<string, View>();
  private names = new Map<string, string>();
  private holder = "";
  private next = "";
  private left = false;
  private waiting = false;

  constructor(
    private onMessage: (msg: ServerMessage) => void,
    /** Someone else's turn with the device: their name, or null once they have it. `holder` changes with each of them. */
    private onPass: (to: string | null, holder: string) => void,
  ) {
    const delay = Number(new URLSearchParams(location.search).get("botdelay"));
    this.room = new Room("LOCAL", (id, msg) => this.deliver(id, msg), undefined, delay > 0 ? delay : undefined);
    this.room.noClock = true;
  }

  start(people: string[], seats: number, sets: string[]): void {
    people.forEach((name, i) => this.room.join(`p${i}`, name || `Player ${i + 1}`));
    for (const m of this.room.members) this.names.set(m.id, m.name);
    const error = this.room.changeSettings("p0", seats, sets) || this.room.start("p0");
    if (error) this.onMessage({ t: "closed", reason: error });
  }

  private deliver(id: string, msg: ServerMessage): void {
    if (msg.t === "view") {
      this.views.set(id, msg.view);
      // Everyone's view comes at once: look at them together.
      if (!this.waiting) queueMicrotask(() => this.show());
      this.waiting = true;
    } else if (msg.t === "error" && id === this.holder) queueMicrotask(() => !this.left && this.onMessage(msg));
  }

  /** Who has to do something now; whoever holds the device when that is a bot, or nobody. */
  private wanted(): string {
    const view = this.views.values().next().value!;
    const choosing = (id: string) => (this.views.get(id)?.offers.length ?? 0) > 0;
    if (view.phase === Phase.CHOOSE_CHARACTER) return choosing(this.holder) ? this.holder : [...this.views.keys()].find(choosing) ?? this.holder;
    return [...this.views].find(([, v]) => v.my_seat === view.actor_seat)?.[0] ?? this.holder;
  }

  private show(): void {
    this.waiting = false;
    if (this.left) return;
    const wanted = this.wanted();
    if (wanted !== this.holder) {
      this.next = wanted;
      this.onPass(this.names.get(wanted) ?? "", this.holder);
      return;
    }
    this.onMessage({ t: "lobby", lobby: this.room.lobbyFor(this.holder) });
    this.onMessage({ t: "view", view: this.views.get(this.holder)! });
  }

  /** The person the device was passed to says they have it. */
  take(): void {
    if (this.left || !this.next) return;
    this.holder = this.next;
    this.next = "";
    this.show();
    this.onPass(null, this.holder);
  }

  send(msg: ClientMessage): void {
    if (msg.t === "action" && !this.next) this.room.act(this.holder, msg.action);
  }

  close(): void {
    this.left = true;
    this.room.close("You left the table.");
  }
}

/** Where the online server is: VITE_SERVER_URL when the site was built with one
 *  (a static host such as GitHub Pages), otherwise the server that served this page. */
export function serverUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (configured) return configured;
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/ws`;
}

/** Whether the seat can still be gone back to; null when the server can't be asked right now. */
export async function seatWaits(seat: Seat): Promise<boolean | null> {
  try {
    const url = new URL(serverUrl().replace(/^ws/, "http"));
    url.pathname = "/table";
    const answer = await fetch(url, { method: "POST", body: JSON.stringify(seat), signal: AbortSignal.timeout(8000) });
    return answer.ok ? ((await answer.json()) as { open: boolean }).open : null;
  } catch {
    return null;
  }
}

/** Whether this copy of the site can play online: a static build needs VITE_SERVER_URL. */
export const ONLINE_AVAILABLE = !import.meta.env.VITE_STATIC_SITE || !!import.meta.env.VITE_SERVER_URL;

/** What this page needs to come back to its seat. */
export interface Seat {
  code: string;
  name: string;
  key: string;
}

const PING_EVERY = 20_000;
/** No answer for this long: the connection is dead, even if the browser has not noticed. */
const PONG_WITHIN = 6_000;
const RETRY = [300, 1000, 2000, 4000, 6000, 8000];
/** Tries to reach the server before giving up, when there is no seat to go back to yet. */
const FIRST_TRIES = 4;

/**
 * A table on the server, over a WebSocket. When the connection drops (a phone locks, or changes
 * from Wi-Fi to mobile data), it connects again by itself and goes back to the same seat.
 */
export class OnlineConn implements Conn {
  readonly online = true;
  private ws: WebSocket | null = null;
  private seat: Seat;
  private seated = false;
  private done = false;
  private tries = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private pingTimer: ReturnType<typeof setInterval>;
  private pong: ReturnType<typeof setTimeout> | undefined;

  /** An empty `code` opens a new table. */
  constructor(
    private onMessage: (msg: ServerMessage) => void,
    seat: { code: string; name: string; key?: string },
    /** Tells whether the connection is up, once there is a seat. */
    private onLink: (up: boolean) => void = () => {},
  ) {
    this.seat = { code: seat.code, name: seat.name, key: seat.key || newKey() };
    this.pingTimer = setInterval(() => this.check(), PING_EVERY);
    document.addEventListener("visibilitychange", this.wake);
    window.addEventListener("online", this.wake);
    window.addEventListener("pageshow", this.wake);
    this.connect();
  }

  get key(): string {
    return this.seat.key;
  }

  private connect(): void {
    clearTimeout(this.retry);
    clearTimeout(this.pong);
    const url = new URL(serverUrl());
    url.searchParams.set("table", this.seat.code || "new");
    const ws = new WebSocket(url);
    this.ws = ws;
    // A network that swallows everything would leave it "connecting" for minutes.
    const slow = setTimeout(() => ws.readyState === WebSocket.CONNECTING && this.lost(ws), 10_000);
    ws.onopen = () => {
      clearTimeout(slow);
      if (ws !== this.ws) return ws.close();
      const { code, name, key } = this.seat;
      ws.send(JSON.stringify(code ? { t: "join", code, name, key } : { t: "create", name, key }));
    };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      clearTimeout(this.pong);
      if (e.data === "pong") return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return; // not ours
      }
      if (msg.t === "lobby") {
        const you = msg.lobby.you;
        this.seat.code = msg.lobby.code;
        this.seat.name = msg.lobby.members.find((m) => m.id === you)?.name ?? this.seat.name;
        this.seated = true;
        this.tries = 0;
        this.onLink(true);
      } else if (msg.t === "closed") this.stop();
      this.onMessage(msg);
    };
    ws.onclose = () => {
      clearTimeout(slow);
      this.lost(ws);
    };
  }

  private lost(ws: WebSocket): void {
    if (ws !== this.ws || this.done) return;
    this.ws = null;
    ws.close();
    if (!this.seated && ++this.tries >= FIRST_TRIES) {
      this.stop();
      this.onMessage({ t: "closed", reason: "Can't reach the game server. Check your internet connection and try again." });
      return;
    }
    if (this.seated) {
      this.tries++;
      this.onLink(false);
    }
    this.retry = setTimeout(() => this.connect(), RETRY[Math.min(this.tries, RETRY.length - 1)]);
  }

  /** Asks the server for a sign of life. */
  private check(): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send("ping");
    clearTimeout(this.pong);
    this.pong = setTimeout(() => this.lost(ws), PONG_WITHIN);
  }

  /** The page is in front again, or the network is back: don't wait for the next try. */
  private wake = (): void => {
    if (this.done || document.visibilityState === "hidden") return;
    if (!this.ws) this.connect();
    else this.check();
  };

  send(msg: ClientMessage): void {
    // While the connection is down there is nothing to answer: the table is sent again afterwards.
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private stop(): void {
    this.done = true;
    clearTimeout(this.retry);
    clearTimeout(this.pong);
    clearInterval(this.pingTimer);
    document.removeEventListener("visibilitychange", this.wake);
    window.removeEventListener("online", this.wake);
    window.removeEventListener("pageshow", this.wake);
  }

  close(): void {
    this.stop();
    this.send({ t: "leave" });
    this.ws?.close();
  }
}

function newKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
}
