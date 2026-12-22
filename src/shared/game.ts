// The authoritative rules engine. Port of game/scripts/core/game_state.gd.
//
// Pure game logic: no DOM, no networking, no UI. Only the host (the server, or the
// browser in an offline game) runs it. Every change happens through applyAction(),
// which returns "" on success or a human-readable reason the action was refused.
// Clients only ever see the filtered objects produced by getView().
//
// Actions (plain objects):
//   { type: "pick_character", character }                 start of the game
//   { type: "play", card_id, target = -1, target_card = -1, extra_card_id = -1 }
//   { type: "respond", card_id }                          card_id -1 = take the hit / back down
//   { type: "end_turn" } / { type: "discard", card_id }
//   { type: "draw_deck" } / { type: "draw_discard" } / { type: "draw_hand", target }
//   { type: "kit_take", card_id }                         draw phase choices, see view.draw_choices
//   { type: "sid_heal", card_ids: [a, b] }                Sid Ketchum, any time
//   ...and the Dodge City, Gold Rush and Legends actions handled below.

import * as C from "./cards";
import type { Card } from "./cards";
import * as Ch from "./characters";
import * as R from "./roles";
import * as F from "./feats";
import { Rng } from "./rng";

export const Phase = {
  PLAY: "play", // The current player is playing cards.
  RESPOND: "respond", // Someone must answer a Shot, Gatling, Indiani!, Duello!, General Store or Brawl.
  DISCARD: "discard", // The current player must discard down to their health.
  GAME_OVER: "game_over",
  DRAW: "draw", // A character chooses how to draw.
  FLIP: "flip", // A person who flips several cards for a "draw!" (Lucky Duke) picks the one that counts.
  CHOOSE_CHARACTER: "choose_character", // Before the first turn: each player picks one of two characters.
} as const;
export type Phase = (typeof Phase)[keyof typeof Phase];

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 7;
export const CARDS_PER_TURN = 2;
export const BANDIT_BOUNTY = 3;
export const LOG_LIMIT = 200;
export const VIEW_LOG_LINES = 40;
export const KIT_LOOK = 3;
export const KIT_TAKE = 2;
export const RANK_NAMES = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

export const REASON_SHOT = "shot";
export const REASON_VOLLEY = "volley";
export const REASON_STAMPEDE = "stampede";
export const REASON_STANDOFF = "standoff";
export const REASON_EMPORIO = "emporio";
export const REASON_BRAWL = "brawl";

/** "Take a random card from the hand" when choosing a Panico!/Cat Balou card. */
export const RANDOM_HAND_CARD = -1;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Action = { type: string; label?: string; [key: string]: any };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Pending = { [key: string]: any };

export interface FeatState {
  kind: string;
  tokens: Record<number, number>;
}

/** Everything the engine tracks about one seat. */
export class PlayerState {
  seat = 0;
  name = "";
  /** "" until the player has picked a character at the start of the game. */
  character = "";
  /** Vera Custer: the character whose ability she uses until her next turn. */
  copied = "";
  joseUses = 0;
  docUsed = false;
  gold = 0;
  panUses = 0;
  raddieUses = 0;
  luzenaUsed = false;
  dutchIds: number[] = [];
  offers: string[] = [];
  role = "";
  hp = 0;
  maxHp = 0;
  alive = true;
  hand: Card[] = [];
  equipment: Card[] = [];
  /** The equipped weapon card, or null for the default revolver. */
  weapon: Card | null = null;
  fame = 0;
  legend = false;
  freeBang = false;
  freeBangUsed = false;
  legendDrawIds: number[] = [];
  /** Legend Jesse Jones: whose hand he is looking at. */
  jesseLook = -1;
  roseUsed = false;
  /** Vulture Sam came back from being a Legend: he can't become one again. */
  vultureBack = false;

  hasEquipment(kind: string): boolean {
    return this.equipment.some((c) => c.kind === kind);
  }

  hasAnyCard(): boolean {
    return this.hand.length > 0 || this.takeableEquipment().length > 0 || this.weapon !== null;
  }

  /** Equipment that Panico!, Cat Balou and the like can take: not the Gold Rush cards. */
  takeableEquipment(): Card[] {
    return this.equipment.filter((c) => !C.isGold(c.kind));
  }
}

export interface PublicPlayer {
  seat: number;
  name: string;
  character: string;
  role: string;
  hp: number;
  max_hp: number;
  alive: boolean;
  hand_count: number;
  equipment: Card[];
  gold: number;
  weapon: Card | null;
  distance: number;
  fame: number;
  legend: boolean;
}

/** One "draw!": the cards flipped, the one that counts and whether it helped. */
export interface DrawShown {
  seat: number;
  kind: string;
  cards: Card[];
  chosen: number;
  good: boolean;
}

/** Flipped cards waiting for someone to choose the one that counts. */
export interface FlipShown {
  seat: number;
  kind: string;
  cards: Card[];
}

/** Something the player can do beyond playing a hand card as itself: using a green card in play,
 *  or a character's own shot. The client asks for the card (if there is a choice) and the target. */
export interface Mode {
  id: string;
  label: string;
  /** Cards to use for it, in hand or in play; [] when it takes none. */
  cards: number[];
  /** Whether it is aimed at a player, and at whom. */
  aim: boolean;
  targets: number[];
  /** Whether you also pick one of the target's cards. */
  choice: boolean;
  action: Action;
}

export interface View {
  my_seat: number;
  hand: Card[];
  players: PublicPlayer[];
  current_seat: number;
  actor_seat: number;
  phase: Phase;
  pending: Pending;
  deck_count: number;
  gold_rush: boolean;
  gold_heap: number;
  legends_on: boolean;
  feats: FeatState[];
  market: Card[];
  discard_top: Card | null;
  turn: number;
  my_range: number;
  can_shoot: boolean;
  to_discard: number;
  options: Record<number, number[]>;
  /** Why each of your other cards can't be used right now, as { card_id: reason }. */
  blocked: Record<number, string>;
  actions: Action[];
  modes: Mode[];
  offers: string[];
  choosing: number[];
  draw_choices: Action[];
  kit_look: Card[];
  sid_heal_ok: boolean;
  winners: string;
  three_player: boolean;
  sets: string[];
  log: string[];
  /** How many log lines there have been in this game, ever. The view carries the latest ones. */
  log_total: number;
  /** The "draw!"s made by the latest action, to show on the table. */
  draws: DrawShown[];
  /** In Phase.FLIP: the cards to choose from. Everyone sees them. */
  flip: FlipShown | null;
}

function num(a: Action, key: string, fallback: number): number {
  const v = a[key];
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function str(v: unknown): string {
  return v === undefined || v === null ? "" : String(v);
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    return typeof a === "number" && typeof b === "number" ? a === b : false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => deepEqual(x, bb[i]));
  }
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Brown cards aimed at one player: Legend Jourdonnais can ignore them. */
const AIMED_BROWN = [C.STANDOFF, C.HEIST, C.SABOTAGE, C.RAG_TIME, C.PUNCH, C.SPRINGFIELD];

/** A "draw!" for something other than a card in play. */
export const DRAW_DON_BELL = "don_bell";
export const DRAW_JOURDONNAIS = "legend_jourdonnais";
/** Not a "draw!": in Legends a Heart from the hand also gets you out of Jail. */
export const JAIL_HEART = "jail_heart";
/** Playing a BANG! card at Legend Paul Regret: first discard another card. */
export const REASON_TOLL = "toll";

/** Cards aimed at one player that count as an attack on them. */
const HOSTILE_KINDS = [
  C.SHOT, C.STANDOFF, C.HEIST, C.SABOTAGE, C.JAIL, C.PUNCH, C.PEPPERBOX, C.SPRINGFIELD,
  C.RAG_TIME, C.CAN_CAN,
];

/** Which cards Sid Ketchum gives up first when he discards two to survive (lowest first). */
function sidKeep(kind: string): number {
  return kind === C.DODGE ? 3 : kind === C.SHOT ? 2 : 1;
}

/** Copies plain data and class instances (players, the random generator) all the way down. */
function deepCopy<T>(x: T): T {
  if (x === null || typeof x !== "object") return x;
  if (Array.isArray(x)) return x.map(deepCopy) as T;
  const out = Object.create(Object.getPrototypeOf(x));
  for (const key of Object.keys(x)) out[key] = deepCopy((x as Record<string, unknown>)[key]);
  return out;
}

/** Thrown inside an action when a person has to choose between flipped cards. */
class FlipChoice {
  constructor(readonly flip: FlipShown) {}
}

const clone = <T>(x: T): T => (x === undefined ? x : JSON.parse(JSON.stringify(x)));

export class GameState {
  players: PlayerState[] = [];
  /** Draw pile; the top is the end of the array. */
  deck: Card[] = [];
  discardPile: Card[] = [];
  currentSeat = 0;
  phase: Phase = Phase.PLAY;
  shotsThisTurn = 0;
  turnNumber = 0;
  /** A team (roles.ts TEAM_*) or a solo role once the game is over. */
  winners = "";
  /** Kit Carlson's look at the top of the deck: top card first. Only Kit sees it. */
  kitLook: Card[] = [];
  kitTaken = 0;
  /** The request currently waiting for an answer (empty when none). */
  pending: Pending = {};
  draws: DrawShown[] = [];
  /** Seats played by people: they choose between flipped cards themselves (see applyAction). */
  humanSeats: number[] = [];
  flipWaiting: FlipShown | null = null;
  private flipPaused: { before: Record<string, unknown>; seat: number; action: Action; logTotal: number } | null = null;
  private flipAnswers: { id: number; news: string[] }[] = [];
  private flipNext = 0;
  /** Seats still to answer a Gatling, Indiani!, General Store or Brawl after the current one. */
  pendingQueue: number[] = [];
  logLines: string[] = [];
  logTotal = 0;
  sets: string[] = [C.SET_BASE];
  rng = new Rng();

