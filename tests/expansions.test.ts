// The expansions only the web version has: High Noon, A Fistful of Cards, Wild West Show,
// The Valley of Shadows and Armed & Dangerous, and the Feats and Rhum added with them.

import { describe, expect, test } from "vitest";
import * as C from "../src/shared/cards";
import type { Card } from "../src/shared/cards";
import * as Ch from "../src/shared/characters";
import * as Ev from "../src/shared/events";
import * as F from "../src/shared/feats";
import * as R from "../src/shared/roles";
import { chooseAction } from "../src/shared/bot";
import { CHOICE, GameState, Phase, type Action } from "../src/shared/game";
import { CARD_TEXTS, CHARACTER_TEXTS, EVENT_TEXTS } from "../src/client/card_text";
import { existsSync } from "node:fs";

const ROLES = [R.WARDEN, R.BANDIT, R.BANDIT, R.DRIFTER];
const PLAIN = Ch.WILLY_THE_KID;
/** All but the ones that change every turn (the train, the shadow-gunslingers) or the characters. */
const EVERYTHING = C.ALL_SETS.filter((s) => ![C.SET_LEGENDS, C.SET_TRAIN, C.SET_SHADOW].includes(s));

/** A game with no cards in hand and no events coming, on seat 0's turn. The players' abilities are Willy's unless given. */
function rig(characters: string[] = [], sets: string[] = EVERYTHING, roles = ROLES): GameState {
  const s = new GameState();
  expect(s.setup(roles.map((_, i) => `P${i}`), 4242, false, sets)).toBe("");
  roles.forEach((role, i) => {
    const p = s.players[i];
    Object.assign(p, { role, character: characters[i] ?? PLAIN, maxHp: 4, hp: 4, load: 0, deckChars: [], alive: true });
    s.deck.unshift(...p.hand.splice(0), ...p.equipment.splice(0));
    if (p.weapon) s.deck.unshift(p.weapon);
    p.weapon = null;
  });
  s.deck.unshift(...s.kitLook.splice(0), ...s.discardPile.splice(0));
  s.eventPile = { main: [], west: [] };
  s.eventNow = { main: "", west: "" };
  Object.assign(s, { currentSeat: 0, roundSeat: 0, phase: Phase.PLAY, shotsThisTurn: 0, pending: {}, pendingQueue: [], turnNumber: 5 });
  s.turnLog = { hits: [] };
  return s;
}
function pull(s: GameState, kind: string, suit = "", rank = 0): Card {
  for (const pile of [s.deck, s.discardPile]) {
    const i = pile.findIndex((c) => c.kind === kind && (!suit || c.suit === suit) && (!rank || c.rank === rank));
    if (i !== -1) return pile.splice(i, 1)[0];
  }
  throw new Error(`no ${kind} ${suit}`);
}
const give = (s: GameState, seat: number, kind: string, suit = "") => {
  const c = pull(s, kind, suit);
  s.players[seat].hand.push(c);
  return c.id;
};
const equip = (s: GameState, seat: number, kind: string, load?: number) => {
  const c = pull(s, kind);
  c.turn = 0;
  if (load !== undefined) c.load = load;
  if (C.isWeapon(kind)) s.players[seat].weapon = c;
  else s.players[seat].equipment.push(c);
  return c;
};
/** Puts a card of this suit on top of the deck, so it is flipped or drawn next. */
const top = (s: GameState, suit: string, rank = 0) => {
  const i = s.deck.findIndex((c) => c.suit === suit && (!rank || c.rank === rank) && c.kind !== C.DYNAMITE);
  s.deck.push(s.deck.splice(i, 1)[0]);
};
const act = (s: GameState, seat: number, a: Action) => expect(s.applyAction(seat, a), JSON.stringify(a)).toBe("");
const play = (s: GameState, id: number, target = -1, more: object = {}) => act(s, s.getActorSeat(), { type: "play", card_id: id, target, ...more });
const use = (s: GameState, mode: string, more: object = {}) => act(s, s.currentSeat, { type: "use", use: mode, ...more });
const take = (s: GameState) => act(s, s.getActorSeat(), { type: "respond", card_id: -1 });
const end = (s: GameState) => act(s, s.currentSeat, { type: "end_turn" });
const hp = (s: GameState) => s.players.map((p) => p.hp);
const hand = (s: GameState, seat: number) => s.players[seat].hand.length;
/** Answers a question by the text of the option. */
const say = (s: GameState, text: string) => {
  expect(s.flipWaiting?.kind).toBe(CHOICE);
  const at = s.flipWaiting!.ask!.options.findIndex((o) => o.label.includes(text));
  expect(at, `${text} in ${s.flipWaiting!.ask!.options.map((o) => o.label)}`).not.toBe(-1);
  act(s, s.flipWaiting!.seat, { type: "choose_flip", card_id: at });
};
const now = (s: GameState, id: string) => (s.eventNow[Ev.EVENTS[id].set === C.SET_WILD_WEST ? "west" : "main"] = id);
/** Seat 3 ends its turn and the Sheriff turns this event. */
const turnUp = (s: GameState, id: string) => {
  s.currentSeat = 3;
  s.eventPile.main = [id];
  end(s);
};

describe("the event piles", () => {
  test("the first event comes on the Sheriff's second turn, the last card at the very end", () => {
    const s = new GameState();
    s.setup(["a", "b", "c", "d"], 7, false, [C.SET_BASE, C.SET_HIGH_NOON]);
    expect(s.eventPile.main.length).toBe(15);
    expect(s.eventPile.main[0]).toBe(Ev.HIGH_NOON);
    expect(s.eventNow.main).toBe("");
    const seen: string[] = [];
    for (let k = 0; k < 4000 && !s.isOver(); k++) {
      const before = s.eventNow.main;
      const seat = s.getActorSeat();
      s.applyAction(seat, chooseAction(s, seat));
      if (s.eventNow.main !== before) seen.push(s.eventNow.main);
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen).size).toBe(seen.length);
  });
  test("both sets make one pile with one last card; Wild West Show has its own, turned by a Diligenza", () => {
    const s = new GameState();
    s.setup(["a", "b", "c", "d"], 7, false, [C.SET_BASE, C.SET_HIGH_NOON, C.SET_FISTFUL, C.SET_WILD_WEST]);
    expect(s.eventPile.main.length).toBe(29);
    expect(s.eventPile.main.filter((e) => Ev.FINALS.includes(e))).toEqual([s.eventPile.main[0]]);
    expect(s.eventPile.west[0]).toBe(Ev.SHOW);
    const g = rig();
    g.eventPile.west = [Ev.SHOW, Ev.GAG];
    play(g, give(g, 0, C.STAGECOACH));
    expect(g.eventNow.west).toBe(Ev.GAG);
  });
});

