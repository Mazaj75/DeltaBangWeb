// A saved table goes on exactly as it would have without the break.

import { expect, test } from "vitest";
import { chooseAction, botPick } from "../src/shared/bot";
import { GameState, Phase } from "../src/shared/game";
import { ALL_SETS } from "../src/shared/cards";
import { Room, type ServerMessage } from "../src/shared/room";

function step(g: GameState): void {
  if (g.phase === Phase.CHOOSE_CHARACTER) {
    const p = g.players.find((x) => x.character === "")!;
    g.pickCharacter(p.seat, botPick(p));
    return;
  }
  const seat = g.getActorSeat();
  expect(g.applyAction(seat, chooseAction(g, seat))).toBe("");
}

test("games saved and loaded at every step end up the same", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const sets = seed % 2 ? ALL_SETS : ALL_SETS.slice(0, 1 + (seed % ALL_SETS.length));
    const make = () => {
      const g = new GameState();
      expect(g.setup(["A", "B", "C", "D", "E"], seed, true, sets)).toBe("");
      g.humanSeats = [0, 2]; // so that questions in the middle of an action come up as well
      return g;
    };
    const straight = make();
    let saved = make();
    for (let i = 0; i < 250 && !straight.isOver(); i++) {
      step(straight);
      saved = GameState.load(saved.save());
      step(saved);
      expect(saved.save()).toBe(straight.save());
    }
  }
});

test("a restored room gives everyone their seat and continues", () => {
  const timers = { set: () => 0, clear: () => {} };
  const got: [string, ServerMessage][] = [];
  const room = new Room("ABCD", (id, m) => got.push([id, m]), timers);
  room.join("a", "Jakub", "ka");
  room.join("b", "Mathew", "kb");
  room.changeSettings("a", 5, ALL_SETS);
  expect(room.start("a")).toBe("");
  const later = new Room("ABCD", (id, m) => got.push([id, m]), timers);
  later.restore(room.save(), (id) => id === "a");
  got.length = 0;
  expect(later.join("b2", "whoever", "kb")).toBe("");
  const view = got.find(([id, m]) => id === "b2" && m.t === "view")![1] as Extract<ServerMessage, { t: "view" }>;
  expect(view.view.players[view.view.my_seat].name).toBe("Mathew");
  expect(later.again("a")).toContain("still running");
});

test("after a game the host takes everyone back to the lobby, and new people can join", () => {
  let waiting: (() => void)[] = [];
  const timers = { set: (fn: () => void) => (waiting.push(fn), fn), clear: (h: unknown) => void (waiting = waiting.filter((f) => f !== h)) };
  const room = new Room("ABCD", () => {}, timers);
  room.join("a", "Jakub", "ka");
  room.join("b", "Mathew", "kb");
  expect(room.start("a")).toBe("");
  for (let i = 0; i < 20000 && !room.state!.isOver(); i++) waiting.shift()!();
  expect(room.state!.isOver()).toBe(true);
  expect(room.again("b")).toContain("Only the host");
  expect(room.again("a")).toBe("");
  expect(room.inGame).toBe(false);
  expect(room.join("c", "Petr", "kc")).toBe("");
  expect(room.start("a")).toBe("");
  expect(room.state!.players.filter((p) => ["Jakub", "Mathew", "Petr"].includes(p.name)).length).toBe(3);
});

test("when everyone leaves, the game is paused for 5 minutes and then deleted", () => {
  let now = 0;
  let waiting: { fn: () => void; at: number }[] = [];
  const timers = {
    set: (fn: () => void, ms: number) => { const t = { fn, at: now + ms }; waiting.push(t); return t; },
    clear: (h: unknown) => void (waiting = waiting.filter((t) => t !== h)),
  };
  const pass = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = waiting.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      waiting = waiting.filter((t) => t !== next);
      now = next.at;
      next.fn();
    }
    now = end;
  };
  let gone = false;
  const room = new Room("ABCD", () => {}, timers, undefined, () => (gone = true));
  room.join("a", "Jakub", "ka");
  room.join("b", "Mathew", "kb");
  room.start("a");
  pass(60_000);
  room.leave("a"); // one leaves on purpose, the other loses the connection
  room.drop("b");
  const before = JSON.stringify([room.state!.turnNumber, room.state!.logTotal, room.state!.phase]);
  pass(4.9 * 60_000);
  expect(JSON.stringify([room.state!.turnNumber, room.state!.logTotal, room.state!.phase])).toBe(before);
  expect(gone).toBe(false);
  expect(room.join("a2", "jakub", "ka")).toBe(""); // back in time: the game goes on
  pass(10 * 60_000);
  expect(gone).toBe(false);
  room.leave("a2");
  pass(4.9 * 60_000);
  expect(gone).toBe(false);
  pass(0.2 * 60_000);
  expect(gone).toBe(true);
  expect(room.join("a3", "Jakub")).toContain("closed");
});
