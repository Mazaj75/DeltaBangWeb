// Games against bots: the bots answer in the chat, and from the fifth message on they walk out.

import { expect, test } from "vitest";
import { chooseAction } from "../src/shared/bot";
import * as C from "../src/shared/cards";
import { GameState, Phase } from "../src/shared/game";
import * as R from "../src/shared/roles";
import { BOT_GOODBYE, BOT_REPLY, Room, type ChatLine, type ServerMessage } from "../src/shared/room";

/** Timers run by hand, in order. */
function clock() {
  let now = 0, id = 0;
  const jobs = new Map<number, { at: number; fn: () => void }>();
  return {
    timers: { set: (fn: () => void, ms: number) => (jobs.set(++id, { at: now + ms, fn }), id), clear: (h: unknown) => void jobs.delete(h as number) },
    run(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...jobs].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        jobs.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
  };
}
function botGame(touchy = true) {
  const c = clock();
  const chat: ChatLine[] = [];
  const room = new Room("LOCAL", (_id, m: ServerMessage) => void (m.t === "chat" && !m.all && chat.push(...m.lines)), c.timers, 1e9);
  room.touchyBots = touchy;
  room.join("me", "Jakub");
  room.start("me");
  const s = room.state!;
  for (const p of s.players) if (!p.character) s.pickCharacter(p.seat, p.offers[0]);
  return { c, chat, room, s, me: room.seatOwners.indexOf("me") };
}

test("every bot answers each message; after the fifth, one leaves per message", () => {
  const { c, chat, room, s } = botGame();
  for (let i = 1; i <= 4; i++) {
    room.say("me", "hi");
    c.run(5000);
    expect(chat.filter((l) => l.text === BOT_REPLY)).toHaveLength(4 * i);
  }
  expect(s.players.every((p) => p.alive)).toBe(true);
  for (let left = 1; !s.isOver(); left++) {
    s.phase = Phase.PLAY;
    room.say("me", "hello?");
    c.run(5000);
    expect(chat.filter((l) => l.text === BOT_GOODBYE)).toHaveLength(left);
    const gone = s.players.filter((p) => p.gone);
    expect(gone).toHaveLength(left);
    expect(gone.every((p) => !p.alive && p.hand.length === 0)).toBe(true);
    expect(room.lobbyFor("me").in_game && s.getView(0).players.filter((p) => p.gone).length).toBe(left);
  }
  const before = chat.length;
  room.say("me", "gg");
  c.run(5000);
  expect(chat).toHaveLength(before + 1); // the game is over: nobody answers
});

test("at online tables the bots stay quiet and stay", () => {
  const { c, chat, room, s } = botGame(false);
  for (let i = 0; i < 9; i++) room.say("me", "hi");
  c.run(20000);
  expect(chat).toHaveLength(9);
  expect(s.players.some((p) => p.gone)).toBe(false);
});

test("who wins when the Sheriff walks out, and no person can be made to", () => {
  const deal = (roles: string[]) => {
    const s = new GameState();
    expect(s.setup(roles.map((_, i) => `P${i}`), 5, false)).toBe("");
    roles.forEach((role, i) => (s.players[i].role = role));
    s.phase = Phase.PLAY; // some characters start by choosing how to draw
    return s;
  };
  const four = [R.WARDEN, R.BANDIT, R.BANDIT, R.DRIFTER];
  let s = deal(four);
  expect(s.applyAction(0, { type: "quit" })).toBe("");
  expect(s.winners).toBe(R.TEAM_BANDITS);
  s = deal([R.WARDEN, R.DEPUTY, R.BANDIT, R.DRIFTER]);
  expect(s.applyAction(2, { type: "quit" })).toBe("");
  expect(s.isOver()).toBe(false);
  expect(s.applyAction(0, { type: "quit" })).toBe("");
  expect(s.winners).toBe(R.TEAM_DRIFTER);
  s = deal(four);
  s.humanSeats = [1];
  expect(s.applyAction(1, { type: "quit" })).not.toBe("");
  expect(s.players[1].alive).toBe(true);
});

test("bots walking out at any moment never break a game, whatever is in it", () => {
  let quits = 0;
  for (let g = 0; g < 400; g++) {
    const sets = [C.SET_BASE, ...C.ALL_SETS.filter((x, i) => x !== C.SET_BASE && ((g >> i) & 1 || g % 7 === 0))];
    const [lo, hi] = GameState.playerLimits(sets);
    const s = new GameState();
    expect(s.setup(Array.from({ length: lo + (g % (hi - lo + 1)) }, (_, i) => `B${i}`), 900 + g, false, sets)).toBe("");
    const gone = new Set<number>();
    for (let k = 0; !s.isOver(); k++) {
      if (k > 8000) throw new Error("no end");
      if (k % 60 === 30 && s.canQuit()) {
        const here = s.players.filter((p) => !p.gone);
        const p = here[(g + k) % here.length];
        expect(s.applyAction(p.seat, { type: "quit" })).toBe("");
        gone.add(p.seat);
        quits++;
        if (s.isOver()) break;
      }
      const a = s.getActorSeat();
      expect(gone.has(a)).toBe(false);
      expect(s.applyAction(a, chooseAction(s, a))).toBe("");
      for (const seat of gone) if (s.players[seat].alive) throw new Error("came back");
    }
    expect(s.winners).not.toBe("");
  }
  expect(quits).toBeGreaterThan(300);
}, 60000);

test("a bot that is out already can walk out too: only its place goes", () => {
  const { c, chat, room, s, me } = botGame();
  const dead = s.players.find((p) => p.seat !== me && p.role !== R.WARDEN)!;
  // Everyone else has gone already, so it can only be this one.
  for (const p of s.players) if (p.seat !== me && p !== dead) p.gone = true;
  dead.alive = false;
  dead.hp = 0;
  s.phase = Phase.PLAY;
  const alive = s.aliveCount();
  for (let i = 0; i < 5; i++) {
    room.say("me", "hi");
    c.run(5000);
  }
  expect(chat.filter((l) => l.text === BOT_GOODBYE)).toHaveLength(1);
  expect(dead.gone).toBe(true);
  expect(s.aliveCount()).toBe(alive);
  expect(s.isOver()).toBe(false);
  expect(s.logLines.some((l) => l.includes("is out!"))).toBe(false);
});

test("the bot that is picked to leave only says goodbye, also when messages come in quickly", () => {
  for (const pause of [5000, 0, 900]) {
    const { c, chat, room, s } = botGame();
    for (let i = 1; i <= 4; i++) room.say("me", "hi");
    c.run(9000);
    s.phase = Phase.PLAY;
    const from = chat.length;
    for (let i = 0; i < 3; i++) {
      room.say("me", "hello?");
      c.run(pause);
    }
    c.run(9000);
    const after = chat.slice(from);
    const quitters = after.filter((l) => l.text === BOT_GOODBYE).map((l) => l.name);
    expect(new Set(quitters).size).toBe(quitters.length);
    expect(quitters.length).toBeGreaterThan(0);
    // The first one was picked with the first of these messages: not one more answer from it.
    expect(after.filter((l) => l.name === quitters[0] && l.text === BOT_REPLY)).toHaveLength(0);
    for (const name of quitters) {
      const lines = after.filter((l) => l.name === name);
      expect(lines.at(-1)!.text).toBe(BOT_GOODBYE);
    }
  }
});
