// The online server, end to end: two players over real WebSockets create a table,
// join it, start, play moves, drop out and rejoin with the same name.

import { afterAll, beforeAll, expect, test } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import WebSocket from "ws";
import type { ServerMessage } from "../src/shared/room";
import type { View } from "../src/shared/game";

// A port of its own, so a server left running elsewhere does not get in the way.
const PORT = 20000 + Math.floor(Math.random() * 20000);
let server: ChildProcess;

beforeAll(async () => {
  server = spawn("npx", ["tsx", "src/server/main.ts"], { env: { ...process.env, PORT: String(PORT), BOT_DELAY_MS: "5", DROP_GRACE_MS: "300" }, stdio: "pipe" });
  await new Promise<void>((resolve, reject) => {
    server.stdout!.on("data", (d) => String(d).includes("is up") && resolve());
    setTimeout(() => reject(new Error("server did not start")), 15000);
  });
}, 20000);

afterAll(() => {
  server.kill();
});

class Client {
  ws: WebSocket;
  messages: ServerMessage[] = [];
  view: View | null = null;
  constructor() {
    this.ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    this.ws.on("message", (d) => {
      const msg = JSON.parse(String(d)) as ServerMessage;
      this.messages.push(msg);
      if (msg.t === "view") this.view = msg.view;
    });
  }
  async open() {
    if (this.ws.readyState !== WebSocket.OPEN) await new Promise((r) => this.ws.once("open", r));
  }
  send(msg: object) {
    this.ws.send(JSON.stringify(msg));
  }
  async waitFor<T extends ServerMessage["t"]>(t: T, pred: (m: Extract<ServerMessage, { t: T }>) => boolean = () => true, ms = 8000) {
    const start = Date.now();
    for (;;) {
      const found = this.messages.find((m) => m.t === t && pred(m as Extract<ServerMessage, { t: T }>));
      if (found) return found as Extract<ServerMessage, { t: T }>;
      if (Date.now() - start > ms) throw new Error(`no ${t} message`);
      await new Promise((r) => setTimeout(r, 20));
    }
  }
}

