// Hot seat: several people at one device. Each sees only their own view, and only after taking over.

import { expect, test } from "vitest";
import { HotSeatConn } from "../src/client/conn";
import { chooseAction } from "../src/shared/bot";
import * as C from "../src/shared/cards";
import { type GameState, Phase, type View } from "../src/shared/game";
import type { Room } from "../src/shared/room";

(globalThis as { location?: unknown }).location ??= { search: "?botdelay=0.01" };

function play(people: string[], seats: number, sets: string[]): Promise<{ passes: string[]; view: View; state: GameState }> {
  return new Promise((resolve, reject) => {
    const passes: string[] = [];
    let passing: string | null = null;
    let steps = 0;
    const conn = new HotSeatConn(
      (msg) => {
        if (msg.t === "error" || msg.t === "closed") return reject(new Error(msg.t === "error" ? msg.message : msg.reason));
        if (msg.t !== "view") return;
        const { view } = msg;
        const state = (conn as unknown as { room: Room }).room.state!;
        const holder = passes.at(-1);
        // Only ever the view of whoever said they have it.
        if (view.players[view.my_seat].name !== holder) return reject(new Error(`${holder} sees the cards of ${view.players[view.my_seat].name}`));
        if (view.phase === Phase.GAME_OVER) {
          conn.close();
          return resolve({ passes, view, state });
        }
        if (++steps > 5000) return reject(new Error("no end"));
        // It is never someone else's move while this one holds it.
        const actor = view.players[view.actor_seat]?.name;
        if (actor !== holder && people.includes(actor)) return reject(new Error(`${holder} holds it while ${actor} has to move`));
        if (view.phase === Phase.CHOOSE_CHARACTER) {
          if (view.offers.length > 0) conn.send({ t: "action", action: { type: "pick_character", character: view.offers[0] } });
        } else if (view.actor_seat === view.my_seat) conn.send({ t: "action", action: chooseAction(state, view.my_seat) });
      },
      (to) => {
        passing = to;
        if (to === null) return;
        // Nothing can be played while it changes hands.
        const before = JSON.stringify((conn as unknown as { room: Room }).room.state!.save());
        conn.send({ t: "action", action: { type: "end_turn" } });
        if (JSON.stringify((conn as unknown as { room: Room }).room.state!.save()) !== before) return reject(new Error("played while passing"));
        setTimeout(() => {
          if (passing !== to) return reject(new Error("passed on by itself"));
          passes.push(to);
          conn.take();
        }, 0);
      },
    );
    conn.start(people, seats, sets);
  });
}

test("whole games pass from hand to hand without showing anyone else's cards", async () => {
  for (let g = 0; g < 24; g++) {
    const people = ["Jakub", "Mathew", "Ondra", "Petr"].slice(0, 2 + (g % 3));
    const sets = [C.SET_BASE, ...C.ALL_SETS.filter((x, i) => x !== C.SET_BASE && (g >> (i % 4)) & 1)];
    const seats = g % 4 === 0 ? Math.max(4, people.length) : 5;
    const { passes, view, state } = await play(people, seats, sets);
    // Everyone picked a character first, each in turn.
    expect(new Set(passes.slice(0, people.length)).size).toBe(people.length);
    expect(view.winners).not.toBe("");
    expect(state.players).toHaveLength(seats);
  }
});

// The page itself (hand and role face down while others play) is checked in a browser.

test("people without a name, or with the same one, can still be told apart", async () => {
  const { passes } = await play(["Jakub", "jakub", ""], 4, [C.SET_BASE]).catch((e: Error) => {
    throw e;
  });
  expect(new Set(passes)).toEqual(new Set(["Jakub", "jakub 2", "Player 3"]));
});