describe("High Noon", () => {
  test("Blessing and Curse change every suit", () => {
    const s = rig();
    equip(s, 1, C.BARREL);
    now(s, Ev.BLESSING);
    top(s, "spades");
    play(s, give(s, 0, C.SHOT), 1);
    expect(s.phase).toBe(Phase.PLAY);
    expect(s.players[1].hp).toBe(4);
    now(s, Ev.CURSE);
    top(s, "hearts");
    play(s, give(s, 0, C.SHOT), 1);
    expect(s.phase).toBe(Phase.RESPOND);
  });
  test("The Daltons, The Doctor and Russian Roulette act as they enter play", () => {
    const s = rig();
    equip(s, 1, C.BARREL);
    equip(s, 2, C.REPEATER);
    turnUp(s, Ev.DALTONS);
    expect(s.players[1].equipment).toEqual([]);
    expect(s.players[2].weapon).toBeNull();
    const d = rig();
    [4, 2, 2, 3].forEach((h, i) => (d.players[i].hp = h));
    turnUp(d, Ev.DOCTOR);
    expect(hp(d)).toEqual([4, 3, 3, 3]);
    const r = rig();
    give(r, 0, C.DODGE);
    give(r, 1, C.DODGE);
    turnUp(r, Ev.ROULETTE);
    expect(hp(r)).toEqual([4, 4, 2, 4]);
    expect(hand(r, 1)).toBe(0);
  });
  test("Ghost Town: an eliminated player plays one turn with 3 cards and can't be hurt", () => {
    const s = rig();
    s.damage(s.players[1], 4, -1);
    now(s, Ev.GHOST_TOWN);
    end(s);
    expect(s.currentSeat).toBe(1);
    expect(s.players[1].alive).toBe(true);
    expect(hand(s, 1)).toBe(3);
    s.damage(s.players[1], 1, 2);
    expect(s.players[1].alive).toBe(true);
    end(s);
    expect(s.players[1].alive).toBe(false);
    expect(hand(s, 1)).toBe(0);
    expect(s.currentSeat).toBe(2);
  });
  test("Gold Rush turns the order of play around, starting with the Sheriff", () => {
    const s = rig();
    turnUp(s, Ev.GOLD_FEVER);
    expect(s.currentSeat).toBe(0);
    end(s);
    expect(s.currentSeat).toBe(3);
  });
  test("Handcuffs, Sermon, Reverend, Shootout", () => {
    const s = rig();
    s.humanSeats = [1];
    now(s, Ev.HANDCUFFS);
    end(s);
    say(s, "Hearts");
    const club = give(s, 1, C.SHOT, "clubs");
    const heart = give(s, 1, C.SHOT, "hearts");
    expect(s.applyAction(1, { type: "play", card_id: club, target: 0 })).toContain("Handcuffs");
    play(s, heart, 0);
    const t = rig([Ch.KIT_CARLSON]);
    const shots = [give(t, 0, C.SHOT), give(t, 0, C.SHOT), give(t, 0, C.SHOT)];
    now(t, Ev.SERMON);
    expect(t.applyAction(0, { type: "play", card_id: shots[0], target: 1 })).toContain("Sermon");
    now(t, Ev.SHOOTOUT);
    play(t, shots[0], 1);
    take(t);
    play(t, shots[1], 1);
    take(t);
    expect(t.applyAction(0, { type: "play", card_id: shots[2], target: 1 })).toContain("already fired");
    now(t, Ev.REVEREND);
    t.players[0].hp = 2;
    expect(t.applyAction(0, { type: "play", card_id: give(t, 0, C.TONIC) })).toContain("Reverend");
    give(t, 1, C.TONIC);
    t.damage(t.players[1], 2, 0);
    expect(t.players[1].alive).toBe(false); // No Birra to the rescue either.
  });
  test("Hangover, Thirst, Train Arrival, High Noon", () => {
    for (const [event, cards] of [[Ev.HANGOVER, 2], [Ev.THIRST, 2], [Ev.TRAIN_ARRIVAL, 4], ["", 3]] as const) {
      const s = rig([PLAIN, Ch.PIXIE_PETE]);
      if (event) now(s, event);
      end(s);
      expect(hand(s, 1), event).toBe(cards);
    }
    const s = rig();
    now(s, Ev.HIGH_NOON);
    s.players[1].hp = 1;
    s.players[2].hp = 3;
    end(s);
    expect(s.currentSeat).toBe(2);
    expect(hp(s)).toEqual([4, 0, 2, 4]);
  });
  test("New Identity: the other character, with 2 life points", () => {
    const s = rig();
    s.humanSeats = [1];
    s.players[1].offers = [PLAIN, Ch.PIXIE_PETE];
    now(s, Ev.NEW_IDENTITY);
    end(s);
    say(s, "Become");
    expect(s.players[1].character).toBe(Ch.PIXIE_PETE);
    expect(s.players[1].hp).toBe(2);
    expect(hand(s, 1)).toBe(3);
  });
});

describe("A Fistful of Cards", () => {
  test("A Fistful of Cards: a BANG! for each card in hand", () => {
    const s = rig();
    now(s, Ev.FISTFUL);
    give(s, 1, C.DODGE);
    give(s, 1, C.STAGECOACH);
    end(s);
    expect(s.players[1].hp).toBe(3);
  });
  test("Ambush and Lasso", () => {
    const s = rig();
    expect(s.distance(0, 2)).toBe(2);
    now(s, Ev.AMBUSH);
    expect(s.distance(0, 2)).toBe(1);
    equip(s, 2, C.MUSTANG);
    expect(s.distance(0, 2)).toBe(2);
    now(s, Ev.LASSO);
    equip(s, 0, C.LONG_RIFLE);
    expect(s.weaponRange(0)).toBe(1);
    equip(s, 1, C.JAIL);
    end(s);
    expect(s.currentSeat).toBe(1); // The Jail does nothing, and stays.
    expect(s.players[1].hasEquipment(C.JAIL)).toBe(true);
  });
  test("Blood Brothers, Hard Liquor, Vendetta", () => {
    const s = rig();
    s.humanSeats = [1];
    s.players[2].hp = 2;
    now(s, Ev.BLOOD_BROTHERS);
    end(s);
    say(s, "P2");
    expect(hp(s)).toEqual([4, 3, 3, 4]);
    const h = rig();
    h.humanSeats = [1];
    h.players[1].hp = 2;
    now(h, Ev.HARD_LIQUOR);
    end(h);
    say(h, "Regain");
    expect([h.players[1].hp, hand(h, 1)]).toEqual([3, 0]);
    const v = rig();
    now(v, Ev.VENDETTA);
    top(v, "hearts");
    end(v);
    expect(v.currentSeat).toBe(0);
    top(v, "hearts");
    v.players[0].hand = [];
    act(v, 0, { type: "end_turn" });
    expect(v.currentSeat).toBe(1); // Only once.
  });
  test("Dead Man: the first one out comes back once, with 2 life points and 2 cards", () => {
    const s = rig([PLAIN, PLAIN, PLAIN, PLAIN]);
    s.damage(s.players[2], 4, -1);
    s.damage(s.players[1], 4, -1);
    now(s, Ev.DEAD_MAN);
    end(s);
    expect(s.currentSeat).toBe(2);
    expect(s.players[2].hp).toBe(2);
    expect(hand(s, 2)).toBe(4); // His 2 cards, and the 2 he draws.
    expect(s.players[1].alive).toBe(false);
  });
  test("The Judge, Law of the West", () => {
    const s = rig();
    now(s, Ev.JUDGE);
    expect(s.applyAction(0, { type: "play", card_id: give(s, 0, C.BARREL) })).toContain("Judge");
    const l = rig();
    now(l, Ev.LAW_WEST);
    l.deck.push(pull(l, C.STAGECOACH), pull(l, C.DODGE)); // Drawn second: the Diligenza.
    end(l);
    expect(l.applyAction(1, { type: "end_turn" })).toContain("Law of the West");
    play(l, l.players[1].hand.find((c) => c.kind === C.STAGECOACH)!.id);
    end(l);
  });
  test("Abandoned Mine: draw from the discard pile, discard onto the deck", () => {
    const s = rig();
    now(s, Ev.MINE);
    const [a, b] = [pull(s, C.SALOON), pull(s, C.VOLLEY)];
    s.discardPile.push(a, b);
    end(s);
    expect(s.players[1].hand.map((c) => c.id).sort()).toEqual([a.id, b.id].sort());
    s.players[1].hp = 1;
    const next = s.deck[s.deck.length - 1].id;
    end(s);
    act(s, 1, { type: "discard", card_id: a.id });
    // Face down on the deck; the next player draws from the discard pile only if there is one.
    expect(s.players[2].hand.map((c) => c.id)).toEqual([a.id, next]);
  });
  test("Peyote and Ranch", () => {
    const s = rig();
    s.humanSeats = [1];
    now(s, Ev.PEYOTE);
    top(s, "clubs");
    top(s, "hearts");
    end(s);
    say(s, "Red");
    say(s, "Red"); // Wrong: the Clubs card is not kept.
    expect(hand(s, 1)).toBe(1);
    const r = rig();
    r.humanSeats = [1];
    now(r, Ev.RANCH);
    end(r);
    const first = r.flipWaiting!.ask!.options[0].card!.id;
    act(r, 1, { type: "choose_flip", card_id: 0 });
    say(r, "Discard 1");
    expect(hand(r, 1)).toBe(2);
    expect(r.players[1].hand.some((c) => c.id === first)).toBe(false);
  });
  test("Sniper needs 2 Mancato!; Ricochet shoots a card in play", () => {
    const s = rig([Ch.KIT_CARLSON]);
    now(s, Ev.SNIPER);
    const a = give(s, 0, C.SHOT);
    give(s, 0, C.SHOT);
    const dodges = [give(s, 1, C.DODGE), give(s, 1, C.DODGE)];
    use(s, "sniper", { card_id: a, target: 1 });
    act(s, 1, { type: "respond", card_id: dodges[0] });
    expect(s.phase).toBe(Phase.RESPOND);
    act(s, 1, { type: "respond", card_id: dodges[1] });
    expect(hand(s, 0)).toBe(0);
    const r = rig([Ch.KIT_CARLSON]);
    now(r, Ev.RICOCHET);
    const barrel = equip(r, 2, C.BARREL);
    use(r, "ricochet", { card_id: give(r, 0, C.SHOT), target: 2, target_card: barrel.id });
    expect(r.players[2].equipment).toEqual([]);
    give(r, 2, C.DODGE);
    const again = equip(r, 2, C.BARREL);
    use(r, "ricochet", { card_id: give(r, 0, C.SHOT), target: 2, target_card: again.id });
    expect(r.players[2].equipment.length).toBe(1);
  });
});

