// How the page talks to a table: a WebSocket to the server for online games, or a
// Room running right here in the browser for games against bots.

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

  constructor(private onMessage: (msg: ServerMessage) => void, testCharacter = "") {
    // ?botdelay=50 in the address speeds the bots up (for testing).
    const delay = Number(new URLSearchParams(location.search).get("botdelay"));
    this.room = new Room("LOCAL", (_id, msg) => queueMicrotask(() => this.onMessage(msg)), undefined, delay > 0 ? delay : undefined);
    this.room.testCharacter = testCharacter;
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
      case "leave":
        this.close();
        break;
    }
  }

  close(): void {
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

/** Whether this copy of the site can play online: a static build needs VITE_SERVER_URL. */
export const ONLINE_AVAILABLE = !import.meta.env.VITE_STATIC_SITE || !!import.meta.env.VITE_SERVER_URL;

/** A table on the server, over a WebSocket. */
export class OnlineConn implements Conn {
  readonly online = true;
  private ws: WebSocket;
  private queue: string[] = [];
  private leaving = false;

  constructor(private onMessage: (msg: ServerMessage) => void) {
    this.ws = new WebSocket(serverUrl());
    this.ws.onopen = () => {
      for (const m of this.queue) this.ws.send(m);
      this.queue = [];
    };
    this.ws.onmessage = (e) => {
      try {
        this.onMessage(JSON.parse(String(e.data)));
      } catch {
        /* ignore anything that is not ours */
      }
    };
    this.ws.onclose = () => {
      if (!this.leaving) {
        this.onMessage({ t: "closed", reason: "Lost the connection to the server. If the game is still running, join again with the same name to get your seat back." });
      }
    };
  }

  send(msg: ClientMessage): void {
    const text = JSON.stringify(msg);
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(text);
    else this.queue.push(text);
  }

  close(): void {
    this.leaving = true;
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: "leave" }));
    this.ws.close();
  }
}