test("two players: create, join, start, play, drop out and rejoin", async () => {
  const host = new Client();
  await host.open();
  host.send({ t: "create", name: "Jakub" });
  const lobby = await host.waitFor("lobby");
  const code = lobby.lobby.code;
  expect(code).toMatch(/^[A-Z]{4}$/);

  const guest = new Client();
  await guest.open();
  guest.send({ t: "join", code: code.toLowerCase(), name: "Mathew" });
  await guest.waitFor("lobby", (m) => m.lobby.members.length === 2);
  await host.waitFor("lobby", (m) => m.lobby.members.length === 2);

  const stranger = new Client();
  await stranger.open();
  stranger.send({ t: "join", code: "ZZZZ", name: "Nobody" });
  const refused = await stranger.waitFor("closed");
  expect(refused.reason).toContain("no table");

  guest.send({ t: "start" });
  expect((await guest.waitFor("error")).message).toContain("Only the host");

  host.send({ t: "settings", seats: 5, sets: ["base", "dodge_city"] });
  await guest.waitFor("lobby", (m) => m.lobby.settings.sets.includes("dodge_city"));
  host.send({ t: "start" });
  await host.waitFor("started");
  await guest.waitFor("started");

  // Both pick at the same time.
  const hv = await host.waitFor("view", (m) => m.view.offers.length === 2);
  const gv = await guest.waitFor("view", (m) => m.view.offers.length === 2);
  expect(hv.view.players.length).toBe(5);
  expect(hv.view.hand.length).toBe(0);
  host.send({ t: "action", action: { type: "pick_character", character: hv.view.offers[0] } });
  guest.send({ t: "action", action: { type: "pick_character", character: gv.view.offers[1] } });
  await host.waitFor("view", (m) => m.view.phase !== "choose_character");

  // Nobody sees anyone else's hand.
  const v = host.view!;
  expect(v.players.every((p) => !("hand" in p))).toBe(true);
  expect(v.hand.length).toBeGreaterThan(0);

  // Play on: each human answers simply whenever it is their move, until a few turns have passed.
  const autoplay = async (c: Client, seatOf: () => number) => {
    const view = c.view;
    if (!view || view.actor_seat !== seatOf() || view.phase === "game_over") return;
    const before = c.messages.length;
    if (view.phase === "play") c.send({ t: "action", action: { type: "end_turn" } });
    else if (view.phase === "discard") c.send({ t: "action", action: { type: "discard", card_id: view.hand[0].id } });
    else if (view.phase === "draw") c.send({ t: "action", action: view.draw_choices[0] });
    else if (view.pending.reason === "emporio") c.send({ t: "action", action: { type: "take_revealed", card_id: view.pending.cards[0].id } });
    else if (view.pending.reason === "brawl") c.send({ t: "action", action: { type: "brawl_take", card_id: -1 } });
    else c.send({ t: "action", action: { type: "respond", card_id: -1 } });
    const start = Date.now();
    while (c.messages.length === before && Date.now() - start < 2000) await new Promise((r) => setTimeout(r, 10));
  };
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && (host.view?.turn ?? 0) < 8 && host.view?.phase !== "game_over") {
    await autoplay(host, () => host.view!.my_seat);
    await autoplay(guest, () => guest.view!.my_seat);
    await new Promise((r) => setTimeout(r, 15));
  }
  expect((host.view?.turn ?? 0) >= 8 || host.view?.phase === "game_over").toBe(true);

  if (host.view?.phase !== "game_over") {
    // The guest drops out: a bot takes the seat. They come back under the same name.
    const seat = guest.view!.my_seat;
    guest.ws.terminate();
    await host.waitFor("view", (m) => m.view.log.some((l) => l.includes("Mathew left; a bot plays their seat")));
    const back = new Client();
    await back.open();
    back.send({ t: "join", code, name: "mathew" });
    await back.waitFor("started");
    const rejoined = await back.waitFor("view");
    expect(rejoined.view.my_seat).toBe(seat);
    await host.waitFor("view", (m) => m.view.log.some((l) => l.includes("Mathew is back at the table.")));

    // Someone else can't take a seat in a running game.
    const late = new Client();
    await late.open();
    late.send({ t: "join", code, name: "Latecomer" });
    expect((await late.waitFor("closed")).reason).toContain("already started");
    back.ws.close();
    late.ws.close();
  }
  host.ws.close();
  stranger.ws.close();
}, 40000);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("a lost connection comes back to the same seat with its key, and the old one is closed", async () => {
  const host = new Client();
  await host.open();
  host.send({ t: "create", name: "Jakub", key: "host-key" });
  const code = (await host.waitFor("lobby")).lobby.code;
  const guest = new Client();
  await guest.open();
  guest.send({ t: "join", code, name: "Mathew", key: "guest-key" });
  await host.waitFor("lobby", (m) => m.lobby.members.length === 2);

  // The host switches to another app to send the link: still the host afterwards.
  host.ws.terminate();
  await guest.waitFor("lobby", (m) => m.lobby.members.some((x) => x.name === "Jakub" && x.away));
  const again = new Client();
  await again.open();
  again.send({ t: "join", code, name: "Jakub", key: "host-key" });
  const lobby = (await again.waitFor("lobby")).lobby;
  expect(lobby.members.map((m) => m.name)).toEqual(["Jakub", "Mathew"]);
  expect(lobby.host).toBe(lobby.you);
  expect(JSON.stringify(again.messages)).not.toContain("guest-key");

  again.send({ t: "start" });
  const seat = (await guest.waitFor("view")).view.my_seat;
  // A second connection of the same page takes over; the first is closed, and no bot steps in.
  const second = new Client();
  await second.open();
  const closed = new Promise((r) => guest.ws.once("close", r));
  second.send({ t: "join", code, name: "Mathew", key: "guest-key" });
  expect((await second.waitFor("view")).view.my_seat).toBe(seat);
  await closed;
  await wait(500);
  expect(second.view!.log.some((l) => l.includes("left; a bot"))).toBe(false);

  // Everyone gone: the table waits for them.
  again.ws.terminate();
  second.ws.terminate();
  await wait(600);
  const back = new Client();
  await back.open();
  back.send({ t: "join", code, name: "Mathew", key: "guest-key" });
  expect((await back.waitFor("view")).view.my_seat).toBe(seat);
  back.send({ t: "leave" });
}, 20000);