describe("Wild West Show", () => {
  test("Bone Orchard, Darling Valentine, Miss Susanna, Sacagaway", () => {
    const s = rig();
    s.damage(s.players[1], 4, -1);
    now(s, Ev.BONE_ORCHARD);
    end(s);
    expect([s.currentSeat, s.players[1].hp, s.players[1].role]).toEqual([1, 1, R.BANDIT]);
    expect(s.getView(0).players[1].role).toBe(""); // The new role is secret.
    const v = rig();
    now(v, Ev.VALENTINE);
    const old = give(v, 1, C.SALOON);
    give(v, 1, C.VOLLEY);
    end(v);
    expect(hand(v, 1)).toBe(4);
    expect(v.players[1].hand.some((c) => c.id === old)).toBe(false);
    const m = rig();
    now(m, Ev.SUSANNA);
    play(m, give(m, 0, C.BARREL));
    end(m);
    expect(m.players[0].hp).toBe(3);
    const w = rig();
    give(w, 2, C.SALOON);
    expect(w.getView(0).players[2].shown_hand).toBeNull();
    now(w, Ev.SACAGAWAY);
    expect(w.getView(0).players[2].shown_hand!.length).toBe(1);
  });
  test("Lady Rose of Texas: swap with the player on the right, who skips a turn", () => {
    const s = rig();
    now(s, Ev.LADY_ROSE);
    use(s, "lady_rose");
    expect(s.order).toEqual([3, 1, 2, 0]);
    expect(s.distance(0, 1)).toBe(2);
    end(s);
    expect(s.currentSeat).toBe(1); // After 0 it would be 3, who skips.
  });
  test("Showdown: anything is a BANG!, and a BANG! is a Mancato!", () => {
    const s = rig([Ch.KIT_CARLSON]);
    now(s, Ev.SHOWDOWN);
    use(s, "any_bang", { card_id: give(s, 0, C.SALOON), target: 1 });
    act(s, 1, { type: "respond", card_id: give(s, 1, C.SHOT) });
    expect(s.players[1].hp).toBe(4);
    expect(s.canShootAgain(0)).toBe(false);
  });
  test("Dorothy Rage: a named card is played as if it were their turn", () => {
    const s = rig();
    s.humanSeats = [0];
    now(s, Ev.DOROTHY);
    give(s, 1, C.SHOT);
    use(s, "dorothy", { target: 1 });
    say(s, "Bang!");
    say(s, "P2");
    expect(s.pending).toMatchObject({ attacker: 1, responder: 2 });
    take(s);
    expect(s.players[2].hp).toBe(3);
    expect([s.phase, s.currentSeat]).toEqual([Phase.PLAY, 0]);
  });
  test("Wild West Show: the last one in play wins, and the Sheriff's end is not the game's", () => {
    const s = rig();
    now(s, Ev.SHOW);
    s.damage(s.players[0], 4, 1);
    expect(s.isOver()).toBe(false);
    s.damage(s.players[1], 4, 2);
    s.damage(s.players[2], 4, 3);
    expect(s.winners).toBe("seat:3");
    expect([R.isWinner(R.DRIFTER, s.winners, 3), R.isWinner(R.BANDIT, s.winners, 2)]).toEqual([true, false]);
  });
  test("Helena deals the roles again, but not the Sheriff's", () => {
    const s = rig();
    now(s, Ev.GAG);
    top(s, "hearts");
    s.eventPile.west = [Ev.HELENA];
    play(s, give(s, 0, C.WAGON));
    expect(s.players[0].role).toBe(R.WARDEN);
    expect(s.players.map((p) => p.role).sort()).toEqual([...ROLES].sort());
  });
  test("Big Spencer, Flint Westwood, Gary Looter", () => {
    const b = rig([PLAIN, Ch.BIG_SPENCER]);
    give(b, 1, C.DODGE);
    play(b, give(b, 0, C.SHOT), 1);
    expect(b.getOptions(1)).toEqual({});
    const f = rig([Ch.FLINT_WESTWOOD]);
    [C.SHOT, C.DODGE, C.TONIC].forEach((k) => give(f, 1, k));
    use(f, "flint", { card_id: give(f, 0, C.SALOON), target: 1 });
    expect([hand(f, 0), hand(f, 1)]).toEqual([2, 2]);
    const g = rig([PLAIN, PLAIN, Ch.GARY_LOOTER]);
    g.players[0].hp = 1;
    give(g, 0, C.SALOON);
    const gone = give(g, 0, C.VOLLEY);
    end(g);
    act(g, 0, { type: "discard", card_id: gone });
    expect(g.players[2].hand.map((c) => c.id)).toEqual([gone]);
  });
  test("Greygory Deck has two base characters' abilities", () => {
    const s = rig([PLAIN, Ch.GREYGORY_DECK]);
    end(s);
    expect(s.players[1].deckChars.length).toBe(2);
    s.players[1].deckChars = [Ch.PAUL_REGRET, Ch.CALAMITY_JANET];
    expect(s.distance(0, 1)).toBe(2);
    expect(s.countsAs(s.players[1], C.SHOT, C.DODGE)).toBe(true);
  });
  test("John Pain, Lee Van Kliff, Teren Kill, Youl Grinner", () => {
    const j = rig([PLAIN, PLAIN, Ch.JOHN_PAIN]);
    equip(j, 1, C.BARREL);
    top(j, "hearts");
    const flipped = j.deck[j.deck.length - 1].id;
    play(j, give(j, 0, C.SHOT), 1);
    expect(j.players[2].hand.map((c) => c.id)).toEqual([flipped]);
    const l = rig([Ch.LEE_VAN_KLIFF]);
    play(l, give(l, 0, C.STAGECOACH));
    use(l, "repeat", { card_id: give(l, 0, C.SHOT) });
    expect(hand(l, 0)).toBe(4);
    expect(l.getModes(0).some((m) => m.id === "repeat")).toBe(false); // Once per card.
    for (const [suit, alive] of [["hearts", true], ["spades", false]] as const) {
      const t = rig([PLAIN, Ch.TEREN_KILL]);
      top(t, suit);
      t.damage(t.players[1], 4, 0);
      expect([t.players[1].alive, t.players[1].hp, hand(t, 1)]).toEqual([alive, alive ? 1 : 0, alive ? 1 : 0]);
    }
    const y = rig([PLAIN, Ch.YOUL_GRINNER]);
    give(y, 2, C.SALOON);
    end(y);
    expect([hand(y, 1), hand(y, 2)]).toEqual([3, 0]);
  });
});

