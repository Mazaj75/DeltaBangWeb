// Rules tests. A port of game/tests/test_runner.gd: the same cases, in the same
// words, checked against the TypeScript engine. Run with `npm test`.

import { afterEach, describe, expect, test } from "vitest";
import * as C from "../src/shared/cards";
import * as Ch from "../src/shared/characters";
import * as R from "../src/shared/roles";
import { CHARACTER_TEXTS } from "../src/client/card_text";
import { logKind } from "../src/client/ui";
import * as F from "../src/shared/feats";
import { GameState, Phase, BANDIT_BOUNTY, MIN_PLAYERS, MAX_PLAYERS, type Action } from "../src/shared/game";
import { chooseAction } from "../src/shared/bot";
import { BOT_PACE, readingPace } from "../src/shared/room";

const SIMULATED_GAMES = 400;
const MAX_ACTIONS_PER_GAME = 5000;

let failures: string[] = [];
let checks = 0;

function check(condition: boolean, message: string): void {
  checks += 1;
  if (!condition) failures.push(message);
}

function checkOk(error: string, message: string): void {
  check(error === "", `${message} (engine said: ${error})`);
}

afterEach(() => {
  const found = failures;
  failures = [];
  expect(found).toEqual([]);
});

/** A fresh game with fixed roles and characters and empty hands. Every card stays accounted for. */
/** The phase, read fresh (TypeScript narrows a property after an assignment). */
const phaseOf = (s: GameState): string => s.phase;

function rig(roles: string[], characters: string[] = [], sets: string[] = [C.SET_BASE]): GameState {
  const names = roles.map((_, i) => `P${i}`);
  const state = new GameState();
  state.setup(names, 12345, false, sets);
  roles.forEach((role, seat) => {
    const p = state.players[seat];
    p.role = role;
    p.character = seat < characters.length ? characters[seat] : Ch.SID_KETCHUM;
    p.maxHp = 4;
    p.hp = 4;
    p.alive = true;
    state.discardPile.push(...p.hand, ...p.equipment);
    if (p.weapon) state.discardPile.push(p.weapon);
    p.hand = [];
    p.equipment = [];
    p.weapon = null;
  });
  state.discardPile.push(...state.kitLook);
  state.kitLook = [];
  state.currentSeat = 0;
  state.phase = Phase.PLAY;
  state.shotsThisTurn = 0;
  state.pending = {};
  state.pendingQueue = [];
  return state;
}

/** Moves a card of `kind` from the deck or discard pile into a player's hand. */
function give(state: GameState, seat: number, kind: string): number {
  for (const pile of [state.deck, state.discardPile]) {
    const i = pile.findIndex((c) => c.kind === kind);
    if (i !== -1) {
      const card = pile.splice(i, 1)[0];
      state.players[seat].hand.push(card);
      return card.id;
    }
  }
  throw new Error(`No ${kind} left to give`);
}

function play(state: GameState, seat: number, cardId: number, target = -1, targetCard = -1): string {
  return state.applyAction(seat, { type: "play", card_id: cardId, target, target_card: targetCard });
}

function respond(state: GameState, seat: number, cardId = -1): string {
  return state.applyAction(seat, { type: "respond", card_id: cardId });
}

function setCard(state: GameState, fromTop: number, suit: string, rank = 7): void {
  const card = state.deck[state.deck.length - 1 - fromTop];
  card.suit = suit;
  card.rank = rank;
}

function equip(state: GameState, seat: number, kind: string) {
  const id = give(state, seat, kind);
  const card = state.takeCard(state.players[seat].hand, id)!;
  state.players[seat].equipment.push(card);
  return card;
}

/** Puts a green card in front of a player as if it was played last turn. */
function readyGreen(state: GameState, seat: number, kind: string) {
  const card = equip(state, seat, kind);
  card.turn = state.turnNumber - 1;
  return card;
}

function useGreen(state: GameState, seat: number, cardId: number, target = -1, targetCard = -1): string {
  return state.applyAction(seat, { type: "use_green", card_id: cardId, target, target_card: targetCard });
}

function setSuitInHand(state: GameState, seat: number, cardId: number, suit: string): void {
  for (const card of state.players[seat].hand) if (card.id === cardId) card.suit = suit;
}

const FOUR = [R.WARDEN, R.BANDIT, R.BANDIT, R.DRIFTER];
const BOTH = [C.SET_BASE, C.SET_DODGE_CITY];
const GOLD = [C.SET_BASE, C.SET_GOLD_RUSH];
const LEG = [C.SET_BASE, C.SET_LEGENDS];

describe("base game", () => {
  test("deck", () => {
    const deck = C.buildDeck();
    check(deck.length === C.deckSize(), "deck has every copy");
    for (const card of deck) check(C.exists(card.kind), `card kind ${card.kind} exists`);
    check(new Set(deck.map((c) => c.id)).size === deck.length, "card ids are unique");
  });

  test("setup", () => {
    for (let count = MIN_PLAYERS; count <= MAX_PLAYERS; count++) {
      const names = Array.from({ length: count }, (_, i) => `P${i}`);
      const state = new GameState();
      checkOk(state.setup(names, 99 + count), `setup with ${count} players`);
      for (const p of state.players) {
        const expected = Ch.baseHp(p.character) + (p.role === R.WARDEN ? 1 : 0);
        check(p.maxHp === expected && p.hp === expected, "starting health is correct");
      }
      const roles = state.players.map((p) => p.role).sort();
      check(JSON.stringify(roles) === JSON.stringify(R.lineup(count).sort()), `roles match the ${count}-player line-up`);
      check(state.players[state.currentSeat].role === R.WARDEN, "the Sheriff goes first");
      check(state.totalCardCount() === C.deckSize(), "no cards lost during setup");
      const warden = state.players[state.currentSeat];
      if (state.phase === Phase.DRAW) check(warden.hand.length === warden.hp, "the Sheriff waits to draw");
      else check(warden.hand.length >= warden.hp + 2, "the Sheriff drew for their first turn");
    }
  });

  test("setup rejects bad counts", () => {
    check(new GameState().setup(["a", "b", "c"]) !== "", "3 players is rejected");
    check(new GameState().setup(["a", "b", "c", "d", "e", "f", "g", "h"]) !== "", "8 players is rejected");
  });

  test("distance", () => {
    const state = rig([R.WARDEN, R.DEPUTY, R.BANDIT, R.BANDIT, R.DRIFTER]);
    check(state.distance(0, 1) === 1, "neighbour is at distance 1");
    check(state.distance(0, 4) === 1, "distance wraps around the table");
    check(state.distance(0, 2) === 2, "two seats away is distance 2");
    check(state.distance(0, 3) === 2, "shortest way around is used");
    const mustang = give(state, 1, C.MUSTANG);
    state.currentSeat = 1;
    checkOk(play(state, 1, mustang), "equip a Mustang");
    check(state.distance(0, 1) === 2, "Mustang adds 1 to the distance others see");
    check(state.distance(1, 0) === 1, "Mustang does not change how its owner sees others");
    state.players[0].character = Ch.ROSE_DOOLAN;
    check(state.distance(0, 1) === 1, "Rose Doolan sees 1 closer");
    state.players[3].character = Ch.PAUL_REGRET;
    check(state.distance(0, 3) === 2, "Paul Regret +1 and Rose Doolan -1 cancel out");
    state.players[4].alive = false;
    check(state.distance(0, 3) === 1, "dead players don't count toward distance");
  });

  test("shot and dodge", () => {
    const state = rig(FOUR);
    const shot = give(state, 0, C.SHOT);
    const dodge = give(state, 1, C.DODGE);
    check(play(state, 0, shot, 2) !== "", "can't shoot someone out of range");
    checkOk(play(state, 0, shot, 1), "shoot a neighbour");
    check(state.phase === Phase.RESPOND, "a shot waits for a response");
    check(state.getActorSeat() === 1, "the target must respond");
    check(dodge in state.getOptions(1), "the Mancato! is offered to the target");
    checkOk(respond(state, 1, dodge), "dodge");
    check(state.players[1].hp === 4, "a dodged shot does no damage");
    check(state.phase === Phase.PLAY && state.getActorSeat() === 0, "play returns to the shooter");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("shot hits", () => {
    const state = rig(FOUR);
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "shoot");
    checkOk(respond(state, 1), "take the hit");
    check(state.players[1].hp === 3, "the hit costs 1 health");
  });

  test("one shot per turn", () => {
    const state = rig(FOUR);
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "first shot");
    checkOk(respond(state, 1), "take the hit");
    const second = give(state, 0, C.SHOT);
    check(play(state, 0, second, 1) !== "", "a second shot is refused");
    check(!(second in state.getOptions(0)), "the second shot is not offered");
    const repeater = give(state, 0, C.REPEATER);
    checkOk(play(state, 0, repeater), "equip the Volcanic");
    checkOk(play(state, 0, second, 1), "the Volcanic allows another shot");
  });

  test("Slab needs two dodges", () => {
    const state = rig(FOUR, [Ch.SLAB_THE_KILLER]);
    const first = give(state, 1, C.DODGE);
    const second = give(state, 1, C.DODGE);
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "Slab shoots");
    checkOk(respond(state, 1, first), "first dodge");
    check(state.phase === Phase.RESPOND, "one Mancato! is not enough against Slab");
    checkOk(respond(state, 1, second), "second dodge");
    check(state.phase === Phase.PLAY && state.players[1].hp === 4, "two Mancato! stop Slab");
  });

  test("Birra saves from death", () => {
    const state = rig(FOUR);
    state.players[1].hp = 1;
    give(state, 1, C.TONIC);
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "shoot");
    checkOk(respond(state, 1), "take the hit");
    check(state.players[1].alive && state.players[1].hp === 1, "the Birra is drunk automatically");
    check(state.players[1].hand.length === 0, "the Birra was used up");
  });

  test("bandit bounty", () => {
    const state = rig(FOUR);
    state.players[1].hp = 1;
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "shoot");
    checkOk(respond(state, 1), "take the fatal hit");
    check(!state.players[1].alive, "the Outlaw is out");
    check(state.players[0].hand.length === BANDIT_BOUNTY, "the killer collects the bounty");
    check(state.getView(0).players[1].role === R.BANDIT, "a dead player's role is revealed");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("Sheriff kills Deputy", () => {
    const state = rig([R.WARDEN, R.DEPUTY, R.BANDIT, R.BANDIT, R.DRIFTER]);
    state.players[1].hp = 1;
    give(state, 0, C.DODGE);
    checkOk(play(state, 0, give(state, 0, C.MUSTANG)), "equip");
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "shoot the deputy");
    checkOk(respond(state, 1), "deputy is hit");
    const warden = state.players[0];
    check(warden.hand.length === 0 && warden.equipment.length === 0, "the Sheriff loses every card");
  });

  test("Outlaws win", () => {
    const state = rig(FOUR);
    state.currentSeat = 1;
    state.players[0].hp = 1;
    checkOk(play(state, 1, give(state, 1, C.SHOT), 0), "outlaw shoots the sheriff");
    checkOk(respond(state, 0), "sheriff is hit");
    check(state.isOver() && state.winners === R.TEAM_BANDITS, "the Outlaws win");
    check(state.getActorSeat() === -1, "nobody acts after the game ends");
    check(state.applyAction(1, { type: "end_turn" }) !== "", "no actions after the game ends");
    check(state.getView(0).players[3].role === R.DRIFTER, "all roles are revealed at the end");
  });

  test("Renegade wins", () => {
    const state = rig(FOUR);
    state.players[1].alive = false;
    state.players[2].alive = false;
    state.currentSeat = 3;
    state.players[0].hp = 1;
    checkOk(play(state, 3, give(state, 3, C.SHOT), 0), "renegade shoots the sheriff");
    checkOk(respond(state, 0), "sheriff is hit");
    check(state.winners === R.TEAM_DRIFTER, "the Renegade wins when last standing");
  });

  test("law wins", () => {
    const state = rig(FOUR);
    state.players[2].alive = false;
    state.players[3].alive = false;
    state.players[1].hp = 1;
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "sheriff shoots the last outlaw");
    checkOk(respond(state, 1), "outlaw is hit");
    check(state.winners === R.TEAM_LAW, "the law wins");
  });

  test("Gatling asks everyone", () => {
    const state = rig(FOUR);
    const dodge = give(state, 2, C.DODGE);
    checkOk(play(state, 0, give(state, 0, C.VOLLEY)), "fire a Gatling!");
    check(state.getActorSeat() === 1, "seat 1 answers first");
    checkOk(respond(state, 1), "seat 1 is hit");
    check(state.getActorSeat() === 2, "then seat 2");
    checkOk(respond(state, 2, dodge), "seat 2 dodges");
    check(state.getActorSeat() === 3, "then seat 3");
    checkOk(respond(state, 3), "seat 3 is hit");
    check(state.phase === Phase.PLAY && state.getActorSeat() === 0, "back to the shooter");
    check(state.players[0].hp === 4, "the shooter is not hit");
    check(state.players[1].hp === 3 && state.players[2].hp === 4 && state.players[3].hp === 3, "damage is right");
  });

  test("Duello alternates", () => {
    const state = rig(FOUR);
    const a = give(state, 0, C.SHOT);
    const b = give(state, 2, C.SHOT);
    checkOk(play(state, 0, give(state, 0, C.STANDOFF), 2), "start a duel");
    check(state.getActorSeat() === 2, "the target answers first");
    checkOk(respond(state, 2, b), "target fires");
    check(state.getActorSeat() === 0, "now the challenger must fire");
    checkOk(respond(state, 0, a), "challenger fires");
    check(state.getActorSeat() === 2, "back to the target");
    checkOk(respond(state, 2), "target backs down");
    check(state.players[2].hp === 3 && state.players[0].hp === 4, "the one who backs down is hit");
    check(state.shotsThisTurn === 0, "duel shots don't use up your turn's shot");
  });

  test("attacker dies in a Duello", () => {
    const state = rig(FOUR);
    state.currentSeat = 1;
    state.players[1].hp = 1;
    const shot = give(state, 3, C.SHOT);
    checkOk(play(state, 1, give(state, 1, C.STANDOFF), 3), "outlaw challenges the renegade");
    checkOk(respond(state, 3, shot), "renegade fires");
    checkOk(respond(state, 1), "outlaw backs down and dies");
    check(!state.players[1].alive, "the challenger is out");
    check(state.currentSeat === 2 && state.phase === Phase.PLAY, "the turn passes on");
  });

  test("Panico and Cat Balou", () => {
    const state = rig(FOUR);
    const carbine = give(state, 1, C.CARBINE);
    state.currentSeat = 1;
    checkOk(play(state, 1, carbine), "equip a Schofield");
    state.currentSeat = 0;
    checkOk(play(state, 0, give(state, 0, C.HEIST), 1, carbine), "steal the Schofield");
    check(state.players[1].weapon === null, "the Schofield is gone");
    check(state.players[0].hand.some((c) => c.id === carbine), "the thief holds it");
    const sabotage = give(state, 0, C.SABOTAGE);
    check(play(state, 0, sabotage, 2) !== "", "can't Cat Balou a player with no cards");
    give(state, 2, C.DODGE);
    checkOk(play(state, 0, sabotage, 2), "Cat Balou a random hand card");
    check(state.players[2].hand.length === 0, "the card was discarded");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("discard phase", () => {
    const state = rig(FOUR);
    state.players[0].hp = 2;
    const ids = [0, 1, 2, 3].map(() => give(state, 0, C.DODGE));
    checkOk(state.applyAction(0, { type: "end_turn" }), "end turn with too many cards");
    check(state.phase === Phase.DISCARD, "must discard first");
    check(state.cardsToDiscard() === 2, "two cards over the limit");
    check(state.applyAction(0, { type: "end_turn" }) !== "", "can't skip discarding");
    checkOk(state.applyAction(0, { type: "discard", card_id: ids[0] }), "discard one");
    check(state.phase === Phase.DISCARD, "still one to go");
    checkOk(state.applyAction(0, { type: "discard", card_id: ids[1] }), "discard two");
    check(state.currentSeat === 1 && state.phase === Phase.PLAY, "next player's turn");
    check(state.players[1].hand.length === 2, "the next player drew 2");
  });

  test("views hide secrets", () => {
    const state = rig(FOUR);
    give(state, 2, C.DODGE);
    const view = state.getView(1);
    check(view.players[0].role === R.WARDEN, "the Sheriff is public");
    check(view.players[1].role === R.BANDIT, "you know your own role");
    check(view.players[2].role === "", "other roles are hidden");
    check(view.players[2].hand_count === 1, "hand sizes are public");
    check(!("hand" in view.players[2]), "other hands are not sent");
    check(Object.keys(view.options).length === 0, "no options when it is not your move");
    const spectator = state.getView(-1);
    check(spectator.hand.length === 0 && spectator.players[1].role === "", "spectators see nothing secret");
  });

  test("rejects out of turn", () => {
    const state = rig(FOUR);
    const shot = give(state, 1, C.SHOT);
    check(play(state, 1, shot, 0) !== "", "can't play on someone else's turn");
    check(state.applyAction(0, { type: "bogus" }) !== "", "unknown actions are refused");
    check(play(state, 0, 9999) !== "", "can't play a card you don't hold");
    const dodge = give(state, 0, C.DODGE);
    check(play(state, 0, dodge) !== "", "can't play a Mancato! on your own turn");
  });

  test("character pick", () => {
    const state = new GameState();
    checkOk(state.setup(["A", "B", "C", "D", "E", "F", "G"], 777, true), "setup that waits for character picks");
    check(state.phase === Phase.CHOOSE_CHARACTER, "the game waits for everyone to choose");
    check(state.getActorSeat() === -1, "nobody acts alone while choosing");
    const all: string[] = [];
    for (const p of state.players) {
      check(p.offers.length === Ch.OFFERS_PER_PLAYER, "each player gets two offers");
      check(p.character === "" && p.hand.length === 0, "nothing is dealt before the choice");
      for (const offer of p.offers) {
        check(!all.includes(offer), "no character is offered twice in one game");
        all.push(offer);
      }
    }
    check(state.applyAction(0, { type: "end_turn" }) !== "", "no moves before the characters are chosen");
    check(state.pickCharacter(0, "not_a_character") !== "", "a character that was not offered is refused");
    const first = state.players[0].offers[1];
    checkOk(state.pickCharacter(0, first), "a player picks one of their offers");
    check(state.pickCharacter(0, first) !== "", "a player can only pick once");
    check(state.getView(0).offers.length === 0, "the offers are cleared once picked");
    check(state.getView(1).offers.length === 2, "your own offers are sent to you");
    check(state.getView(0).players[1].character === "", "others don't see your pick until the game starts");
    check(state.getView(2).players[0].character === "", "your pick is hidden until all have chosen");
    state.pickDefaults();
    check(state.phase !== Phase.CHOOSE_CHARACTER, "the game starts once everyone has picked");
    check(state.players[0].character === first, "the chosen character is kept");
    check(state.totalCardCount() === C.deckSize(), "no cards lost in the pick");
    for (const p of state.players) {
      check(p.maxHp === Ch.baseHp(p.character) + (p.role === R.WARDEN ? 1 : 0), "health follows the character");
      check(p.hp === p.maxHp, "everyone starts at full health");
    }
  });
});

