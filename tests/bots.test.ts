// What the bots make of the others: they may only use what everyone at the table can see.

import { expect, test } from "vitest";
import { chooseAction } from "../src/shared/bot";
import { ALL_SETS, SET_BASE, SET_FISTFUL, SET_TRAIN } from "../src/shared/cards";
import { GameState } from "../src/shared/game";
import * as R from "../src/shared/roles";
import { pickEnemy, readRoles } from "../src/shared/sense";

function table(roles: string[], turn = 20): GameState {
  const s = new GameState();
  expect(s.setup(roles.map((_, i) => `P${i}`), 77, false)).toBe("");
  roles.forEach((role, i) => Object.assign(s.players[i], { role, hp: 4, maxHp: 4 }));
  s.turnNumber = turn;
  return s;
}
const SEVEN = [R.WARDEN, R.DEPUTY, R.DEPUTY, R.BANDIT, R.BANDIT, R.BANDIT, R.DRIFTER];

test("whoever attacks the Sheriff looks like an Outlaw, and whoever attacks them like a Deputy", () => {
  const s = table(SEVEN);
  const before = readRoles(s, 0);
  expect(before[1]).toEqual(before[3]); // nobody has done anything yet
  s.noteHostility(3, 0);
  s.noteHostility(1, 3);
  const after = readRoles(s, 0);
  expect(after[3][R.BANDIT]).toBeGreaterThan(0.75);
  expect(after[1][R.DEPUTY]).toBeGreaterThan(before[1][R.DEPUTY]);
  expect(pickEnemy(s, 0, [1, 2, 3, 4, 5, 6])).toBe(3);
});

test("the bots don't use hidden roles: swapping two of them changes nothing for the others", () => {
  const s = table(SEVEN);
  s.noteHostility(4, 0);
  s.noteHostility(2, 4);
  const seen = readRoles(s, 0);
  const pick = pickEnemy(s, 0, [1, 2, 3, 5, 6]);
  s.players[1].role = R.BANDIT;
  s.players[3].role = R.DEPUTY;
  expect(readRoles(s, 0)).toEqual(seen);
  expect(pickEnemy(s, 0, [1, 2, 3, 5, 6])).toBe(pick);
});

test("nobody finishes off a likely friend, and the Renegade spares the Sheriff until the end", () => {
  const s = table(SEVEN);
  s.noteHostility(3, 0);
  s.noteHostility(1, 3);
  s.players[1].hp = 1;
  expect(pickEnemy(s, 0, [1])).toBe(-1);
  expect(pickEnemy(s, 4, [3])).toBe(-1); // an Outlaw sees a fellow Outlaw
  expect(pickEnemy(s, 6, [0])).toBe(-1);
  for (const p of s.players) if (p.seat !== 0 && p.seat !== 6) p.alive = false;
  expect(pickEnemy(s, 6, [0])).toBe(0);
});

test("games between bots always come to an end, whatever the sets", () => {
  for (let g = 0; g < 60; g++) {
    const sets = g % 3 === 0 ? ALL_SETS : g % 3 === 1 ? [SET_BASE, SET_FISTFUL, SET_TRAIN] : [SET_BASE];
    const [lo, hi] = GameState.playerLimits(sets);
    const s = new GameState();
    expect(s.setup(Array.from({ length: lo + (g % (hi - lo + 1)) }, (_, i) => `B${i}`), 900 + g, false, sets)).toBe("");
    for (let i = 0; i < 6000 && !s.isOver(); i++) expect(s.applyAction(s.getActorSeat(), chooseAction(s, s.getActorSeat()))).toBe("");
    expect(s.isOver()).toBe(true);
  }
});