describe("The Valley of Shadows", () => {
  test("Aim, Backfire, Tomahawk, Fanning", () => {
    const a = rig();
    const aim = give(a, 0, C.AIM);
    expect(a.applyAction(0, { type: "play", card_id: aim, target: 1, extra_card_id: give(a, 0, C.SALOON) })).toContain("BANG!");
    play(a, aim, 1, { extra_card_id: give(a, 0, C.SHOT) });
    take(a);
    expect(a.players[1].hp).toBe(2);
    const b = rig();
    play(b, give(b, 0, C.SHOT), 1);
    act(b, 1, { type: "respond", card_id: give(b, 1, C.BACKFIRE) });
    expect(hp(b)).toEqual([3, 4, 4, 4]);
    const t = rig([Ch.KIT_CARLSON]);
    play(t, give(t, 0, C.TOMAHAWK), 2);
    take(t);
    expect([t.players[2].hp, t.canShootAgain(0)]).toEqual([3, true]);
    const f = rig([Ch.KIT_CARLSON]);
    play(f, give(f, 0, C.FANNING), 1);
    take(f);
    expect(hp(f)).toEqual([4, 3, 3, 4]); // 2 is the only one next to 1 who isn't the shooter.
    expect(f.canShootAgain(0)).toBe(false);
  });
  test("Bandidos, Poker, Tornado, Last Call", () => {
    const b = rig();
    b.humanSeats = [1, 2];
    [C.SALOON, C.VOLLEY, C.TONIC].forEach((k) => give(b, 1, k));
    give(b, 2, C.DODGE);
    play(b, give(b, 0, C.BANDIDOS));
    say(b, "Discard 2");
    act(b, 1, { type: "choose_flip", card_id: 0 });
    act(b, 1, { type: "choose_flip", card_id: 0 });
    say(b, "Lose 1");
    expect(hp(b)).toEqual([3, 4, 3, 3]); // Whoever plays it chooses too.
    expect(hand(b, 1)).toBe(1);
    for (const ace of [true, false]) {
      const p = rig();
      p.players[1].hand.push(pull(p, C.SHOT, "", ace ? 1 : 5));
      p.players[2].hand.push(pull(p, C.SHOT, "", 7));
      play(p, give(p, 0, C.POKER));
      expect(hand(p, 0)).toBe(ace ? 0 : 2);
    }
    const t = rig();
    give(t, 1, C.SALOON);
    play(t, give(t, 0, C.TORNADO));
    expect(t.players.map((p) => p.hand.length)).toEqual([2, 2, 2, 2]);
    const l = rig();
    l.players[0].hp = 1;
    play(l, give(l, 0, C.LAST_CALL));
    expect(l.players[0].hp).toBe(2);
  });
  test("Bounty, Rattlesnake, Shotgun, Lemat, Ghost", () => {
    const b = rig();
    play(b, give(b, 0, C.BOUNTY), 1);
    play(b, give(b, 0, C.SHOT), 1);
    take(b);
    expect(hand(b, 0)).toBe(1);
    const r = rig();
    play(r, give(r, 0, C.RATTLESNAKE), 1);
    top(r, "spades", 10);
    end(r);
    expect([r.players[1].hp, r.players[1].hasEquipment(C.RATTLESNAKE)]).toEqual([3, true]);
    const s = rig();
    equip(s, 0, C.SHOTGUN);
    give(s, 1, C.SALOON);
    play(s, give(s, 0, C.SHOT), 1);
    take(s);
    expect([s.players[1].hp, hand(s, 1)]).toEqual([3, 0]);
    const l = rig([Ch.KIT_CARLSON]);
    equip(l, 0, C.LEMAT);
    use(l, "any_bang", { card_id: give(l, 0, C.SALOON), target: 1 });
    take(l);
    expect([l.players[1].hp, l.canShootAgain(0)]).toEqual([3, false]);
    const g = rig();
    const card = give(g, 0, C.GHOST);
    expect(g.applyAction(0, { type: "play", card_id: card, target: 1 })).toContain("Nobody is out");
    g.damage(g.players[1], 4, -1);
    play(g, card, 1);
    expect([g.players[1].alive, g.getView(0).players[1].ghost]).toEqual([true, true]);
    play(g, give(g, 0, C.SABOTAGE), 1, { target_card: card });
    expect(g.players[1].alive).toBe(false); // Without the Ghost they are out again.
  });
  test("a Ghost is in the game for all purposes: the Outlaws go on until the card is gone", () => {
    const s = rig([], EVERYTHING, [R.WARDEN, R.BANDIT, R.DEPUTY, R.DRIFTER]);
    s.damage(s.players[1], 4, -1);
    play(s, give(s, 0, C.GHOST), 1);
    s.damage(s.players[3], 4, -1);
    expect(s.isOver()).toBe(false);
    play(s, give(s, 0, C.SABOTAGE), 1, { target_card: s.players[1].equipment[0].id });
    expect(s.winners).toBe(R.TEAM_LAW);
  });
  test("Escape and Mick Defender avoid brown cards, not a BANG!", () => {
    for (const mick of [true, false]) {
      const s = rig([PLAIN, mick ? Ch.MICK_DEFENDER : PLAIN]);
      s.humanSeats = [1];
      give(s, 1, mick ? C.DODGE : C.ESCAPE);
      play(s, give(s, 0, C.STAMPEDE));
      say(s, mick ? "Mancato!" : "Escape");
      expect(s.pending.responder).toBe(2);
    }
  });
  test("Saved!: prevents a life point, and draws 2 cards if it was the last", () => {
    const s = rig();
    s.humanSeats = [2];
    give(s, 2, C.SAVED);
    s.players[1].hp = 1;
    play(s, give(s, 0, C.SHOT), 1);
    take(s);
    say(s, "Play Saved!");
    expect(s.players[1].hp).toBe(1);
    expect(hand(s, 2)).toBe(2);
  });
  test("Black Flower, Colorado Bill, Der Spot, Tuco", () => {
    const f = rig([Ch.BLACK_FLOWER]);
    use(f, "flower", { card_id: give(f, 0, C.EMPORIO, "clubs"), target: 1 });
    take(f);
    expect([f.players[1].hp, f.canShootAgain(0)]).toEqual([3, true]);
    const c = rig([Ch.COLORADO_BILL]);
    give(c, 1, C.DODGE);
    top(c, "spades");
    play(c, give(c, 0, C.SHOT), 1);
    expect([c.players[1].hp, c.phase]).toEqual([3, Phase.PLAY]);
    const d = rig([Ch.DER_SPOT]);
    use(d, "der_spot", { card_id: give(d, 0, C.SHOT) });
    for (let i = 0; i < 3; i++) take(d);
    expect(hp(d)).toEqual([4, 3, 3, 3]);
    expect(d.canShootAgain(0)).toBe(true);
    for (const blue of [true, false]) {
      const t = rig([PLAIN, Ch.TUCO_FRANZISKANER]);
      if (blue) equip(t, 1, C.BARREL);
      end(t);
      expect(hand(t, 1)).toBe(blue ? 2 : 4);
    }
  });
  test("Evelyn Shebang, Henry Block, Lemonade Jim", () => {
    const e = rig([PLAIN, Ch.EVELYN_SHEBANG]);
    e.humanSeats = [1];
    end(e);
    say(e, "2");
    say(e, "P0");
    expect([hp(e), hand(e, 1)]).toEqual([[3, 4, 3, 4], 0]);
    const h = rig([PLAIN, Ch.HENRY_BLOCK]);
    give(h, 1, C.SALOON);
    play(h, give(h, 0, C.HEIST), 1);
    expect([h.players[0].hp, hand(h, 0)]).toEqual([3, 1]);
    const j = rig([PLAIN, Ch.LEMONADE_JIM]);
    j.humanSeats = [1];
    j.players[0].hp = 3;
    j.players[1].hp = 2;
    give(j, 1, C.SALOON);
    play(j, give(j, 0, C.TONIC));
    say(j, "Saloon");
    expect([j.players[1].hp, hand(j, 1)]).toEqual([3, 0]);
  });
});