  threePlayer = false;
  goldRush = false;
  goldHeap = 0;
  equipDeck: Card[] = [];
  equipMarket: Card[] = [];
  extraTurnSeat = -1;
  extraActive = false;
  legendsOn = false;
  featDeck: string[] = [];
  featDiscard: string[] = [];
  featRevealed: FeatState[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  turnLog: Record<string, any> = {};
  lastPlayedCard: Card | null = null;
  /** Josh McCloud drew this card and must play it now. */
  joshCard: Card | null = null;
  hitByFeat = false;
  /** Who has attacked whom: hostility[from][to] counts targeted attacks (a BANG!, a Duello!,
   *  a Panico!, a Jail...). Everyone at the table sees these, so the bots may use them. */
  hostility: number[][] = [];

  // ===========================================================================
  // Setup
  // ===========================================================================

  /** Deals a new game. Seats follow the order of `playerNames`. Pass a non-zero
   *  `seed` for a reproducible game. With `pickCharacters`, the game waits for every
   *  player to choose one of their two offered characters; without it, each player
   *  gets their first offer at once. */
  setup(playerNames: string[], seed = 0, pickCharacters = false, cardSets: string[] = [C.SET_BASE]): string {
    const count = playerNames.length;
    const dodgeCity = cardSets.includes(C.SET_DODGE_CITY);
    const [lowest, highest] = GameState.playerLimits(cardSets);
    if (count < lowest || count > highest) return `Delta Bang needs ${lowest} to ${highest} players.`;

    if (seed !== 0) this.rng.seed(seed);
    else this.rng.seed(Rng.freshSeed());

    const roles = R.lineupFor(count, dodgeCity);
    if (roles.length === 0) return "That line-up needs Dodge City.";
    this.rng.shuffle(roles);
    this.threePlayer = dodgeCity && count === 3;
    this.sets = [...cardSets];
    const characters = Ch.pool(this.sets);
    this.rng.shuffle(characters);

    this.players = [];
    for (let seat = 0; seat < count; seat++) {
      const p = new PlayerState();
      p.seat = seat;
      p.name = String(playerNames[seat]);
      p.role = roles[seat];
      p.offers = characters.slice(seat * Ch.OFFERS_PER_PLAYER, (seat + 1) * Ch.OFFERS_PER_PLAYER);
      this.players.push(p);
    }

    this.deck = C.buildDeck(this.sets);
    this.rng.shuffle(this.deck);
    this.goldRush = this.sets.includes(C.SET_GOLD_RUSH);
    this.legendsOn = this.sets.includes(C.SET_LEGENDS);
    this.featDeck = [];
    this.featDiscard = [];
    this.featRevealed = [];
    this.turnLog = {};
    this.logLines = [];
    this.logTotal = 0;
    if (this.legendsOn) {
      this.featDeck = [...F.ALL];
      this.rng.shuffle(this.featDeck);
      this.revealFeat();
    }
    this.goldHeap = this.goldRush ? 30 : 0;
    this.extraTurnSeat = -1;
    this.extraActive = false;
    this.equipMarket = [];
    this.equipDeck = [];
    if (this.goldRush) {
      this.equipDeck = C.buildEquipment(this.deck.length);
      this.rng.shuffle(this.equipDeck);
      for (let i = 0; i < 3; i++) this.equipMarket.push(this.equipDeck.pop()!);
    }
    this.discardPile = [];
    this.hostility = this.players.map(() => this.players.map(() => 0));
    this.kitLook = [];
    this.kitTaken = 0;
    this.winners = "";
    this.pending = {};
    this.pendingQueue = [];
    this.joshCard = null;
    this.turnNumber = 0;
    this.currentSeat = this.firstSeat();
    this.phase = Phase.CHOOSE_CHARACTER;
    this.addLog("Everyone chooses a character.");

    if (!pickCharacters) {
      for (const p of this.players) this.pickCharacter(p.seat, p.offers[0]);
    }
    return "";
  }

  /** Testing (bot games): this seat plays `character`. If someone else was offered it, they swap. */
  forceCharacter(seat: number, character: string): string {
    if (this.phase !== Phase.CHOOSE_CHARACTER || !this.isValidSeat(seat)) return "The game has already started.";
    if (!Ch.pool(this.sets).includes(character)) return "That character needs an expansion that is off.";
    const mine = this.players[seat].offers;
    if (!mine.includes(character)) {
      const other = this.players.find((p) => p.offers.includes(character));
      if (other) other.offers[other.offers.indexOf(character)] = mine[0];
      mine[0] = character;
    }
    return this.pickCharacter(seat, character);
  }

  /** A player picks one of their two offered characters. The game starts once everyone has picked. */
  pickCharacter(seat: number, character: string): string {
    if (this.phase !== Phase.CHOOSE_CHARACTER) return "Everyone has already chosen.";
    if (!this.isValidSeat(seat)) return "There is no such seat.";
    const p = this.players[seat];
    if (this.abilityOf(p) !== "") return "You have already chosen your character.";
    if (!p.offers.includes(character)) return "That character is not one of your two choices.";

    p.character = character;
    p.maxHp = Ch.baseHp(character) + (p.role === R.WARDEN ? 1 : 0);
    p.hp = p.maxHp;
    this.addLog(`${p.name} has chosen.`);

    for (const other of this.players) if (this.abilityOf(other) === "") return "";
    this.beginGame();
    return "";
  }

  /** Gives every player who has not chosen yet their first offer. */
  pickDefaults(): void {
    for (const p of this.players) {
      if (this.phase !== Phase.CHOOSE_CHARACTER) return;
      if (this.abilityOf(p) === "") this.pickCharacter(p.seat, p.offers[0]);
    }
  }

  private beginGame(): void {
    if (this.legendsOn) {
      for (const p of this.players) p.fame = 5;
    }
    const first = this.firstSeat();
    for (const p of this.players) {
      // Legends: 4 cards whatever the health, and 5 for the sixth player on.
      const place = (p.seat - first + this.players.length) % this.players.length;
      this.draw(p, this.legendsOn ? (place >= 5 ? 5 : 4) : p.hp);
    }
    this.currentSeat = first;
    if (this.threePlayer) this.addLog(`${this.players[this.currentSeat].name} begins. Good luck, everyone.`);
    else this.addLog(`${this.players[this.currentSeat].name} is the Sheriff. Good luck, everyone.`);
    this.startTurn();
  }

  /** Who takes the first turn: the Sheriff, or the Deputy in the 3-player game. */
  firstSeat(): number {
    const sheriff = this.wardenSeat();
    if (sheriff !== -1) return sheriff;
    for (const p of this.players) if (p.role === R.DEPUTY) return p.seat;
    return 0;
  }

  /** How many players a game with these card sets takes: 3 to 8 with Dodge City, otherwise 4 to 7. */
  static playerLimits(cardSets: string[]): [number, number] {
    if (cardSets.includes(C.SET_DODGE_CITY)) return [3, 8];
    return [MIN_PLAYERS, MAX_PLAYERS];
  }

  // ===========================================================================
  // Queries
  // ===========================================================================

  /** The seat that must act next, or -1 when nobody can act alone. */
  getActorSeat(): number {
    if (this.phase === Phase.RESPOND) return Number(this.pending.responder);
    if (this.phase === Phase.GAME_OVER || this.phase === Phase.CHOOSE_CHARACTER) return -1;
    if (this.phase === Phase.FLIP) return this.flipWaiting!.seat;
    return this.currentSeat;
  }

  isOver(): boolean {
    return this.phase === Phase.GAME_OVER;
  }

  wardenSeat(): number {
    for (const p of this.players) if (p.role === R.WARDEN) return p.seat;
    return -1;
  }

  aliveSeats(): number[] {
    return this.players.filter((p) => p.alive).map((p) => p.seat);
  }

  aliveCount(): number {
    return this.aliveSeats().length;
  }

  isValidSeat(seat: number): boolean {
    return Number.isInteger(seat) && seat >= 0 && seat < this.players.length;
  }

  private veraTargets(p: PlayerState): number[] {
    return this.players
      .filter((o) => o.seat !== p.seat && o.alive && o.character !== Ch.VERA_CUSTER)
      .map((o) => o.seat);
  }

  /** The character whose ability `p` uses now. Vera Custer uses the one she copied. */
  abilityOf(p: PlayerState): string {
    if (p.character === Ch.VERA_CUSTER && p.copied !== "") return p.copied;
    if (p.character === Ch.LEGEND_WILLY_THE_KID) return Ch.WILLY_THE_KID;
    if (p.character === Ch.LEGEND_VULTURE_SAM) return Ch.VULTURE_SAM;
    return p.character;
  }

  /** During Belle Star's turn, the cards in front of every other player do nothing. */
  private inFrontActive(owner: PlayerState): boolean {
    if (owner.seat === this.currentSeat) return true;
    return this.abilityOf(this.players[this.currentSeat]) !== Ch.BELLE_STAR;
  }

  /** Distance from one living player to another. Minimum 1. */
  distance(fromSeat: number, toSeat: number): number {
    const seats = this.aliveSeats();
    const a = seats.indexOf(fromSeat);
    const b = seats.indexOf(toSeat);
    if (a === -1 || b === -1 || a === b) return 0;
    let steps = Math.abs(a - b);
    steps = Math.min(steps, seats.length - steps);
    const fromP = this.players[fromSeat];
    const toP = this.players[toSeat];
    if (toP.hasEquipment(C.MUSTANG) && this.inFrontActive(toP)) steps += 1;
    if (toP.hasEquipment(C.HIDEOUT) && this.inFrontActive(toP)) steps += 1;
    if (this.abilityOf(toP) === Ch.PAUL_REGRET || this.abilityOf(toP) === Ch.LEGEND_PAUL_REGRET) steps += 1;
    if (fromP.hasEquipment(C.SCOPE) && this.inFrontActive(fromP)) steps -= 1;
    if (fromP.hasEquipment(C.BINOCULAR) && this.inFrontActive(fromP)) steps -= 1;
    if (this.abilityOf(fromP) === Ch.LEGEND_ROSE_DOOLAN) return 1;
    if (this.abilityOf(fromP) === Ch.ROSE_DOOLAN) steps -= 1;
    return Math.max(steps, 1);
  }

  weaponRange(seat: number): number {
    const p = this.players[seat];
    if (!p.weapon) return C.DEFAULT_RANGE;
    return C.weaponRange(p.weapon.kind);
  }

  canShootAgain(seat: number): boolean {
    const p = this.players[seat];
    return (
      this.shotsThisTurn === 0 ||
      this.abilityOf(p) === Ch.WILLY_THE_KID ||
      (p.weapon !== null && p.weapon.kind === C.REPEATER)
    );
  }

  /** Seats that `seat` could aim a card of `kind` at right now (ignoring other limits). */
  getValidTargets(seat: number, kind: string, suit = ""): number[] {
    const targets: number[] = [];
    const targeting = C.targetingOf(kind);
    if (targeting === "none") return targets;
    for (const other of this.aliveSeats()) {
      if (other === seat && kind !== C.TEQUILA_CARD) continue;
      let ok = false;
      switch (targeting) {
        case "in_range":
          ok = this.distance(seat, other) <= this.weaponRange(seat);
          break;
        case "adjacent":
          ok = this.distance(seat, other) <= 1;
          break;
        case "any_other":
          ok = true;
          break;
      }
      if (ok && (kind === C.HEIST || kind === C.SABOTAGE || kind === C.RAG_TIME)) {
        ok = this.players[other].hasAnyCard();
      }
      // A Jail never goes on the Sheriff, nor on someone already in jail.
      if (ok && kind === C.JAIL) {
        ok = this.players[other].role !== R.WARDEN && !this.players[other].hasEquipment(C.JAIL);
      }
      // Apache Kid is unaffected by Diamonds played by others (his ability is off in a Duello!).
      if (ok && suit === "diamonds" && kind !== C.STANDOFF && this.diamondShield(this.players[other])) ok = false;
      // Legend Paul Regret: a BANG! at him costs another card from the hand.
      if (ok && kind === C.SHOT && this.abilityOf(this.players[other]) === Ch.LEGEND_PAUL_REGRET && this.players[seat].hand.length < 2) ok = false;
      if (ok) targets.push(other);
    }
    return targets;
  }

  /** Who a green card in front of `seat` can be used on (none for the ones that aren't aimed). */
  greenTargets(seat: number, card: Card): number[] {
    return this.aliveSeats().filter((other) => {
      if (other === seat) return false;
      const them = this.players[other];
      if (card.suit === "diamonds" && this.diamondShield(them)) return false;
      switch (card.kind) {
        case C.KNIFE:
        case C.DERRINGER:
          return this.distance(seat, other) === 1;
        case C.PEPPERBOX:
          return this.distance(seat, other) <= this.weaponRange(seat);
        case C.BUFFALO_RIFLE:
          return true;
        case C.CONESTOGA:
        case C.CAN_CAN:
          return them.hasAnyCard();
      }
      return false;
    });
  }

  /** What `seat` can do besides playing hand cards as themselves (see Mode). */
  getModes(seat: number): Mode[] {
    const modes: Mode[] = [];
    if (this.phase !== Phase.PLAY || seat !== this.currentSeat || !this.isValidSeat(seat) || this.joshCard || this.turnLog.boast_pending) return modes;
    const p = this.players[seat];
    for (const card of p.equipment) {
      if (!C.GREEN_KINDS.includes(card.kind) || this.isGreenMissed(card.kind) || (card.turn ?? -1) >= this.turnNumber) continue;
      if (card.kind === C.CANTEEN && p.hp >= p.maxHp) continue;
      const aim = ![C.CANTEEN, C.PONY_EXPRESS, C.HOWITZER].includes(card.kind);
      const targets = aim ? this.greenTargets(seat, card) : [];
      if (aim && targets.length === 0) continue;
      modes.push({
        id: `green${card.id}`, label: `Use the ${C.displayName(card.kind)}`, cards: [card.id], aim, targets,
        choice: card.kind === C.CONESTOGA || card.kind === C.CAN_CAN, action: { type: "use_green", card_id: card.id },
      });
    }
    if (this.canFreeBang(p)) {
      const targets = this.aliveSeats().filter((t) => t !== seat && this.distance(seat, t) <= this.weaponRange(seat));
      if (targets.length > 0) modes.push({ id: "legend_bang", label: "Free BANG!", cards: [], aim: true, targets, choice: false, action: { type: "legend_bang" } });
    }
    if (this.abilityOf(p) === Ch.LEGEND_CALAMITY_JANET && this.canShootAgain(seat) && p.hand.length > 0) {
      const targets = this.getValidTargets(seat, C.SHOT);
      if (targets.length > 0) modes.push({ id: "calamity", label: "Any card as a BANG!", cards: p.hand.map((c) => c.id), aim: true, targets, choice: false, action: { type: "calamity_bang" } });
    }
    if (this.abilityOf(p) === Ch.LEGEND_ROSE_DOOLAN && !p.roseUsed) {
      const cards = this.roseCards(p).map((c) => c.id);
      const targets = this.getValidTargets(seat, C.HEIST);
      if (cards.length > 0 && targets.length > 0) modes.push({ id: "rose", label: "A blue card as a Panico!", cards, aim: true, targets, choice: true, action: { type: "rose_panic" } });
    }
    return modes;
  }

  /** Legend Rose Doolan's own blue cards, in hand and in play. */
  private roseCards(p: PlayerState): Card[] {
    return [...p.hand, ...p.equipment, ...(p.weapon ? [p.weapon] : [])].filter((c) => this.isBlue(c.kind) && !C.isGold(c.kind));
  }

  /** Legend Sid Ketchum after gaining a life point, or Legend Willy the Kid instead of claiming a Feat. */
  private canFreeBang(p: PlayerState): boolean {
    return p.freeBang || (p.character === Ch.LEGEND_WILLY_THE_KID && !this.turnLog.feat_done);
  }

  /** What a card does when `seat` plays it. Calamity Janet plays Mancato! as Bang!. */
  playKindOf(seat: number, card: Card): string {
    return this.playKind(this.players[seat], card);
  }

  playKind(p: PlayerState, card: Card): string {
    const kind = card.kind;
    if (kind === C.DODGE && this.abilityOf(p) === Ch.CALAMITY_JANET) return C.SHOT;
    if (kind === C.DODGE && this.abilityOf(p) === Ch.LEGEND_CALAMITY_JANET) return C.SHOT;
    return kind;
  }

  /** Whether a card of `kind` can answer a request that needs `needed`. */
  countsAs(p: PlayerState, kind: string, needed: string): boolean {
    if (kind === needed) return true;
    if (kind === C.SCHIVATA && needed === C.DODGE) return true;
    if (this.abilityOf(p) === Ch.LEGEND_CALAMITY_JANET && (needed === C.DODGE || needed === C.SHOT)) return true;
    if (this.abilityOf(p) === Ch.CALAMITY_JANET) {
      return (needed === C.DODGE && kind === C.SHOT) || (needed === C.SHOT && kind === C.DODGE);
    }
    if (this.abilityOf(p) === Ch.ELENA_FUENTE && needed === C.DODGE) return true;
    return false;
  }

  /** Why `seat` may not play `card` at all right now, or "" if nothing stops it. */
  cardBlocker(seat: number, card: Card): string {
    const p = this.players[seat];
    const kind = this.playKind(p, card);
    if (this.needsSecondCard(kind) && p.hand.length < 2) return "You need another card to discard.";
    switch (kind) {
      case C.DODGE:
      case C.SCHIVATA:
        return `A ${C.displayName(kind)} can only be played when you are shot.`;
      case C.SHOT:
        if (!this.canShootAgain(seat)) return "You have already fired this turn.";
        break;
      case C.TONIC:
        if (this.aliveCount() <= 2) return "Birra has no effect with only two players left.";
        if (p.hp >= p.maxHp) return "You are already at full health.";
        break;
    }
    if (C.isEquipment(kind) && kind !== C.JAIL && p.hasEquipment(kind)) {
      return `You already have a ${C.displayName(kind)} in play.`;
    }
    if (C.targetingOf(kind) !== "none" && this.getValidTargets(seat, kind, str(card.suit)).length === 0) {
      if (kind === C.JAIL) return "There is nobody to put in Jail: it can't be played on the Sheriff or on someone already in Jail.";
      if (kind === C.SHOT) return "Nobody is within your range.";
      return "There is nobody you can use that on.";
    }
    return "";
  }

  /** Why the cards in a seat's hand that getOptions leaves out can't be used right now. */
  getBlocked(seat: number): Record<number, string> {
    const p = this.players[seat];
    const reasons: Record<number, string> = {};
    if (!p.alive || this.phase === Phase.GAME_OVER || this.phase === Phase.CHOOSE_CHARACTER) return reasons;
    const options = this.getOptions(seat);
    for (const card of p.hand) {
      if (card.id in options) continue;
      if (seat !== this.getActorSeat()) reasons[card.id] = "It is not your turn.";
      else if (this.phase === Phase.PLAY) reasons[card.id] = this.cardBlocker(seat, card);
      else if (this.phase === Phase.RESPOND && this.pending.needs) reasons[card.id] = `You need a ${C.displayName(this.pending.needs)} to answer.`;
    }
    return reasons;
  }

  /** Whether a card makes you discard a second card as well. */
  needsSecondCard(kind: string): boolean {
    return [C.BRAWL, C.TEQUILA_CARD, C.WHISKY, C.SPRINGFIELD, C.RAG_TIME].includes(kind);
  }

  /** The green cards that stand in for a Mancato! from the turn after they were played. */
  isGreenMissed(kind: string): boolean {
    return [C.SOMBRERO, C.TEN_GALLON_HAT, C.BIBLE, C.IRON_PLATE].includes(kind);
  }

  private missedDraws(kind: string): boolean {
    return kind === C.BIBLE || kind === C.SCHIVATA;
  }

  /** Cards the given seat can use right now, as { card_id: [target seats] }. */
  getOptions(seat: number): Record<number, number[]> {
    if (this.phase === Phase.FLIP || this.joshCard || this.turnLog.boast_pending) return {};
    const options: Record<number, number[]> = {};
    if (seat !== this.getActorSeat()) return options;
    const p = this.players[seat];
    switch (this.phase) {
      case Phase.PLAY:
        for (const card of p.hand) {
          if (this.cardBlocker(seat, card) === "") {
            options[card.id] = this.getValidTargets(seat, this.playKind(p, card), str(card.suit));
          }
        }
        break;
      case Phase.RESPOND:
        for (const card of p.hand) {
          if (this.pending.reason === REASON_TOLL || this.countsAs(p, card.kind, this.pending.needs)) options[card.id] = [];
        }
        for (const card of p.equipment) {
          // During Belle Star's turn the green cards in front of the others do nothing either.
          if (this.inFrontActive(p) && this.isGreenMissed(card.kind) && this.pending.needs === C.DODGE && (card.turn ?? -1) < this.turnNumber) {
            options[card.id] = [];
          }
        }
        break;
      case Phase.DISCARD:
        for (const card of p.hand) options[card.id] = [];
        break;
    }
    return options;
  }

  /** How many cards the current player still has to throw away in the DISCARD phase. */
  cardsToDiscard(): number {
    const p = this.players[this.currentSeat];
    return Math.max(p.hand.length - this.handLimit(p), 0);
  }

  handLimit(p: PlayerState): number {
    if (p.hasEquipment(C.GR_GUN_BELT)) return 8;
    if (this.abilityOf(p) === Ch.SEAN_MALLORY) return 10;
    // Legends: someone on their last life point may still keep 2 cards.
    if (this.legendsOn && p.hp === 1) return 2;
    return Math.max(p.hp, 0);
  }

  canSidHeal(seat: number): boolean {
    if (this.phase === Phase.FLIP) return false;
    if (!this.isValidSeat(seat) || this.phase === Phase.GAME_OVER || this.phase === Phase.CHOOSE_CHARACTER) return false;
    const p = this.players[seat];
    return (
      p.alive &&
      (this.abilityOf(p) === Ch.SID_KETCHUM || this.abilityOf(p) === Ch.LEGEND_SID_KETCHUM) &&
      p.hp < p.maxHp &&
      p.hand.length >= 2
    );
  }

  /** The active abilities and cards the current player can use right now, as actions with a "label". */
  getActions(seat: number): Action[] {
    if (this.phase === Phase.FLIP) return [];
    const actions: Action[] = [];
    if (this.phase !== Phase.PLAY || seat !== this.currentSeat || !this.isValidSeat(seat)) return actions;
    const p = this.players[seat];
    if (this.goldRush && !this.turnLog.boast_pending) actions.push(...this.goldActions(seat));
    if (this.joshCard) return actions;
    actions.push(...this.featActions(seat));
    switch (this.abilityOf(p)) {
      case Ch.CHUCK_WENGAM:
        if (p.hp > 1) actions.push({ type: "chuck_draw", label: "Lose 1 health: draw 2 cards" });
        break;
      case Ch.JOSE_DELGADO:
        if (p.joseUses < 2) {
          for (const card of p.hand) {
            if (this.isBlue(card.kind)) {
              actions.push({ type: "jose_draw", card_id: card.id, label: `Discard the ${C.displayName(card.kind)}: draw 2` });
            }
          }
        }
        break;
      case Ch.DOC_HOLYDAY:
        if (!p.docUsed) actions.push({ type: "doc_start", label: "Doc Holyday: BANG! for 2 cards" });
        break;
    }
    return actions;
  }

  /** Blue-bordered cards: equipment and weapons, but not the green ones. */
  isBlue(kind: string): boolean {
    if (C.GREEN_KINDS.includes(kind)) return false;
    return C.isEquipment(kind) || C.isWeapon(kind);
  }

  /** The draw-phase choices the current player has, as actions with a "label". */
  getDrawChoices(seat: number): Action[] {
    const choices: Action[] = [];
    if (this.phase !== Phase.DRAW || seat !== this.currentSeat) return choices;
    const p = this.players[seat];
    if (p.character === Ch.VERA_CUSTER && p.copied === "") {
      for (const target of this.veraTargets(p)) {
        choices.push({ type: "vera_copy", target, label: `Take ${Ch.displayName(this.players[target].character)}'s ability` });
      }
      return choices;
    }
    switch (this.abilityOf(p)) {
      case Ch.LEGEND_JESSE_JONES:
        for (const other of this.players) {
          if (other.seat === seat || !other.alive || other.hand.length === 0) continue;
          if (p.jesseLook === -1) choices.push({ type: "legend_jesse_look", target: other.seat, label: `Look at ${other.name}'s hand` });
          if (p.jesseLook !== other.seat) continue;
          for (const card of other.hand) {
            choices.push({
              type: "legend_jesse_take", target: other.seat, card_id: card.id,
              label: `Take the ${C.displayName(card.kind)} from ${other.name}'s hand`,
            });
          }
        }
        break;
      case Ch.LEGEND_KIT_CARLSON:
        for (const cardId of p.legendDrawIds) {
          const drawn = this.findCard(p.hand, cardId);
          if (!drawn) continue;
          for (const other of this.players) {
            if (other.seat !== seat && other.alive) {
              choices.push({ type: "legend_kit_give", card_id: cardId, target: other.seat, label: `Give the ${C.displayName(drawn.kind)} to ${other.name}` });
            }
          }
        }
        choices.push({ type: "legend_kit_keep", label: "Keep all three" });
        break;
      case Ch.KIT_CARLSON:
        for (const card of this.kitLook) {
          choices.push({ type: "kit_take", card_id: card.id, label: `Take the ${C.displayName(card.kind)} (${this.cardLabel(card)})` });
        }
        break;
      case Ch.JESSE_JONES:
        choices.push({ type: "draw_deck", label: "Draw from the deck" });
        for (const other of this.players) {
          if (other.seat !== seat && other.alive && other.hand.length > 0) {
            choices.push({ type: "draw_hand", target: other.seat, label: `Draw from ${other.name}'s hand` });
          }
        }
        break;
      case Ch.DUTCH_WILL:
        for (const cardId of p.dutchIds) {
          const c = this.findCard(p.hand, cardId);
          choices.push({ type: "dutch_discard", card_id: cardId, label: `Discard the ${C.displayName(c ? c.kind : "")}` });
        }
        break;
      case Ch.PAT_BRENNAN:
        choices.push({ type: "draw_deck", label: "Draw two cards from the deck" });
        for (const owner of this.players) {
          const inPlay = [...owner.takeableEquipment(), ...(owner.weapon ? [owner.weapon] : [])];
          for (const card of inPlay) {
            choices.push({ type: "draw_play", target: owner.seat, card_id: card.id, label: `Take the ${C.displayName(card.kind)} from ${owner.name}` });
          }
        }
        break;
      case Ch.PEDRO_RAMIREZ:
        choices.push({ type: "draw_deck", label: "Draw from the deck" });
        if (this.discardPile.length > 0) {
          const top = this.discardPile[this.discardPile.length - 1];
          choices.push({ type: "draw_discard", label: `Draw the ${C.displayName(top.kind)} from the discard pile` });
        }
        break;
    }
    return choices;
  }

  private legendJesseTargets(p: PlayerState): number[] {
    return this.players.filter((o) => o.seat !== p.seat && o.alive && o.hand.length > 0).map((o) => o.seat);
  }

  /** Every card the game knows about. Used by the tests to prove nothing is lost. */
  totalCardCount(): number {
    let total = this.deck.length + this.discardPile.length + this.kitLook.length;
    total += this.equipDeck.length + this.equipMarket.length;
    total += Array.isArray(this.pending.cards) ? this.pending.cards.length : 0;
    if (this.joshCard) total += 1;
    for (const p of this.players) total += p.hand.length + p.equipment.length + (p.weapon ? 1 : 0);
    return total;
  }

  // ===========================================================================
  // Views (what each player is allowed to see)
  // ===========================================================================

  /** A snapshot for one seat. Hidden information (other hands, secret roles) is removed.
   *  Pass -1 for a spectator view. */
  getView(seat: number): View {
    const revealedAll = this.phase === Phase.GAME_OVER;
    const valid = this.isValidSeat(seat);
    const publicPlayers: PublicPlayer[] = this.players.map((p) => {
      const showsRole = revealedAll || this.threePlayer || p.seat === seat || p.role === R.WARDEN || !p.alive;
      return {
        seat: p.seat,
        name: p.name,
        // Picks stay secret until everyone has chosen.
        character: this.phase !== Phase.CHOOSE_CHARACTER || p.seat === seat ? p.character : "",
        role: showsRole ? p.role : "",
        hp: p.hp,
        max_hp: p.maxHp,
        alive: p.alive,
        hand_count: p.hand.length,
        equipment: clone(p.equipment),
        gold: p.gold,
        weapon: p.weapon ? { ...p.weapon } : null,
        distance: valid && this.players[seat].alive ? this.distance(seat, p.seat) : 0,
        fame: p.fame,
        legend: p.legend,
      };
    });

    let myHand: Card[] = [];
    let myOffers: string[] = [];
    let myLook: Card[] = [];
    if (valid) {
      myHand = clone(this.players[seat].hand);
      if (this.phase === Phase.CHOOSE_CHARACTER && this.abilityOf(this.players[seat]) === "") {
        myOffers = [...this.players[seat].offers];
      }
      if (this.phase === Phase.DRAW && seat === this.currentSeat && this.abilityOf(this.players[seat]) === Ch.KIT_CARLSON) {
        myLook = clone(this.kitLook);
      }
    }
    const choosing: number[] = [];
    if (this.phase === Phase.CHOOSE_CHARACTER) {
      for (const p of this.players) if (this.abilityOf(p) === "") choosing.push(p.seat);
    }

    return {
      my_seat: seat,
      hand: myHand,
      players: publicPlayers,
      current_seat: this.currentSeat,
      actor_seat: this.getActorSeat(),
      phase: this.phase,
      pending: clone(this.pending),
      deck_count: this.deck.length,
      gold_rush: this.goldRush,
      gold_heap: this.goldHeap,
      legends_on: this.legendsOn,
      feats: clone(this.featRevealed),
      market: clone(this.equipMarket),
      discard_top: this.discardPile.length > 0 ? { ...this.discardPile[this.discardPile.length - 1] } : null,
      turn: this.turnNumber,
      my_range: valid ? this.weaponRange(seat) : 0,
      can_shoot: valid ? this.canShootAgain(seat) : false,
      to_discard: this.phase === Phase.DISCARD ? this.cardsToDiscard() : 0,
      options: valid ? this.getOptions(seat) : {},
      blocked: valid ? this.getBlocked(seat) : {},
      actions: valid ? this.getActions(seat) : [],
      modes: valid ? this.getModes(seat) : [],
      offers: myOffers,
      choosing,
      draw_choices: valid ? this.getDrawChoices(seat) : [],
      kit_look: myLook,
      sid_heal_ok: valid ? this.canSidHeal(seat) : false,
      winners: this.winners,
      three_player: this.threePlayer,
      sets: [...this.sets],
      log: this.logLines.slice(Math.max(this.logLines.length - VIEW_LOG_LINES, 0)),
      log_total: this.logTotal,
      draws: clone(this.draws),
      // The Hearts someone could discard to leave Jail are still secret.
      flip: this.flipWaiting?.kind === JAIL_HEART && this.flipWaiting.seat !== seat ? { ...clone(this.flipWaiting), cards: [] } : clone(this.flipWaiting),
    };
  }

  // ===========================================================================
  // Actions
  // ===========================================================================

  /**
   * Plays one action. A "draw!" can come up in the middle of one (a Barrel, or Jail and
   * Dynamite as a turn starts). When a person may choose between the flipped cards, the game
   * stops there in Phase.FLIP; their "choose_flip" goes back to the state before the action
   * and plays it again with that choice. The random generator is part of the state, so
   * everything up to the choice comes out the same.
   */
  applyAction(seat: number, action: Action): string {
    if (this.phase === Phase.FLIP) return this.chooseFlip(seat, action);
    if (!this.humanSeats.some((s) => this.players[s]?.alive && (this.legendsOn || this.flipCount(this.players[s]) > 1))) {
      return this.applyActionNow(seat, action);
    }
    this.flipAnswers = [];
    return this.applyWithFlips(this.snapshot(), seat, action);
  }

  private applyWithFlips(before: Record<string, unknown>, seat: number, action: Action): string {
    this.flipNext = 0;
    try {
      return this.applyActionNow(seat, action);
    } catch (stop) {
      if (!(stop instanceof FlipChoice)) throw stop;
      this.flipWaiting = stop.flip;
      this.flipPaused = { before, seat, action: clone(action), logTotal: this.logTotal };
      this.phase = Phase.FLIP;
      return "";
    }
  }

  private chooseFlip(seat: number, action: Action): string {
    const paused = this.flipPaused!;
    if (seat !== this.flipWaiting!.seat) return "It is not your move.";
    const id = num(action, "card_id", -1);
    if (str(action?.type) !== "choose_flip" || !(this.flipWaiting!.cards.some((c) => c.id === id) || (id === -1 && this.flipWaiting!.kind === JAIL_HEART))) return "Choose one of the flipped cards.";
    // Lines added while waiting (someone left, say) are not part of the action: keep them.
    const news = this.logTotal > paused.logTotal ? this.logLines.slice(paused.logTotal - this.logTotal) : [];
    this.flipAnswers.push({ id, news });
    this.flipWaiting = null;
    this.flipPaused = null;
    Object.assign(this, deepCopy(paused.before));
    return this.applyWithFlips(paused.before, paused.seat, paused.action);
  }

  /** The whole game except the bookkeeping of a waiting choice. */
  private snapshot(): Record<string, unknown> {
    const { humanSeats: _h, flipWaiting: _w, flipPaused: _p, flipAnswers: _a, flipNext: _n, ...game } = this as unknown as Record<string, unknown>;
    return deepCopy(game);
  }

  private applyActionNow(seat: number, action: Action): string {
    if (this.phase === Phase.GAME_OVER) return "The game is over.";
    this.draws = [];
    if (!action || typeof action !== "object") return "Unknown action.";
    const type = str(action.type);
    if (type === "pick_character") return this.pickCharacter(seat, str(action.character));
    if (this.phase === Phase.CHOOSE_CHARACTER) return "Everyone must choose a character first.";
    if (type === "sid_heal") return this.sidHeal(seat, Array.isArray(action.card_ids) ? action.card_ids : []);
    if (!this.isValidSeat(seat) || seat !== this.getActorSeat()) return "It is not your move.";
    if (this.turnLog.boast_pending && type !== "feat_boast_place") return "Place your Fame token first.";
    if (this.joshCard && type !== "gr_josh_use") return `Play the ${C.displayName(this.joshCard.kind)} you drew first.`;

    let result = "";
    switch (type) {
      case "play":
        if (this.phase !== Phase.PLAY) return "You can't play cards right now.";
        result = this.playCard(seat, num(action, "card_id", -1), num(action, "target", -1),
          num(action, "target_card", RANDOM_HAND_CARD), num(action, "extra_card_id", -1));
        break;
      case "chuck_draw":
        if (this.phase !== Phase.PLAY) return "You can only do that on your turn.";
        result = this.chuckDraw(seat);
        break;
      case "jose_draw":
        if (this.phase !== Phase.PLAY) return "You can only do that on your turn.";
        result = this.joseDraw(seat, num(action, "card_id", -1));
        break;
      case "holyday_bang":
        if (this.phase !== Phase.PLAY) return "You can only do that on your turn.";
        result = this.holydayBang(seat, action);
        break;
      case "brawl_take":
        if (this.phase !== Phase.RESPOND || str(this.pending.reason) !== REASON_BRAWL) return "There is nothing to take right now.";
        result = this.brawlTake(seat, num(action, "card_id", -1));
        break;
      case "vera_copy":
      case "draw_play":
        if (this.phase !== Phase.DRAW) return "You don't need to draw right now.";
        result = this.drawChoice(seat, type, action);
        break;
      case "respond":
        if (this.phase !== Phase.RESPOND) return "There is nothing to respond to.";
        result = this.respond(seat, num(action, "card_id", -1));
        break;
      case "take_revealed":
        if (this.phase !== Phase.RESPOND || str(this.pending.reason) !== REASON_EMPORIO) return "There is nothing to take right now.";
        result = this.takeRevealed(seat, num(action, "card_id", -1));
        break;
      case "end_turn":
        if (this.phase !== Phase.PLAY) return "You can't end your turn right now.";
        result = this.endTurn(seat);
        break;
      case "discard":
        if (this.phase !== Phase.DISCARD) return "You don't need to discard.";
        result = this.discard(seat, num(action, "card_id", -1));
        break;
      case "use_green":
        if (this.phase !== Phase.PLAY) return "You can only do that on your turn.";
        result = this.useGreen(seat, action);
        break;
      case "calamity_bang":
      case "rose_panic":
      case "legend_bang":
        if (this.phase !== Phase.PLAY) return "You can only do that on your turn.";
        result = this.legendAction(seat, type, action);
        break;
      case "gr_josh_use":
      case "gr_buy":
      case "gr_force":
      case "gr_beer_gold":
      case "gr_draw_gold":
      case "gr_rucksack":
      case "gr_jacky":
      case "gr_josh":
        if (this.phase !== Phase.PLAY) return "You can only do that on your turn.";
        if (!this.goldRush) return "Gold Rush is not in this game.";
        result = this.goldAction(seat, type, action);
        break;
      case "feat_perform":
      case "feat_boast":
      case "feat_boast_place":
      case "feat_claim":
        if (this.phase !== Phase.PLAY || !this.legendsOn) return "You can't do that right now.";
        result = this.featAction(seat, type, action);
        break;
      case "dutch_discard":
      case "draw_deck":
      case "draw_discard":
      case "draw_hand":
      case "kit_take":
      case "legend_kit_give":
      case "legend_kit_keep":
      case "legend_jesse_look":
      case "legend_jesse_take":
        if (this.phase !== Phase.DRAW) return "You don't need to draw right now.";
        result = this.drawChoice(seat, type, action);
        break;
      default:
        return "Unknown action.";
    }
    if (result === "") this.continueAfterAction();
    return result;
  }

  addLog(line: string): void {
    this.logLines.push(line);
    this.logTotal += 1;
    if (this.logLines.length > LOG_LIMIT) this.logLines.shift();
  }

  private playCard(seat: number, cardId: number, target: number, targetCard: number, extraId = -1): string {
    const p = this.players[seat];
    const card = this.findCard(p.hand, cardId);
    if (!card) return "You don't have that card.";
    const error = this.validatePlay(seat, card, target, targetCard, extraId);
    if (error !== "") return error;

    this.takeCard(p.hand, cardId);
    const kind = this.playKind(p, card);
    if (this.needsSecondCard(kind)) this.discardPile.push(this.takeCard(p.hand, extraId)!);
    if (HOSTILE_KINDS.includes(kind)) this.noteHostility(seat, target);

    if (C.isWeapon(kind)) {
      if (p.weapon) this.discardPile.push(p.weapon);
      p.weapon = card;
      this.addLog(`${p.name} equips a ${C.displayName(kind)}.`);
      return "";
    }
    if (kind === C.JAIL) {
      this.players[target].equipment.push(card);
      this.addLog(`${p.name} puts a Jail in front of ${this.players[target].name}.`);
      return "";
    }
    if (C.isEquipment(kind)) {
      card.turn = this.turnNumber; // Green cards wait a turn before they can be used.
      p.equipment.push(card);
      this.addLog(`${p.name} equips a ${C.displayName(kind)}.`);
      return "";
    }

    this.discardPile.push(card);
    this.lastPlayedCard = card;
    const t = this.players[target];
    if (AIMED_BROWN.includes(kind) && this.abilityOf(t) === Ch.LEGEND_JOURDONNAIS) {
      this.addLog(`${p.name} plays ${C.displayName(kind)} on ${t.name}.`);
      if (this.ignoresCard(t)) return "";
    }
    switch (kind) {
      case C.SHOT: {
        this.shotsThisTurn += 1;
        // Calamity Janet and the like: say which card it really was.
        this.addLog(`${p.name} shoots at ${t.name}!${card.kind === C.SHOT ? "" : ` (${C.displayName(card.kind)})`}`);
        if (seat === this.currentSeat && this.distance(seat, target) >= 2) this.turnLog.far_bang = true;
        this.shootCard(seat, target);
        break;
      }
      case C.TONIC:
        this.heal(p, this.beerAmount(p));
        this.addLog(`${p.name} drinks a Birra (${p.hp}/${p.maxHp}).`);
        this.beerPlayed();
        break;
      case C.SALOON:
        for (const other of this.players) {
          // Apache Kid is unaffected by a Diamonds card played by someone else.
          const unaffected = other.seat !== seat && this.diamondShield(other) && str(card.suit) === "diamonds";
          if (other.alive && !unaffected) this.heal(other, 1);
        }
        this.addLog(`${p.name} buys a round at the Saloon. Everyone heals.`);
        break;
      case C.STAGECOACH:
        this.draw(p, 2);
        this.addLog(`${p.name} takes the Diligenza and draws 2.`);
        break;
      case C.WAGON:
        this.draw(p, 3);
        this.addLog(`${p.name} collects Wells Fargo and draws 3.`);
        break;
      case C.RAG_TIME: {
        const taken = this.takeFromPlayer(t, targetCard);
        if (taken) p.hand.push(taken);
        this.addLog(`${p.name} takes a card from ${t.name} (Rag Time).`);
        break;
      }
      case C.PUNCH:
        this.addLog(`${p.name} punches ${t.name}!`);
        this.bang(seat, target);
        break;
      case C.HEIST: {
        const stolen = this.takeFromPlayer(t, targetCard);
        if (stolen) p.hand.push(stolen);
        this.addLog(`${p.name} plays Panico! on ${t.name}.`);
        break;
      }
      case C.SABOTAGE: {
        const ruined = this.takeFromPlayer(t, targetCard);
        if (ruined) this.discardPile.push(ruined);
        this.addLog(`${p.name} plays Cat Balou on ${t.name}'s ${C.displayName(ruined ? ruined.kind : "")}.`);
        break;
      }
      case C.STANDOFF:
        this.addLog(`${p.name} challenges ${t.name} to a Duello!`);
        this.ask(REASON_STANDOFF, C.SHOT, target, seat, { opponent: seat });
        break;
      case C.STAMPEDE:
        this.addLog(`${p.name} starts an Indiani! attack!`);
        this.askEveryoneElse(REASON_STAMPEDE, C.SHOT, seat, str(card.suit), true);
        break;
      case C.VOLLEY:
        this.addLog(`${p.name} fires a Gatling!`);
        this.askEveryoneElse(REASON_VOLLEY, C.DODGE, seat, str(card.suit), true);
        break;
      case C.EMPORIO:
        this.addLog(`${p.name} opens the General Store!`);
        this.startEmporio(seat);
        break;
      case C.BRAWL:
        this.addLog(`${p.name} starts a Brawl!`);
        this.startBrawl(seat);
        break;
      case C.WHISKY:
        this.heal(p, 2);
        this.addLog(`${p.name} drinks a Whisky (${p.hp}/${p.maxHp}).`);
        break;
      case C.SPRINGFIELD:
        this.addLog(`${p.name} fires the Springfield at ${t.name}!`);
        this.bang(seat, target);
        break;
      case C.TEQUILA_CARD:
        this.heal(t, 1);
        this.addLog(`${p.name} pours a Tequila for ${t.name} (${t.hp}/${t.maxHp}).`);
        break;
    }
    return "";
  }

  /** A BANG! card on its way to its target. */
  private shootCard(seat: number, target: number): void {
    if (this.abilityOf(this.players[target]) === Ch.LEGEND_PAUL_REGRET && this.players[seat].hand.length > 0) {
      this.addLog(`${this.players[seat].name} must discard another card to shoot at ${this.players[target].name} (Paul Regret).`);
      this.ask(REASON_TOLL, "", seat, seat, { target });
      return;
    }
    if (this.ignoresCard(this.players[target])) return;
    this.bang(seat, target, true);
  }

  /** Legend Jourdonnais: a "draw!" of J, Q, K or A ignores a brown card aimed at him. */
  private ignoresCard(t: PlayerState): boolean {
    if (this.abilityOf(t) !== Ch.LEGEND_JOURDONNAIS) return false;
    const flipped = this.judge(t, DRAW_JOURDONNAIS);
    const ignored = !!flipped && this.judgmentGood(DRAW_JOURDONNAIS, flipped);
    this.addLog(ignored ? `${t.name} ignores the card (Jourdonnais).` : `${t.name} can't ignore the card.`);
    return ignored;
  }

  /** The Legends' own actions: Calamity Janet's and Rose Doolan's cards, Willy's and Sid's free BANG!. */
  private legendAction(seat: number, type: string, action: Action): string {
    const p = this.players[seat];
    const mode = this.getModes(seat).find((m) => m.action.type === type);
    if (!mode) return "You can't do that right now.";
    const target = num(action, "target", -1);
    if (!mode.targets.includes(target)) return "Pick a valid target.";
    const cardId = num(action, "card_id", -1);
    if (mode.cards.length > 0 && !mode.cards.includes(cardId)) return "Pick one of your cards for that.";
    const t = this.players[target];
    if (type === "legend_bang") {
      if (p.freeBang) {
        p.freeBang = false;
        p.freeBangUsed = true;
      } else this.turnLog.feat_done = true;
      this.noteHostility(seat, target);
      this.addLog(`${p.name} shoots at ${t.name}! It is a free BANG!.`);
      this.bang(seat, target);
      return "";
    }
    if (type === "calamity_bang") {
      const card = this.findCard(p.hand, cardId)!;
      if (card.suit === "diamonds" && this.diamondShield(t)) return "Apache Kid is unaffected by Diamonds.";
      this.discardPile.push(this.takeCard(p.hand, cardId)!);
      this.lastPlayedCard = card;
      this.shotsThisTurn += 1;
      this.noteHostility(seat, target);
      this.addLog(`${p.name} shoots at ${t.name}! (${C.displayName(card.kind)})`);
      if (this.distance(seat, target) >= 2) this.turnLog.far_bang = true;
      this.shootCard(seat, target);
      return "";
    }
    // Rose Doolan
    const wanted = num(action, "target_card", RANDOM_HAND_CARD);
    if (wanted === RANDOM_HAND_CARD ? t.hand.length === 0 : !this.isInPlay(t, wanted)) return "Pick one of their cards.";
    const blue = this.findCard(p.hand, cardId) ? this.takeCard(p.hand, cardId)! : this.takeFromPlayer(p, cardId)!;
    this.discardPile.push(blue);
    p.roseUsed = true;
    this.noteHostility(seat, target);
    this.addLog(`${p.name} plays Panico! on ${t.name} with a ${C.displayName(blue.kind)} (Rose Doolan).`);
    if (this.ignoresCard(t)) return "";
    const stolen = this.takeFromPlayer(t, wanted);
    if (stolen) p.hand.push(stolen);
    return "";
  }

  private validatePlay(seat: number, card: Card, target: number, targetCard: number, extraId = -1): string {
    const blocker = this.cardBlocker(seat, card);
    if (blocker !== "") return blocker;
    const kind = this.playKind(this.players[seat], card);
    if (this.needsSecondCard(kind)) {
      if (extraId === card.id || !this.findCard(this.players[seat].hand, extraId)) return "Pick a second card to discard.";
    }
    if (C.targetingOf(kind) === "none") return "";
    if (!this.getValidTargets(seat, kind, str(card.suit)).includes(target)) return `Pick a valid target for ${C.displayName(kind)}.`;
    if (kind === C.HEIST || kind === C.SABOTAGE || kind === C.RAG_TIME) {
      const victim = this.players[target];
      if (targetCard === RANDOM_HAND_CARD) {
        if (victim.hand.length === 0) return `${victim.name} has no cards in hand.`;
      } else if (!this.isInPlay(victim, targetCard)) {
        return `That card is not in front of ${victim.name}.`;
      }
    }
    return "";
  }

  private respond(seat: number, cardId: number): string {
    const reason: string = this.pending.reason;
    if (reason === REASON_EMPORIO) return "Take one of the revealed cards.";
    if (reason === REASON_BRAWL) return "Pick a card to discard.";
    if (reason === REASON_TOLL) {
      const paid = this.takeCard(this.players[seat].hand, cardId);
      if (!paid) return "Discard a card from your hand.";
      this.discardPile.push(paid);
      const target = Number(this.pending.target);
      this.pending = {};
      this.phase = Phase.PLAY;
      if (!this.ignoresCard(this.players[target])) this.bang(seat, target, true);
      return "";
    }
    if (cardId === -1) {
      this.giveUp(seat);
      return "";
    }
    const p = this.players[seat];
    let card = this.findCard(p.hand, cardId);
    if (card) {
      if (!this.countsAs(p, card.kind, this.pending.needs)) return `You need a ${C.displayName(this.pending.needs)} for that.`;
      this.discardPile.push(this.takeCard(p.hand, cardId)!);
    } else {
      // A green Mancato! in front of you (a Sombrero, a Ten Gallon Hat, a Bible or an Iron Plate): from the next turn on.
      card = this.findCard(p.equipment, cardId);
      if (!card || !this.inFrontActive(p) || !this.isGreenMissed(card.kind) || (card.turn ?? -1) >= this.turnNumber || this.pending.needs !== C.DODGE) {
        return "You don't have that card.";
      }
      this.discardPile.push(this.takeCard(p.equipment, cardId)!);
    }
    if (this.missedDraws(card.kind)) {
      this.draw(p, 1);
      this.addLog(`${p.name} draws a card after the Mancato! (${C.displayName(card.kind)}).`);
    }
    this.mollyDraws(p, card, reason);

    // Named when it is not the usual card (a Sombrero, or Calamity Janet's Bang! as a Mancato!).
    const other = card.kind === this.pending.needs ? "" : ` (${C.displayName(card.kind)})`;
    switch (reason) {
      case REASON_SHOT:
        this.pending.answered = true;
        this.pending.dodges_left = Number(this.pending.dodges_left) - 1;
        if (this.pending.dodges_left > 0) this.addLog(`${p.name} dodges, but needs one more Mancato!${other}`);
        else {
          this.addLog(`${p.name} dodges the shot${other}.`);
          this.finishRequest();
        }
        break;
      case REASON_VOLLEY:
        this.pending.dodges_left = Number(this.pending.dodges_left) - 1;
        if (this.pending.dodges_left > 0) this.addLog(`${p.name} dodges, but needs one more Mancato!${other}`);
        else {
          this.addLog(`${p.name} dodges the Gatling!${other}`);
          this.askNextInQueue();
        }
        break;
      case REASON_STAMPEDE:
        this.addLog(`${p.name} fires back at the Indiani! and turns them${other}.`);
        this.askNextInQueue();
        break;
      case REASON_STANDOFF: {
        // The other duelist must now answer with a Bang! of their own.
        const opponent = Number(this.pending.opponent);
        this.addLog(`${p.name} fires back in the Duello!${other}`);
        this.pending.opponent = seat;
        this.pending.responder = opponent;
        break;
      }
    }
    return "";
  }

  /** Brawl: the attacker picks, for each other player with cards in turn, one card to discard. */
  private startBrawl(attacker: number): void {
    this.pendingQueue = [];
    const count = this.players.length;
    for (let step = 1; step < count; step++) {
      const seat = (attacker + step) % count;
      if (this.players[seat].alive && this.players[seat].hasAnyCard()) this.pendingQueue.push(seat);
    }
    this.pending = { reason: REASON_BRAWL, needs: "", responder: -1, attacker };
    this.brawlNext();
  }

  private brawlNext(): void {
    while (this.pendingQueue.length > 0) {
      const seat = this.pendingQueue.shift()!;
      if (this.players[seat].alive && this.players[seat].hasAnyCard() && !this.ignoresCard(this.players[seat])) {
        this.pending.victim = seat;
        this.pending.responder = Number(this.pending.attacker);
        this.phase = Phase.RESPOND;
        return;
      }
    }
    this.finishRequest();
  }

  private brawlTake(attacker: number, cardId: number): string {
    const victim = this.players[Number(this.pending.victim)];
    let card: Card | null;
    if (cardId === RANDOM_HAND_CARD) {
      if (victim.hand.length === 0) return "Pick one of their cards in front of them.";
      card = this.takeRandom(victim.hand);
    } else {
      if (!this.isInPlay(victim, cardId)) return `That card is not in front of ${victim.name}.`;
      card = this.takeFromPlayer(victim, cardId);
    }
    if (card) this.discardPile.push(card);
    this.addLog(`${this.players[attacker].name} makes ${victim.name} discard a card.`);
    this.brawlNext();
    return "";
  }

  /** Remembers that `from` attacked `to` (seen by everyone). */
  noteHostility(from: number, to: number): void {
    if (!this.isValidSeat(from) || !this.isValidSeat(to) || from === to) return;
    if (!this.hostility[from]) this.hostility = this.players.map(() => this.players.map(() => 0));
    this.hostility[from][to] += 1;
  }

  private chuckDraw(seat: number): string {
    const p = this.players[seat];
    if (this.abilityOf(p) !== Ch.CHUCK_WENGAM) return "Only Chuck Wengam can do that.";
    if (p.hp <= 1) return "He cannot lose his last life point this way.";
    this.damage(p, 1, seat);
    this.draw(p, 2);
    this.addLog(`${p.name} loses a life point and draws 2 cards.`);
    return "";
  }

  private joseDraw(seat: number, cardId: number): string {
    const p = this.players[seat];
    if (this.abilityOf(p) !== Ch.JOSE_DELGADO) return "Only José Delgado can do that.";
    if (p.joseUses >= 2) return "He can use this twice per turn.";
    const card = this.findCard(p.hand, cardId);
    if (!card) return "You don't have that card.";
    if (!this.isBlue(card.kind)) return "Only a blue-bordered card can be discarded for this.";
    this.discardPile.push(this.takeCard(p.hand, cardId)!);
    p.joseUses += 1;
    this.draw(p, 2);
    this.addLog(`${p.name} discards a ${C.displayName(card.kind)} and draws 2 cards.`);
    return "";
  }

  private holydayBang(seat: number, action: Action): string {
    const p = this.players[seat];
    if (this.abilityOf(p) !== Ch.DOC_HOLYDAY) return "Only Doc Holyday can do that.";
    if (p.docUsed) return "He can do this once per turn.";
    const ids: number[] = Array.isArray(action.card_ids) ? action.card_ids.map(Number) : [];
    if (ids.length !== 2 || ids[0] === ids[1]) return "Pick two different cards.";
    const cards: Card[] = [];
    for (const id of ids) {
      const card = this.findCard(p.hand, id);
      if (!card) return "You don't have that card.";
      cards.push(card);
    }
    const target = num(action, "target", -1);
    if (!this.isValidSeat(target) || target === seat || !this.players[target].alive) return "Pick a player to shoot.";
    if (this.distance(seat, target) > this.weaponRange(seat)) return "That player is out of range.";
    if (this.diamondShield(this.players[target]) && cards[0].suit === "diamonds" && cards[1].suit === "diamonds") {
      return "Apache Kid needs one of the two cards to be something other than Diamonds.";
    }
    for (const id of ids) this.discardPile.push(this.takeCard(p.hand, id)!);
    p.docUsed = true;
    this.noteHostility(seat, target);
    this.addLog(`${p.name} discards two cards for a BANG! at ${this.players[target].name}.`);
    this.bang(seat, target);
    return "";
  }

  /** General Store: reveal one card per living player, then each takes one in turn order. */
  private startEmporio(attacker: number): void {
    const revealed: Card[] = [];
    for (let i = 0; i < this.aliveCount(); i++) {
      if (this.deck.length === 0) this.reshuffleDiscards();
      if (this.deck.length === 0) break;
      revealed.push(this.deck.pop()!);
    }
    if (revealed.length === 0) {
      this.addLog("The General Store is empty.");
      return;
    }
    this.pendingQueue = [];
    const count = this.players.length;
    for (let step = 0; step < count; step++) {
      const seat = (attacker + step) % count;
      if (this.players[seat].alive) this.pendingQueue.push(seat);
    }
    this.pending = { reason: REASON_EMPORIO, needs: "", responder: -1, attacker, cards: revealed };
    this.askNextInQueue();
  }

  private takeRevealed(seat: number, cardId: number): string {
    const cards: Card[] = this.pending.cards;
    const index = cards.findIndex((c) => c.id === cardId);
    if (index === -1) return "That card is not one of the revealed cards.";
    this.players[seat].hand.push(cards.splice(index, 1)[0]);
    this.addLog(`${this.players[seat].name} takes a card from the General Store.`);
    if (cards.length === 0) this.finishRequest();
    else this.askNextInQueue();
    return "";
  }

  /** A Bang! from `seat` at `target`: the target needs a Mancato!. A BANG! card from Slab the
   *  Killer needs two; his other shots (Gatling!, Punch, Knife, Derringer...) need one, as the
   *  official FAQ says. A Barrel that works counts as one Mancato!. */
  private bang(seat: number, target: number, bangCard = false): void {
    const p = this.players[seat];
    const victim = this.players[target];
    if (this.abilityOf(p) === Ch.LEGEND_SLAB_THE_KILLER) {
      this.addLog(`${p.name}'s BANG! cannot be canceled.`);
      this.damage(victim, 1, seat);
      return;
    }
    let dodges = bangCard && this.abilityOf(p) === Ch.SLAB_THE_KILLER ? 2 : 1;
    if (this.barrelSaves(victim)) {
      dodges -= 1;
      if (dodges <= 0) return;
    }
    this.ask(REASON_SHOT, C.DODGE, target, seat, { dodges_left: dodges });
  }

  /** Uses a green card in front of you (from the turn after it was played): it is discarded for its effect. */
  private useGreen(seat: number, action: Action): string {
    const p = this.players[seat];
    const card = this.findCard(p.equipment, num(action, "card_id", -1));
    if (!card || !C.GREEN_KINDS.includes(card.kind)) return "You have no such card in front of you.";
    const kindName = C.displayName(card.kind);
    if (this.isGreenMissed(card.kind)) return `The ${kindName} only answers a BANG!.`;
    if ((card.turn ?? -1) >= this.turnNumber) return `You can use the ${kindName} starting with your next turn.`;
    if (card.kind === C.CANTEEN && p.hp >= p.maxHp) return "You are already at full health.";
    const use = () => {
      this.takeCard(p.equipment, card.id);
      this.discardPile.push(card);
      this.lastPlayedCard = card;
    };
    switch (card.kind) {
      case C.CANTEEN:
        use();
        this.heal(p, 1);
        this.addLog(`${p.name} discards the Canteen and regains 1 health (${p.hp}/${p.maxHp}).`);
        return "";
      case C.PONY_EXPRESS:
        use();
        this.draw(p, 3);
        this.addLog(`${p.name} rides the Pony Express and draws 3.`);
        return "";
      case C.HOWITZER:
        use();
        this.addLog(`${p.name} fires the Howitzer!`);
        this.askEveryoneElse(REASON_VOLLEY, C.DODGE, seat, str(card.suit));
        return "";
    }
    const target = num(action, "target", -1);
    if (!this.greenTargets(seat, card).includes(target)) return `You can't use the ${kindName} on that player.`;
    const t = this.players[target];
    if (card.kind === C.CONESTOGA || card.kind === C.CAN_CAN) {
      const wanted = num(action, "target_card", RANDOM_HAND_CARD);
      if (wanted !== RANDOM_HAND_CARD && !this.isInPlay(t, wanted)) return `That card is not in front of ${t.name}.`;
      if (wanted === RANDOM_HAND_CARD && t.hand.length === 0) return "Pick one of their cards in front of them.";
      use();
      this.noteHostility(seat, target);
      const taken = this.takeFromPlayer(t, wanted)!;
      if (card.kind === C.CONESTOGA) {
        p.hand.push(taken);
        this.addLog(`${p.name} uses the Conestoga on ${t.name}.`);
      } else {
        this.discardPile.push(taken);
        this.addLog(`${p.name} makes ${t.name} discard a card (Can Can).`);
      }
      return "";
    }
    use();
    this.noteHostility(seat, target);
    this.addLog(`${p.name} fires the ${kindName} at ${t.name}!`);
    if (card.kind === C.DERRINGER) this.draw(p, 1);
    this.bang(seat, target);
    return "";
  }

  private beerAmount(p: PlayerState): number {
    return this.abilityOf(p) === Ch.TEQUILA_JOE ? 2 : 1;
  }

  /** Molly Stark draws when she plays a Mancato! or a BANG! out of turn. A BANG! used in a
   *  Duello! waits until the Duello! is over. */
  private mollyDraws(p: PlayerState, card: Card, reason: string): void {
    if (this.abilityOf(p) !== Ch.MOLLY_STARK || p.seat === this.currentSeat) return;
    let kind = card.kind;
    if (kind === C.BIBLE) kind = C.DODGE; // The Bible is a Mancato!, so it counts for Molly Stark too.
    if (kind === C.SHOT && reason === REASON_STANDOFF) {
      this.pending.molly_debt = Number(this.pending.molly_debt ?? 0) + 1;
      this.pending.molly_seat = p.seat;
    } else if (kind === C.DODGE || kind === C.SCHIVATA || kind === C.SHOT) {
      this.draw(p, 1);
      this.addLog(`${p.name} draws a card (Molly Stark).`);
    }
  }

  /** The responder takes the hit / backs down. */
  private giveUp(seat: number): void {
    const reason: string = this.pending.reason;
    // Whoever played the card did it. So someone who loses the Duello! they started did it to
    // themselves: no bounty for the winner, and nothing for El Gringo (official FAQ Q21, Q23).
    const source = Number(this.pending.attacker);
    const p = this.players[seat];
    switch (reason) {
      case REASON_SHOT:
        this.addLog(`${p.name} is hit!`);
        break;
      case REASON_VOLLEY:
        this.addLog(`${p.name} is hit by the Gatling!`);
        break;
      case REASON_STAMPEDE:
        this.addLog(`${p.name} is hit by the Indiani!`);
        break;
      case REASON_STANDOFF:
        this.addLog(`${p.name} backs down from the Duello! and is hit.`);
        break;
    }
    // Remember what comes next before damage can end the game or change state.
    const continuesQueue = reason === REASON_VOLLEY || reason === REASON_STAMPEDE;
    if (reason === REASON_SHOT && source === this.currentSeat && source !== seat && p.hp === p.maxHp) this.turnLog.full_hit = true;
    // The Wilhelm Scream also counts a hit at distance 1 on someone with a Mustang.
    if (reason === REASON_SHOT && source === this.currentSeat && p.hasEquipment(C.MUSTANG)) this.turnLog.far_bang = true;
    this.damage(p, 1, source);
    if (this.phase === Phase.GAME_OVER) return;
    if (continuesQueue) this.askNextInQueue();
    else this.finishRequest();
  }

  private endTurn(seat: number): string {
    const p = this.players[seat];
    if (p.hand.length > this.handLimit(p)) {
      this.phase = Phase.DISCARD;
      const extra = this.cardsToDiscard();
      this.addLog(`${p.name} must discard ${extra} card${extra === 1 ? "" : "s"}.`);
      return "";
    }
    this.nextTurn();
    return "";
  }

  private discard(seat: number, cardId: number): string {
    const p = this.players[seat];
    if (!this.findCard(p.hand, cardId)) return "You don't have that card.";
    this.discardPile.push(this.takeCard(p.hand, cardId)!);
    if (this.cardsToDiscard() === 0) this.nextTurn();
    return "";
  }

  /** The draw-phase choices of the characters who choose how to draw. */
  private drawChoice(seat: number, type: string, action: Action): string {
    const p = this.players[seat];
    switch (type) {
      case "draw_deck":
        if (this.abilityOf(p) === Ch.KIT_CARLSON || ![Ch.JESSE_JONES, Ch.PEDRO_RAMIREZ, Ch.PAT_BRENNAN].includes(this.abilityOf(p))) {
          return "You can't draw that way.";
        }
        this.drawTurnCards(p);
        this.addLog(`${p.name} draws from the deck.`);
        break;
      case "dutch_discard": {
        if (this.abilityOf(p) !== Ch.DUTCH_WILL) return "You can't do that.";
        const dutchCard = this.findCard(p.hand, num(action, "card_id", -1));
        if (!dutchCard || !p.dutchIds.includes(dutchCard.id)) return "Discard one of the two cards you drew.";
        this.discardPile.push(this.takeCard(p.hand, dutchCard.id)!);
        p.dutchIds = [];
        break;
      }
      case "legend_kit_give": {
        if (this.abilityOf(p) !== Ch.LEGEND_KIT_CARLSON) return "You can't do that.";
        const givenId = num(action, "card_id", -1);
        const receiver = num(action, "target", -1);
        if (!p.legendDrawIds.includes(givenId) || !this.findCard(p.hand, givenId)) return "Give one of the three cards you drew.";
        if (!this.isValidSeat(receiver) || receiver === seat || !this.players[receiver].alive) return "Give it to another player.";
        this.players[receiver].hand.push(this.takeCard(p.hand, givenId)!);
        this.addLog(`${p.name} gives a card to ${this.players[receiver].name} (Kit Carlson).`);
        p.legendDrawIds = [];
        break;
      }
      case "legend_jesse_look": {
        const at = num(action, "target", -1);
        if (this.abilityOf(p) !== Ch.LEGEND_JESSE_JONES || p.jesseLook !== -1) return "You can't draw that way.";
        if (!this.legendJesseTargets(p).includes(at)) return "Pick a player with cards in hand.";
        p.jesseLook = at;
        this.addLog(`${p.name} looks at ${this.players[at].name}'s hand (Jesse Jones).`);
        return "";
      }
      case "legend_jesse_take": {
        if (this.abilityOf(p) !== Ch.LEGEND_JESSE_JONES) return "You can't draw that way.";
        const owner = num(action, "target", -1);
        const cardId = num(action, "card_id", -1);
        if (!this.isValidSeat(owner) || owner !== p.jesseLook || !this.findCard(this.players[owner].hand, cardId)) {
          return "Pick a card from another player's hand.";
        }
        p.hand.push(this.takeCard(this.players[owner].hand, cardId)!);
        this.draw(p, 1);
        this.addLog(`${p.name} takes a card from ${this.players[owner].name}'s hand and draws one (Legend Jesse Jones).`);
        break;
      }
      case "legend_kit_keep":
        if (this.abilityOf(p) !== Ch.LEGEND_KIT_CARLSON) return "You can't do that.";
        p.legendDrawIds = [];
        break;
      case "vera_copy": {
        if (p.character !== Ch.VERA_CUSTER || p.copied !== "") return "You can't do that.";
        const copiedTarget = num(action, "target", -1);
        if (!this.veraTargets(p).includes(copiedTarget)) return "Pick another character still in play.";
        p.copied = this.players[copiedTarget].character;
        this.addLog(`${p.name} takes the ability of ${Ch.displayName(p.copied)} until her next turn.`);
        this.beginDraw(p);
        return "";
      }
      case "draw_play": {
        if (this.abilityOf(p) !== Ch.PAT_BRENNAN) return "You can't draw that way.";
        const ownerSeat = num(action, "target", -1);
        const inPlayId = num(action, "card_id", -1);
        if (!this.isValidSeat(ownerSeat) || !this.isInPlay(this.players[ownerSeat], inPlayId)) return "That card is not in front of anyone.";
        p.hand.push(this.takeFromPlayer(this.players[ownerSeat], inPlayId)!);
        this.addLog(`${p.name} takes a card from ${this.players[ownerSeat].name}'s play area.`);
        break;
      }
      case "draw_discard":
        if (this.abilityOf(p) !== Ch.PEDRO_RAMIREZ) return "You can't draw that way.";
        if (this.discardPile.length === 0) return "The discard pile is empty.";
        p.hand.push(this.discardPile.pop()!);
        this.draw(p, 1);
        this.addLog(`${p.name} draws from the discard pile.`);
        break;
      case "draw_hand": {
        if (this.abilityOf(p) !== Ch.JESSE_JONES) return "You can't draw that way.";
        const target = num(action, "target", -1);
        if (!this.isValidSeat(target) || target === seat || this.players[target].hand.length === 0) return "Pick a player with cards in hand.";
        p.hand.push(this.takeRandom(this.players[target].hand)!);
        this.draw(p, 1);
        this.addLog(`${p.name} draws from ${this.players[target].name}'s hand.`);
        break;
      }
      case "kit_take": {
        if (this.abilityOf(p) !== Ch.KIT_CARLSON) return "You can't draw that way.";
        const cardId = num(action, "card_id", -1);
        const index = this.kitLook.findIndex((c) => c.id === cardId);
        if (index === -1) return "That card is not one of the cards you looked at.";
        p.hand.push(this.kitLook.splice(index, 1)[0]);
        this.kitTaken += 1;
        this.addLog(`${p.name} takes a card from the top of the deck.`);
        if (this.kitTaken < KIT_TAKE && this.kitLook.length > 0) return ""; // Kit still takes his second card.
        this.finishKitLook();
        break;
      }
    }
    this.finishDraw(p);
    return "";
  }

  /** Puts the cards Kit Carlson did not take back on top of the deck, keeping their order. */
  private finishKitLook(): void {
    for (let i = this.kitLook.length - 1; i >= 0; i--) this.deck.push(this.kitLook[i]);
    this.kitLook = [];
    this.kitTaken = 0;
  }

  /** Sid Ketchum: discard two cards to regain one health, at any time. */
  sidHeal(seat: number, cardIds: unknown[]): string {
    if (!this.isValidSeat(seat)) return "There is no such seat.";
    const p = this.players[seat];
    if (this.abilityOf(p) !== Ch.SID_KETCHUM && this.abilityOf(p) !== Ch.LEGEND_SID_KETCHUM) return "Only Sid Ketchum can do that.";
    if (!p.alive) return "You are out.";
    if (p.hp >= p.maxHp) return "You are already at full health.";
    if (p.hand.length < 2) return "You need two cards in hand.";
    const ids = cardIds.map(Number);
    if (ids.length !== 2 || ids[0] === ids[1]) return "Choose two different cards.";
    for (const id of ids) if (!this.findCard(p.hand, id)) return "You don't have that card.";
    for (const id of ids) this.discardPile.push(this.takeCard(p.hand, id)!);
    this.heal(p, 1);
    this.addLog(`${p.name} discards two cards and regains 1 health (${p.hp}/${p.maxHp}).`);
    this.continueAfterAction();
    return "";
  }

  // ===========================================================================
  // Requests (things other players must answer)
  // ===========================================================================

  private ask(reason: string, needs: string, responder: number, attacker: number, extra: Pending = {}): void {
    this.pending = { reason, needs, responder, attacker, ...extra };
    this.phase = Phase.RESPOND;
  }

  private askEveryoneElse(reason: string, needs: string, attacker: number, suit = "", brown = false): void {
    this.pendingQueue = [];
    const count = this.players.length;
    for (let step = 1; step < count; step++) {
      const seat = (attacker + step) % count;
      // Apache Kid is unaffected by Diamonds, except in a Duello!
      const apache = suit === "diamonds" && this.diamondShield(this.players[seat]);
      if (this.players[seat].alive && !apache) this.pendingQueue.push(seat);
    }
    this.pending = { reason, needs, responder: -1, attacker, brown };
    this.askNextInQueue();
  }

  /** Moves a Gatling/Indiani!/General Store on to the next living player, or finishes it.
   *  A Gatling! is a Bang! to everyone: each player's Barrel gets a chance. */
  private askNextInQueue(): void {
    while (this.pendingQueue.length > 0) {
      const seat = this.pendingQueue.shift()!;
      if (!this.players[seat].alive) continue;
      if (this.pending.brown && this.ignoresCard(this.players[seat])) continue;
      let needed = 1; // A Gatling! is not a BANG! card: Slab the Killer's ability does not apply to it.
      if (str(this.pending.reason) === REASON_VOLLEY) {
        if (this.barrelSaves(this.players[seat])) {
          needed -= 1;
          if (needed <= 0) continue;
        }
      }
      this.pending.responder = seat;
      this.pending.dodges_left = needed;
      this.phase = Phase.RESPOND;
      return;
    }
    this.finishRequest();
  }

  private finishRequest(): void {
    const debt = Number(this.pending.molly_debt ?? 0);
    const molly = Number(this.pending.molly_seat ?? -1);
    if (debt > 0 && this.isValidSeat(molly) && this.players[molly].alive) {
      this.draw(this.players[molly], debt);
      this.addLog(`${this.players[molly].name} draws ${debt} card${debt === 1 ? "" : "s"} for the BANG!s of the Duello! (Molly Stark).`);
    }
    this.pending = {};
    this.pendingQueue = [];
    if (this.phase !== Phase.GAME_OVER) this.phase = Phase.PLAY;
  }

  /** Housekeeping after every successful action. */
  continueAfterAction(): void {
    if (this.phase === Phase.GAME_OVER) return;
    // Suzy Lafayette draws once the card she is busy with is over: a Duello! (official FAQ Q24)
    // or a shot that still needs another Mancato! from her.
    const busy = (p: PlayerState): boolean => {
      if (this.phase !== Phase.RESPOND) return false;
      const responder = Number(this.pending.responder);
      if (this.pending.reason === REASON_STANDOFF) return p.seat === responder || p.seat === Number(this.pending.opponent);
      return this.pending.reason === REASON_SHOT && p.seat === responder && this.pending.answered === true;
    };
    for (const p of this.players) {
      if (busy(p)) continue;
      if (p.alive && this.abilityOf(p) === Ch.LEGEND_SUZY_LAFAYETTE && p.hand.length < 2) {
        const missing = 2 - p.hand.length;
        this.draw(p, missing);
        this.addLog(`${p.name} draws ${missing} to get back to 2 cards (Suzy Lafayette).`);
      }
    }
    for (const p of this.players) {
      if (busy(p)) continue;
      if (p.alive && this.abilityOf(p) === Ch.SUZY_LAFAYETTE && p.hand.length === 0) {
        this.draw(p, 1);
        this.addLog(`${p.name} has no cards left and draws a card.`);
      }
    }
    if (this.phase === Phase.PLAY && !this.players[this.currentSeat].alive) this.nextTurn();
  }

  // ===========================================================================
  // Turns
  // ===========================================================================

  /** `skipped`: the turn that ends was lost to Jail. */
  private nextTurn(skipped = false): void {
    const finished = this.currentSeat;
    // Gold Rush: a Gold Rush card gives the player another turn right after this one.
    if (this.extraTurnSeat === finished && this.players[finished].alive) {
      this.extraTurnSeat = -1;
      this.extraActive = true;
      this.addLog(`${this.players[finished].name} plays another turn (Gold Rush).`);
      this.startTurn();
      return;
    }
    const wasExtra = this.extraActive;
    this.extraActive = false;
    // Don Bell: at the end of his turn he draws; on a Heart or a Diamond he plays an extra turn.
    if (!wasExtra && !skipped && this.players[finished].alive && this.abilityOf(this.players[finished]) === Ch.DON_BELL) {
      const flipped = this.judge(this.players[finished], DRAW_DON_BELL);
      if (flipped && this.judgmentGood(DRAW_DON_BELL, flipped)) {
        this.extraActive = true;
        this.addLog(`${this.players[finished].name} plays an extra turn (Don Bell).`);
        this.startTurn();
        return;
      }
    }
    this.currentSeat = this.nextAliveSeat(this.currentSeat);
    this.startTurn();
  }

  private nextAliveSeat(seat: number): number {
    const count = this.players.length;
    for (let step = 1; step <= count; step++) {
      const other = (seat + step) % count;
      if (this.players[other].alive) return other;
    }
    return seat;
  }

  startTurn(): void {
    this.turnNumber += 1;
    this.shotsThisTurn = 0;
    this.phase = Phase.PLAY;
    const p = this.players[this.currentSeat];
    p.copied = ""; // Vera Custer's copy lasts until her next turn.
    p.joseUses = 0;
    p.docUsed = false;
    p.panUses = 0;
    p.raddieUses = 0;
    p.jesseLook = -1;
    p.roseUsed = false;
    p.luzenaUsed = false;
    p.freeBang = false;
    p.freeBangUsed = false;
    this.turnLog = { hits: [], far_bang: false, full_hit: false, feat_done: false, boast_pending: false };
    this.addLog(`Turn ${this.turnNumber}: ${p.name}'s turn.`);
    if (this.resolveJudgments(p)) return;
    this.beginDraw(p);
  }

  /** Dynamite and Jail are checked at the start of the holder's turn.
   *  Returns true when the turn was passed on or the game ended. */
  private resolveJudgments(p: PlayerState): boolean {
    const judged = [...p.equipment.filter((c) => c.kind === C.DYNAMITE), ...p.equipment.filter((c) => c.kind === C.JAIL)];
    for (const card of judged) {
      if (card.kind === C.JAIL) {
        this.takeCard(p.equipment, card.id);
        const heart = this.jailHeart(p);
        if (heart) {
          this.discardPile.push(this.takeCard(p.hand, heart)!, card);
          this.addLog(`${p.name} discards a Heart and leaves the Jail.`);
          continue;
        }
        const flipped = this.judge(p, C.JAIL);
        this.discardPile.push(card);
        if (flipped && flipped.suit === "hearts") this.addLog(`${p.name} escapes from Jail with a Heart!`);
        else {
          this.addLog(`${p.name} is in Jail and loses the turn.`);
          this.nextTurn(true);
          return true;
        }
      } else if (card.kind === C.DYNAMITE) {
        this.takeCard(p.equipment, card.id);
        const flipped = this.judge(p, C.DYNAMITE);
        if (flipped && this.isExplosive(flipped)) {
          this.discardPile.push(card);
          this.addLog(`The Dynamite explodes in ${p.name}'s hand!`);
          this.damage(p, 3, p.seat);
          if (this.phase === Phase.GAME_OVER) return true;
          if (!p.alive) {
            this.nextTurn();
            return true;
          }
        } else {
          // Nobody can have two Dynamites: it goes to the next player without one (Dodge City FAQ Q06).
          let next = this.nextAliveSeat(p.seat);
          while (next !== p.seat && this.players[next].hasEquipment(C.DYNAMITE)) next = this.nextAliveSeat(next);
          this.players[next].equipment.push(card);
          this.addLog(`The Dynamite passes from ${p.name} to ${this.players[next].name}.`);
        }
      }
    }
    return false;
  }

  /** Legends: a Heart from the hand gets you out of Jail without a "draw!". Returns its id, or null. */
  private jailHeart(p: PlayerState): number | null {
    if (!this.legendsOn) return null;
    const hearts = p.hand.filter((c) => c.suit === "hearts");
    if (hearts.length === 0) return null;
    if (!this.humanSeats.includes(p.seat)) return hearts[0].id;
    const answer = this.flipAnswers[this.flipNext++];
    if (!answer) throw new FlipChoice({ seat: p.seat, kind: JAIL_HEART, cards: clone(hearts) });
    for (const line of answer.news) this.addLog(line);
    return answer.id === -1 ? null : answer.id;
  }

  /** A Barrel (a card in play, or Jourdonnais's own) turns a Bang! aside on a Heart.
   *  Each Barrel gives one chance. Returns true when the Bang! misses. */
  private barrelSaves(p: PlayerState): boolean {
    let chances = 0;
    if (this.abilityOf(p) === Ch.JOURDONNAIS) chances += 1;
    if (p.hasEquipment(C.BARREL) && this.inFrontActive(p)) chances += 1;
    let saved = false;
    for (let i = 0; i < chances; i++) {
      // A Barrel is a "draw!": Lucky Duke flips two cards and keeps the better one.
      const card = this.judge(p, C.BARREL);
      if (card && card.suit === "hearts") {
        saved = true;
        break;
      }
    }
    if (chances > 0) this.addLog(`${p.name}'s Barrel ${saved ? "shows a Heart: the Bang! misses" : "fails"}.`);
    return saved;
  }

  /** Flips a card for a judgment: Lucky Duke flips two and chooses one
   *  (bots take the better one). Every flipped card goes to the discard pile. Returns null if the deck is empty. */
  judge(p: PlayerState, kind: string): Card | null {
    const flips: Card[] = [];
    const flipsNeeded = this.flipCount(p);
    for (let i = 0; i < flipsNeeded; i++) {
      const card = this.flip();
      if (card) flips.push(card);
    }
    if (flips.length === 0) return null;
    let chosen = flips[0];
    for (const card of flips) {
      if (this.judgmentGood(kind, card)) {
        chosen = card;
        break;
      }
    }
    if (flips.length > 1 && this.humanSeats.includes(p.seat)) {
      const answer = this.flipAnswers[this.flipNext++];
      if (!answer) throw new FlipChoice({ seat: p.seat, kind, cards: clone(flips) });
      for (const line of answer.news) this.addLog(line);
      chosen = flips.find((c) => c.id === answer.id)!;
    }
    this.draws.push({ seat: p.seat, kind, cards: clone(flips), chosen: chosen.id, good: this.judgmentGood(kind, chosen) });
    const all = flips.map((c) => `the ${this.cardLabel(c)}`).join(" and ");
    // Legend Lucky Duke: on his own turn the card he chooses is drawn; the other is discarded.
    if (this.abilityOf(p) === Ch.LEGEND_LUCKY_DUKE && this.currentSeat === p.seat && flips.length >= 2) {
      for (const card of flips) {
        if (card.id === chosen.id) p.hand.push(card);
        else this.discardPile.push(card);
      }
      this.addLog(`${p.name} flips ${all}, chooses the ${this.cardLabel(chosen)} and draws it.`);
      return chosen;
    }
    for (const card of flips) this.discardPile.push(card);
    if (flips.length >= 2) this.addLog(`${p.name} flips ${all} and chooses the ${this.cardLabel(chosen)}.`);
    else this.addLog(`${p.name} flips the ${this.cardLabel(chosen)}.`);
    return chosen;
  }

  /** How many cards a player flips for a "draw!". */
  private flipCount(p: PlayerState): number {
    const lucky = this.abilityOf(p) === Ch.LUCKY_DUKE || this.abilityOf(p) === Ch.LEGEND_LUCKY_DUKE;
    return (lucky ? 2 : 1) + (p.hasEquipment(C.GR_HORSESHOE) ? 1 : 0);
  }

  /** The flipped card a bot would choose. */
  bestFlip(): number {
    const { kind, cards } = this.flipWaiting!;
    return (cards.find((c) => this.judgmentGood(kind, c)) ?? cards[0]).id;
  }

  private judgmentGood(kind: string, card: Card): boolean {
    if (kind === C.JAIL || kind === C.BARREL || kind === JAIL_HEART) return card.suit === "hearts";
    if (kind === DRAW_DON_BELL) return card.suit === "hearts" || card.suit === "diamonds";
    if (kind === DRAW_JOURDONNAIS) return (card.rank ?? 0) >= 11 || card.rank === 1;
    return !this.isExplosive(card);
  }

  private isExplosive(card: Card): boolean {
    const rank = card.rank ?? 0;
    return card.suit === "spades" && rank >= 2 && rank <= 9;
  }

  /** Draws the cards that start a turn, or waits for a choice where a character has one. */
  beginDraw(p: PlayerState): void {
    if (p.character === Ch.VERA_CUSTER && p.copied === "" && this.veraTargets(p).length > 0) {
      this.phase = Phase.DRAW;
      return;
    }
    switch (this.abilityOf(p)) {
      case Ch.KIT_CARLSON:
        this.lookAtTop(KIT_LOOK);
        this.kitTaken = 0;
        if (this.kitLook.length > 0) this.phase = Phase.DRAW;
        else this.finishDraw(p);
        break;
      case Ch.LEGEND_JESSE_JONES:
        if (this.legendJesseTargets(p).length === 0) {
          this.draw(p, 2);
          this.finishDraw(p);
        } else this.phase = Phase.DRAW;
        break;
      case Ch.LEGEND_KIT_CARLSON: {
        const before = p.hand.length;
        this.draw(p, 3);
        p.legendDrawIds = p.hand.slice(before).map((c) => c.id);
        this.phase = Phase.DRAW;
        break;
      }
      case Ch.LEGEND_PEDRO_RAMIREZ:
        this.draw(p, 2);
        if (this.discardPile.length > 0) {
          p.hand.push(this.discardPile.pop()!);
          this.addLog(`${p.name} also takes the top card of the discard pile (Pedro Ramirez).`);
        }
        this.finishDraw(p);
        break;
      case Ch.LEGEND_BLACK_JACK: {
        // Figures count 10 and Aces 11; he stops once the sum is higher than 21, and draws them all.
        let sum = 0;
        const shown: string[] = [];
        while (sum <= 21) {
          const card = this.flip();
          if (!card) break;
          const rank = card.rank ?? 0;
          sum += rank === 1 ? 11 : Math.min(rank, 10);
          shown.push(this.cardLabel(card));
          p.hand.push(card);
        }
        this.addLog(`${p.name} shows ${shown.join(", ")} (${sum}) and draws them (Black Jack).`);
        this.finishDraw(p);
        break;
      }
      case Ch.JESSE_JONES:
      case Ch.PEDRO_RAMIREZ:
      case Ch.PAT_BRENNAN:
        this.phase = Phase.DRAW;
        break;
      case Ch.DUTCH_WILL: {
        const before = p.hand.length;
        this.draw(p, 2);
        p.dutchIds = p.hand.slice(before).map((c) => c.id);
        this.gainGold(p, 1);
        this.phase = Phase.DRAW;
        break;
      }
      default:
        this.drawTurnCards(p);
        this.finishDraw(p);
    }
  }

  /** The end of phase 1: a Pickaxe adds a card however the player drew. */
  private finishDraw(p: PlayerState): void {
    if (p.hasEquipment(C.GR_PICKAXE)) this.draw(p, 1);
    p.jesseLook = -1;
    this.phase = Phase.PLAY;
  }

  /** The usual draw of 2 cards, with the characters that draw differently. */
  drawTurnCards(p: PlayerState): void {
    const ability = this.abilityOf(p);
    if (ability === Ch.BILL_NOFACE) {
      this.draw(p, 1 + (p.maxHp - p.hp)); // One card, plus one for each injury.
      return;
    }
    if (ability === Ch.PIXIE_PETE) {
      this.draw(p, 3);
      return;
    }
    if (ability !== Ch.BLACK_JACK) {
      this.draw(p, CARDS_PER_TURN);
      return;
    }
    this.draw(p, 1);
    const before = p.hand.length;
    this.draw(p, 1);
    if (p.hand.length > before) {
      const second = p.hand[p.hand.length - 1];
      this.addLog(`${p.name} shows the ${this.cardLabel(second)}.`);
      if (second.suit === "hearts" || second.suit === "diamonds") {
        this.draw(p, 1);
        this.addLog(`${p.name} draws one more card.`);
      }
    }
  }

  private lookAtTop(count: number): void {
    while (this.kitLook.length < count) {
      if (this.deck.length === 0) this.reshuffleDiscards();
      if (this.deck.length === 0) break;
      this.kitLook.push(this.deck.pop()!);
    }
  }

  // ===========================================================================
  // Health, damage and elimination
  // ===========================================================================

  heal(p: PlayerState, amount: number): void {
    const before = p.hp;
    p.hp = Math.min(p.hp + amount, p.maxHp);
    // Legend Sid Ketchum: once during his turn, gaining a life point allows a free BANG!.
    if (p.hp > before && this.abilityOf(p) === Ch.LEGEND_SID_KETCHUM && this.currentSeat === p.seat && !p.freeBangUsed) {
      p.freeBang = true;
    }
  }

  damage(p: PlayerState, amount: number, source: number): void {
    if (this.isValidSeat(source) && source === this.currentSeat && source !== p.seat) {
      const hits: number[] = this.turnLog.hits ?? [];
      if (!hits.includes(p.seat)) hits.push(p.seat);
      this.turnLog.hits = hits;
    }
    p.hp -= amount;
    if (this.goldRush && this.isValidSeat(source) && source !== p.seat) this.gainGold(this.players[source], amount);
    if (this.goldRush && this.abilityOf(p) === Ch.SIMEON_PICOS) this.gainGold(p, amount);

    // Gold Rush: a Rucksack is used when the last life point is about to go.
    while (this.goldRush && p.hp <= 0 && p.hasEquipment(C.GR_RUCKSACK) && p.gold >= 2) {
      this.payGold(p, 2);
      p.hp = Math.min(p.hp + 1, p.maxHp);
      this.addLog(`${p.name} pays 2 gold nuggets to regain 1 health (Rucksack).`);
    }

    // A Birra in hand is drunk automatically to survive, unless only two remain.
    while (p.hp <= 0 && this.aliveCount() > 2) {
      const tonic = this.findKind(p.hand, C.TONIC);
      if (!tonic) break;
      this.discardPile.push(this.takeCard(p.hand, tonic.id)!);
      p.hp = Math.min(p.hp + this.beerAmount(p), p.maxHp);
      this.addLog(`${p.name} gulps a Birra to stay on their feet!`);
      this.beerPlayed();
      if (this.abilityOf(p) === Ch.MOLLY_STARK && this.currentSeat !== p.seat) {
        this.draw(p, 1);
        this.addLog(`${p.name} draws a card (Molly Stark).`);
      }
    }

    // Sid Ketchum may discard 2 cards to regain a life point at any time, also to survive.
    // The cards he values least go first, as with the Birra above.
    while (p.hp <= 0 && (this.abilityOf(p) === Ch.SID_KETCHUM || this.abilityOf(p) === Ch.LEGEND_SID_KETCHUM) && p.hand.length >= 2) {
      const order = [...p.hand].sort((a, b) => sidKeep(a.kind) - sidKeep(b.kind));
      for (const card of order.slice(0, 2)) this.discardPile.push(this.takeCard(p.hand, card.id)!);
      p.hp = Math.min(p.hp + 1, p.maxHp);
      this.addLog(`${p.name} discards two cards to stay on their feet (Sid Ketchum).`);
    }

    // Legend Vulture Sam comes back once, on his normal side with 4 life points and no Fame left.
    if (p.hp <= 0 && p.character === Ch.LEGEND_VULTURE_SAM) {
      p.character = Ch.VULTURE_SAM;
      p.legend = false;
      p.vultureBack = true;
      p.fame = 0;
      p.maxHp = 4;
      p.hp = 4;
      this.addLog(`${p.name} is back with 4 life points, no longer a Legend (Vulture Sam).`);
      return;
    }
    if (p.hp <= 0) {
      this.eliminate(p, source);
      return;
    }

    // Gold Rush: Lucky Charm and Boots apply to every life point lost, except the last one.
    if (this.goldRush && p.hasEquipment(C.GR_LUCKY_CHARM)) this.gainGold(p, amount);
    if (this.goldRush && p.hasEquipment(C.GR_BOOTS)) this.draw(p, amount);

    if (this.abilityOf(p) === Ch.LEGEND_BART_CASSIDY) {
      this.draw(p, 2);
      this.addLog(`${p.name} draws 2 cards after being hit (Bart Cassidy).`);
    }
    if (this.abilityOf(p) === Ch.BART_CASSIDY) {
      this.draw(p, amount);
      this.addLog(`${p.name} draws ${amount} card${amount === 1 ? "" : "s"} from losing health.`);
    }
    // Legend El Gringo: a card hit draws 1 card from the hitter's hand and the card that hit him.
    if (this.abilityOf(p) === Ch.LEGEND_EL_GRINGO && this.isValidSeat(source) && source !== p.seat) {
      const hitter = this.players[source];
      if (hitter.hand.length > 0) p.hand.push(this.takeRandom(hitter.hand)!);
      if (!this.hitByFeat && this.lastPlayedCard) {
        const attack = this.findCard(this.discardPile, this.lastPlayedCard.id);
        if (attack) p.hand.push(this.takeCard(this.discardPile, attack.id)!);
      }
      this.addLog(`${p.name} draws from ${hitter.name} (El Gringo).`);
    }
    if (this.abilityOf(p) === Ch.EL_GRINGO && this.isValidSeat(source) && source !== p.seat) {
      const thiefTarget = this.players[source];
      for (let i = 0; i < amount; i++) {
        if (thiefTarget.hand.length === 0) break;
        p.hand.push(this.takeRandom(thiefTarget.hand)!);
        this.addLog(`${p.name} takes a card from ${thiefTarget.name}.`);
      }
    }
  }

  eliminate(p: PlayerState, killer: number): void {
    p.alive = false;
    p.hp = 0;
    // Gold Rush: whoever eliminates a Wanted player draws 2 cards and takes 1 nugget.
    if (p.hasEquipment(C.GR_WANTED) && this.isValidSeat(killer) && killer !== p.seat && this.players[killer].alive) {
      this.draw(this.players[killer], 2);
      this.gainGold(this.players[killer], 1);
      this.addLog(`${this.players[killer].name} collects the Wanted reward: 2 cards and a gold nugget.`);
    }
    this.collectCardsOf(p);
    this.addLog(`${p.name} is out! They were a ${R.displayName(p.role)}.`);

    if (!this.threePlayer && this.checkGameOver()) return;

    for (const other of this.players) {
      if (other.alive && other.seat !== p.seat) {
        if (this.abilityOf(other) === Ch.GREG_DIGGER) {
          this.heal(other, 2);
          this.addLog(`${other.name} regains 2 health (Greg Digger).`);
        }
        if (this.abilityOf(other) === Ch.HERB_HUNTER) {
          this.draw(other, 2);
          this.addLog(`${other.name} draws 2 extra cards (Herb Hunter).`);
        }
      }
    }

    if (this.threePlayer) {
      this.threePlayerEliminate(p, killer);
      return;
    }
    if (!this.isValidSeat(killer) || killer === p.seat || !this.players[killer].alive) return;
    const k = this.players[killer];
    if (p.role === R.BANDIT) {
      this.draw(k, BANDIT_BOUNTY);
      this.addLog(`${k.name} collects the bounty: ${BANDIT_BOUNTY} cards.`);
    } else if (p.role === R.DEPUTY && k.role === R.WARDEN) {
      this.discardEverything(k);
      this.addLog("The Sheriff shot their own Deputy Sheriff and loses every card!");
    }
  }

  /** An eliminated player's cards go to Vulture Sam if he is alive, otherwise to the discard pile. */
  private collectCardsOf(p: PlayerState): void {
    // Gold Rush equipment goes back to the bottom of the equipment deck; Vulture Sam cannot take it.
    for (const card of [...p.equipment]) {
      if (C.isGold(card.kind)) {
        p.equipment.splice(p.equipment.indexOf(card), 1);
        this.equipDeck.unshift(card);
      }
    }
    // Vera Custer may have copied Vulture Sam: then they take turns, the next one clockwise first.
    const count = this.players.length;
    const vultures = this.players
      .filter((o) => o.alive && o.seat !== p.seat && this.abilityOf(o) === Ch.VULTURE_SAM)
      .sort((a, b) => ((a.seat - p.seat + count) % count) - ((b.seat - p.seat + count) % count));
    if (vultures.length === 0) {
      this.discardEverything(p);
      return;
    }
    const spoils = [...p.equipment, ...(p.weapon ? [p.weapon] : []), ...p.hand];
    spoils.forEach((card, i) => vultures[i % vultures.length].hand.push(card));
    p.hand = [];
    p.equipment = [];
    p.weapon = null;
    this.addLog(`${vultures.map((v) => v.name).join(" and ")} ${vultures.length > 1 ? "share" : "takes"} everything ${p.name} had.`);
  }

  /** 3-player game: the killer's goal decides the game; otherwise the last one standing wins. */
  private threePlayerEliminate(p: PlayerState, killer: number): void {
    if (this.isValidSeat(killer) && killer !== p.seat && this.players[killer].alive) {
      const k = this.players[killer];
      this.draw(k, 3);
      this.addLog(`${k.name} personally eliminated ${p.name} and draws 3 cards.`);
      if (R.THREE_PLAYER_GOAL[k.role] === p.role) {
        this.finishThreePlayer(k.role);
        return;
      }
    }
    if (this.aliveCount() === 1) this.finishThreePlayer(this.players[this.aliveSeats()[0]].role);
  }

  private finishThreePlayer(role: string): void {
    this.winners = role;
    this.phase = Phase.GAME_OVER;
    this.pending = {};
    this.pendingQueue = [];
    this.addLog(`Game over: ${R.winText(this.winners)}!`);
  }

  private checkGameOver(): boolean {
    let wardenAlive = false;
    let outlawsAlive = 0;
    let drifterAlive = false;
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.role === R.WARDEN) wardenAlive = true;
      else if (p.role === R.BANDIT) outlawsAlive += 1;
      else if (p.role === R.DRIFTER) {
        drifterAlive = true;
        outlawsAlive += 1;
      }
    }
    if (!wardenAlive) {
      this.winners = drifterAlive && this.aliveCount() === 1 ? R.TEAM_DRIFTER : R.TEAM_BANDITS;
    } else if (outlawsAlive === 0) {
      this.winners = R.TEAM_LAW;
    } else return false;
    this.phase = Phase.GAME_OVER;
    this.pending = {};
    this.pendingQueue = [];
    this.addLog(`Game over: ${R.winText(this.winners)}!`);
    return true;
  }

  // ===========================================================================
  // Card movement helpers
  // ===========================================================================

  draw(p: PlayerState, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.deck.length === 0) this.reshuffleDiscards();
      if (this.deck.length === 0) return;
      p.hand.push(this.deck.pop()!);
    }
  }

  /** Turns over the top card of the deck for a judgment or a Barrel. The caller discards it. */
  private flip(): Card | null {
    if (this.deck.length === 0) this.reshuffleDiscards();
    if (this.deck.length === 0) return null;
    return this.deck.pop()!;
  }

  private reshuffleDiscards(): void {
    if (this.discardPile.length === 0) return;
    this.deck = this.discardPile;
    this.discardPile = [];
    this.rng.shuffle(this.deck);
    this.addLog("The discard pile is shuffled into a new deck.");
  }

  private discardEverything(p: PlayerState): void {
    this.discardPile.push(...p.hand, ...p.equipment);
    if (p.weapon) this.discardPile.push(p.weapon);
    p.hand = [];
    p.equipment = [];
    p.weapon = null;
  }

  /** Removes a card from a victim: a specific card in play, or a random hand card. */
  private takeFromPlayer(victim: PlayerState, cardId: number): Card | null {
    if (cardId === RANDOM_HAND_CARD) return this.takeRandom(victim.hand);
    if (victim.weapon && victim.weapon.id === cardId) {
      const weapon = victim.weapon;
      victim.weapon = null;
      return weapon;
    }
    return this.takeCard(victim.equipment, cardId);
  }

  /** Apache Kid, and anyone with a Calumet, are unaffected by Diamonds played by the others. */
  diamondShield(p: PlayerState): boolean {
    return this.abilityOf(p) === Ch.APACHE_KID || p.hasEquipment(C.GR_CALUMET);
  }

  private isInPlay(p: PlayerState, cardId: number): boolean {
    if (p.weapon && p.weapon.id === cardId) return true;
    const card = this.findCard(p.equipment, cardId);
    return card !== null && !C.isGold(card.kind);
  }

  findCard(cards: Card[], cardId: number): Card | null {
    return cards.find((c) => c.id === cardId) ?? null;
  }

  private findKind(cards: Card[], kind: string): Card | null {
    return cards.find((c) => c.kind === kind) ?? null;
  }

  takeCard(cards: Card[], cardId: number): Card | null {
    const i = cards.findIndex((c) => c.id === cardId);
    return i === -1 ? null : cards.splice(i, 1)[0];
  }

  private takeRandom(cards: Card[]): Card | null {
    if (cards.length === 0) return null;
    return cards.splice(this.rng.range(0, cards.length - 1), 1)[0];
  }

  /** "7 of Hearts" style name for log lines. */
  cardLabel(card: Card): string {
    const rank = card.rank ?? 0;
    const rankName = rank >= 1 && rank < RANK_NAMES.length ? RANK_NAMES[rank] : "?";
    return `${rankName} of ${capitalize(str(card.suit))}`;
  }

  // ===========================================================================
  // Gold Rush: nuggets, the equipment market and the equipment's own actions
  // ===========================================================================

  private gainGold(p: PlayerState, amount: number): void {
    const got = Math.min(amount, this.goldHeap);
    p.gold += got;
    this.goldHeap -= got;
  }

  private payGold(p: PlayerState, amount: number): void {
    p.gold -= amount;
    this.goldHeap += amount;
  }

  private equipBottom(card: Card): void {
    this.equipDeck.unshift(card);
  }

  /** Madam Yto draws a card each time any Birra is played. */
  private beerPlayed(): void {
    for (const p of this.players) {
      if (p.alive && this.abilityOf(p) === Ch.MADAM_YTO) {
        this.draw(p, 1);
        this.addLog(`${p.name} draws a card (Madam Yto).`);
      }
    }
  }

  private goldCost(p: PlayerState, card: Card): number {
    const base = C.cost(card.kind);
    return this.luzenaDiscount(p, card) ? base - 1 : base;
  }

  private luzenaDiscount(p: PlayerState, card: Card): boolean {
    return this.abilityOf(p) === Ch.PRETTY_LUZENA && !p.luzenaUsed && C.cost(card.kind) > 0;
  }

  private grCheck(seat: number, kind: string, target: number, _targetCard: number, mode: string): string {
    switch (kind) {
      case C.GR_SHOT:
        if (!this.isValidSeat(target) || !this.players[target].alive) return "Pick a player to regain 1 life point.";
        break;
      case C.GR_BOTTLE:
        switch (mode) {
          case "beer":
            break;
          case "bang":
            if (!this.isValidSeat(target) || target === seat || !this.players[target].alive || this.distance(seat, target) > this.weaponRange(seat)) {
              return "Pick a player in range for the BANG!.";
            }
            break;
          case "panic":
            if (!this.isValidSeat(target) || target === seat || !this.players[target].alive || this.distance(seat, target) !== 1) {
              return "Pick a player at distance 1 for the Panico!.";
            }
            if (!this.players[target].hasAnyCard()) return "That player has no cards.";
            break;
          default:
            return "Choose how the Bottle is played.";
        }
        break;
      case C.GR_PARDNER:
        switch (mode) {
          case "general":
            break;
          case "duel":
            if (!this.isValidSeat(target) || target === seat || !this.players[target].alive) return "Pick a player to challenge.";
            break;
          case "catbalou":
            if (!this.isValidSeat(target) || target === seat || !this.players[target].hasAnyCard()) return "Pick a player with cards.";
            break;
          default:
            return "Choose how the Pardner is played.";
        }
        break;
      case C.GR_WANTED:
        if (!this.isValidSeat(target) || target === seat || !this.players[target].alive) return "Play the Wanted on another player.";
        if (this.players[target].hasEquipment(C.GR_WANTED)) return "That player already has a Wanted.";
        break;
      case C.GR_CORSA:
        if (this.extraActive) return "The Gold Rush gives no extra turn during an extra turn.";
        break;
    }
    return "";
  }

  private grBrownEffect(seat: number, kind: string, target: number, targetCard: number, mode: string): void {
    const p = this.players[seat];
    switch (kind) {
      case C.GR_SHOT:
        this.heal(this.players[target], 1);
        this.addLog(`${this.players[target].name} regains 1 life point (Shot).`);
        break;
      case C.GR_BOTTLE:
        if (mode === "beer") {
          this.heal(p, 1);
          this.addLog(`${p.name} regains 1 life point (Bottle).`);
        } else if (mode === "bang") this.bang(seat, target);
        else if (mode === "panic") {
          if (targetCard === RANDOM_HAND_CARD) {
            if (this.players[target].hand.length > 0) p.hand.push(this.takeRandom(this.players[target].hand)!);
          } else {
            const taken = this.takeFromPlayer(this.players[target], targetCard);
            if (taken) p.hand.push(taken);
          }
        }
        break;
      case C.GR_PARDNER:
        if (mode === "general") this.startEmporio(seat);
        else if (mode === "duel") this.ask(REASON_STANDOFF, C.SHOT, target, seat, { opponent: seat });
        else if (mode === "catbalou") {
          const forced = this.takeFromPlayer(this.players[target], targetCard);
          if (forced) this.discardPile.push(forced);
        }
        break;
      case C.GR_CORSA: // The turn ends at once: see goldAction.
        this.heal(p, p.maxHp - p.hp);
        this.extraTurnSeat = seat;
        this.addLog(`${p.name} regains all life points and will play another turn (Gold Rush).`);
        break;
      case C.GR_UNION_PACIFIC:
        this.draw(p, 4);
        this.addLog(`${p.name} draws 4 cards (Union Pacific).`);
        break;
    }
  }

  private grBuy(seat: number, a: Action): string {
    const p = this.players[seat];
    const idx = num(a, "index", -1);
    if (idx < 0 || idx >= this.equipMarket.length) return "There is no such card in the market.";
    const card = this.equipMarket[idx];
    const kind = card.kind;
    const price = this.goldCost(p, card);
    if (p.gold < price) return `You need ${price} gold nuggets for the ${C.displayName(kind)}.`;
    if (!C.GR_BROWN.includes(kind) && kind !== C.GR_WANTED && p.hasEquipment(kind)) return `You already have a ${C.displayName(kind)} in front of you.`;
    const target = num(a, "target", -1);
    const mode = str(a.mode);
    const targetCard = num(a, "target_card", RANDOM_HAND_CARD);
    const error = this.grCheck(seat, kind, target, targetCard, mode);
    if (error !== "") return error;

    const discounted = this.luzenaDiscount(p, card);
    this.payGold(p, price);
    if (discounted) p.luzenaUsed = true;
    const refill = this.equipDeck.length > 0 ? this.equipDeck.pop()! : null;
    this.equipMarket.splice(idx, 1);
    if (refill) this.equipMarket.splice(idx, 0, refill);
    this.addLog(`${p.name} buys the ${C.displayName(kind)} for ${price} gold nuggets.`);

    if (C.GR_BROWN.includes(kind)) {
      this.grBrownEffect(seat, kind, target, targetCard, mode);
      this.equipBottom(card);
    } else if (kind === C.GR_WANTED) {
      this.players[target].equipment.push(card); // Played on the other player.
    } else {
      p.equipment.push(card);
    }
    return "";
  }

  /** Whether a Gold Pan or Raddie Snake's own ability can still turn a nugget into a card. */
  private canPan(p: PlayerState): boolean {
    return p.gold >= 1 && ((p.hasEquipment(C.GR_GOLD_PAN) && p.panUses < 2) || (this.abilityOf(p) === Ch.RADDIE_SNAKE && p.raddieUses < 2));
  }

  private goldAction(seat: number, type: string, a: Action): string {
    const p = this.players[seat];
    switch (type) {
      case "gr_buy": {
        const problem = this.grBuy(seat, a);
        return problem === "" && this.extraTurnSeat === seat ? this.endTurn(seat) : problem;
      }
      case "gr_josh_use": {
        const drawn = this.joshCard;
        if (!drawn) return "You have no card to play that way.";
        const target = num(a, "target", -1);
        const mode = str(a.mode);
        const problem = this.grCheck(seat, drawn.kind, target, num(a, "target_card", RANDOM_HAND_CARD), mode);
        if (problem !== "") return problem;
        this.joshCard = null;
        if (drawn.kind === C.GR_WANTED) this.players[target].equipment.push(drawn);
        else {
          this.grBrownEffect(seat, drawn.kind, target, num(a, "target_card", RANDOM_HAND_CARD), mode);
          this.equipBottom(drawn);
        }
        return this.extraTurnSeat === seat ? this.endTurn(seat) : "";
      }
      case "gr_force": {
        const victimSeat = num(a, "target", -1);
        if (!this.isValidSeat(victimSeat) || victimSeat === seat || !this.players[victimSeat].alive) return "Pick another player.";
        const victim = this.players[victimSeat];
        const card = this.findCard(victim.equipment, num(a, "card_id", -1));
        if (!card || !C.isGold(card.kind)) return "That is not a Gold Rush card in front of them.";
        const price = C.cost(card.kind) + 1;
        if (p.gold < price) return `You need ${price} gold nuggets to force that discard.`;
        this.payGold(p, price);
        victim.equipment.splice(victim.equipment.indexOf(card), 1);
        this.equipBottom(card);
        this.addLog(`${p.name} forces ${victim.name} to discard the ${C.displayName(card.kind)}.`);
        return "";
      }
      case "gr_beer_gold": {
        const beer = this.findCard(p.hand, num(a, "card_id", -1));
        if (!beer || beer.kind !== C.TONIC) return "You need a Birra in hand.";
        this.discardPile.push(this.takeCard(p.hand, beer.id)!);
        this.gainGold(p, 1);
        this.addLog(`${p.name} plays a Birra for a gold nugget.`);
        this.beerPlayed();
        return "";
      }
      case "gr_draw_gold":
        if (!(p.hasEquipment(C.GR_GOLD_PAN) || this.abilityOf(p) === Ch.RADDIE_SNAKE)) return "You have no Gold Pan, and you are not Raddie Snake.";
        if (!this.canPan(p)) return p.gold < 1 ? "You need a gold nugget." : "You have used that twice this turn already.";
        this.payGold(p, 1);
        // Raddie Snake with a Gold Pan has both: twice each.
        if (p.hasEquipment(C.GR_GOLD_PAN) && p.panUses < 2) p.panUses += 1;
        else p.raddieUses += 1;
        this.draw(p, 1);
        this.addLog(`${p.name} pays a gold nugget to draw a card.`);
        return "";
      case "gr_rucksack":
        if (!p.hasEquipment(C.GR_RUCKSACK) || p.gold < 2 || p.hp >= p.maxHp) return "The Rucksack can't help now.";
        this.payGold(p, 2);
        this.heal(p, 1);
        this.addLog(`${p.name} pays 2 gold nuggets to regain 1 life point (Rucksack).`);
        return "";
      case "gr_jacky": {
        const shotAt = num(a, "target", -1);
        if (this.abilityOf(p) !== Ch.JACKY_MURIETA || p.gold < 2) return "Jacky Murieta needs 2 gold nuggets.";
        if (!this.isValidSeat(shotAt) || shotAt === seat || !this.players[shotAt].alive || this.distance(seat, shotAt) > this.weaponRange(seat)) {
          return "Pick a player in range.";
        }
        this.payGold(p, 2);
        this.noteHostility(seat, shotAt);
        this.addLog(`${p.name} pays 2 gold nuggets for an extra BANG!.`);
        this.bang(seat, shotAt);
        return "";
      }
      case "gr_josh": {
        if (this.abilityOf(p) !== Ch.JOSH_MCCLOUD || p.gold < 2) return "Josh McCloud needs 2 gold nuggets.";
        if (this.equipDeck.length === 0) return "There is no equipment left in the deck.";
        this.payGold(p, 2);
        const drawn = this.equipDeck.pop()!;
        const kind = drawn.kind;
        if (C.GR_BROWN.includes(kind) || kind === C.GR_WANTED) {
          // Not a card he can keep in front of him: he plays it right away.
          if (this.grPlays(seat, kind).length > 0) {
            this.joshCard = drawn;
            this.addLog(`${p.name} draws the ${C.displayName(kind)} and must play it.`);
          } else {
            this.equipBottom(drawn);
            this.addLog(`${p.name} draws a ${C.displayName(kind)} that can't be played now.`);
          }
        } else if (p.hasEquipment(kind)) {
          this.equipBottom(drawn); // Josh discards a black card he already has.
          this.addLog(`${p.name} draws a second ${C.displayName(kind)} and discards it.`);
        } else {
          p.equipment.push(drawn);
          this.addLog(`${p.name} draws the ${C.displayName(kind)}.`);
        }
        return "";
      }
    }
    return "Unknown action.";
  }

  /** Every way `seat` could play a Gold Rush card now, with the end of its label. */
  private grPlays(seat: number, kind: string): { text: string; mode?: string; target?: number; target_card?: number }[] {
    const p = this.players[seat];
    const out: { text: string; mode?: string; target?: number; target_card?: number }[] = [];
    const others = this.players.filter((o) => o.seat !== seat && o.alive);
    const ok = (target: number, mode: string) => this.grCheck(seat, kind, target, RANDOM_HAND_CARD, mode) === "";
    /** A card from their hand, or any one in front of them. */
    const cardsOf = (mode: string, name: string, other: PlayerState) => {
      if (!ok(other.seat, mode)) return;
      if (other.hand.length > 0) out.push({ mode, target: other.seat, target_card: RANDOM_HAND_CARD, text: ` as a ${name} on ${other.name}'s hand` });
      for (const c of [...(other.weapon ? [other.weapon] : []), ...other.takeableEquipment()]) {
        out.push({ mode, target: other.seat, target_card: c.id, text: ` as a ${name} on ${other.name}'s ${C.displayName(c.kind)}` });
      }
    };
    switch (kind) {
      case C.GR_SHOT:
        for (const o of this.players) if (o.alive) out.push({ target: o.seat, text: `: ${o.name} regains 1 health` });
        break;
      case C.GR_BOTTLE:
        out.push({ mode: "beer", target: seat, text: " as a Birra" });
        for (const o of others) if (ok(o.seat, "bang")) out.push({ mode: "bang", target: o.seat, text: ` as a BANG! at ${o.name}` });
        for (const o of others) cardsOf("panic", "Panico!", o);
        break;
      case C.GR_PARDNER:
        out.push({ mode: "general", text: " as a General Store" });
        for (const o of others) if (ok(o.seat, "duel")) out.push({ mode: "duel", target: o.seat, text: ` as a Duello! with ${o.name}` });
        for (const o of others) cardsOf("catbalou", "Cat Balou", o);
        break;
      case C.GR_CORSA:
        if (ok(-1, "")) out.push({ text: ": full health and another turn" });
        break;
      case C.GR_WANTED:
        for (const o of others) if (ok(o.seat, "")) out.push({ target: o.seat, text: ` on ${o.name}` });
        break;
      case C.GR_UNION_PACIFIC:
        out.push({ text: ": draw 4" });
        break;
      default:
        if (!p.hasEquipment(kind)) out.push({ text: "" });
    }
    return out;
  }

  private goldActions(seat: number): Action[] {
    const actions: Action[] = [];
    const p = this.players[seat];
    if (this.joshCard) {
      const drawn = C.displayName(this.joshCard.kind);
      return this.grPlays(seat, this.joshCard.kind).map(({ text, ...play }) => ({ type: "gr_josh_use", ...play, label: `Use the ${drawn}${text}` }));
    }
    this.equipMarket.forEach((card, i) => {
      const price = this.goldCost(p, card);
      if (p.gold < price) return;
      for (const { text, ...play } of this.grPlays(seat, card.kind)) {
        actions.push({ type: "gr_buy", index: i, ...play, label: `Buy the ${C.displayName(card.kind)} (${price})${text}` });
      }
    });
    // Forcing another player to discard: their cost plus one nugget.
    for (const other of this.players) {
      if (other.seat === seat || !other.alive) continue;
      for (const card of other.equipment) {
        if (C.isGold(card.kind) && p.gold >= C.cost(card.kind) + 1) {
          actions.push({
            type: "gr_force", target: other.seat, card_id: card.id,
            label: `Force ${other.name} to discard the ${C.displayName(card.kind)} (${C.cost(card.kind) + 1})`,
          });
        }
      }
    }
    const beer = p.hand.find((c) => c.kind === C.TONIC);
    if (beer) actions.push({ type: "gr_beer_gold", card_id: beer.id, label: "Play a Birra for a gold nugget" });
    if (this.canPan(p)) {
      actions.push({ type: "gr_draw_gold", label: "Pay a gold nugget: draw a card" });
    }
    if (p.hasEquipment(C.GR_RUCKSACK) && p.gold >= 2 && p.hp < p.maxHp) {
      actions.push({ type: "gr_rucksack", label: "Rucksack: pay 2 nuggets, regain 1 health" });
    }
    if (this.abilityOf(p) === Ch.JACKY_MURIETA && p.gold >= 2) {
      for (const other of this.players) {
        if (other.seat !== seat && other.alive && this.distance(seat, other.seat) <= this.weaponRange(seat)) {
          actions.push({ type: "gr_jacky", target: other.seat, label: `Jacky: an extra BANG! at ${other.name} (2 nuggets)` });
        }
      }
    }
    if (this.abilityOf(p) === Ch.JOSH_MCCLOUD && p.gold >= 2 && this.equipDeck.length > 0) {
      actions.push({ type: "gr_josh", label: "Josh: draw the top equipment (2 nuggets)" });
    }
    return actions;
  }

  // ===========================================================================
  // Legends: Feats, Fame tokens and becoming a Legend
  // ===========================================================================

  private revealFeat(): void {
    if (this.featDeck.length === 0) {
      this.featDeck = [...this.featDiscard];
      this.featDiscard = [];
      this.rng.shuffle(this.featDeck);
    }
    if (this.featDeck.length === 0) return;
    const kind = this.featDeck.pop()!;
    this.featRevealed.push({ kind, tokens: {} });
    this.addLog(`A new Feat is revealed: ${F.nameOf(kind)}.`);
  }

  private revealedFeat(kind: string): FeatState | null {
    return this.featRevealed.find((f) => f.kind === kind) ?? null;
  }

  private removeRevealed(kind: string): void {
    const i = this.featRevealed.findIndex((f) => f.kind === kind);
    if (i !== -1) this.featRevealed.splice(i, 1);
  }

  private featTokens(f: FeatState, seat: number): number {
    return Number(f.tokens[seat] ?? 0);
  }

  private allTokens(f: FeatState): number {
    return Object.values(f.tokens).reduce((a, b) => a + Number(b), 0);
  }

  /** Every way the player could do this Feat right now, as the card ids or target it needs. */
  private featPayloads(seat: number, kind: string): Pending[] {
    const p = this.players[seat];
    const out: Pending[] = [];
    switch (kind) {
      case F.BORDERLANDS:
      case F.MAN_NO_NAME:
      case F.WILHELM:
      case F.OLD_WEST_GANG:
      case F.QUICK_DEATH:
        out.push({});
        break;
      case F.THREE_FIFTEEN:
        for (const other of this.players) if (other.seat !== seat && other.alive) out.push({ draw_target: other.seat });
        break;
      case F.BOTTLENECK:
        for (const c of p.hand) if (c.kind === C.TONIC) out.push({ card_ids: [c.id] });
        break;
      case F.CHUCK_A_LUCK:
        for (const c of p.hand) if (c.kind === C.SHOT) out.push({ card_ids: [c.id] });
        break;
      case F.LAST_HERO: {
        const inPlay = [...p.equipment, ...(p.weapon ? [p.weapon] : [])];
        for (const c of inPlay) if (this.isBlue(c.kind) && !C.isGold(c.kind)) out.push({ card_ids: [c.id] });
        break;
      }
      case F.THOUSAND_WAYS:
        for (const a of p.hand) {
          for (const b of p.hand) {
            if (a.id !== b.id && a.kind === C.DODGE && str(a.suit) !== "" && a.suit === b.suit) out.push({ card_ids: [a.id, b.id] });
          }
        }
        break;
    }
    return out;
  }

  /** Why the Feat can't be done with these choices, or "" if it can. */
  private featProblem(seat: number, kind: string, a: Action): string {
    const p = this.players[seat];
    const chosen: Pending = {};
    if ("card_ids" in a) chosen.card_ids = Array.isArray(a.card_ids) ? a.card_ids.map(Number) : a.card_ids;
    if ("draw_target" in a) chosen.draw_target = Number(a.draw_target);
    const legal = this.featPayloads(seat, kind).some((option) => deepEqual(option, chosen));
    if (!legal) return `You can't do ${F.nameOf(kind)} with those cards.`;
    switch (kind) {
      case F.WILHELM:
        if (!this.turnLog.far_bang) return "Play a BANG! at distance 2 or more first.";
        break;
      case F.OLD_WEST_GANG:
        if ((this.turnLog.hits ?? []).length < 2) return "Hit two other players this turn first.";
        break;
      case F.QUICK_DEATH:
        if (!this.turnLog.full_hit) return "Hit another player at full life with a BANG! first.";
        break;
      case F.MAN_NO_NAME:
        if (p.hp <= 1) return "You need more than one life point for that.";
        break;
    }
    return "";
  }

  private featApply(seat: number, kind: string, a: Action): void {
    const p = this.players[seat];
    const ids: number[] = Array.isArray(a.card_ids) ? a.card_ids.map(Number) : [];
    switch (kind) {
      case F.BORDERLANDS:
        this.discardPile.push(...p.hand);
        p.hand = [];
        this.addLog(`${p.name} discards their whole hand (Borderlands).`);
        break;
      case F.BOTTLENECK:
        this.discardPile.push(this.takeCard(p.hand, ids[0])!);
        this.addLog(`${p.name} discards a Birra (Bottleneck).`);
        break;
      case F.CHUCK_A_LUCK:
        this.discardPile.push(this.takeCard(p.hand, ids[0])!);
        this.addLog(`${p.name} discards a BANG! card (The Chuck-a-Luck).`);
        break;
      case F.LAST_HERO: {
        const id = ids[0];
        if (p.weapon && p.weapon.id === id) {
          this.discardPile.push(p.weapon);
          p.weapon = null;
        } else this.discardPile.push(this.takeCard(p.equipment, id)!);
        this.addLog(`${p.name} discards a blue card in play (The Last Hero).`);
        break;
      }
      case F.MAN_NO_NAME:
        this.addLog(`${p.name} loses 1 health (The Man with No Name).`);
        this.damage(p, 1, -1);
        break;
      case F.THREE_FIFTEEN: {
        const victim = this.players[Number(a.draw_target)];
        const flipped = this.flip();
        if (flipped) this.discardPile.push(flipped);
        this.addLog(`${p.name} makes ${victim.name} do a Draw! (3:15 to Yooma): ${flipped ? this.cardLabel(flipped) : "the deck is empty"}.`);
        break;
      }
    }
  }

  private featActions(seat: number): Action[] {
    const out: Action[] = [];
    if (!this.legendsOn || this.phase !== Phase.PLAY || !this.isValidSeat(seat)) return out;
    const p = this.players[seat];
    if (this.turnLog.boast_pending) {
      for (const f of this.featRevealed) {
        if (this.featTokens(f, seat) === 0) {
          out.push({ type: "feat_boast_place", feat: f.kind, label: `Put a Fame token on ${F.nameOf(f.kind)}` });
        }
      }
      return out;
    }
    if (this.turnLog.feat_done) return out;
    for (const f of this.featRevealed) {
      const kind = f.kind;
      for (const payload of this.featPayloads(seat, kind)) {
        if (p.legend) {
          for (const other of this.players) {
            if (other.seat === seat || !other.alive || !other.legend) continue;
            if (other.hp <= 1 && this.abilityOf(p) !== Ch.LEGEND_SLAB_THE_KILLER) continue;
            const claim: Action = { type: "feat_claim", feat: kind, target: other.seat, label: `Claim ${F.nameOf(kind)}: ${other.name} loses 1 health`, ...payload };
            if (this.featProblem(seat, kind, claim) === "") out.push(claim);
          }
          const quiet: Action = { type: "feat_claim", feat: kind, label: `Claim ${F.nameOf(kind)}`, ...payload };
          if (this.featProblem(seat, kind, quiet) === "") out.push(quiet);
        } else if (this.featTokens(f, seat) === 0 && p.fame >= 1) {
          const perform: Action = { type: "feat_perform", feat: kind, label: `Perform ${F.nameOf(kind)}`, ...payload };
          if (this.featProblem(seat, kind, perform) === "") out.push(perform);
        }
      }
    }
    if (!p.legend && p.fame >= 1) out.push({ type: "feat_boast", label: "Boast about a Feat (reveal a new one)" });
    return out;
  }

  private featAction(seat: number, type: string, a: Action): string {
    switch (type) {
      case "feat_perform":
        return this.featPerform(seat, a);
      case "feat_boast":
        return this.featBoast(seat);
      case "feat_boast_place":
        return this.featBoastPlace(seat, a);
      case "feat_claim":
        return this.featClaim(seat, a);
    }
    return "Unknown Feat action.";
  }

  private featPerform(seat: number, a: Action): string {
    const p = this.players[seat];
    if (p.legend) return "A Legend can no longer perform Feats.";
    if (this.turnLog.feat_done) return "You have already done a Feat this turn.";
    const f = this.revealedFeat(str(a.feat));
    if (!f) return "That Feat is not revealed.";
    if (this.featTokens(f, seat) > 0) return "You have already performed or boasted about that Feat.";
    if (p.fame < 1) return "You have no Fame tokens left.";
    const problem = this.featProblem(seat, f.kind, a);
    if (problem !== "") return problem;
    const n = Math.min(2, p.fame);
    f.tokens[seat] = this.featTokens(f, seat) + n;
    p.fame -= n;
    this.addLog(`${p.name} performs ${F.nameOf(f.kind)} (${n} Fame token${n === 1 ? "" : "s"} on it).`);
    this.featApply(seat, f.kind, a);
    this.turnLog.feat_done = true;
    this.checkLegend(p);
    return "";
  }

  private featBoast(seat: number): string {
    const p = this.players[seat];
    if (p.legend) return "A Legend can no longer boast about Feats.";
    if (this.turnLog.feat_done) return "You have already done a Feat this turn.";
    if (p.fame < 1) return "You have no Fame tokens left.";
    this.revealFeat();
    if (this.featRevealed.length > 4) {
      let worst = 0;
      for (let i = 0; i < this.featRevealed.length; i++) {
        if (this.allTokens(this.featRevealed[i]) > this.allTokens(this.featRevealed[worst])) worst = i;
      }
      const gone = this.featRevealed.splice(worst, 1)[0];
      this.featDiscard.push(gone.kind);
      this.addLog(`${F.nameOf(gone.kind)} is discarded, with any Fame tokens on it.`);
    }
    this.turnLog.feat_done = true;
    const open = this.featRevealed.some((f) => this.featTokens(f, seat) === 0);
    if (open) {
      this.turnLog.boast_pending = true;
      this.addLog(`${p.name} boasts about a Feat and chooses where to put a Fame token.`);
    } else this.addLog(`${p.name} boasts, but has a token on every revealed Feat.`);
    return "";
  }

  private featBoastPlace(seat: number, a: Action): string {
    if (!this.turnLog.boast_pending) return "There is nothing to place.";
    const f = this.revealedFeat(str(a.feat));
    if (!f || this.featTokens(f, seat) > 0) return "Put the token on a revealed Feat you have no token on.";
    const p = this.players[seat];
    f.tokens[seat] = 1;
    p.fame -= 1;
    this.turnLog.boast_pending = false;
    this.addLog(`${p.name} puts a Fame token on ${F.nameOf(f.kind)}.`);
    this.checkLegend(p);
    return "";
  }

  private featClaim(seat: number, a: Action): string {
    const p = this.players[seat];
    if (!p.legend) return "Only a Legend can claim a Feat.";
    if (this.turnLog.feat_done) return "You have already done a Feat this turn.";
    const f = this.revealedFeat(str(a.feat));
    if (!f) return "That Feat is not revealed.";
    const target = num(a, "target", -1);
    // Making another Legend lose a life point is optional.
    if (target !== -1) {
      if (!this.isValidSeat(target) || target === seat || !this.players[target].alive || !this.players[target].legend) {
        return "Choose another Legend to lose 1 life point.";
      }
      if (this.players[target].hp <= 1 && this.abilityOf(p) !== Ch.LEGEND_SLAB_THE_KILLER) return "That Legend has only one life point left.";
    }
    const problem = this.featProblem(seat, f.kind, a);
    if (problem !== "") return problem;
    const kind = f.kind;
    this.featApply(seat, kind, a);
    this.removeRevealed(kind);
    this.featDiscard.push(kind);
    this.turnLog.feat_done = true;
    this.addLog(`${p.name} claims ${F.nameOf(kind)}!`);
    this.revealFeat();
    if (target !== -1) {
      this.hitByFeat = true;
      this.damage(this.players[target], 1, seat);
      this.hitByFeat = false;
    }
    return "";
  }

  /** A player with no Fame tokens left becomes a Legend: the character card is turned to its
   *  Legend side, with its new ability, and they go back up to 3 life points. */
  checkLegend(p: PlayerState): void {
    if (!this.legendsOn || p.legend || !p.alive || p.fame > 0) return;
    if (p.vultureBack) return;
    p.legend = true;
    if (Ch.BASE_IDS.includes(p.character)) p.character = `legend_${p.character}`;
    p.hp = Math.max(p.hp, 3);
    this.addLog(`${p.name} becomes a Legend!`);
  }
}