test("chat reaches everyone at the table, as written, and is there for whoever comes later", async () => {
  const host = new Client();
  await host.open();
  host.send({ t: "create", name: "Jakub", key: "chat-host" });
  const code = (await host.waitFor("lobby")).lobby.code;
  const guest = new Client();
  await guest.open();
  guest.send({ t: "join", code, name: "Mathew", key: "chat-guest" });
  await guest.waitFor("lobby");
  host.send({ t: "chat", text: "  ty vole, <b>shit</b> 🤠  " });
  const heard = await guest.waitFor("chat", (m) => !m.all);
  expect(heard.lines).toEqual([{ n: 1, name: "Jakub", text: "ty vole, <b>shit</b> 🤠" }]);
  await host.waitFor("chat", (m) => !m.all);
  host.send({ t: "chat", text: "   " });
  host.send({ t: "chat" });
  host.send({ t: "chat", text: "x".repeat(900) });
  expect((await guest.waitFor("chat", (m) => m.lines[0]?.n === 2)).lines[0].text).toHaveLength(500);

  host.send({ t: "start" });
  await guest.waitFor("view");
  guest.send({ t: "chat", text: "in the game" });
  await host.waitFor("chat", (m) => m.lines[0]?.text === "in the game");
  // Coming back brings the whole conversation.
  guest.ws.terminate();
  const back = new Client();
  await back.open();
  back.send({ t: "join", code, name: "Mathew", key: "chat-guest" });
  expect((await back.waitFor("chat", (m) => !!m.all)).lines.map((l) => l.n)).toEqual([1, 2, 3]);

  // At another table nobody hears it.
  const other = new Client();
  await other.open();
  other.send({ t: "create", name: "Else" });
  expect((await other.waitFor("chat")).lines).toEqual([]);
  host.send({ t: "leave" });
  back.send({ t: "leave" });
  other.send({ t: "leave" });
}, 20000);

test("a page can ask whether the table it left is still there for it", async () => {
  const ask = async (code: string, name = "Jakub", key = "") =>
    ((await (await fetch(`http://localhost:${PORT}/table`, { method: "POST", body: JSON.stringify({ code, name, key }) })).json()) as { open: boolean }).open;
  expect(await ask("ZZZZ")).toBe(false);
  expect(((await (await fetch(`http://localhost:${PORT}/table`, { method: "POST", body: "nonsense" })).json()) as { open: boolean }).open).toBe(false);
  const host = new Client();
  await host.open();
  host.send({ t: "create", name: "Jakub", key: "ask-host" });
  const code = (await host.waitFor("lobby")).lobby.code;
  const guest = new Client();
  await guest.open();
  guest.send({ t: "join", code, name: "Mathew", key: "ask-guest" });
  await guest.waitFor("lobby");
  guest.send({ t: "leave" });
  await host.waitFor("lobby", (m) => m.lobby.members.length === 1);
  expect(await ask(code, "Mathew")).toBe(true); // back to the lobby
  host.send({ t: "start" });
  await host.waitFor("view");
  expect(await ask(code, "Mathew")).toBe(false); // started without them
  expect(await ask(code, "Jakub", "ask-host")).toBe(true);
  host.send({ t: "leave" });
  await wait(200);
  expect(await ask(code, "jakub")).toBe(true); // the seat they left
}, 20000);

test("a new name in the lobby: everyone sees it, the chat follows, and no name is used twice", async () => {
  const host = new Client();
  await host.open();
  host.send({ t: "create", name: "Jakub", key: "name-host" });
  const code = (await host.waitFor("lobby")).lobby.code;
  const guest = new Client();
  await guest.open();
  guest.send({ t: "join", code, name: "Mathew", key: "name-guest" });
  await guest.waitFor("lobby");
  host.send({ t: "chat", text: "hi" });
  await guest.waitFor("chat", (m) => m.lines.length === 1);
  host.send({ t: "rename", name: "mathew" });
  expect((await host.waitFor("error")).message).toMatch(/already/);
  host.send({ t: "rename", name: "   " });
  expect((await host.waitFor("error", (m) => /Type/.test(m.message))).message).toBeTruthy();
  host.send({ t: "rename", name: " Big <b> Jakub with a long name " });
  const lobby = (await guest.waitFor("lobby", (m) => m.lobby.members[0].name.startsWith("Big"))).lobby;
  expect(lobby.members.map((m) => m.name)).toEqual(["Big b Jakub with", "Mathew"]);
  expect(lobby.host).toBe(lobby.members[0].id);
  expect((await guest.waitFor("chat", (m) => !!m.all && m.lines[0]?.name.startsWith("Big"))).lines[0].text).toBe("hi");
  host.send({ t: "start" });
  const view = (await guest.waitFor("view")).view;
  expect(view.players.some((p) => p.name === "Big b Jakub with")).toBe(true);
  guest.send({ t: "rename", name: "Late" });
  expect((await guest.waitFor("error")).message).toMatch(/lobby/);
  host.send({ t: "leave" });
  guest.send({ t: "leave" });
}, 20000);