describe("Armed & Dangerous", () => {
  test("an orange card has 3 Loads and goes when they are gone", () => {
    const s = rig();
    const id = give(s, 0, C.ACE_SLEEVE);
    play(s, id);
    expect(s.players[0].equipment[0].load).toBe(3);
    use(s, "load_ace_sleeve");
    expect([hand(s, 0), s.players[0].equipment[0].load]).toEqual([1, 1]);
    expect(s.getModes(0).some((m) => m.id === "load_ace_sleeve")).toBe(false);
    play(s, give(s, 0, C.BARREL)); // A blue card adds a Load.
    use(s, "load_ace_sleeve");
    expect(s.players[0].hasEquipment(C.ACE_SLEEVE)).toBe(false);
    expect(s.supply()).toBe(32);
  });
  test("Loads for excess cards; Panico! takes the card without its Loads", () => {
    const s = rig();
    s.players[0].hp = 1;
    give(s, 0, C.SALOON);
    const x = give(s, 0, C.VOLLEY);
    end(s);
    act(s, 0, { type: "discard", card_id: x });
    expect(s.players[0].load).toBe(1);
    const p = rig();
    const keg = equip(p, 1, C.BEER_KEG, 3);
    play(p, give(p, 0, C.HEIST), 1, { target_card: keg.id });
    expect(p.players[0].hand[0].load).toBeUndefined();
    expect(p.supply()).toBe(32);
  });
  test("Bandolier, Beer Keg, Bell Tower, Lock Pick, Whip, Crate", () => {
    const s = rig([Ch.KIT_CARLSON]);
    [C.BANDOLIER, C.BEER_KEG, C.BELL_TOWER, C.LOCK_PICK, C.WHIP].forEach((k) => equip(s, 0, k, 3));
    s.players[0].hp = 2;
    s.shotsThisTurn = 1;
    use(s, "load_bandolier");
    expect(s.canShootAgain(0)).toBe(true);
    use(s, "load_beer_keg");
    expect(s.players[0].hp).toBe(3);
    equip(s, 2, C.MUSTANG);
    use(s, "load_bell_tower");
    expect(s.distance(0, 2)).toBe(1);
    play(s, give(s, 0, C.SHOT), 2);
    take(s);
    expect(s.distance(0, 2)).toBe(3); // One card only.
    give(s, 1, C.SALOON);
    use(s, "load_lock_pick", { target: 1 });
    expect(hand(s, 0)).toBe(1);
    use(s, "load_whip", { target: 2, target_card: s.players[2].equipment[0].id });
    expect(s.players[2].equipment).toEqual([]);
    const c = rig();
    const crate = equip(c, 1, C.CRATE, 3);
    play(c, give(c, 0, C.SHOT), 1);
    act(c, 1, { type: "respond", card_id: crate.id });
    expect([c.players[1].hp, crate.load ?? c.players[1].equipment[0].load]).toEqual([4, 1]);
  });
  test("the Bomb: red passes it on, black takes 2 Loads, empty it explodes", () => {
    const s = rig();
    const bomb = equip(s, 1, C.BOMB, 3);
    top(s, "hearts");
    end(s);
    const holder = s.players.findIndex((p) => p.hasEquipment(C.BOMB));
    expect(holder).not.toBe(1);
    const b = rig();
    equip(b, 1, C.BOMB, 2);
    top(b, "clubs");
    end(b);
    expect([b.players[1].hp, b.players[1].equipment.length]).toEqual([2, 0]);
    expect(bomb.kind).toBe(C.BOMB);
  });
  test("Rust empties a Bomb, which eliminates its holder: every card is discarded once", () => {
    const s = rig();
    const size = s.totalCardCount();
    s.players[1].hp = 1;
    equip(s, 1, C.BOMB, 1);
    equip(s, 1, C.THUNDERER, 1);
    play(s, give(s, 0, C.RUST));
    expect([s.players[1].alive, s.totalCardCount()]).toEqual([false, size]);
  });
  test("the weapons: Big Fifty, Buntline Special, Double Barrel, Thunderer", () => {
    const f = rig([PLAIN, Ch.JOURDONNAIS]);
    equip(f, 0, C.BIG_FIFTY, 3);
    equip(f, 1, C.BARREL);
    top(f, "hearts");
    play(f, give(f, 0, C.SHOT), 1);
    take(f);
    expect([f.players[1].hp, f.suppressed]).toEqual([3, -1]);
    const b = rig();
    equip(b, 0, C.BUNTLINE, 3);
    give(b, 1, C.SALOON);
    play(b, give(b, 0, C.SHOT), 1);
    act(b, 1, { type: "respond", card_id: give(b, 1, C.DODGE) });
    expect(hand(b, 1)).toBe(0);
    const d = rig();
    equip(d, 0, C.DOUBLE_BARREL, 3);
    give(d, 1, C.DODGE);
    play(d, give(d, 0, C.SHOT, "diamonds"), 1);
    expect(d.players[1].hp).toBe(3);
    const t = rig();
    equip(t, 0, C.THUNDERER, 1);
    play(t, give(t, 0, C.SHOT), 1);
    expect([hand(t, 0), t.players[0].weapon]).toEqual([1, null]); // The BANG! is back; the empty weapon is gone.
  });
  test("the brown cards and their upgrades", () => {
    const s = rig();
    s.players[0].load = 4;
    s.players[0].hp = 1;
    play(s, give(s, 0, C.NIP));
    expect([s.players[0].hp, s.players[0].load]).toEqual([3, 1]);
    play(s, give(s, 0, C.CARAVAN));
    expect(hand(s, 0)).toBe(2);
    play(s, give(s, 0, C.ARROW), 1);
    expect(s.players[1].hp).toBe(3);
    play(s, give(s, 0, C.RELOADING));
    expect(s.pool(s.players[0])).toBeGreaterThanOrEqual(3);
    const barrel = equip(s, 2, C.BARREL);
    const before = hand(s, 0);
    play(s, give(s, 0, C.SQUAW), 2, { target_card: barrel.id });
    expect([hand(s, 0), s.players[2].equipment.length]).toEqual([before + 1, 0]);
    const f = rig();
    f.players[0].load = 2;
    f.players[1].load = 2;
    play(f, give(f, 0, C.FLINTLOCK), 1);
    act(f, 1, { type: "respond", card_id: give(f, 1, C.DUCK) });
    expect(f.players[0].hand.map((c) => c.kind)).toEqual([C.FLINTLOCK]);
    expect(f.players[1].hand.map((c) => c.kind)).toEqual([C.DUCK]);
    const r = rig();
    r.players[1].load = 2;
    equip(r, 1, C.WHIP, 1);
    play(r, give(r, 0, C.RUST));
    expect([r.players[0].load, r.players[1].load, r.players[1].equipment.length]).toEqual([2, 1, 0]);
    const q = rig();
    q.humanSeats = [0];
    q.players[0].load = 1;
    play(q, give(q, 0, C.QUICK_SHOT), 1);
    say(q, "P3");
    take(q);
    expect(hp(q)).toEqual([4, 3, 4, 3]);
  });
  test("a Tumbleweed makes a \"draw!\" start over", () => {
    const s = rig();
    s.humanSeats = [2];
    equip(s, 2, C.TUMBLEWEED, 3);
    equip(s, 1, C.BARREL);
    top(s, "spades");
    top(s, "hearts");
    play(s, give(s, 0, C.SHOT), 1);
    say(s, "Repeat");
    say(s, "Leave");
    expect(s.pending.responder).toBe(1);
  });
  test("the characters", () => {
    const a = rig([PLAIN, Ch.AL_PREACHER]);
    a.players[1].load = 2;
    play(a, give(a, 0, C.BARREL));
    expect([hand(a, 1), a.players[1].load]).toEqual([1, 0]);
    const b = rig([Ch.BASS_GREEVES]);
    use(b, "bass", { card_id: give(b, 0, C.SALOON) });
    expect(b.players[0].load).toBe(2);
    const m = rig([Ch.BLOODY_MARY]);
    play(m, give(m, 0, C.SHOT), 1);
    act(m, 1, { type: "respond", card_id: give(m, 1, C.DODGE) });
    expect(hand(m, 0)).toBe(1);
    const f = rig([Ch.FRANKIE_CANTON]);
    equip(f, 2, C.WHIP, 3);
    use(f, "frankie");
    expect([f.players[0].load, f.players[2].equipment[0].load]).toEqual([1, 2]);
    const j = rig([PLAIN, Ch.JULIE_CUTTER]);
    play(j, give(j, 0, C.SHOT), 1);
    top(j, "hearts");
    take(j);
    expect(hp(j)).toEqual([3, 3, 4, 4]);
    const k = rig([Ch.MEXICALI_KID]);
    k.players[0].load = 2;
    use(k, "mexicali", { target: 1 });
    take(k);
    expect([k.players[1].hp, k.canShootAgain(0)]).toEqual([3, true]);
    const g = rig([PLAIN, Ch.MS_ABIGAIL]);
    const jack = pull(g, C.SHOT, "", 11);
    g.players[0].hand.push(jack);
    play(g, jack.id, 1);
    expect([g.phase, g.players[1].hp]).toEqual([Phase.PLAY, 4]);
    const r = rig([Ch.RED_RINGO]);
    r.players[0].load = 4;
    equip(r, 0, C.WHIP, 1);
    use(r, "ringo");
    expect([r.players[0].load, r.players[0].equipment[0].load]).toEqual([2, 3]);
  });
});