describe("characters", () => {
  test("draw phase choices", () => {
    const state = rig(FOUR, [Ch.JESSE_JONES]);
    state.phase = Phase.DRAW;
    check(state.getActorSeat() === 0, "the draw phase belongs to the current player");
    const labels = state.getDrawChoices(0);
    check(labels.length >= 1 && labels[0].type === "draw_deck", "the deck is always an option");
    give(state, 1, C.DODGE);
    check(state.getDrawChoices(0).length === 2, "Jesse can draw from a player who has cards");
    const before = state.players[0].hand.length;
    checkOk(state.applyAction(0, { type: "draw_hand", target: 1 }), "Jesse draws from another player's hand");
    check(state.players[0].hand.length === before + 2, "one card from them plus one from the deck");
    check(phaseOf(state) === Phase.PLAY, "the turn goes on to play");
    check(state.totalCardCount() === C.deckSize(), "no cards lost drawing");

    const pedro = rig(FOUR, [Ch.PEDRO_RAMIREZ]);
    pedro.phase = Phase.DRAW;
    pedro.deck.push(...pedro.discardPile);
    pedro.discardPile = [];
    check(pedro.applyAction(0, { type: "draw_discard" }) !== "", "the discard pile can be empty");
    pedro.discardPile.push(pedro.deck.pop()!);
    const top = pedro.discardPile[pedro.discardPile.length - 1];
    checkOk(pedro.applyAction(0, { type: "draw_discard" }), "Pedro draws from the discard pile");
    check(pedro.players[0].hand.includes(top), "the top discard is the first card Pedro draws");
    check(pedro.totalCardCount() === C.deckSize(), "no cards lost drawing from the discard");
  });

  test("Black Jack draws extra", () => {
    const state = rig(FOUR, [Ch.BLACK_JACK]);
    setCard(state, 0, "spades");
    setCard(state, 1, "hearts");
    setCard(state, 2, "clubs");
    state.drawTurnCards(state.players[0]);
    check(state.players[0].hand.length === 3, "a Heart as the second card gets one more card");
    const noExtra = rig(FOUR, [Ch.BLACK_JACK]);
    setCard(noExtra, 0, "clubs");
    setCard(noExtra, 1, "spades");
    noExtra.drawTurnCards(noExtra.players[0]);
    check(noExtra.players[0].hand.length === 2, "a Spade as the second card draws no extra");
    check(noExtra.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("Kit Carlson looks at three", () => {
    const state = rig(FOUR, [Ch.KIT_CARLSON]);
    const d = state.deck;
    const top3 = [d[d.length - 1].id, d[d.length - 2].id, d[d.length - 3].id];
    state.beginDraw(state.players[0]);
    check(state.phase === Phase.DRAW && state.kitLook.length === 3, "Kit looks at three cards");
    check(state.getView(0).kit_look.length === 3, "only Kit sees the three cards");
    check(state.getView(1).kit_look.length === 0, "nobody else sees them");
    checkOk(state.applyAction(0, { type: "kit_take", card_id: top3[1] }), "Kit takes the second card");
    check(state.phase === Phase.DRAW, "Kit still takes a second card");
    checkOk(state.applyAction(0, { type: "kit_take", card_id: top3[2] }), "Kit takes the third card");
    check(state.phase === Phase.PLAY, "Kit has taken two cards");
    check(state.players[0].hand.length === 2, "Kit holds the two cards he took");
    check(state.kitLook.length === 0 && state.deck[state.deck.length - 1].id === top3[0], "the rest goes back on top of the deck");
    check(state.totalCardCount() === C.deckSize(), "no cards lost in the look");
  });

  test("Jail skips a turn", () => {
    const state = rig(FOUR);
    check(!state.getValidTargets(1, C.JAIL).includes(0), "a Jail can't go on the Sheriff");
    const jail = give(state, 0, C.JAIL);
    checkOk(play(state, 0, jail, 1), "the Sheriff puts a Jail on an Outlaw");
    check(state.players[1].hasEquipment(C.JAIL), "the Jail is in front of the Outlaw");
    check(!state.getValidTargets(0, C.JAIL).includes(1), "nobody puts a second Jail on the same player");
    setCard(state, 0, "spades");
    checkOk(state.applyAction(0, { type: "end_turn" }), "the Sheriff ends the turn");
    check(state.currentSeat === 2, "the jailed player's turn is skipped");
    check(!state.players[1].hasEquipment(C.JAIL), "the Jail is discarded");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("Dynamite explodes or passes", () => {
    const state = rig(FOUR);
    checkOk(play(state, 0, give(state, 0, C.DYNAMITE)), "the Sheriff puts Dynamite in front of himself");
    setCard(state, 0, "spades", 5);
    state.currentSeat = 0;
    state.startTurn();
    check(state.players[0].hp === 1, "a Spade from 2 to 9 explodes for 3 health");
    check(!state.players[0].hasEquipment(C.DYNAMITE), "the exploded Dynamite is gone");
    check(state.totalCardCount() === C.deckSize(), "no cards lost in the explosion");

    const passing = rig(FOUR);
    checkOk(play(passing, 0, give(passing, 0, C.DYNAMITE)), "the Sheriff holds Dynamite");
    setCard(passing, 0, "hearts", 5);
    passing.currentSeat = 0;
    passing.startTurn();
    check(passing.players[0].hp === 4, "a safe card does not hurt");
    check(passing.players[1].hasEquipment(C.DYNAMITE), "and the Dynamite passes to the next player");
  });

  test("Lucky Duke keeps the better flip", () => {
    const state = rig(FOUR, [Ch.LUCKY_DUKE]);
    setCard(state, 0, "spades", 9);
    setCard(state, 1, "hearts", 3);
    const flipped = state.judge(state.players[0], C.JAIL);
    check(flipped?.suit === "hearts", "Lucky Duke keeps the Heart when the first flip is not");
    check(state.totalCardCount() === C.deckSize(), "both flipped cards are discarded and counted");
  });

  test("Jourdonnais barrel", () => {
    const state = rig(FOUR, [Ch.WILLY_THE_KID, Ch.JOURDONNAIS]);
    setCard(state, 0, "hearts");
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "a Bang! at Jourdonnais");
    check(state.phase === Phase.PLAY, "a Heart on his Barrel makes the Bang! miss");
    setCard(state, 0, "clubs");
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "a second Bang!, the Barrel fails");
    check(state.phase === Phase.RESPOND, "without a Heart he must dodge");
  });

  test("Calamity Janet swaps", () => {
    const state = rig(FOUR, [Ch.CALAMITY_JANET]);
    checkOk(play(state, 0, give(state, 0, C.DODGE), 1), "Calamity Janet plays a Mancato! as a Bang!");
    check(state.phase === Phase.RESPOND, "so it waits for an answer");
    checkOk(respond(state, 1, give(state, 1, C.DODGE)), "a real Mancato! answers it");
    check(state.phase === Phase.PLAY, "and the Bang! is over");
    const victim = rig(FOUR, [Ch.WILLY_THE_KID, Ch.CALAMITY_JANET]);
    checkOk(play(victim, 0, give(victim, 0, C.SHOT), 1), "Willy the Kid shoots at Calamity Janet");
    checkOk(respond(victim, 1, give(victim, 1, C.SHOT)), "she answers with a Bang!");
    check(victim.phase === Phase.PLAY, "which stops the Bang!");
    check(victim.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("Sid Ketchum heals any time", () => {
    const state = rig(FOUR, [Ch.WILLY_THE_KID, Ch.SID_KETCHUM]);
    state.players[1].hp = 2;
    const a = give(state, 1, C.DODGE);
    const b = give(state, 1, C.TONIC);
    check(state.applyAction(1, { type: "sid_heal", card_ids: [a, a] }) !== "", "the two cards must differ");
    checkOk(state.applyAction(1, { type: "sid_heal", card_ids: [a, b] }), "Sid discards two cards out of turn");
    check(state.players[1].hp === 3 && state.players[1].hand.length === 0, "and regains 1 health");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
    check(state.applyAction(0, { type: "sid_heal", card_ids: [0, 1] }) !== "", "only Sid can use the ability");
  });

  test("Suzy refills her hand", () => {
    const state = rig(FOUR, [Ch.WILLY_THE_KID, Ch.SUZY_LAFAYETTE]);
    check(state.players[1].hand.length === 0, "Suzy starts with an empty hand");
    state.continueAfterAction();
    check(state.players[1].hand.length === 1, "Suzy draws a card when her hand is empty");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("Vulture Sam takes cards", () => {
    const state = rig(FOUR, [Ch.WILLY_THE_KID, Ch.WILLY_THE_KID, Ch.VULTURE_SAM]);
    give(state, 1, C.DODGE);
    give(state, 1, C.TONIC);
    state.eliminate(state.players[1], 0);
    check(state.players[1].hand.length === 0, "the eliminated player's hand is empty");
    check(state.players[2].hand.length === 2, "Vulture Sam takes all of their cards");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("Willy the Kid shoots twice", () => {
    const state = rig(FOUR, [Ch.WILLY_THE_KID]);
    state.shotsThisTurn = 1;
    check(state.canShootAgain(0), "Willy the Kid may shoot again");
    const plain = rig(FOUR, [Ch.SID_KETCHUM]);
    plain.shotsThisTurn = 1;
    check(!plain.canShootAgain(0), "everyone else shoots once");
  });

  test("Barrel turns a shot", () => {
    const state = rig(FOUR);
    equip(state, 1, C.BARREL);
    setCard(state, 0, "hearts");
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "a Bang! at the Barrel");
    check(state.phase === Phase.PLAY, "a Heart on the Barrel makes the Bang! miss");
    state.shotsThisTurn = 0;
    setCard(state, 0, "clubs");
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "a second Bang!, no Heart");
    check(state.phase === Phase.RESPOND, "without a Heart the Outlaw must dodge");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("Slab and Barrel", () => {
    const state = rig(FOUR, [Ch.SLAB_THE_KILLER]);
    equip(state, 1, C.BARREL);
    setCard(state, 0, "hearts");
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "Slab shoots at a player with a Barrel");
    check(state.phase === Phase.RESPOND, "the Barrel's Heart is one Mancato!, so one more is needed");
    checkOk(respond(state, 1, give(state, 1, C.DODGE)), "a Mancato! for the rest");
    check(state.phase === Phase.PLAY, "and the Bang! is over");
  });

  test("Gatling and Barrels", () => {
    const state = rig(FOUR);
    equip(state, 1, C.BARREL);
    setCard(state, 0, "hearts");
    checkOk(play(state, 0, give(state, 0, C.VOLLEY)), "the Sheriff fires a Gatling");
    check(state.getActorSeat() === 2, "the Outlaw with a Barrel is skipped when it shows a Heart");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");
  });

  test("General Store", () => {
    const state = rig(FOUR, [Ch.WILLY_THE_KID, Ch.SID_KETCHUM, Ch.BART_CASSIDY, Ch.KIT_CARLSON]);
    checkOk(play(state, 0, give(state, 0, C.EMPORIO)), "the Sheriff opens the General Store");
    check(state.phase === Phase.RESPOND && state.getActorSeat() === 0, "starting with the player who opened it");
    check(state.pending.cards.length === 4, "one card is revealed per living player");
    check(state.getView(2).pending.cards.length === 4, "everyone sees the revealed cards");
    check(state.applyAction(0, { type: "respond", card_id: -1 }) !== "", "a player can't back out of the General Store");
    const order: number[] = [];
    while (state.phase === Phase.RESPOND) {
      const seat = state.getActorSeat();
      checkOk(state.applyAction(seat, { type: "take_revealed", card_id: state.pending.cards[0].id }), "a player takes a revealed card");
      order.push(seat);
      check(state.totalCardCount() === C.deckSize(), "no cards lost in the General Store");
    }
    check(JSON.stringify(order) === "[0,1,2,3]", "each living player takes one, in turn order");
    check(state.phase === Phase.PLAY && state.players[3].hand.length === 1, "the store closes and the cards are in hand");
  });

  test("weapon ranges", () => {
    check(C.weaponRange(C.REPEATER) === 1, "Volcanic has range 1");
    check(C.weaponRange(C.CARBINE) === 2, "Schofield has range 2");
    check(C.weaponRange(C.RIFLE) === 3, "Remington has range 3");
    check(C.weaponRange(C.REVOLVER_CARBINE) === 4, "Rev. Carabine has range 4");
    check(C.weaponRange(C.LONG_RIFLE) === 5, "Winchester has range 5");
    check(C.deckSize() === 80, "the deck is the 80 cards of the base game");
  });
});

describe("rules checked against the official BANG! FAQ", () => {
  test("Slab the Killer: only his BANG! cards need two Mancato!", () => {
    // FAQ Q19: a Gatling played by Slab the Killer needs only one Missed!.
    const g = rig(FOUR, [Ch.SLAB_THE_KILLER]);
    const dodge = give(g, 1, C.DODGE);
    checkOk(play(g, 0, give(g, 0, C.VOLLEY)), "Slab fires a Gatling!");
    check(g.pending.dodges_left === 1, "one Mancato! answers his Gatling!");
    checkOk(respond(g, 1, dodge), "a single Mancato!");
    check(g.getActorSeat() === 2, "and the Gatling! moves on to the next player");

    // Dodge City FAQ Q04: Punch, Knife, Springfield, Howitzer, Pepperbox, Derringer need one.
    const punch = rig(FOUR, [Ch.SLAB_THE_KILLER], BOTH);
    checkOk(play(punch, 0, give(punch, 0, C.PUNCH), 1), "Slab punches");
    check(punch.pending.dodges_left === 1, "one Mancato! answers his Punch");

    const shot = rig(FOUR, [Ch.SLAB_THE_KILLER]);
    checkOk(play(shot, 0, give(shot, 0, C.SHOT), 1), "Slab plays a BANG! card");
    check(shot.pending.dodges_left === 2, "his BANG! card still needs two");
  });

  test("a Barrel is a draw!: Lucky Duke flips two cards for it", () => {
    const state = rig(FOUR, [Ch.WILLY_THE_KID, Ch.LUCKY_DUKE]);
    equip(state, 1, C.BARREL);
    setCard(state, 0, "spades");
    setCard(state, 1, "hearts");
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "a BANG! at Lucky Duke with a Barrel");
    check(state.phase === Phase.PLAY, "the second card, a Heart, makes the BANG! miss");
    check(state.totalCardCount() === C.deckSize(), "both flipped cards are discarded");
    const shown = state.getView(1).draws;
    check(shown.length === 1 && shown[0].cards.length === 2 && shown[0].good, "the table shows both cards");

    const plain = rig(FOUR, [Ch.WILLY_THE_KID, Ch.SID_KETCHUM]);
    equip(plain, 1, C.BARREL);
    setCard(plain, 0, "spades");
    setCard(plain, 1, "hearts");
    checkOk(play(plain, 0, give(plain, 0, C.SHOT), 1), "the same BANG! at someone else with a Barrel");
    check(plain.phase === Phase.RESPOND, "everyone else flips one card only");
  });

  test("Sid Ketchum can discard two cards to survive a lethal hit", () => {
    const state = rig(FOUR, [Ch.WILLY_THE_KID, Ch.SID_KETCHUM]);
    state.players[1].hp = 1;
    give(state, 1, C.STAGECOACH);
    give(state, 1, C.MUSTANG);
    checkOk(play(state, 0, give(state, 0, C.SHOT), 1), "a BANG! at Sid on his last life point");
    checkOk(respond(state, 1), "Sid takes the hit");
    check(state.players[1].alive && state.players[1].hp === 1, "he discards two cards and stays in the game");
    check(state.players[1].hand.length === 0, "the two cards are gone");
    check(state.totalCardCount() === C.deckSize(), "no cards lost");

    const short = rig(FOUR, [Ch.WILLY_THE_KID, Ch.SID_KETCHUM]);
    short.players[1].hp = 1;
    give(short, 1, C.STAGECOACH);
    checkOk(play(short, 0, give(short, 0, C.SHOT), 1), "a BANG! at Sid with one card");
    checkOk(respond(short, 1), "Sid takes the hit");
    check(!short.players[1].alive, "with fewer than two cards he is out");
  });
});

describe("Dodge City", () => {
  test("deck", () => {
    check(C.deckSize(BOTH) === C.deckSize() + 40, "Dodge City adds 40 cards to the base 80");
    const kinds = new Set(C.buildDeck(BOTH).map((c) => c.kind));
    for (const k of [C.SOMBRERO, C.DERRINGER, C.HIDEOUT, C.BINOCULAR, C.PONY_EXPRESS]) check(kinds.has(k), `the deck has a ${k}`);
    check(Ch.pool([C.SET_BASE]).length === 16, "the base game has 16 characters");
    check(Ch.pool(BOTH).length === 31, "Dodge City adds its 15 characters");
    check(!Ch.pool([C.SET_BASE]).includes(Ch.APACHE_KID), "Dodge City characters need their set");
    const state = new GameState();
    checkOk(state.setup(["A", "B", "C", "D", "E", "F", "G"], 4242, false, BOTH), "setup with Dodge City");
    check(state.totalCardCount() === C.deckSize(BOTH), "no cards lost with both sets");
    for (const p of state.players) check(Ch.pool(BOTH).includes(p.character), "every character comes from the chosen sets");
  });

  test("Belle Star and Apache Kid", () => {
    const state = rig(FOUR, [Ch.BELLE_STAR]);
    equip(state, 1, C.MUSTANG);
    check(state.distance(0, 1) === 1, "on Belle Star's turn, the Mustang in front of another player does nothing");
    state.currentSeat = 1;
    check(state.distance(0, 1) === 2, "on any other turn the Mustang counts");

    const apache = rig(FOUR, [Ch.WILLY_THE_KID, Ch.APACHE_KID]);
    const shot = give(apache, 0, C.SHOT);
    setSuitInHand(apache, 0, shot, "diamonds");
    check(play(apache, 0, shot, 1) !== "", "a Diamonds Bang! can't target Apache Kid");
    setSuitInHand(apache, 0, shot, "clubs");
    checkOk(play(apache, 0, shot, 1), "a Clubs Bang! can target him");
    check(apache.phase === Phase.RESPOND, "and he must answer it");
    checkOk(respond(apache, 1, give(apache, 1, C.DODGE)), "he dodges as usual");

    const gatling = rig(FOUR, [Ch.WILLY_THE_KID, Ch.APACHE_KID]);
    const volley = give(gatling, 0, C.VOLLEY);
    setSuitInHand(gatling, 0, volley, "diamonds");
    checkOk(play(gatling, 0, volley), "a Diamonds Gatling is played");
    check(!gatling.pendingQueue.includes(1) && (gatling.pending.responder ?? -1) !== 1, "the Gatling skips Apache Kid");

    const duel = rig(FOUR, [Ch.WILLY_THE_KID, Ch.APACHE_KID]);
    const standoff = give(duel, 0, C.STANDOFF);
    setSuitInHand(duel, 0, standoff, "diamonds");
    checkOk(play(duel, 0, standoff, 1), "a Duello! with a Diamonds card can still challenge Apache Kid");
  });

  test("Dodge City characters", () => {
    const sean = rig(FOUR, [Ch.SEAN_MALLORY]);
    sean.players[0].hp = 3;
    for (let i = 0; i < 8; i++) sean.players[0].hand.push(sean.deck.pop()!);
    checkOk(sean.applyAction(0, { type: "end_turn" }), "Sean Mallory ends his turn with 8 cards at 3 health");
    check(sean.phase !== Phase.DISCARD, "and he keeps them: his limit is 10");

    const joe = rig(FOUR, [Ch.TEQUILA_JOE]);
    joe.players[0].hp = 1;
    checkOk(play(joe, 0, give(joe, 0, C.TONIC)), "Tequila Joe drinks a Birra");
    check(joe.players[0].hp === 3, "a Birra regains 2 health for Tequila Joe");

    const pete = rig(FOUR, [Ch.PIXIE_PETE]);
    let before = pete.players[0].hand.length;
    pete.drawTurnCards(pete.players[0]);
    check(pete.players[0].hand.length === before + 3, "Pixie Pete draws 3 cards");

    const bill = rig(FOUR, [Ch.BILL_NOFACE]);
    bill.players[0].hp = 2;
    before = bill.players[0].hand.length;
    bill.drawTurnCards(bill.players[0]);
    check(bill.players[0].hand.length === before + 3, "Bill Noface draws 1 card plus 1 per injury");

    const greg = rig(FOUR, [Ch.WILLY_THE_KID, Ch.GREG_DIGGER]);
    greg.players[1].hp = 2;
    greg.eliminate(greg.players[3], 0);
    check(greg.players[1].hp === 4, "Greg Digger regains 2 when another character is eliminated");

    const herb = rig(FOUR, [Ch.WILLY_THE_KID, Ch.WILLY_THE_KID, Ch.HERB_HUNTER]);
    before = herb.players[2].hand.length;
    herb.eliminate(herb.players[3], 0);
    check(herb.players[2].hand.length === before + 2, "Herb Hunter draws 2 when another character is eliminated");
    check(herb.totalCardCount() === C.deckSize(), "no cards lost");

    const molly = rig(FOUR, [Ch.WILLY_THE_KID, Ch.MOLLY_STARK]);
    checkOk(play(molly, 0, give(molly, 0, C.SHOT), 1), "a Bang! at Molly Stark");
    before = molly.players[1].hand.length + 1;
    checkOk(respond(molly, 1, give(molly, 1, C.DODGE)), "Molly answers with a Mancato!");
    check(molly.players[1].hand.length === before - 1 + 1, "playing a Mancato! out of turn draws her a card");

    const elena = rig(FOUR, [Ch.WILLY_THE_KID, Ch.ELENA_FUENTE]);
    checkOk(play(elena, 0, give(elena, 0, C.SHOT), 1), "a Bang! at Elena Fuente");
    checkOk(respond(elena, 1, give(elena, 1, C.STAGECOACH)), "Elena answers with a card that is not a Mancato!");
    check(elena.phase === Phase.PLAY, "which stops the Bang!");
  });

  test("green cards", () => {
    const sombrero = rig(FOUR, [], BOTH);
    const card = equip(sombrero, 1, C.SOMBRERO);
    card.turn = sombrero.turnNumber;
    checkOk(play(sombrero, 0, give(sombrero, 0, C.SHOT), 1), "a Bang! at the player with a new Sombrero");
    check(sombrero.applyAction(1, { type: "respond", card_id: card.id }) !== "", "the Sombrero can't be used the turn it was played");
    card.turn = sombrero.turnNumber - 1;
    checkOk(sombrero.applyAction(1, { type: "respond", card_id: card.id }), "from the next turn the Sombrero is a Mancato!");
    check(sombrero.phase === Phase.PLAY, "and it stops the Bang!");

    const der = rig(FOUR, [], BOTH);
    const gun = equip(der, 0, C.DERRINGER);
    gun.turn = der.turnNumber;
    const handBefore = der.players[0].hand.length;
    check(der.applyAction(0, { type: "use_green", card_id: gun.id, target: 1 }) !== "", "not on the turn it was played");
    gun.turn = der.turnNumber - 1;
    check(der.applyAction(0, { type: "use_green", card_id: gun.id, target: 2 }) !== "", "only at distance 1");
    checkOk(der.applyAction(0, { type: "use_green", card_id: gun.id, target: 1 }), "the Derringer fires at distance 1");
    check(der.phase === Phase.RESPOND && der.getActorSeat() === 1, "the target must answer");
    check(der.players[0].hand.length === handBefore + 1, "and the shooter draws a card");
    check(der.totalCardCount() === C.deckSize(BOTH), "no cards lost");

    const lenses = rig(FOUR, [], BOTH);
    equip(lenses, 2, C.HIDEOUT);
    check(lenses.distance(0, 2) === 3, "Hideout: others view you 1 farther");
    equip(lenses, 0, C.BINOCULAR);
    check(lenses.distance(0, 1) === 1, "Binocular: you view others 1 closer (never below 1)");

    const pony = rig(FOUR, [], BOTH);
    const ponyCard = give(pony, 0, C.PONY_EXPRESS);
    checkOk(play(pony, 0, ponyCard), "the Pony Express is put in play");
    check(pony.players[0].hand.length === 0 && useGreen(pony, 0, ponyCard) !== "", "a green card waits for the next turn");
    pony.players[0].equipment[0].turn = pony.turnNumber - 1;
    checkOk(useGreen(pony, 0, ponyCard), "then it is used");
    check(pony.players[0].hand.length === 3 && pony.players[0].equipment.length === 0, "and draws 3 cards");
  });

  test("active characters", () => {
    const chuck = rig(FOUR, [Ch.CHUCK_WENGAM], BOTH);
    const before = chuck.players[0].hand.length;
    checkOk(chuck.applyAction(0, { type: "chuck_draw" }), "Chuck Wengam loses a point to draw");
    check(chuck.players[0].hp === 3 && chuck.players[0].hand.length === before + 2, "and draws 2 cards");
    chuck.players[0].hp = 1;
    check(chuck.applyAction(0, { type: "chuck_draw" }) !== "", "never his last life point");

    const jose = rig(FOUR, [Ch.JOSE_DELGADO], BOTH);
    const blue = give(jose, 0, C.BINOCULAR);
    const green = give(jose, 0, C.SOMBRERO);
    const size = jose.players[0].hand.length;
    check(jose.applyAction(0, { type: "jose_draw", card_id: green }) !== "", "a green card can't be discarded for this");
    checkOk(jose.applyAction(0, { type: "jose_draw", card_id: blue }), "a blue card is discarded");
    check(jose.players[0].hand.length === size - 1 + 2, "and draws 2");

    const doc = rig(FOUR, [Ch.DOC_HOLYDAY], BOTH);
    const a = give(doc, 0, C.DODGE);
    const b = give(doc, 0, C.TONIC);
    checkOk(doc.applyAction(0, { type: "holyday_bang", card_ids: [a, b], target: 1 }), "Doc Holyday's BANG! at distance 1");
    check(doc.phase === Phase.RESPOND && doc.getActorSeat() === 1, "the target must answer it");
    check(doc.applyAction(1, { type: "respond", card_id: -1 }) === "", "the target can take the hit");
    const c = give(doc, 0, C.DODGE);
    const d = give(doc, 0, C.DODGE);
    check(doc.applyAction(0, { type: "holyday_bang", card_ids: [c, d], target: 1 }) !== "", "once a turn");

    const apache = rig(FOUR, [Ch.DOC_HOLYDAY, Ch.APACHE_KID], BOTH);
    const e = give(apache, 0, C.DODGE);
    const f = give(apache, 0, C.TONIC);
    setSuitInHand(apache, 0, e, "diamonds");
    setSuitInHand(apache, 0, f, "diamonds");
    check(apache.applyAction(0, { type: "holyday_bang", card_ids: [e, f], target: 1 }) !== "", "Apache Kid needs one card that isn't Diamonds");

    const vera = rig(FOUR, [Ch.VERA_CUSTER, Ch.PIXIE_PETE], BOTH);
    vera.players[0].hand = [];
    vera.beginDraw(vera.players[0]);
    check(vera.phase === Phase.DRAW, "Vera waits to copy a character");
    checkOk(vera.applyAction(0, { type: "vera_copy", target: 1 }), "Vera copies Pixie Pete");
    check(vera.players[0].hand.length === 3 && vera.phase === Phase.PLAY, "and draws 3, as Pixie Pete does");

    const pat = rig(FOUR, [Ch.PAT_BRENNAN], BOTH);
    equip(pat, 2, C.MUSTANG);
    pat.players[0].hand = [];
    pat.beginDraw(pat.players[0]);
    check(pat.phase === Phase.DRAW, "Pat Brennan chooses how to draw");
    const mustangId = pat.players[2].equipment[0].id;
    checkOk(pat.applyAction(0, { type: "draw_play", target: 2, card_id: mustangId }), "Pat takes the Mustang from play");
    check(pat.players[0].hand.length === 1 && pat.players[2].equipment.length === 0, "one card, and it came from play");
    check(pat.totalCardCount() === C.deckSize(BOTH), "no cards lost");
  });

  test("Brawl and Tequila", () => {
    const brawl = rig(FOUR, [], BOTH);
    const card = give(brawl, 0, C.BRAWL);
    check(brawl.applyAction(0, { type: "play", card_id: card }) !== "", "a Brawl needs a second card to discard");
    const extra = give(brawl, 0, C.TONIC);
    give(brawl, 1, C.DODGE);
    const barrel = equip(brawl, 2, C.BARREL);
    checkOk(brawl.applyAction(0, { type: "play", card_id: card, extra_card_id: extra }), "the Brawl is played");
    check(brawl.phase === Phase.RESPOND && brawl.getActorSeat() === 0, "the attacker picks each card to discard");
    check(brawl.pending.victim === 1, "starting with the player on his left");
    checkOk(brawl.applyAction(0, { type: "brawl_take", card_id: -1 }), "a random card from the first player's hand");
    check(brawl.pending.victim === 2, "then the next player");
    checkOk(brawl.applyAction(0, { type: "brawl_take", card_id: barrel.id }), "the Barrel from play");
    check(brawl.phase === Phase.PLAY, "the Brawl is over");
    check(brawl.totalCardCount() === C.deckSize(BOTH), "no cards lost");

    const tequila = rig(FOUR, [], BOTH);
    tequila.players[0].hp = 2;
    const t = give(tequila, 0, C.TEQUILA_CARD);
    const t2 = give(tequila, 0, C.DODGE);
    checkOk(tequila.applyAction(0, { type: "play", card_id: t, target: 0, extra_card_id: t2 }), "a Tequila for yourself");
    check(tequila.players[0].hp === 3, "regains 1 health");
  });

  test("Canteen, Hat, Whisky, Springfield", () => {
    const canteen = rig(FOUR, [], BOTH);
    canteen.players[0].hp = 2;
    const can = equip(canteen, 0, C.CANTEEN);
    can.turn = canteen.turnNumber;
    check(canteen.applyAction(0, { type: "use_green", card_id: can.id }) !== "", "the Canteen waits for the next turn");
    can.turn = canteen.turnNumber - 1;
    checkOk(canteen.applyAction(0, { type: "use_green", card_id: can.id }), "the Canteen is used from the next turn");
    check(canteen.players[0].hp === 3, "and regains 1 health");

    const hat = rig(FOUR, [], BOTH);
    const hatCard = equip(hat, 1, C.TEN_GALLON_HAT);
    hatCard.turn = hat.turnNumber - 1;
    checkOk(play(hat, 0, give(hat, 0, C.SHOT), 1), "a Bang! at the player with a Ten Gallon Hat");
    checkOk(hat.applyAction(1, { type: "respond", card_id: hatCard.id }), "the Ten Gallon Hat is a Mancato!");
    check(hat.phase === Phase.PLAY, "and it stops the Bang!");

    const whisky = rig(FOUR, [], BOTH);
    whisky.players[0].hp = 1;
    const w = give(whisky, 0, C.WHISKY);
    const spare = give(whisky, 0, C.DODGE);
    check(whisky.applyAction(0, { type: "play", card_id: w }) !== "", "Whisky needs another card to discard");
    checkOk(whisky.applyAction(0, { type: "play", card_id: w, extra_card_id: spare }), "Whisky, discarding another card");
    check(whisky.players[0].hp === 3, "regains 2 health");

    const rifle = rig(FOUR, [], BOTH);
    const sp = give(rifle, 0, C.SPRINGFIELD);
    const extra = give(rifle, 0, C.TONIC);
    checkOk(rifle.applyAction(0, { type: "play", card_id: sp, target: 1, extra_card_id: extra }), "Springfield at the player in range");
    check(rifle.phase === Phase.RESPOND && rifle.getActorSeat() === 1, "the target must answer the BANG!");
    check(rifle.shotsThisTurn === 0, "and it does not use up the turn's one BANG! card");
  });

  test("Bible and Dodge", () => {
    const bible = rig(FOUR, [], BOTH);
    const card = equip(bible, 1, C.BIBLE);
    card.turn = bible.turnNumber;
    checkOk(play(bible, 0, give(bible, 0, C.SHOT), 1), "a Bang! at the player with a Bible");
    check(bible.applyAction(1, { type: "respond", card_id: card.id }) !== "", "the Bible waits for the next turn");
    card.turn = bible.turnNumber - 1;
    const before = bible.players[1].hand.length;
    checkOk(bible.applyAction(1, { type: "respond", card_id: card.id }), "from the next turn it is a Mancato!");
    check(bible.phase === Phase.PLAY, "and it stops the Bang!");
    check(bible.players[1].hand.length === before + 1, "after the Mancato! the player draws a card");
    check(bible.totalCardCount() === C.deckSize(BOTH), "no cards lost");

    const dodge = rig(FOUR, [], BOTH);
    checkOk(play(dodge, 0, give(dodge, 0, C.SHOT), 1), "a Bang! at the player with a Dodge");
    const dodgeId = give(dodge, 1, C.SCHIVATA);
    const b2 = dodge.players[1].hand.length;
    checkOk(respond(dodge, 1, dodgeId), "the Dodge is a Mancato!");
    check(dodge.players[1].hand.length === b2 - 1 + 1, "and the player draws a card afterwards");
  });

  test("Howitzer", () => {
    const h = rig(FOUR, [], BOTH);
    checkOk(useGreen(h, 0, readyGreen(h, 0, C.HOWITZER).id), "the Howitzer is fired");
    check(h.phase === Phase.RESPOND && h.getActorSeat() === 1, "the next player must answer");
    checkOk(respond(h, 1, give(h, 1, C.DODGE)), "one Mancato! answers it");
    check(h.getActorSeat() === 2, "then the next player is asked");
    check(h.shotsThisTurn === 0, "the Howitzer is not a BANG! card");
  });

  test("Conestoga, Rag Time, Pepperbox", () => {
    const rag = rig(FOUR, [], BOTH);
    give(rag, 2, C.DODGE);
    const ragId = give(rag, 0, C.RAG_TIME);
    const spare = give(rag, 0, C.TONIC);
    check(rag.getValidTargets(0, C.RAG_TIME).includes(2), "Rag Time reaches a player at distance 2");
    checkOk(rag.applyAction(0, { type: "play", card_id: ragId, target: 2, target_card: -1, extra_card_id: spare }), "Rag Time, discarding another card");
    check(rag.players[0].hand.length === 1, "the thief takes the card from the victim's hand");
    check(rag.players[2].hand.length === 0, "the victim lost it");
    check(rag.totalCardCount() === C.deckSize(BOTH), "no cards lost");

    const wagon = rig(FOUR, [], BOTH);
    const con = equip(wagon, 0, C.CONESTOGA);
    con.turn = wagon.turnNumber;
    give(wagon, 2, C.SHOT);
    check(wagon.applyAction(0, { type: "use_green", card_id: con.id, target: 2 }) !== "", "the Conestoga waits for the next turn");
    con.turn = wagon.turnNumber - 1;
    checkOk(wagon.applyAction(0, { type: "use_green", card_id: con.id, target: 2 }), "from the next turn it takes a card at distance 2");
    check(wagon.players[0].hand.length === 1 && wagon.players[2].hand.length === 0, "the card moved to the user");

    const pep = rig(FOUR, [], BOTH);
    checkOk(useGreen(pep, 0, readyGreen(pep, 0, C.PEPPERBOX).id, 1), "the Pepperbox fires at the neighbour");
    check(pep.phase === Phase.RESPOND && pep.getActorSeat() === 1 && pep.shotsThisTurn === 0, "the target must answer; the BANG! is not counted");
  });

  test("Can Can", () => {
    const can = rig(FOUR, [], BOTH);
    const card = readyGreen(can, 0, C.CAN_CAN);
    give(can, 2, C.DODGE);
    check(can.greenTargets(0, card).includes(2), "Can Can reaches any player");
    checkOk(useGreen(can, 0, card.id, 2), "Can Can on a player two seats away");
    check(can.players[2].hand.length === 0, "that player discards a card");
    check(can.totalCardCount() === C.deckSize(BOTH), "no cards lost");
  });

  test("Punch, Knife, Buffalo Rifle, Iron Plate", () => {
    const punch = rig(FOUR, [], BOTH);
    check(punch.getValidTargets(0, C.PUNCH).length === 2, "Punch reaches only the two neighbours");
    checkOk(play(punch, 0, give(punch, 0, C.PUNCH), 1), "a Punch at distance 1");
    check(punch.phase === Phase.RESPOND && punch.shotsThisTurn === 0, "it is not a BANG! card");

    const knife = rig(FOUR, [], BOTH);
    const blade = equip(knife, 0, C.KNIFE);
    blade.turn = knife.turnNumber - 1;
    check(knife.applyAction(0, { type: "use_green", card_id: blade.id, target: 2 }) !== "", "the Knife only reaches distance 1");
    checkOk(knife.applyAction(0, { type: "use_green", card_id: blade.id, target: 1 }), "the Knife at a neighbour");

    const rifle = rig(FOUR, [], BOTH);
    const gun = equip(rifle, 0, C.BUFFALO_RIFLE);
    gun.turn = rifle.turnNumber - 1;
    checkOk(rifle.applyAction(0, { type: "use_green", card_id: gun.id, target: 2 }), "the Buffalo Rifle reaches any distance");

    const plate = rig(FOUR, [], BOTH);
    const iron = equip(plate, 1, C.IRON_PLATE);
    iron.turn = plate.turnNumber;
    checkOk(play(plate, 0, give(plate, 0, C.SHOT), 1), "a Bang! at the Iron Plate holder");
    check(plate.applyAction(1, { type: "respond", card_id: iron.id }) !== "", "the Iron Plate waits for the next turn");
    iron.turn = plate.turnNumber - 1;
    checkOk(plate.applyAction(1, { type: "respond", card_id: iron.id }), "from the next turn it cancels the Bang!");
  });

  test("3 and 8 player games", () => {
    const three = new GameState();
    checkOk(three.setup(["A", "B", "C"], 555, false, BOTH), "a 3-player game with Dodge City");
    check(JSON.stringify(three.players.map((p) => p.role).sort()) === JSON.stringify([R.BANDIT, R.DEPUTY, R.DRIFTER]), "the 3-player roles");
    check(three.players[three.currentSeat].role === R.DEPUTY, "the Deputy takes the first turn");
    check(three.getView(0).players[1].role !== "", "all roles are revealed in the 3-player game");
    check(new GameState().setup(["A", "B", "C"]) !== "", "3 players is refused without Dodge City");
    const eight = new GameState();
    checkOk(eight.setup(["1", "2", "3", "4", "5", "6", "7", "8"], 556, false, BOTH), "an 8-player game with Dodge City");
    check(eight.players.filter((p) => p.role === R.DRIFTER).length === 2, "the 8-player game has two Renegades");
    check(eight.totalCardCount() === C.deckSize(BOTH), "no cards lost in the 8-player game");
  });

  test("3 player wins", () => {
    const renegade = rig([R.DEPUTY, R.BANDIT, R.DRIFTER], [], BOTH);
    renegade.threePlayer = true;
    renegade.eliminate(renegade.players[1], 2);
    check(renegade.isOver() && renegade.winners === R.DRIFTER, "the Renegade wins by eliminating the Outlaw");
    check(renegade.players[2].hand.length >= 3, "and drew the reward");
    const deputy = rig([R.DEPUTY, R.BANDIT, R.DRIFTER], [], BOTH);
    deputy.threePlayer = true;
    deputy.eliminate(deputy.players[1], 0);
    check(!deputy.isOver(), "the Deputy's goal is the Renegade, so the game goes on");
    deputy.eliminate(deputy.players[2], 0);
    check(deputy.isOver() && deputy.winners === R.DEPUTY, "last one standing: the Deputy wins");
    const last = rig([R.DEPUTY, R.BANDIT, R.DRIFTER], [], BOTH);
    last.threePlayer = true;
    last.eliminate(last.players[2], 1);
    check(!last.isOver(), "the Outlaw's goal is the Deputy, so the game goes on");
    last.eliminate(last.players[0], 1);
    check(last.isOver() && last.winners === R.BANDIT, "the Outlaw is the last one standing and wins");
  });

  test("bot games at 3 and 8 players", () => {
    for (let game = 0; game < 40; game++) {
      const count = game % 2 === 0 ? 3 : 8;
      const state = new GameState();
      checkOk(state.setup(Array.from({ length: count }, (_, i) => `Bot${i}`), 7000 + game, false, BOTH), `setup with ${count} players`);
      let actions = 0;
      while (!state.isOver() && actions < MAX_ACTIONS_PER_GAME) {
        const seat = state.getActorSeat();
        const error = state.applyAction(seat, chooseAction(state, seat));
        if (error !== "") {
          check(false, `${count}-player game ${game}: refused: ${error}`);
          break;
        }
        actions++;
      }
      check(state.isOver(), `${count}-player game ${game} finished`);
      check(state.totalCardCount() === C.deckSize(BOTH), `${count}-player game ${game} lost no cards`);
    }
  });
});

function putInMarket(state: GameState, idx: number, kind: string): void {
  state.equipDeck.push(...state.equipMarket.splice(0)); // It may be face up already.
  const i = state.equipDeck.findIndex((c) => c.kind === kind);
  const card = state.equipDeck.splice(i, 1)[0];
  for (let at = 0; at < 3; at++) state.equipMarket.push(state.equipDeck.pop()!);
  state.equipDeck.push(state.equipMarket[idx]);
  state.equipMarket[idx] = card;
}

function putInFront(state: GameState, seat: number, kind: string) {
  const i = state.equipDeck.findIndex((c) => c.kind === kind);
  const card = state.equipDeck.splice(i, 1)[0];
  state.players[seat].equipment.push(card);
  return card;
}

describe("Gold Rush", () => {
  test("economy", () => {
    const state = new GameState();
    checkOk(state.setup(["A", "B", "C", "D"], 808, false, GOLD), "setup with Gold Rush");
    check(state.equipMarket.length === 3 && state.equipDeck.length === 21, "three cards face up, 21 in the deck");
    check(state.goldHeap === 30, "the heap starts with 30 nuggets");
    check(state.totalCardCount() === C.deckSize(GOLD), "no cards lost with Gold Rush");
    const r = rig(FOUR, [], GOLD);
    checkOk(play(r, 0, give(r, 0, C.SHOT), 1), "a Bang! at a neighbour");
    checkOk(respond(r, 1, -1), "the neighbour takes it");
    check(r.players[0].gold === 1 && r.goldHeap === 29, "the shooter takes one nugget for the wound");
  });

  test("equipment", () => {
    const shop = rig(FOUR, [], GOLD);
    shop.players[0].gold = 4;
    shop.players[1].hp = 2;
    putInMarket(shop, 0, C.GR_SHOT);
    checkOk(shop.applyAction(0, { type: "gr_buy", index: 0, target: 1 }), "buy a Shot for another player");
    check(shop.players[0].gold === 3 && shop.players[1].hp === 3, "it costs 1 and heals the chosen player");
    check(shop.equipDeck[0].kind === C.GR_SHOT, "the brown card goes to the bottom of the deck");
    check(shop.totalCardCount() === C.deckSize(GOLD), "no cards lost");

    const force = rig(FOUR, [], GOLD);
    force.players[0].gold = 4;
    const lucky = putInFront(force, 1, C.GR_LUCKY_CHARM);
    checkOk(force.applyAction(0, { type: "gr_force", target: 1, card_id: lucky.id }), "force a discard");
    check(force.players[0].gold === 0 && force.players[1].equipment.length === 0, "costs 3 + 1 and removes the card");

    const corsa = rig(FOUR, [], GOLD);
    corsa.players[0].gold = 5;
    corsa.players[0].hp = 1;
    putInMarket(corsa, 0, C.GR_CORSA);
    const turnBefore = corsa.turnNumber;
    checkOk(corsa.applyAction(0, { type: "gr_buy", index: 0 }), "buy the Gold Rush: the turn ends at once");
    check(corsa.players[0].hp === corsa.players[0].maxHp, "regains all life points");
    check(corsa.currentSeat === 0 && corsa.turnNumber === turnBefore + 1, "the same player plays another turn");

    const pick = rig(FOUR, [], GOLD);
    putInFront(pick, 0, C.GR_PICKAXE);
    const before = pick.players[0].hand.length;
    pick.beginDraw(pick.players[0]);
    check(pick.players[0].hand.length === before + 3, "the Pickaxe adds a card to phase 1");

    const belt = rig(FOUR, [], GOLD);
    putInFront(belt, 0, C.GR_GUN_BELT);
    check(belt.handLimit(belt.players[0]) === 8, "the Gun Belt sets the hand limit to 8");

    const madam = rig(FOUR, [Ch.SID_KETCHUM, Ch.MADAM_YTO], GOLD);
    const handMadam = madam.players[1].hand.length;
    madam.players[0].hp = 2;
    checkOk(play(madam, 0, give(madam, 0, C.TONIC)), "a Birra is played");
    check(madam.players[1].hand.length === handMadam + 1, "Madam Yto draws a card");

    const calumet = rig(FOUR, [], GOLD);
    putInFront(calumet, 1, C.GR_CALUMET);
    const diamond = give(calumet, 0, C.SHOT);
    setSuitInHand(calumet, 0, diamond, "diamonds");
    check(calumet.applyAction(0, { type: "play", card_id: diamond, target: 1 }) !== "", "a Diamonds Bang! can't target the Calumet holder");

    const wanted = rig(FOUR, [], GOLD);
    putInFront(wanted, 3, C.GR_WANTED);
    const draws = wanted.players[0].hand.length;
    wanted.eliminate(wanted.players[3], 0);
    check(wanted.players[0].gold === 1 && wanted.players[0].hand.length === draws + 2, "the Wanted pays 2 cards and a nugget");
    check(wanted.totalCardCount() === C.deckSize(GOLD), "no cards lost");

    const simeon = rig(FOUR, [Ch.WILLY_THE_KID, Ch.SIMEON_PICOS], GOLD);
    checkOk(play(simeon, 0, give(simeon, 0, C.SHOT), 1), "a Bang! at Simeon");
    checkOk(respond(simeon, 1, -1), "Simeon takes it");
    check(simeon.players[1].gold === 1, "Simeon takes a nugget for the point he loses");

    const luzena = rig(FOUR, [Ch.PRETTY_LUZENA], GOLD);
    luzena.players[0].gold = 2;
    putInMarket(luzena, 0, C.GR_SHOT);
    checkOk(luzena.applyAction(0, { type: "gr_buy", index: 0, target: 0 }), "Luzena buys a Shot");
    check(luzena.players[0].gold === 2, "the discount makes the Shot free");
  });
});

function legendsRig(revealed: string[], deckTop: string[] = []): GameState {
  const state = rig(FOUR, [], LEG);
  for (const p of state.players) p.fame = 5;
  state.featRevealed = revealed.map((kind) => ({ kind, tokens: {} }));
  state.featDeck = [...deckTop];
  state.featDiscard = [];
  return state;
}

function endTurnsUntil(state: GameState, seat: number): void {
  let guard = 0;
  while (state.currentSeat !== seat && !state.isOver() && guard < 20) {
    state.applyAction(state.currentSeat, { type: "end_turn" });
    guard++;
  }
}

function featActionsOf(state: GameState, seat: number, type: string): Action[] {
  return state.getActions(seat).filter((a) => a.type === type);
}

describe("Legends", () => {
  test("legend characters", () => {
    const ids = Ch.legendIds();
    check(ids.length === 16, "16 legendary characters");
    let withLegend = 0;
    for (const id of ids) {
      check(Ch.LEGEND_CHARACTERS[id].text !== "", `${id} has a normal-side text`);
      if (Ch.LEGEND_CHARACTERS[id].legend) withLegend++;
    }
    check(withLegend === 10, "10 legend sides are in the rulebook");
    check(Ch.LEGEND_CHARACTERS.legend_el_gringo.hp === 3, "El Gringo has 3 life points");
    check(Ch.pool(LEG).length === 16, "Legends is played with its own 16");
  });

  test("legend abilities", () => {
    const suzy = rig(FOUR, [Ch.LEGEND_SUZY_LAFAYETTE], LEG);
    suzy.players[0].hand.push(suzy.deck.pop()!);
    suzy.continueAfterAction();
    check(suzy.players[0].hand.length === 2, "Legend Suzy draws back up to 2 cards");
    const sid = rig(FOUR, [Ch.SID_KETCHUM], LEG);
    sid.continueAfterAction();
    check(sid.players[0].hand.length === 0, "the base Sid Ketchum does not get that");
    const bart = rig(FOUR, [Ch.LEGEND_BART_CASSIDY], LEG);
    bart.damage(bart.players[0], 1, 1);
    check(bart.players[0].hand.length === 2 && bart.players[0].hp === 3, "Legend Bart draws 2 cards when hit");
    const cal = rig(FOUR, [Ch.LEGEND_CALAMITY_JANET], LEG);
    check(cal.countsAs(cal.players[0], C.TONIC, C.DODGE), "a Birra answers a BANG! for legend Calamity Janet");
    check(cal.countsAs(cal.players[0], C.MUSTANG, C.DODGE), "so does a Mustang");
    const mustang = give(cal, 0, C.MUSTANG);
    checkOk(cal.applyAction(0, { type: "calamity_bang", card_id: mustang, target: 1 }), "any card can be a BANG!");
    check(cal.phase === Phase.RESPOND && cal.shotsThisTurn === 1, "and it is the BANG! of the turn");
    check(!sid.countsAs(sid.players[0], C.TONIC, C.DODGE), "the base Sid Ketchum still needs a Mancato!");
  });

  test("legend draws", () => {
    const luck = rig(FOUR, [Ch.LEGEND_LUCKY_DUKE], LEG);
    const total = luck.totalCardCount();
    const handBefore = luck.players[0].hand.length;
    const discardsBefore = luck.discardPile.length;
    luck.judge(luck.players[0], C.JAIL);
    check(luck.players[0].hand.length === handBefore + 1 && luck.discardPile.length === discardsBefore + 1, "Legend Lucky Duke keeps one of his two flips on his own turn");
    check(luck.totalCardCount() === total, "no cards lost");
    const pedro = rig(FOUR, [Ch.LEGEND_PEDRO_RAMIREZ], LEG);
    pedro.players[0].hand = [];
    pedro.discardPile.push({ id: 900050, kind: C.SHOT, suit: "spades", rank: 9 });
    pedro.beginDraw(pedro.players[0]);
    check(pedro.players[0].hand.length === 3 && pedro.players[0].hand[2].id === 900050, "Legend Pedro draws 3, the last from the discard pile");
    check(pedro.phase === Phase.PLAY, "Legend Pedro has no draw choice");
  });

  test("legend distances, Slab, Willy, Vulture", () => {
    const paul = rig(FOUR, [Ch.SID_KETCHUM, Ch.LEGEND_PAUL_REGRET], LEG);
    check(paul.distance(0, 1) === 2, "others see Legend Paul Regret at distance +1");
    const rose = rig(FOUR, [Ch.LEGEND_ROSE_DOOLAN], LEG);
    check(rose.distance(0, 2) === 1 && rose.distance(0, 1) === 1, "Legend Rose Doolan sees everyone at distance 1");
    const s = rig(FOUR, [Ch.LEGEND_SLAB_THE_KILLER, Ch.SID_KETCHUM], LEG);
    checkOk(play(s, 0, give(s, 0, C.SHOT), 1), "Legend Slab the Killer shoots");
    check(s.players[1].hp === 3 && s.phase === Phase.PLAY, "the BANG! cannot be canceled");
    const willy = rig(FOUR, [Ch.LEGEND_WILLY_THE_KID], LEG);
    check(willy.abilityOf(willy.players[0]) === Ch.WILLY_THE_KID, "Legend Willy plays as Willy");
    const vulture = rig(FOUR, [Ch.LEGEND_VULTURE_SAM], LEG);
    check(vulture.abilityOf(vulture.players[0]) === Ch.VULTURE_SAM, "Legend Vulture Sam plays as Vulture Sam");
  });

  test("legend Sid, Kit, Jesse, El Gringo", () => {
    const sid = rig(FOUR, [Ch.LEGEND_SID_KETCHUM, Ch.SID_KETCHUM], LEG);
    sid.players[0].hp = 2;
    give(sid, 0, C.TONIC);
    give(sid, 0, C.DODGE);
    checkOk(sid.sidHeal(0, [sid.players[0].hand[0].id, sid.players[0].hand[1].id]), "Legend Sid discards 2 cards to gain 1 life");
    check(sid.players[0].freeBang, "gaining life gives a free BANG!");
    checkOk(play(sid, 0, give(sid, 0, C.SHOT), 1), "the first BANG! of the turn");
    checkOk(respond(sid, 1, -1), "the target takes the first BANG!");
    check(sid.players[0].freeBang, "the first BANG! doesn't use the free one");
    checkOk(sid.applyAction(0, { type: "legend_bang", target: 1 }), "the free BANG! needs no card");
    check(!sid.players[0].freeBang && sid.players[0].freeBangUsed, "the free BANG! is used once");

    const kit = rig(FOUR, [Ch.LEGEND_KIT_CARLSON], LEG);
    kit.players[0].hand = [];
    kit.beginDraw(kit.players[0]);
    check(kit.players[0].hand.length === 3 && kit.phase === Phase.DRAW, "Legend Kit Carlson draws 3 and may give one away");
    checkOk(kit.applyAction(0, { type: "legend_kit_give", card_id: kit.players[0].hand[0].id, target: 1 }), "give one away");
    check(kit.players[0].hand.length === 2 && kit.players[1].hand.length === 1 && kit.phase === Phase.PLAY, "the card changes hands");

    const jesse = rig(FOUR, [Ch.LEGEND_JESSE_JONES], LEG);
    jesse.players[0].hand = [];
    const taken = give(jesse, 1, C.SHOT);
    jesse.beginDraw(jesse.players[0]);
    check(jesse.phase === Phase.DRAW, "Legend Jesse Jones looks at another hand");
    check(jesse.applyAction(0, { type: "legend_jesse_take", target: 1, card_id: taken }) !== "", "he picks whose hand to look at first");
    checkOk(jesse.applyAction(0, { type: "legend_jesse_look", target: 1 }), "look at one hand");
    checkOk(jesse.applyAction(0, { type: "legend_jesse_take", target: 1, card_id: taken }), "take the card from that hand");
    check(jesse.players[0].hand.length === 2 && jesse.players[1].hand.length === 0, "one from the hand, one from the deck");

    const g = rig(FOUR, [Ch.SID_KETCHUM, Ch.LEGEND_EL_GRINGO], LEG);
    give(g, 0, C.TONIC);
    checkOk(play(g, 0, give(g, 0, C.SHOT), 1), "a BANG! at El Gringo");
    checkOk(respond(g, 1, -1), "El Gringo takes the hit");
    const kinds = g.players[1].hand.map((c) => c.kind);
    check(kinds.includes(C.TONIC) && kinds.includes(C.SHOT) && kinds.length === 2, "Legend El Gringo draws the hitter's card and the card that hit him");
  });

  test("Feats: perform", () => {
    const off = rig(FOUR);
    check(featActionsOf(off, 0, "feat_perform").length === 0 && featActionsOf(off, 0, "feat_boast").length === 0, "no Feat actions without Legends");
    const setup = new GameState();
    setup.setup(["A", "B", "C", "D"], 808, false, LEG);
    check(setup.featRevealed.length === 1, "one Feat is revealed at the start");
    check(setup.players[0].fame === 5 && !setup.players[0].legend, "every player starts with 5 Fame tokens");
    check(setup.totalCardCount() === C.deckSize([C.SET_BASE]), "Legends adds no cards");

    const s = legendsRig([F.BORDERLANDS]);
    give(s, 0, C.SHOT);
    give(s, 0, C.DODGE);
    give(s, 0, C.TONIC);
    const total = s.totalCardCount();
    check(featActionsOf(s, 0, "feat_perform").length === 1, "Borderlands can be performed");
    checkOk(s.applyAction(0, { type: "feat_perform", feat: F.BORDERLANDS }), "perform Borderlands");
    check(s.players[0].hand.length === 0, "Borderlands discards the whole hand");
    check(s.players[0].fame === 3, "performing puts 2 Fame tokens on the Feat");
    check(s.totalCardCount() === total, "no cards lost");
    check(s.applyAction(0, { type: "feat_perform", feat: F.BORDERLANDS }) !== "", "only one Feat a turn");
    check(s.applyAction(0, { type: "end_turn" }) === "" && s.currentSeat === 1, "the turn passes");
    endTurnsUntil(s, 0);
    check(s.applyAction(0, { type: "feat_perform", feat: F.BORDERLANDS }) !== "", "the same Feat can't be performed twice");

    const t = legendsRig([F.THOUSAND_WAYS]);
    t.players[0].hand.push({ id: 900001, kind: C.DODGE, suit: "hearts", rank: 2 }, { id: 900002, kind: C.SHOT, suit: "hearts", rank: 3 });
    checkOk(t.applyAction(0, { type: "feat_perform", feat: F.THOUSAND_WAYS, card_ids: [900001, 900002] }), "show a Mancato! and a card of the same suit");
    check(t.players[0].hand.length === 2, "the cards are shown, not discarded");

    const m = legendsRig([F.MAN_NO_NAME]);
    checkOk(m.applyAction(0, { type: "feat_perform", feat: F.MAN_NO_NAME }), "perform The Man with No Name");
    check(m.players[0].hp === 3, "a life point is lost");
    const three = legendsRig([F.THREE_FIFTEEN]);
    check(three.applyAction(0, { type: "feat_perform", feat: F.THREE_FIFTEEN }) !== "", "3:15 to Yooma needs a choice of player");
    checkOk(three.applyAction(0, { type: "feat_perform", feat: F.THREE_FIFTEEN, draw_target: 1 }), "perform 3:15 to Yooma");
  });

  test("Feats: events, boasting and Legends", () => {
    const w = legendsRig([F.WILHELM]);
    w.players[0].weapon = { id: 900020, kind: C.CARBINE, suit: "spades", rank: 2 };
    const shot = give(w, 0, C.SHOT);
    check(w.applyAction(0, { type: "feat_perform", feat: F.WILHELM }) !== "", "Wilhelm needs a BANG! at distance 2 first");
    checkOk(play(w, 0, shot, 2), "a BANG! at the player two seats away");
    checkOk(respond(w, 2, -1), "that player takes the hit");
    checkOk(w.applyAction(0, { type: "feat_perform", feat: F.WILHELM }), "perform Wilhelm Scream");

    const g = legendsRig([F.OLD_WEST_GANG]);
    g.damage(g.players[1], 1, 0);
    check(g.applyAction(0, { type: "feat_perform", feat: F.OLD_WEST_GANG }) !== "", "one player hit is not enough");
    g.damage(g.players[2], 1, 0);
    checkOk(g.applyAction(0, { type: "feat_perform", feat: F.OLD_WEST_GANG }), "perform Old West Gang after two hits");

    const s = legendsRig([F.BORDERLANDS], [F.MAN_NO_NAME]);
    checkOk(s.applyAction(0, { type: "feat_boast" }), "boast about a Feat");
    check(s.featRevealed.length === 2, "boasting reveals a new Feat");
    check(s.applyAction(0, { type: "end_turn" }) !== "", "the turn can't end before the token is placed");
    checkOk(s.applyAction(0, { type: "feat_boast_place", feat: F.MAN_NO_NAME }), "put the token on the new Feat");
    check(s.players[0].fame === 4, "the token comes from the supply");

    const full = legendsRig([F.BORDERLANDS, F.BOTTLENECK, F.LAST_HERO, F.CHUCK_A_LUCK], [F.MAN_NO_NAME]);
    full.featRevealed[0].tokens[1] = 2;
    checkOk(full.applyAction(0, { type: "feat_boast" }), "boast with four Feats out");
    check(full.featRevealed.length === 4 && full.featDiscard.includes(F.BORDERLANDS), "the Feat with the most tokens is discarded");

    const flip = legendsRig([F.BORDERLANDS], [F.QUICK_DEATH, F.MAN_NO_NAME]);
    flip.players[0].fame = 1;
    flip.players[0].hp = 2;
    checkOk(flip.applyAction(0, { type: "feat_boast" }), "boast with the last token");
    checkOk(flip.applyAction(0, { type: "feat_boast_place", feat: F.MAN_NO_NAME }), "place the last token");
    check(flip.players[0].character === Ch.LEGEND_SID_KETCHUM, "the character card is turned to its Legend side");
    check(flip.players[0].legend && flip.players[0].hp === 3, "no Fame tokens left: a Legend at 3 life points");
    flip.players[1].legend = true;
    flip.players[1].hp = 3;
    flip.applyAction(0, { type: "end_turn" });
    endTurnsUntil(flip, 0);
    check(featActionsOf(flip, 0, "feat_claim").length > 0, "a Legend can claim a Feat");
    checkOk(flip.applyAction(0, { type: "feat_claim", feat: F.MAN_NO_NAME, target: 1 }), "claim The Man with No Name against another Legend");
    check(flip.players[1].hp === 2, "the other Legend loses one life point");
    check(flip.featDiscard.includes(F.MAN_NO_NAME) && flip.featRevealed.length === 2, "the claimed Feat is discarded and replaced");

    const v = legendsRig([]);
    v.players[2].character = Ch.VULTURE_SAM;
    v.players[2].fame = 0;
    v.checkLegend(v.players[2]);
    check(v.players[2].character === Ch.LEGEND_VULTURE_SAM, "Vulture Sam becomes a Legend like anyone else");
    v.damage(v.players[2], 4, 0);
    check(v.players[2].alive && v.players[2].hp === 4 && v.players[2].character === Ch.VULTURE_SAM && !v.players[2].legend, "eliminated as a Legend, he is back on his normal side with 4 life points");
    v.checkLegend(v.players[2]);
    check(!v.players[2].legend, "and can't become a Legend again");
  });
});

describe("bot simulation", () => {
  test(`${SIMULATED_GAMES} bot games keep every invariant`, () => {
    const outcomes: Record<string, number> = {};
    let totalActions = 0;
    for (let game = 0; game < SIMULATED_GAMES; game++) {
      const count = MIN_PLAYERS + (game % (MAX_PLAYERS - MIN_PLAYERS + 1));
      const sets = [C.SET_BASE];
      if (game % 3 === 0) sets.push(C.SET_DODGE_CITY);
      if (game % 4 === 1) sets.push(C.SET_GOLD_RUSH);
      if (game % 5 === 2) sets.push(C.SET_LEGENDS);
      const state = new GameState();
      state.setup(Array.from({ length: count }, (_, i) => `Bot${i}`), 1000 + game, game % 2 === 0, sets);
      state.pickDefaults();
      let actions = 0;
      while (!state.isOver() && actions < MAX_ACTIONS_PER_GAME) {
        const seat = state.getActorSeat();
        const action = chooseAction(state, seat);
        const error = state.applyAction(seat, action);
        if (error !== "") {
          check(false, `game ${game}: bot action ${JSON.stringify(action)} refused: ${error}`);
          break;
        }
        actions++;
        if (!invariantsHold(state, game)) break;
      }
      totalActions += actions;
      check(state.isOver(), `game ${game} (${count} players) finished`);
      outcomes[state.winners] = (outcomes[state.winners] ?? 0) + 1;
    }
    console.log(`Simulated ${SIMULATED_GAMES} games, ${totalActions} actions. Winners: ${JSON.stringify(outcomes)}. ${checks} checks so far.`);
  });
});

function invariantsHold(state: GameState, game: number): boolean {
  let ok = true;
  if (state.totalCardCount() !== C.deckSize(state.sets)) {
    check(false, `game ${game}: card count is ${state.totalCardCount()}`);
    ok = false;
  }
  if (state.phase === Phase.CHOOSE_CHARACTER) return ok;
  for (const p of state.players) {
    if (p.hp > p.maxHp && !p.legend) {
      check(false, `game ${game}: ${p.name} is over max health`);
      ok = false;
    }
    if (p.alive && p.hp <= 0) {
      check(false, `game ${game}: ${p.name} is alive with ${p.hp} health`);
      ok = false;
    }
    if (!p.alive && (p.hand.length || p.equipment.length || p.weapon)) {
      check(false, `game ${game}: dead ${p.name} still holds cards`);
      ok = false;
    }
  }
  if (!state.isOver()) {
    const actor = state.getActorSeat();
    if (!state.players[actor]?.alive) {
      check(false, `game ${game}: dead seat ${actor} is asked to act`);
      ok = false;
    }
    if (!state.players[state.currentSeat].alive) {
      check(false, `game ${game}: dead player has the turn`);
      ok = false;
    }
    if (state.phase === Phase.RESPOND && Object.keys(state.pending).length === 0) {
      check(false, `game ${game}: RESPOND phase without a request`);
      ok = false;
    }
  }
  checks++;
  return ok;
}

describe("bots play fair", () => {
  test("nobody is shot out of the game before their first turn", () => {
    let early = 0;
    const games = 300;
    for (let g = 0; g < games; g++) {
      const n = 4 + (g % 4);
      const s = new GameState();
      s.setup(Array.from({ length: n }, (_, i) => `B${i}`), 7000 + g, false);
      const seen = new Set<number>();
      let steps = 0;
      while (!s.isOver() && s.turnNumber <= n && steps++ < 5000) {
        if (s.phase === Phase.PLAY) seen.add(s.currentSeat);
        const seat = s.getActorSeat();
        s.applyAction(seat, chooseAction(s, seat));
        early += s.players.filter((p, i) => !p.alive && !seen.has(i) && p.role !== R.WARDEN).length > 0 ? 1 : 0;
        if (s.players.some((p, i) => !p.alive && !seen.has(i))) break;
      }
    }
    expect(early / games).toBeLessThan(0.04); // a lone Deputy shoots from round one
  });

  test("attacks are remembered, and the Sheriff's bots go after his attacker", () => {
    const s = new GameState();
    s.setup(["A", "B", "C", "D"], 31, false);
    const sheriff = s.wardenSeat();
    const attacker = (sheriff + 1) % 4;
    s.noteHostility(attacker, sheriff);
    expect(s.hostility[attacker][sheriff]).toBe(1);
    // Give the Sheriff a BANG! and range to everyone, past the first round.
    const p = s.players[sheriff];
    s.turnNumber = 10;
    s.currentSeat = sheriff;
    s.phase = Phase.PLAY;
    p.hand = [{ id: 9001, kind: C.SHOT, suit: "spades", rank: 5 } as any];
    const action = chooseAction(s, sheriff);
    if (action.type === "play") expect(action.target).toBe(attacker);
  });
});

test("the only Deputy shoots anyone but the Sheriff, even in the first round", () => {
  for (let seed = 1; seed < 200; seed++) {
    const s = new GameState();
    s.setup(["A", "B", "C", "D", "E"], seed, false);
    const dep = s.players.findIndex((p) => p.role === R.DEPUTY);
    s.currentSeat = dep;
    s.phase = Phase.PLAY;
    s.players[dep].hand = [{ id: 9001, kind: C.SHOT, suit: "spades", rank: 5 } as any];
    const targets = s.getOptions(dep)[9001] ?? [];
    if (targets.filter((t) => t !== s.wardenSeat()).length === 0) continue;
    const action = chooseAction(s, dep);
    expect(action.type).toBe("play");
    if (action.type === "play") expect(action.target).not.toBe(s.wardenSeat());
    return;
  }
  throw new Error("no deal with a target in range");
});

test("a Sheriff with no Deputies shoots in the first round, but tamely", () => {
  for (let seed = 1; seed < 300; seed++) {
    const s = new GameState();
    s.setup(["A", "B", "C", "D"], seed, false);
    const sh = s.wardenSeat();
    s.currentSeat = sh;
    s.phase = Phase.PLAY;
    s.players[sh].hand = [
      { id: 9001, kind: C.SHOT, suit: "spades", rank: 5 } as any,
      { id: 9002, kind: C.STANDOFF, suit: "spades", rank: 6 } as any,
      { id: 9003, kind: C.VOLLEY, suit: "spades", rank: 7 } as any,
    ];
    if ((s.getOptions(sh)[9001] ?? []).length === 0) continue;
    const first = chooseAction(s, sh);
    expect(first.type).toBe("play");
    // He may open with the Gatling!...
    expect(first.type === "play" && first.card_id).toBe(9003);
    // ...but then won't shoot anyone it wounded.
    s.turnLog.hits = s.players.map((p) => p.seat).filter((i) => i !== sh);
    s.players[sh].hand = s.players[sh].hand.filter((c) => c.id !== 9003);
    expect(chooseAction(s, sh).type).toBe("end_turn");
    // With nobody wounded, one attack is fine, and after it he holds fire.
    s.turnLog.hits = [];
    const shot = chooseAction(s, sh);
    expect(shot.type).toBe("play");
    s.noteHostility(sh, (shot as any).target);
    expect(chooseAction(s, sh).type).toBe("end_turn");
    return;
  }
  throw new Error("no deal with a target in range");
});

test("bots wait for what there is to read, not for dull steps", () => {
  expect(readingPace([], ["Jakub"])).toBe(BOT_PACE.silent);
  expect(readingPace(["Dusty draws from the deck."], ["Jakub"])).toBe(BOT_PACE.routine);
  expect(readingPace(["Dusty equips a Barrel."], ["Jakub"])).toBeLessThanOrEqual(BOT_PACE.attack);
  expect(readingPace(["Dusty shoots at Mesa!"], ["Jakub"])).toBe(BOT_PACE.attack);
  expect(readingPace(["Dusty shoots at Jakub!"], ["Jakub"])).toBe(BOT_PACE.attack + BOT_PACE.about_you);
});

test("testing: every playable character can be forced, and nobody else gets it", () => {
  const sets = [C.SET_BASE, C.SET_DODGE_CITY, C.SET_GOLD_RUSH];
  Ch.pool(sets).forEach((id, i) => {
    const s = new GameState();
    s.setup(["A", "B", "C", "D", "E"], i + 1, true, sets);
    expect(s.forceCharacter(2, id)).toBe("");
    expect(s.players[2].character).toBe(id);
    const offered = s.players.filter((p) => p.seat !== 2).flatMap((p) => p.offers);
    expect(offered).not.toContain(id);
    expect(new Set(offered).size).toBe(offered.length);
  });
  const base = new GameState();
  base.setup(["A", "B", "C", "D"], 1, true);
  expect(base.forceCharacter(0, Ch.APACHE_KID)).not.toBe("");
});

describe("a person playing Lucky Duke chooses the card himself", () => {
  test("Barrel: the shot waits for his choice, and either card can be taken", () => {
    for (const pickHeart of [true, false]) {
      const s = rig(FOUR, [Ch.WILLY_THE_KID, Ch.LUCKY_DUKE]);
      s.humanSeats = [1];
      equip(s, 1, C.BARREL);
      setCard(s, 0, "spades");
      setCard(s, 1, "hearts");
      checkOk(play(s, 0, give(s, 0, C.SHOT), 1), "a BANG! at Lucky Duke");
      expect(s.phase).toBe(Phase.FLIP);
      expect(s.getActorSeat()).toBe(1);
      const lines = s.logTotal;
      s.addLog("Someone left.");
      const cards = s.getView(1).flip!.cards;
      expect(cards.length).toBe(2);
      expect(s.applyAction(0, { type: "choose_flip", card_id: cards[0].id })).not.toBe("");
      expect(s.applyAction(1, { type: "choose_flip", card_id: 424242 })).not.toBe("");
      const id = cards.find((c) => (c.suit === "hearts") === pickHeart)!.id;
      checkOk(s.applyAction(1, { type: "choose_flip", card_id: id }), "he chooses");
      expect(s.phase).toBe(pickHeart ? Phase.PLAY : Phase.RESPOND);
      expect(s.logLines).toContain("Someone left.");
      expect(s.logTotal).toBeGreaterThan(lines + 1);
      expect(s.getView(0).draws[0].chosen).toBe(id);
      expect(s.totalCardCount()).toBe(C.deckSize());
    }
  });

  test("Dynamite and then Jail at the start of his turn: two choices", () => {
    const s = rig(FOUR, [Ch.WILLY_THE_KID, Ch.LUCKY_DUKE]);
    s.humanSeats = [1];
    equip(s, 1, C.DYNAMITE);
    equip(s, 1, C.JAIL);
    s.players[0].hand = [];
    checkOk(s.applyAction(0, { type: "end_turn" }), "the turn passes to him");
    expect(s.getView(1).flip!.kind).toBe(C.DYNAMITE);
    checkOk(s.applyAction(1, chooseAction(s, 1)), "first choice");
    expect(s.getView(1).flip!.kind).toBe(C.JAIL);
    checkOk(s.applyAction(1, chooseAction(s, 1)), "second choice");
    expect(s.phase).not.toBe(Phase.FLIP);
    expect(s.getView(1).draws.length).toBe(2);
    expect(s.totalCardCount()).toBe(C.deckSize());
  });

  test("whole games come out the same as when the choice is automatic", () => {
    const sets = [C.SET_BASE, C.SET_DODGE_CITY, C.SET_GOLD_RUSH, C.SET_LEGENDS];
    let choices = 0;
    for (let g = 1; g <= 150; g++) {
      const run = (humans: number[]) => {
        const s = new GameState();
        s.setup(["A", "B", "C", "D", "E"], g, true, sets);
        s.forceCharacter(0, Ch.LUCKY_DUKE);
        for (const p of s.players) if (p.character === "") s.pickCharacter(p.seat, p.offers[0]);
        s.humanSeats = humans;
        let steps = 0;
        while (!s.isOver() && steps++ < 20000) {
          const seat = s.getActorSeat();
          if (s.phase === Phase.FLIP) choices++;
          expect(s.applyAction(seat, chooseAction(s, seat))).toBe("");
          if (s.phase !== Phase.FLIP) expect(s.totalCardCount()).toBe(C.deckSize(sets));
        }
        return [s.winners, s.turnNumber, s.logTotal, s.logLines];
      };
      expect(run([0])).toEqual(run([]));
    }
    expect(choices).toBeGreaterThan(100);
  });
});

test("log tags name the card that was used", () => {
  const tags: Record<string, string> = {
    "Pike shoots at Mesa!": "BANG!",
    "Pike shoots at Mesa! (Mancato!)": "MANCATO!",
    "Pike dodges the shot.": "MANCATO!",
    "Pike dodges the Gatling!": "MANCATO!",
    "Pike dodges the shot (Sombrero).": "SOMBRERO",
    "Pike fires back in the Duello!": "BANG!",
    "Pike challenges Mesa to a Duello!": "DUELLO!",
    "Pike plays Cat Balou on Mesa's Volcanic.": "CAT BALOU",
    "Pike plays Panico! on Mesa.": "PANICO!",
    "Pike takes a card from the General Store.": "GENERAL STORE",
    "Pike takes the Diligenza and draws 2.": "DILIGENZA",
    "Pike equips a Rev. Carabine.": "REV. CARABINE",
    "Pike is hit by the Gatling!": "HIT",
    "Pike is hit!": "HIT",
    "Pike is out! They were a Renegade.": "OUT",
    "Turn 3: Pike's turn.": "NEWS",
    "Pike draws from the deck.": "DRAW",
  };
  for (const [line, tag] of Object.entries(tags)) expect(logKind(line)[0], line).toBe(tag);
});

test("every character's card text matches its description", () => {
  const plain = (s: string) => s.replace(/[“”]/g, '"').replace(/’/g, "'");
  for (const [id, printed] of Object.entries(CHARACTER_TEXTS)) expect(plain(printed.text), id).toBe(Ch.cardText(id));
  expect(Object.keys(CHARACTER_TEXTS).length + 10).toBe(Ch.ids().length + Ch.legendIds().length);
});

test("the game says why a card can't be played", () => {
  const s = rig(FOUR, [Ch.PAUL_REGRET]);
  s.players[0].hp = 1;
  const beer = give(s, 0, C.TONIC);
  expect(s.getView(0).blocked[beer]).toBeUndefined();
  s.players[2].alive = false;
  s.players[3].alive = false;
  expect(s.getView(0).blocked[beer]).toContain("only two players left");
  expect(beer in s.getView(0).options).toBe(false);
  const other = give(s, 1, C.SHOT);
  expect(s.getView(1).blocked[other]).toBe("It is not your turn.");
  expect(Object.keys(s.getView(1).blocked)).not.toContain(String(beer));
});

describe("rules checked against the official rulebooks", () => {
  const suits = (kind: string, sets = [C.SET_BASE, C.SET_DODGE_CITY]) =>
    C.buildDeck(sets).filter((c) => c.kind === kind).map((c) => `${c.rank} ${c.suit}`);

  test("printed suits", () => {
    expect(suits(C.STAGECOACH)).toEqual(["9 spades", "9 spades"]);
    expect(suits(C.PEPPERBOX)).toEqual(["1 hearts"]);
    expect(suits(C.SCHIVATA)).toEqual(["7 diamonds", "13 hearts"]);
  });

  test("losing a Duello! you started is your own doing", () => {
    const s = rig(FOUR, [Ch.WILLY_THE_KID, Ch.EL_GRINGO]);
    s.currentSeat = 1;
    const duel = give(s, 1, C.STANDOFF);
    give(s, 0, C.STAGECOACH);
    checkOk(play(s, 1, duel, 0), "El Gringo starts a Duello!");
    checkOk(respond(s, 0, give(s, 0, C.SHOT)), "the other answers");
    checkOk(respond(s, 1), "El Gringo backs down");
    expect(s.players[1].hand.length).toBe(0); // FAQ Q21: he draws nothing
    expect(s.players[0].hand.length).toBe(1);
    const t = rig(FOUR);
    t.currentSeat = 1;
    t.players[1].hp = 1;
    t.players[1].character = Ch.BART_CASSIDY;
    checkOk(play(t, 1, give(t, 1, C.STANDOFF), 0), "an Outlaw starts a Duello!");
    checkOk(respond(t, 0, give(t, 0, C.SHOT)), "the Sheriff answers");
    checkOk(respond(t, 1), "and the Outlaw is out");
    expect(t.players[1].alive).toBe(false);
    expect(t.logLines.some((l) => l.includes("bounty"))).toBe(false); // FAQ Q23
  });

  test("Suzy Lafayette waits for the end of a Duello!", () => {
    const s = rig(FOUR, [Ch.SUZY_LAFAYETTE, Ch.WILLY_THE_KID]);
    checkOk(play(s, 0, give(s, 0, C.STANDOFF), 1), "her last card is a Duello!");
    expect(s.players[0].hand.length).toBe(0);
    checkOk(respond(s, 1), "the other backs down");
    expect(s.players[0].hand.length).toBe(1);
    const t = rig(FOUR, [Ch.SUZY_LAFAYETTE]);
    checkOk(play(t, 0, give(t, 0, C.SHOT), 1), "her last card is a BANG!");
    expect(t.players[0].hand.length).toBe(1);
  });

  test("a Dynamite skips players who already have one", () => {
    const s = rig(FOUR, [], BOTH);
    equip(s, 1, C.DYNAMITE);
    equip(s, 2, C.DYNAMITE);
    setCard(s, 0, "hearts");
    checkOk(s.applyAction(0, { type: "end_turn" }), "seat 1 checks theirs");
    expect(s.players.map((p) => p.equipment.filter((c) => c.kind === C.DYNAMITE).length)).toEqual([0, 0, 1, 1]);
  });

  test("on Belle Star's turn the green cards of the others do nothing", () => {
    for (const shooter of [Ch.BELLE_STAR, Ch.WILLY_THE_KID]) {
      const s = rig(FOUR, [shooter], BOTH);
      const hat = readyGreen(s, 1, C.SOMBRERO);
      checkOk(play(s, 0, give(s, 0, C.SHOT), 1), "a BANG!");
      expect(hat.id in s.getOptions(1)).toBe(shooter !== Ch.BELLE_STAR);
      expect(respond(s, 1, hat.id) === "").toBe(shooter !== Ch.BELLE_STAR);
    }
  });

  test("green cards are offered with their targets", () => {
    const s = rig(FOUR, [], BOTH);
    const knife = readyGreen(s, 0, C.KNIFE);
    const can = readyGreen(s, 0, C.CAN_CAN);
    const mustang = equip(s, 2, C.MUSTANG);
    const modes = s.getModes(0);
    expect(modes.find((m) => m.cards[0] === knife.id)!.targets).toEqual([1, 3]);
    expect(modes.find((m) => m.cards[0] === can.id)).toMatchObject({ targets: [2], choice: true });
    checkOk(useGreen(s, 0, can.id, 2, mustang.id), "Can Can on a card in play");
    expect(s.players[2].equipment.length).toBe(0);
  });

  test("Gold Rush: the Pickaxe helps everyone, Raddie Snake and Josh McCloud", () => {
    for (const [who, cards] of [[Ch.BILL_NOFACE, 2], [Ch.PIXIE_PETE, 4], [Ch.WILLY_THE_KID, 3]] as [string, number][]) {
      const s = rig(FOUR, [who], GOLD);
      s.players[0].equipment.push({ id: 990000, kind: C.GR_PICKAXE });
      s.beginDraw(s.players[0]);
      expect(s.players[0].hand.length, who).toBe(cards);
    }
    const r = rig(FOUR, [Ch.RADDIE_SNAKE], GOLD);
    r.players[0].equipment.push({ id: 990000, kind: C.GR_GOLD_PAN });
    r.players[0].gold = 9;
    for (let i = 0; i < 4; i++) checkOk(r.applyAction(0, { type: "gr_draw_gold" }), `nugget ${i + 1}`);
    expect(r.applyAction(0, { type: "gr_draw_gold" })).not.toBe("");

    const j = rig(FOUR, [Ch.JOSH_MCCLOUD], GOLD);
    j.players[0].gold = 5;
    j.players[0].hp = 2;
    j.equipDeck.push({ id: 990001, kind: C.GR_SHOT });
    checkOk(j.applyAction(0, { type: "gr_josh" }), "Josh draws a Shot");
    expect(j.applyAction(0, { type: "end_turn" })).not.toBe("");
    checkOk(j.applyAction(0, { type: "gr_josh_use", target: 0 }), "and plays it at once");
    expect(j.players[0].hp).toBe(3);
    checkOk(j.applyAction(0, { type: "end_turn" }), "then goes on");
  });

  test("Don Bell gets no extra turn for a turn lost to Jail", () => {
    const s = rig(FOUR, [Ch.WILLY_THE_KID, Ch.DON_BELL], GOLD);
    equip(s, 1, C.JAIL);
    for (let i = 0; i < 4; i++) setCard(s, i, "diamonds");
    checkOk(s.applyAction(0, { type: "end_turn" }), "Don Bell stays in Jail");
    expect(s.currentSeat).toBe(2);
  });

  test("Vera Custer and Vulture Sam share a player's cards", () => {
    const s = rig([R.WARDEN, R.BANDIT, R.BANDIT, R.DRIFTER], [Ch.VULTURE_SAM, Ch.WILLY_THE_KID, Ch.VERA_CUSTER], BOTH);
    s.players[2].copied = Ch.VULTURE_SAM;
    for (const k of [C.SHOT, C.DODGE, C.STAGECOACH]) give(s, 1, k);
    s.damage(s.players[1], 4, 3);
    expect([s.players[2].hand.length, s.players[0].hand.length]).toEqual([2, 1]);
  });
});

describe("Legends change the character", () => {
  const legend = (id: string, others: string[] = []) => rig(FOUR, [id, ...others], LEG);

  test("setup: 4 cards each, 5 for the sixth player on, base characters only", () => {
    const s = new GameState();
    s.setup(["A", "B", "C", "D", "E", "F", "G"], 5, true, LEG);
    const total = () => s.players.map((p) => p.hand.length);
    s.players.forEach((p) => p.offers.includes(Ch.KIT_CARLSON) && p.offers.reverse());
    s.pickDefaults();
    const sheriff = s.wardenSeat();
    expect(total().filter((_, i) => i !== s.currentSeat)).toEqual(
      s.players.filter((p) => p.seat !== s.currentSeat).map((p) => ((p.seat - sheriff + 7) % 7 >= 5 ? 5 : 4)),
    );
  });

  test("Jourdonnais ignores a brown card on J, Q, K or A", () => {
    for (const [rank, ignored] of [[12, true], [7, false]] as [number, boolean][]) {
      const s = legend(Ch.WILLY_THE_KID, [Ch.LEGEND_JOURDONNAIS]);
      give(s, 1, C.TONIC);
      const cat = give(s, 0, C.SABOTAGE);
      setCard(s, 0, "clubs", rank);
      checkOk(play(s, 0, cat, 1), "Cat Balou on him");
      expect(s.players[1].hand.length).toBe(ignored ? 1 : 0);
      const shot = give(s, 0, C.SHOT);
      setCard(s, 0, "clubs", rank);
      checkOk(play(s, 0, shot, 1), "a BANG! at him");
      expect(s.phase).toBe(ignored ? Phase.PLAY : Phase.RESPOND);
      s.pending = {};
      s.phase = Phase.PLAY;
      const gat = give(s, 0, C.VOLLEY);
      setCard(s, 0, "clubs", rank);
      checkOk(play(s, 0, gat), "a Gatling!");
      expect(s.getActorSeat()).toBe(ignored ? 2 : 1);
    }
  });

  test("Black Jack draws until the sum is over 21", () => {
    const s = legend(Ch.LEGEND_BLACK_JACK);
    [13, 1, 5].forEach((rank, i) => setCard(s, i, "clubs", rank)); // 10 + 11 = 21, one more
    s.beginDraw(s.players[0]);
    expect(s.players[0].hand.length).toBe(3);
  });

  test("Paul Regret costs the shooter another card", () => {
    const s = legend(Ch.WILLY_THE_KID, [Ch.LEGEND_PAUL_REGRET]);
    s.players[0].weapon = { id: 990000, kind: C.CARBINE };
    const shot = give(s, 0, C.SHOT);
    expect(s.getValidTargets(0, C.SHOT)).not.toContain(1);
    const spare = give(s, 0, C.TONIC);
    checkOk(play(s, 0, shot, 1), "shoot at him");
    expect(s.pending.reason).toBe("toll");
    expect(respond(s, 0)).not.toBe("");
    checkOk(respond(s, 0, spare), "discard another card");
    expect(s.players[0].hand.length).toBe(0);
    expect(s.getActorSeat()).toBe(1);
  });

  test("Rose Doolan plays a blue card as a Panico!, once a turn", () => {
    const s = legend(Ch.LEGEND_ROSE_DOOLAN);
    const mine = equip(s, 0, C.BARREL);
    const theirs = equip(s, 2, C.MUSTANG);
    checkOk(s.applyAction(0, { type: "rose_panic", card_id: mine.id, target: 2, target_card: theirs.id }), "take the Mustang");
    expect(s.players[0].hand.map((c) => c.id)).toEqual([theirs.id]);
    expect(s.applyAction(0, { type: "rose_panic", card_id: theirs.id, target: 2 })).not.toBe("");
  });

  test("Willy the Kid shoots a free BANG! instead of claiming a Feat", () => {
    const s = legend(Ch.LEGEND_WILLY_THE_KID);
    checkOk(s.applyAction(0, { type: "legend_bang", target: 1 }), "a free BANG!");
    checkOk(respond(s, 1), "hit");
    expect(s.players[1].hp).toBe(3);
    expect(s.applyAction(0, { type: "legend_bang", target: 1 })).not.toBe("");
  });

  test("a Heart from the hand gets you out of Jail, if you want", () => {
    for (const use of [true, false]) {
      const s = legend(Ch.WILLY_THE_KID, [Ch.WILLY_THE_KID]);
      s.humanSeats = [1];
      equip(s, 1, C.JAIL);
      const heart = give(s, 1, C.TONIC);
      setCard(s, 0, "spades");
      checkOk(s.applyAction(0, { type: "end_turn" }), "his turn starts");
      expect(s.phase).toBe(Phase.FLIP);
      expect(s.getView(0).flip!.cards).toEqual([]);
      checkOk(s.applyAction(1, { type: "choose_flip", card_id: use ? heart : -1 }), "he chooses");
      // Staying in, he may still boast before the turn is lost.
      if (!use) checkOk(s.applyAction(1, { type: "choose_flip", card_id: 1 }), "no boast");
      expect(s.currentSeat).toBe(use ? 1 : 2);
    }
  });

  test("the last life point lets you keep 2 cards", () => {
    const s = legend(Ch.WILLY_THE_KID);
    s.players[0].hp = 1;
    expect(s.handLimit(s.players[0])).toBe(2);
  });

  test("bots become Legends and use their abilities", () => {
    let legends = 0;
    for (let g = 1; g <= 60; g++) {
      const s = new GameState();
      s.setup(["A", "B", "C", "D", "E"], g, false, LEG);
      let steps = 0;
      while (!s.isOver() && steps++ < 20000) {
        const seat = s.getActorSeat();
        const action = chooseAction(s, seat);
        expect(s.applyAction(seat, action), JSON.stringify(action)).toBe("");
        expect(s.totalCardCount()).toBe(C.deckSize());
      }
      expect(s.isOver()).toBe(true);
      legends += s.logLines.filter((l) => l.includes("becomes a Legend")).length;
    }
    expect(legends).toBeGreaterThan(20);
  });
});