describe("the last pieces of Legends and Gold Rush", () => {
  const legends = [C.SET_BASE, C.SET_LEGENDS];
  const feat = (kind: string, characters: string[] = []) => {
    const s = rig(characters, legends);
    s.players.forEach((p) => (p.fame = 5));
    s.featRevealed = [{ kind, tokens: {} }];
    return s;
  };
  const done = (s: GameState, seat = 0) => s.players[seat].fame === 3;
  test("the six new Feats", () => {
    const g = feat(F.FIFTY_GUNS);
    act(g, 0, { type: "feat_perform", feat: F.FIFTY_GUNS, card_ids: [give(g, 0, C.REPEATER)] });
    const c = feat(F.GOOD_COMPANY);
    const second = give(c, 0, C.STAGECOACH);
    expect(c.getActions(0).some((a) => a.type === "feat_perform")).toBe(false);
    play(c, give(c, 0, C.STAGECOACH));
    act(c, 0, { type: "feat_perform", feat: F.GOOD_COMPANY, card_ids: [second] });
    const w = feat(F.WOUNDED_PRIDE);
    play(w, give(w, 0, C.SHOT), 1);
    act(w, 1, { type: "respond", card_id: give(w, 1, C.DODGE) });
    act(w, 0, { type: "feat_perform", feat: F.WOUNDED_PRIDE });
    const b = feat(F.SCRUGS_BALLAD);
    play(b, give(b, 0, C.STANDOFF), 1);
    act(b, 1, { type: "respond", card_id: give(b, 1, C.SHOT) });
    take(b);
    act(b, 0, { type: "feat_perform", feat: F.SCRUGS_BALLAD });
    for (const s of [g, c, w, b]) expect(done(s)).toBe(true);
    const m = feat(F.FEW_CARDS_MORE);
    m.players[0].hp = 2;
    const x = [give(m, 0, C.SALOON), give(m, 0, C.VOLLEY), give(m, 0, C.EMPORIO)];
    end(m);
    act(m, 0, { type: "discard", card_id: x[0] });
    expect(done(m)).toBe(true);
    const o = feat(F.OREGON_TRAIL);
    o.humanSeats = [1];
    end(o);
    say(o, "Perform");
    expect([done(o, 1), hand(o, 1)]).toEqual([true, 1]);
  });
  test("boasting ends the turn", () => {
    const s = feat(F.BOTTLENECK);
    act(s, 0, { type: "feat_boast" });
    act(s, 0, s.getActions(0).find((a) => a.type === "feat_boast_place")!);
    expect(s.applyAction(0, { type: "play", card_id: give(s, 0, C.STAGECOACH) })).toContain("boasted");
    end(s);
  });
  test("Rhum: a life point for each different suit", () => {
    const s = rig();
    s.players[0].hp = 1;
    s.players[0].gold = 3;
    s.equipDeck.push(...s.equipMarket.splice(0));
    const i = s.equipDeck.findIndex((c) => c.kind === C.GR_RHUM);
    s.equipMarket.push(s.equipDeck.splice(i, 1)[0]);
    ["spades", "hearts", "hearts", "clubs"].forEach((suit) => top(s, suit));
    act(s, 0, s.getActions(0).find((a) => a.type === "gr_buy" && String(a.label).includes("Rhum"))!);
    expect(s.players[0].hp).toBe(4);
  });
});

test("the Lounge Car never draws itself, and does nothing with no other Railcar left", () => {
  const s = rig([], [C.SET_BASE, C.SET_TRAIN]);
  const all = [...s.railDeck.splice(0), ...s.trainCars.splice(0)];
  const lounge = all.find((c) => c.kind === C.RC_LOUNGE)!;
  const other = all.find((c) => c.kind === C.RC_MAIL)!;
  s.players[1].equipment.push(...all.filter((c) => c !== lounge && c !== other));
  s.players[0].equipment.push(lounge);
  s.trainPos = 0;
  const lounges = () => s.getModes(0).filter((m) => m.id === C.RC_LOUNGE).length;
  expect(lounges()).toBe(0);
  s.railDeck.push(other);
  expect(lounges()).toBe(1);
});

describe("The Great Train Robbery", () => {
  const TRAIN = [C.SET_BASE, C.SET_TRAIN];
  /** The train at the third Station, with these Railcars: the first at the second Station, the next at the first. */
  const line = (characters: string[] = [], stations = ["boom_town", "virginia_town", "tombrock", "yooma"], cars = [C.RC_MAIL, C.RC_OBSERVATION, C.RC_DINING], sets = TRAIN) => {
    const s = rig(characters, sets);
    s.railDeck.push(...s.trainCars.splice(0));
    s.trainCars = cars.map((k) => s.railDeck.splice(s.railDeck.findIndex((c) => c.kind === k), 1)[0]);
    Object.assign(s, { stations: [...stations], trainPos: 2, loco: "leland" });
    return s;
  };
  const car = (s: GameState, seat: number, kind: string) => {
    const from = s.railDeck.some((c) => c.kind === kind) ? s.railDeck : s.trainCars;
    const c = from.splice(from.findIndex((x) => x.kind === kind), 1)[0];
    s.players[seat].equipment.push(c);
    return c;
  };
  const has = (s: GameState, seat: number, kind: string) => s.players[seat].hasEquipment(kind);

  test("taking a Railcar: pay the Station, once a turn, and the train fills up again", () => {
    const s = line();
    s.humanSeats = [0];
    [C.SHOT, C.SALOON, C.DODGE].forEach((k) => give(s, 0, k));
    use(s, "train");
    say(s, "Observation Car"); // At Boom Town: a BANG! card.
    expect(has(s, 0, C.RC_OBSERVATION)).toBe(true);
    expect(s.players[0].hand.map((c) => c.kind).sort()).toEqual([C.DODGE, C.SALOON].sort());
    expect([s.trainCars.length, s.trainPos]).toEqual([3, 2]);
    expect(s.getModes(0).some((m) => m.id === "train")).toBe(false);
    expect([s.distance(0, 2), s.distance(2, 0)]).toEqual([1, 3]);
  });
  test("advancing first moves the train on, and the price with it", () => {
    const s = line();
    s.humanSeats = [0];
    use(s, "train"); // Nothing in hand: only Tombrock, one Station on, can be paid.
    say(s, "Never mind");
    expect([s.trainPos, s.players[0].hp]).toEqual([2, 4]);
    use(s, "train");
    say(s, "Mail Car");
    expect(s.trainPos).toBe(3);
    expect([s.players[0].hp, hand(s, 0)]).toEqual([3, 0]);
    expect(has(s, 0, C.RC_MAIL)).toBe(true);
  });
  test("the train moves at the start of the Sheriff's turn; at the End of the Line the Locomotive strikes", () => {
    const quiet = ["catico", "crowns_hole", "boom_town", "dodgeville"]; // Nobody can pay for a Railcar here.
    const s = line([], quiet);
    s.trainPos = 3;
    s.loco = "ironhorse";
    s.currentSeat = 3;
    s.players.forEach((p) => (p.hand = []));
    end(s);
    expect(hp(s)).toEqual([3, 3, 3, 3]);
    expect([s.loco, s.trainPos, s.trainCars.length]).toEqual(["leland", 0, 3]);
    const l = line([Ch.MANUELITA], quiet);
    l.trainPos = 3;
    l.deck.push(pull(l, C.STAGECOACH), pull(l, C.STAGECOACH));
    l.currentSeat = 3;
    end(l);
    expect(l.players.map((p) => p.hand.length)).toEqual([5, 1, 1, 1]); // 2 for Manuelita, 1 each from the store, 2 drawn.
  });
  test("a Railcar never goes into a hand, and a discarded one goes back under its deck", () => {
    const s = line();
    const c = car(s, 1, C.RC_CABOOSE);
    play(s, give(s, 0, C.HEIST), 1, { target_card: c.id });
    expect([has(s, 0, C.RC_CABOOSE), hand(s, 0)]).toEqual([true, 0]);
    const size = s.railDeck.length;
    s.currentSeat = 0;
    play(s, give(s, 0, C.STAGECOACH));
    const d = car(s, 1, C.RC_LUMBER);
    play(s, give(s, 0, C.SABOTAGE), 1, { target_card: d.id });
    expect(s.railDeck.length).toBe(size);
    expect(s.railDeck[0].id).toBe(d.id);
  });
  test("Railcars that stay: Caboose, Lumber, Prisoner, Private, Sleeper, Dining", () => {
    const c = line();
    car(c, 1, C.RC_CABOOSE);
    const barrel = equip(c, 1, C.MUSTANG);
    equip(c, 0, C.SCOPE);
    play(c, give(c, 0, C.SHOT), 1);
    act(c, 1, { type: "respond", card_id: barrel.id });
    expect([c.players[1].hp, has(c, 1, C.MUSTANG)]).toEqual([4, false]);
    const l = line();
    car(l, 0, C.RC_LUMBER);
    expect([l.distance(0, 1), l.distance(1, 0)]).toEqual([2, 1]);
    const p = line();
    car(p, 1, C.RC_PRISONER);
    expect(p.getValidTargets(0, C.STANDOFF)).toEqual([2, 3]);
    play(p, give(p, 0, C.STAMPEDE));
    expect(p.pending.responder).toBe(2);
    const v = line();
    car(v, 1, C.RC_PRIVATE);
    expect(v.getValidTargets(0, C.SHOT)).toEqual([3]);
    give(v, 1, C.SALOON);
    expect(v.getValidTargets(0, C.SHOT)).toEqual([1, 3]);
    const z = line([Ch.KIT_CARLSON]);
    car(z, 0, C.RC_SLEEPER);
    use(z, C.RC_SLEEPER, { card_id: equip(z, 0, C.BARREL).id, target: 1 });
    take(z);
    expect([z.players[1].hp, z.canShootAgain(0)]).toEqual([3, true]);
    const d = line();
    car(d, 1, C.RC_DINING);
    d.players[1].hp = 2;
    top(d, "hearts");
    end(d);
    expect(d.players[1].hp).toBe(3);
  });
  test("Railcars you discard", () => {
    const s = line();
    s.humanSeats = [0];
    [C.RC_MAIL, C.RC_BAGGAGE, C.RC_CATTLE, C.RC_LOUNGE, C.RC_COAL, C.RC_CIRCUS, C.RC_PASSENGER].forEach((k) => car(s, 0, k));
    use(s, C.RC_MAIL);
    act(s, 0, { type: "choose_flip", card_id: 0 });
    say(s, "P2");
    expect([hand(s, 0), hand(s, 2)]).toEqual([2, 1]);
    use(s, "rc_baggage_bang", { target: 1 });
    take(s);
    expect(s.players[1].hp).toBe(3);
    s.discardPile.push(pull(s, C.VOLLEY));
    use(s, C.RC_CATTLE);
    expect(s.players[0].hand.some((c) => c.kind === C.VOLLEY)).toBe(true);
    use(s, C.RC_LOUNGE);
    act(s, 0, { type: "choose_flip", card_id: 0 });
    while (s.flipWaiting) act(s, 0, { type: "choose_flip", card_id: 0 });
    use(s, C.RC_COAL);
    while (s.flipWaiting) act(s, 0, { type: "choose_flip", card_id: 0 });
    equip(s, 3, C.BARREL);
    const before = s.players[3].equipment.length;
    if (s.getModes(0).some((m) => m.id === C.RC_CIRCUS)) {
      use(s, C.RC_CIRCUS);
      expect(s.players[3].equipment.length).toBe(before - 1);
    }
    expect(s.players.every((p) => p.hand.every((c) => !C.isRailcar(c.kind)))).toBe(true);
    const e = line();
    car(e, 0, C.RC_EXPRESS);
    give(e, 0, C.SALOON);
    use(e, C.RC_EXPRESS);
    expect([e.currentSeat, hand(e, 0), e.turnNumber]).toEqual([0, 2, 6]);
    car(e, 0, C.RC_EXPRESS);
    expect(e.getModes(0).some((m) => m.id === C.RC_EXPRESS)).toBe(false); // Not twice in a row.
  });
  test("the Ghost Car keeps you in the game, until it goes", () => {
    const s = line();
    const g = car(s, 1, C.RC_GHOST_CAR);
    s.damage(s.players[1], 4, 0);
    expect([s.players[1].alive, s.players[1].ghost, hand(s, 0)]).toEqual([true, "car", 0]); // No bounty.
    play(s, give(s, 0, C.SABOTAGE), 1, { target_card: g.id });
    expect(s.players[1].alive).toBe(false);
  });
  test("Cactus, Evaded!, Knife Revolver, Most Wanted, Next Stop", () => {
    const c = line();
    c.players[1].hp = 2;
    play(c, give(c, 0, C.SHOT), 1);
    top(c, "hearts");
    act(c, 1, { type: "respond", card_id: give(c, 1, C.CACTUS) });
    expect(c.players[1].hp).toBe(3);
    const e = line();
    const shot = give(e, 0, C.SHOT);
    play(e, shot, 1);
    act(e, 1, { type: "respond", card_id: give(e, 1, C.EVADED) });
    expect(e.players[1].hand.map((x) => x.id)).toEqual([shot]);
    for (const rank of [13, 5]) {
      const k = line([Ch.KIT_CARLSON]);
      top(k, "diamonds", rank);
      play(k, give(k, 0, C.KNIFE_REVOLVER), 1);
      take(k);
      expect([k.players[1].hp, hand(k, 0), k.canShootAgain(0)]).toEqual([3, rank === 13 ? 1 : 0, false]);
    }
    const m = line();
    top(m, "spades");
    top(m, "hearts");
    top(m, "hearts");
    top(m, "spades");
    top(m, "clubs"); // Drawn; then P0 flips Spades, P1 and P2 Hearts, P3 Spades.
    play(m, give(m, 0, C.MOST_WANTED));
    expect([hp(m), hand(m, 0)]).toEqual([[3, 4, 4, 3], 1]);
    const n = line();
    play(n, give(n, 0, C.NEXT_STOP));
    expect([n.trainPos, hand(n, 0)]).toEqual([3, 1]);
  });
  test("Switch, Train Robbery, Water Tower, Full Steam, Money Bag", () => {
    const w = line();
    const mine = equip(w, 0, C.DYNAMITE);
    const theirs = equip(w, 1, C.BARREL);
    play(w, give(w, 0, C.SWITCH), 1, { target_card: theirs.id });
    expect([w.players[0].equipment[0].id, w.players[1].equipment[0].id]).toEqual([theirs.id, mine.id]);
    const r = line();
    r.humanSeats = [1];
    equip(r, 1, C.BARREL);
    equip(r, 1, C.REPEATER);
    top(r, "clubs");
    play(r, give(r, 0, C.TRAIN_ROBBERY), 1);
    say(r, "Discard the Barrel");
    say(r, "Take a BANG!");
    expect([r.players[1].hp, has(r, 1, C.BARREL), r.players[1].weapon?.kind]).toEqual([3, false, C.REPEATER]);
    const t = line();
    play(t, give(t, 0, C.WATER_TOWER));
    expect(t.players[0].equipment.length).toBe(1);
    expect(t.turnLog.car).toBeUndefined();
    const f = line();
    f.humanSeats = [0];
    f.loco = "ironhorse";
    play(f, give(f, 0, C.FULL_STEAM));
    say(f, "twice");
    while (f.flipWaiting) say(f, f.flipWaiting.ask!.options.some((o) => o.label === "Take none") ? "Take none" : "Take the hit");
    expect(hp(f)).toEqual([2, 2, 2, 2]);
    const b = line();
    const bag = give(b, 0, C.MONEY_BAG);
    expect(b.applyAction(0, { type: "play", card_id: bag })).toContain("not a brown card");
    play(b, give(b, 0, C.STAGECOACH));
    play(b, bag);
    expect(hand(b, 0)).toBe(4);
  });
  test("Map, Refund, Strongbox, Dragoon", () => {
    const s = line();
    s.humanSeats = [1];
    equip(s, 1, C.MAP);
    const seen = s.deck[s.deck.length - 1].id;
    end(s);
    act(s, 1, { type: "choose_flip", card_id: 0 });
    expect(s.discardPile[s.discardPile.length - 1].id).toBe(seen);
    const r = line();
    equip(r, 1, C.REFUND);
    const saloon = give(r, 1, C.SALOON);
    play(r, give(r, 0, C.HEIST), 1);
    expect([hand(r, 1), r.players[1].hand.some((c) => c.id === saloon)]).toEqual([1, false]);
    const b = line();
    equip(b, 0, C.STRONGBOX);
    end(b);
    expect(hand(b, 0)).toBe(1);
    const d = line([Ch.KIT_CARLSON]);
    equip(d, 0, C.DRAGOON);
    play(d, give(d, 0, C.SHOT), 1);
    take(d);
    expect(d.canShootAgain(0)).toBe(true);
    play(d, give(d, 0, C.SHOT), 1);
    take(d);
    expect(d.canShootAgain(0)).toBe(false);
  });
  test("the characters", () => {
    const b = line([Ch.BENNY_BRAWLER]);
    [C.SHOT, C.SALOON, C.VOLLEY].forEach((k) => give(b, 0, k));
    b.humanSeats = [0];
    for (const kind of ["Observation Car", "Mail Car"]) {
      use(b, "train");
      say(b, kind);
      while (b.flipWaiting) act(b, 0, { type: "choose_flip", card_id: 0 });
    }
    expect(b.players[0].equipment.length).toBe(2);
    const e = line([PLAIN, Ch.EVAN_BABBIT]);
    e.humanSeats = [1];
    give(e, 1, C.SHOT, "clubs");
    play(e, give(e, 0, C.SHOT, "clubs"), 1);
    act(e, 1, { type: "choose_flip", card_id: 0 });
    expect(e.pending).toMatchObject({ attacker: 0, responder: 2 });
    const j = line([Ch.JIMMY_TEXAS]);
    end(j);
    expect(hand(j, 0)).toBe(1);
    const o = line([Ch.SANCHO]);
    use(o, "sancho");
    expect(o.players[0].equipment.length).toBe(1);
    expect(o.getModes(0).some((m) => m.id === "sancho" || m.id === "train")).toBe(false);
    const g = line([Ch.SGT_BLAZE]);
    g.humanSeats = [0];
    play(g, give(g, 0, C.VOLLEY));
    say(g, "P2");
    take(g);
    take(g);
    expect(hp(g)).toEqual([4, 3, 4, 3]);
    const h = line([PLAIN, Ch.SHADE_OCONNOR]);
    const old = give(h, 1, C.DYNAMITE);
    play(h, give(h, 0, C.NEXT_STOP));
    expect([hand(h, 1), h.players[1].hand[0].id === old]).toEqual([1, false]);
    const z = line([Ch.ZIPPY_ROY]);
    use(z, "zippy");
    expect(z.trainPos).toBe(3);
  });
});

describe("Shadow-Gunslingers", () => {
  const SHADOW = [C.SET_BASE, C.SET_SHADOW];
  test("an eliminated player plays each turn with 2 cards and no life points, and can still win", () => {
    const s = rig([], SHADOW);
    s.damage(s.players[1], 4, -1);
    end(s);
    expect([s.currentSeat, hand(s, 1), s.players[1].hp]).toEqual([1, 2, 0]);
    expect(s.distance(0, 2)).toBe(2); // In the game during their turn.
    end(s);
    expect([s.currentSeat, s.players[1].alive, s.distance(0, 2)]).toEqual([2, false, 1]);
  });
  test("a shadow doesn't keep the Outlaws in the game", () => {
    const s = rig([], SHADOW);
    s.damage(s.players[1], 4, -1);
    end(s);
    s.damage(s.players[2], 4, -1);
    s.damage(s.players[3], 4, -1);
    expect(s.winners).toBe(R.TEAM_LAW);
  });
  test("a shadow Renegade joins the side with more roles face up, the Outlaws on a tie", () => {
    const s = rig([], SHADOW, [R.WARDEN, R.DRIFTER, R.BANDIT, R.BANDIT, R.DEPUTY]);
    s.damage(s.players[1], 4, -1);
    end(s);
    expect(s.players[1].role).toBe(R.DEPUTY); // Only the Sheriff is face up.
    s.damage(s.players[2], 4, -1);
    end(s);
    end(s);
    for (let i = 0; i < 6 && s.currentSeat !== 1; i++) end(s);
    expect(s.players[1].role).toBe(R.BANDIT); // One each: a tie.
  });
});

test("every new card, character and event has its art, and a text where the card has room for one", () => {
  const art = "public/game";
  if (!existsSync(art)) return;
  const symbols = [C.TOMAHAWK, C.LAST_CALL, C.ACE_SLEEVE, C.BEER_KEG, C.CRATE, C.NIP, C.CARAVAN, C.CACTUS]; // Drawn, not written.
  for (const set of [C.SET_VALLEY, C.SET_ARMED, C.SET_TRAIN]) {
    for (const kind of Object.keys(C.CARDS).filter((k) => C.setOf(k) === set)) {
      expect(existsSync(`${art}/cards/${kind}.webp`), kind).toBe(true);
      expect(kind in CARD_TEXTS || symbols.includes(kind), kind).toBe(true);
    }
  }
  for (const id of Object.values(Ch.SET_CHARACTERS).flat()) expect(existsSync(`${art}/characters/${id}.webp`), id).toBe(true);
  for (const id of [C.SET_WILD_WEST, C.SET_VALLEY, C.SET_ARMED, C.SET_TRAIN].flatMap((s) => Ch.SET_CHARACTERS[s])) expect(id in CHARACTER_TEXTS, id).toBe(true);
  for (const id of [...Object.keys(C.STATIONS), ...Object.keys(C.LOCOMOTIVES)]) expect(existsSync(`${art}/train/${id}.webp`), id).toBe(true);
  for (const id of Object.keys(Ev.EVENTS)) expect(existsSync(`${art}/events/${id}.webp`) && id in EVENT_TEXTS, id).toBe(true);
});

test("bots finish games with every expansion, alone and together, and no card is lost", () => {
  const mixes = [...C.ALL_SETS.slice(1).map((s) => [C.SET_BASE, s]), EVERYTHING, C.ALL_SETS];
  for (const sets of mixes) {
    for (let g = 0; g < 6; g++) {
      const s = new GameState();
      s.setup(Array.from({ length: 4 + (g % 4) }, (_, i) => `B${i}`), 900 + g, false, sets);
      for (let k = 0; k < 5000 && !s.isOver(); k++) {
        const seat = s.getActorSeat();
        const a = chooseAction(s, seat);
        expect(s.applyAction(seat, a), `${JSON.stringify(a)} in ${sets}`).toBe("");
      }
      expect(s.isOver(), sets.join()).toBe(true);
      expect(s.totalCardCount()).toBe(C.deckSize(sets));
    }
  }
});
