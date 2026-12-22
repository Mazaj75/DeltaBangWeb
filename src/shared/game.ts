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
import * as Ev from "./events";
import { bestIndex, keepValue, pickEnemy, worstIndex } from "./sense";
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
  /** Out of life points but playing: "town" (Ghost Town) and "shadow"
   *  (Shadow-Gunslingers) for this turn, "card" and "car" while a Ghost or a Ghost Car lies in front of them. */
  ghost: "" | "town" | "card" | "car" | "shadow" = "";
  /** The Sleeper Car: the turn it was last used in. */
  sleeperTurn = -1;
  /** Shadow-Gunslingers: was the Renegade, and changes sides. */
  shadowRenegade = false;
  /** Everyone has seen this player's role. */
  revealed = false;
  /** Lady Rose of Texas: loses their next turn. */
  skipTurn = false;
  /** Left the table for good: out, and nothing brings them back. */
  gone = false;
  /** Greygory Deck's two characters. */
  deckChars: string[] = [];
  /** Abilities and cards that work once a turn, already used. */
  used: Record<string, boolean> = {};
  /** Armed & Dangerous: Load tokens on the character. */
  load = 0;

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
  /** Left the table: their place is no longer there. */
  gone: boolean;
  hand_count: number;
  equipment: Card[];
  gold: number;
  weapon: Card | null;
  distance: number;
  fame: number;
  legend: boolean;
  load: number;
  ghost: boolean;
  /** Greygory Deck's two characters. */
  deck_chars: string[];
  /** The whole hand, while Sacagaway is in play. */
  shown_hand: Card[] | null;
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
  /** kind CHOICE: the question. Only the player who answers sees the options. */
  ask?: Choice;
  /** kind CHOICE: the option a bot would take. */
  suggested?: number;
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
  /** With `choice`: only the cards in front of the target count, not their hand. */
  in_play?: boolean;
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
  /** The seats in the order they sit (Lady Rose of Texas can change it). */
  order: number[];
  /** The event cards in play now, and how many are left in their piles. */
  events: { id: string; left: number }[];
  /** High Noon, Fistful or Wild West Show cards still to come, before any is out. */
  events_on: boolean;
  /** Armed & Dangerous is in the game. */
  armed: boolean;
  /** The Great Train Robbery: the Stations, where the Locomotive is, and the Railcars behind it. */
  train: { stations: string[]; pos: number; loco: string; cars: Card[] } | null;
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

/** Brown cards aimed at one player: some characters and the Escape can avoid them. */
const AIMED_BROWN = [
  C.STANDOFF, C.HEIST, C.SABOTAGE, C.RAG_TIME, C.PUNCH, C.SPRINGFIELD, C.TOMAHAWK, C.FANNING, C.ARROW, C.FLINTLOCK, C.QUICK_SHOT, C.SQUAW, C.KNIFE_REVOLVER, C.SWITCH, C.TRAIN_ROBBERY,
];

/** A "draw!" for something other than a card in play. */
export const DRAW_DON_BELL = "don_bell";
export const DRAW_JOURDONNAIS = "legend_jourdonnais";
export const DRAW_VENDETTA = "vendetta";
export const DRAW_HELENA = "helena";
export const DRAW_COLORADO = "colorado_bill";
export const DRAW_JULIE = "julie_cutter";
export const DRAW_TEREN = "teren_kill";
/** Not a "draw!" but a question put to a player in the middle of an action (see choose). */
export const CHOICE = "choice";
/** Armed & Dangerous: Load tokens in the game, and how many fit on one card or character. */
export const LOADS = 32;
export const MAX_LOAD = 4;

/** What a "draw!" is for: a card, an event or a character's ability. */
export function drawFor(kind: string): string {
  if (kind === DRAW_DON_BELL) return "an extra turn";
  if (kind === DRAW_JOURDONNAIS) return "Jourdonnais";
  if (kind === DRAW_VENDETTA) return "the Vendetta";
  if (kind === DRAW_HELENA) return "Helena Zontero";
  if ([DRAW_COLORADO, DRAW_JULIE, DRAW_TEREN].includes(kind)) return Ch.displayName(kind);
  return `the ${C.displayName(kind)}`;
}

/** Not a "draw!": in Legends a Heart from the hand also gets you out of Jail. */
export const JAIL_HEART = "jail_heart";
/** Playing a BANG! card at Legend Paul Regret: first discard another card. */
export const REASON_TOLL = "toll";

/** Cards aimed at one player that count as an attack on them. */
const HOSTILE_KINDS = [
  C.SHOT, C.STANDOFF, C.HEIST, C.SABOTAGE, C.JAIL, C.PUNCH, C.PEPPERBOX, C.SPRINGFIELD,
  C.RAG_TIME, C.CAN_CAN, C.TOMAHAWK, C.FANNING, C.AIM, C.ARROW, C.FLINTLOCK, C.QUICK_SHOT, C.SQUAW, C.KNIFE_REVOLVER, C.SWITCH, C.TRAIN_ROBBERY, C.RATTLESNAKE, C.BOMB, C.BOUNTY,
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
export interface Choice {
  title: string;
  body: string;
  options: ChoiceOption[];
}

export interface ChoiceOption {
  label: string;
  card?: Card;
  seat?: number;
}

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
  /** Inside applyAction: a person can be asked something. */
  private live = false;
  flipWaiting: FlipShown | null = null;
  private flipPaused: { before: Record<string, unknown>; seat: number; action: Action; logTotal: number } | null = null;
  private flipAnswers: { id: number; news: string[] }[] = [];
  private flipNext = 0;
  /** The seats in the order they sit, clockwise. Lady Rose of Texas can change it. */
  order: number[] = [];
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
  /** Event cards still to come ("main": High Noon and Fistful; "west": Wild West Show); the next is last. */
  eventPile: Record<string, string[]> = { main: [], west: [] };
  /** The event in effect from each pile. */
  eventNow: Record<string, string> = { main: "", west: "" };
  /** A new round starts when the turn reaches this seat: the Sheriff's. */
  roundSeat = 0;
  /** The first player eliminated (Dead Man). */
  firstOut = -1;
  /** A Big Fifty is firing at this seat: their ability and cards in play do nothing. */
  suppressed = -1;
  /** Flipped cards John Pain takes once the action is over. */
  private painIds: number[] = [];
  armed = false;
  trainOn = false;
  shadows = false;
  stations: string[] = [];
  /** The Station the Locomotive is at (stations.length: the End of the Line). */
  trainPos = 0;
  trainCars: Card[] = [];
  railDeck: Card[] = [];
  loco = "ironhorse";
  /** What gave the extra turn. */
  extraWhy = "Gold Rush";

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

    this.order = this.players.map((p) => p.seat);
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
    this.armed = this.sets.includes(C.SET_ARMED);
    this.shadows = this.sets.includes(C.SET_SHADOW);
    this.trainOn = this.sets.includes(C.SET_TRAIN);
    this.trainCars = [];
    this.railDeck = [];
    this.stations = [];
    if (this.trainOn) {
      const start = this.deck.length + this.equipDeck.length + this.equipMarket.length;
      this.railDeck = C.RAILCARS.map((kind, i) => ({ id: start + i, kind }));
      this.loco = this.rng.range(0, 1) === 0 ? "ironhorse" : "leland";
      this.newLine();
    }
    this.firstOut = -1;
    this.suppressed = -1;
    this.painIds = [];
    this.eventNow = { main: "", west: "" };
    this.eventPile = {
      main: this.eventStack([C.SET_HIGH_NOON, C.SET_FISTFUL]),
      west: this.eventStack([C.SET_WILD_WEST]),
    };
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
    if (p.character !== "") return "You have already chosen your character.";
    if (!p.offers.includes(character)) return "That character is not one of your two choices.";

    p.character = character;
    p.maxHp = Ch.baseHp(character) + (p.role === R.WARDEN ? 1 : 0);
    p.hp = p.maxHp;
    this.addLog(`${p.name} has chosen.`);

    for (const other of this.players) if (other.character === "") return "";
    this.beginGame();
    return "";
  }

  /** Gives every player who has not chosen yet their first offer. */
  pickDefaults(): void {
    for (const p of this.players) {
      if (this.phase !== Phase.CHOOSE_CHARACTER) return;
      if (p.character === "") this.pickCharacter(p.seat, p.offers[0]);
    }
  }

  /** The events of these sets, shuffled, with one of their last cards at the bottom. */
  private eventStack(sets: string[]): string[] {
    const all = sets.filter((set) => this.sets.includes(set)).flatMap((set) => Ev.eventsOf(set));
    if (all.length === 0) return [];
    const finals = all.filter((id) => Ev.FINALS.includes(id));
    const rest = all.filter((id) => !Ev.FINALS.includes(id));
    this.rng.shuffle(finals);
    this.rng.shuffle(rest);
    return [finals[0], ...rest];
  }

  private beginGame(): void {
    this.roundSeat = this.firstSeat();
    if (this.legendsOn) {
      for (const p of this.players) p.fame = 5;
    }
    const first = this.firstSeat();
    for (const p of this.players) {
      // Legends: 4 cards whatever the health, and 5 for the sixth player on.
      const place = (p.seat - first + this.players.length) % this.players.length;
      this.draw(p, this.legendsOn ? (place >= 5 ? 5 : 4) : p.character === Ch.BIG_SPENCER ? 5 : p.hp);
      if (p.character === Ch.RED_RINGO) this.addLoad(p, null, 4);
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

  /** Living players, in the order they sit. */
  aliveSeats(): number[] {
    return this.order.filter((seat) => this.players[seat].alive);
  }

  /** The seat `step` places to the left of `seat` (seats of eliminated players count too). */
  seatAfter(seat: number, step: number): number {
    const n = this.order.length;
    return this.order[(((this.order.indexOf(seat) + step) % n) + n) % n];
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
    if (this.ev(Ev.HANGOVER) || p.seat === this.suppressed) return "none";
    if (p.character === Ch.VERA_CUSTER && p.copied !== "") return p.copied;
    if (p.character === Ch.LEGEND_WILLY_THE_KID) return Ch.WILLY_THE_KID;
    if (p.character === Ch.LEGEND_VULTURE_SAM) return Ch.VULTURE_SAM;
    return p.character;
  }

  /** Whether `p` has the ability of `character` now. Greygory Deck has two at once. */
  is(p: PlayerState, character: string): boolean {
    const mine = this.abilityOf(p);
    return mine === Ch.GREYGORY_DECK ? this.deckOf(p).includes(character) : mine === character;
  }

  /** Greygory Deck's characters (or those of the Greygory that Vera Custer copies). */
  private deckOf(p: PlayerState): string[] {
    if (p.character === Ch.GREYGORY_DECK) return p.deckChars;
    return this.players.find((o) => o.character === Ch.GREYGORY_DECK)?.deckChars ?? [];
  }

  /** The ability that decides how `p` draws. */
  drawAbility(p: PlayerState): string {
    const mine = this.abilityOf(p);
    if (mine !== Ch.GREYGORY_DECK) return mine;
    return this.deckOf(p).find((c) => [Ch.KIT_CARLSON, Ch.JESSE_JONES, Ch.PEDRO_RAMIREZ, Ch.BLACK_JACK].includes(c)) ?? mine;
  }

  /** Whether an event is in effect. */
  ev(id: string): boolean {
    return this.eventNow.main === id || this.eventNow.west === id;
  }

  /** Wild West Show: the last one in play wins, whatever their role. */
  freeForAll(): boolean {
    return this.ev(Ev.SHOW);
  }

  /** The suit a card counts as: with the Blessing all are Hearts, with the Curse all Spades. */
  suit(card: Card): string {
    if (!card.suit) return ""; // A Railcar.
    if (this.ev(Ev.BLESSING)) return "hearts";
    if (this.ev(Ev.CURSE)) return "spades";
    return str(card.suit);
  }

  /** Whether `p` has a card of this kind in front of them, and it has its effect now. */
  works(p: PlayerState, kind: string): boolean {
    if (!p.hasEquipment(kind)) return false;
    return C.isGold(kind) ? !this.ev(Ev.LASSO) : this.inFrontActive(p);
  }

  /** The weapon in `p`'s hands, if it has its effect now. */
  private armedWith(p: PlayerState): Card | null {
    return this.ev(Ev.LASSO) || p.seat === this.suppressed ? null : p.weapon;
  }

  /** In the game for good: not someone who is only back for a turn. A Ghost (card or Railcar) counts, as its rules say. */
  stands(p: PlayerState): boolean {
    return p.alive && p.ghost !== "town" && p.ghost !== "shadow";
  }

  /** Players who stand. */
  standingCount(): number {
    return this.players.filter((p) => this.stands(p)).length;
  }

  /** During Belle Star's turn, the cards in front of every other player do nothing. */
  private inFrontActive(owner: PlayerState): boolean {
    if (this.ev(Ev.LASSO) || owner.seat === this.suppressed) return false;
    if (owner.seat === this.currentSeat) return true;
    return !this.is(this.players[this.currentSeat], Ch.BELLE_STAR);
  }

  /** Distance from one living player to another. Minimum 1. */
  distance(fromSeat: number, toSeat: number): number {
    const seats = this.aliveSeats();
    const a = seats.indexOf(fromSeat);
    const b = seats.indexOf(toSeat);
    if (a === -1 || b === -1 || a === b) return 0;
    let steps = Math.abs(a - b);
    steps = Math.min(steps, seats.length - steps);
    if (this.turnLog.bell && fromSeat === this.currentSeat) return 1; // The Bell Tower.
    const ambush = this.ev(Ev.AMBUSH);
    if (ambush) steps = 1;
    const fromP = this.players[fromSeat];
    const toP = this.players[toSeat];
    if (this.works(toP, C.MUSTANG)) steps += 1;
    if (this.works(toP, C.HIDEOUT)) steps += 1;
    if (this.works(toP, C.RC_OBSERVATION)) steps += 1;
    if (this.works(fromP, C.RC_LUMBER)) steps += 1;
    if (!ambush && (this.is(toP, Ch.PAUL_REGRET) || this.is(toP, Ch.LEGEND_PAUL_REGRET))) steps += 1;
    if (this.works(fromP, C.SCOPE)) steps -= 1;
    if (this.works(fromP, C.BINOCULAR)) steps -= 1;
    if (this.works(fromP, C.RC_OBSERVATION)) steps -= 1;
    if (this.is(fromP, Ch.LEGEND_ROSE_DOOLAN)) return 1;
    if (!ambush && this.is(fromP, Ch.ROSE_DOOLAN)) steps -= 1;
    return Math.max(steps, 1);
  }

  weaponRange(seat: number): number {
    const p = this.players[seat];
    const weapon = this.armedWith(p);
    return weapon ? C.weaponRange(weapon.kind) : C.DEFAULT_RANGE;
  }

  canShootAgain(seat: number): boolean {
    const p = this.players[seat];
    return (
      this.shotsThisTurn < 1 + (this.ev(Ev.SHOOTOUT) ? 1 : 0) + Number(this.turnLog.extra_shots ?? 0) + (this.armedWith(p)?.kind === C.DRAGOON ? 1 : 0) ||
      this.is(p, Ch.WILLY_THE_KID) ||
      this.armedWith(p)?.kind === C.REPEATER
    );
  }

  /** Seats that `seat` could aim a card of `kind` at right now (ignoring other limits). */
  getValidTargets(seat: number, kind: string, suit = ""): number[] {
    const targets: number[] = [];
    const targeting = C.targetingOf(kind);
    if (targeting === "none") return targets;
    // A Ghost goes on someone who is out of the game (not on a second card of the same name).
    if (targeting === "eliminated") return this.players.filter((o) => !o.alive && !o.gone).map((o) => o.seat);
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
        case "within_2":
          ok = this.distance(seat, other) <= 2;
          break;
        case "in_play":
          ok = this.players[other].takeableEquipment().length > 0 || this.players[other].weapon !== null;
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
      const them = this.players[other];
      if (ok && kind === C.STANDOFF) ok = !this.works(them, C.RC_PRISONER);
      if (ok && (kind === C.SHOT || kind === C.AIM)) ok = !(them.hand.length === 0 && this.works(them, C.RC_PRIVATE));
      if (ok && kind === C.TRAIN_ROBBERY) ok = them.takeableEquipment().length > 0 || them.weapon !== null;
      if (ok && kind === C.SWITCH) ok = [...them.takeableEquipment(), ...(them.weapon ? [them.weapon] : [])].some((c) => this.swappable(this.players[seat], them, c).length > 0);
      if (ok && kind !== C.JAIL && C.PLACED_KINDS.includes(kind)) ok = !this.players[other].hasEquipment(kind);
      // Apache Kid is unaffected by Diamonds played by others (his ability is off in a Duello!).
      if (ok && suit === "diamonds" && kind !== C.STANDOFF && this.diamondShield(this.players[other])) ok = false;
      // Legend Paul Regret: a BANG! at him costs another card from the hand.
      if (ok && kind === C.SHOT && this.is(this.players[other], Ch.LEGEND_PAUL_REGRET) && this.players[seat].hand.length < 2) ok = false;
      if (ok) targets.push(other);
    }
    return targets;
  }

  /** Who a green card in front of `seat` can be used on (none for the ones that aren't aimed). */
  greenTargets(seat: number, card: Card): number[] {
    return this.aliveSeats().filter((other) => {
      if (other === seat) return false;
      const them = this.players[other];
      if (this.suit(card) === "diamonds" && this.diamondShield(them)) return false;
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
    if (this.phase !== Phase.PLAY || seat !== this.currentSeat || !this.isValidSeat(seat) || this.joshCard || this.turnLog.boast_pending || this.turnLog.boasted) return modes;
    const p = this.players[seat];
    for (const card of this.inFrontActive(p) ? p.equipment : []) {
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
    if (this.is(p, Ch.LEGEND_CALAMITY_JANET) && this.canShootAgain(seat) && p.hand.length > 0) {
      const targets = this.getValidTargets(seat, C.SHOT);
      if (targets.length > 0) modes.push({ id: "calamity", label: "Any card as a BANG!", cards: p.hand.map((c) => c.id), aim: true, targets, choice: false, action: { type: "calamity_bang" } });
    }
    if (this.is(p, Ch.LEGEND_ROSE_DOOLAN) && !p.roseUsed) {
      const cards = this.roseCards(p).map((c) => c.id);
      const targets = this.getValidTargets(seat, C.HEIST);
      if (cards.length > 0 && targets.length > 0) modes.push({ id: "rose", label: "A blue card as a Panico!", cards, aim: true, targets, choice: true, action: { type: "rose_panic" } });
    }
    modes.push(...this.extraModes(p));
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
    if (kind === C.MONEY_BAG) return this.moneyBagKind();
    if (kind === C.DODGE && this.is(p, Ch.CALAMITY_JANET)) return C.SHOT;
    if (kind === C.DODGE && this.is(p, Ch.LEGEND_CALAMITY_JANET)) return C.SHOT;
    return kind;
  }

  /** Whether a card of `kind` can answer a request that needs `needed`. */
  countsAs(p: PlayerState, kind: string, needed: string): boolean {
    if (needed === C.SHOT && this.ev(Ev.SERMON) && p.seat === this.currentSeat) return false;
    if (this.ev(Ev.SHOWDOWN) && (needed === C.SHOT || kind === C.SHOT)) return true;
    if (this.is(p, Ch.BIG_SPENCER) && kind === C.DODGE) return false;
    if (needed === C.DODGE && [C.BACKFIRE, C.DUCK, C.CACTUS, C.EVADED].includes(kind)) return true;
    if (kind === needed) return true;
    if (kind === C.SCHIVATA && needed === C.DODGE) return true;
    if (this.is(p, Ch.LEGEND_CALAMITY_JANET) && (needed === C.DODGE || needed === C.SHOT)) return true;
    if (this.is(p, Ch.CALAMITY_JANET)) {
      return (needed === C.DODGE && kind === C.SHOT) || (needed === C.SHOT && kind === C.DODGE);
    }
    if (this.is(p, Ch.ELENA_FUENTE) && needed === C.DODGE) return true;
    return false;
  }

  /** Why `seat` may not play `card` at all right now, or "" if nothing stops it. */
  cardBlocker(seat: number, card: Card): string {
    const p = this.players[seat];
    const kind = this.playKind(p, card);
    if (this.turnLog.boasted) return "You have boasted: now your turn ends.";
    if (this.turnLog.cuffs && this.suit(card) !== this.turnLog.cuffs) return `Handcuffs: you can only play ${capitalize(this.turnLog.cuffs)} this turn.`;
    if (card.kind !== C.MONEY_BAG && this.needsSecondCard(kind) && p.hand.length < 2) return "You need another card to discard.";
    if (C.isEquipment(kind) || C.isWeapon(kind)) {
      if (this.ev(Ev.JUDGE)) return "The Judge: no cards can be played in front of anyone.";
      if (C.DANGEROUS_KINDS.includes(kind) && this.supply() < 3) return "There are no 3 Loads left for it.";
    }
    if ([C.SHOT, C.AIM].includes(kind) && this.ev(Ev.SERMON)) return "The Sermon: no BANG! cards during your turn.";
    switch (kind) {
      case C.ESCAPE:
        return "Play it when someone else's brown card (not a BANG!) is aimed at you: you will be asked.";
      case C.SAVED:
        return "Play it when another player loses a life point: you will be asked.";
      case C.AIM:
        if (!p.hand.some((c) => c.kind === C.SHOT)) return "You need a BANG! card to go with it.";
        if (!this.canShootAgain(seat)) return "You have already fired this turn.";
        break;
      case C.MONEY_BAG:
        return "The top card of the discard pile is not a brown card it can copy.";
      case C.WATER_TOWER:
        if (this.trainOffers(p, true, false).length === 0) return "No Railcar is at a Station.";
        break;
      case C.TRAIN_ROBBERY:
      case C.KNIFE_REVOLVER:
      case C.FANNING:
        if (!this.canShootAgain(seat)) return "You have already fired this turn.";
        break;
      case C.LAST_CALL:
      case C.NIP:
        if (p.hp >= p.maxHp || p.ghost) return "You are already at full health.";
        break;
      case C.RELOADING:
        if (this.supply() === 0) return "There are no Loads left.";
        break;
      case C.DODGE:
      case C.SCHIVATA:
      case C.BACKFIRE:
      case C.DUCK:
      case C.CACTUS:
      case C.EVADED:
        return `A ${C.displayName(kind)} can only be played when you are shot.`;
      case C.SHOT:
        if (!this.canShootAgain(seat)) return "You have already fired this turn.";
        break;
      case C.TONIC:
        if (this.ev(Ev.REVEREND)) return "The Reverend: nobody can play a Birra.";
        if (this.aliveCount() <= 2) return "Birra has no effect with only two players left.";
        if (p.hp >= p.maxHp || p.ghost) return "You are already at full health.";
        break;
    }
    if (C.isEquipment(kind) && !C.PLACED_KINDS.includes(kind) && p.hasEquipment(kind)) {
      return `You already have a ${C.displayName(kind)} in play.`;
    }
    if (C.targetingOf(kind) !== "none" && this.getValidTargets(seat, kind, this.suit(card)).length === 0) {
      if (kind === C.JAIL) return "There is nobody to put in Jail: it can't be played on the Sheriff or on someone already in Jail.";
      if (kind === C.SHOT) return "Nobody is within your range.";
      if (kind === C.GHOST) return "Nobody is out of the game yet.";
      if (kind === C.SQUAW) return "Nobody has a card in play.";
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
    return [C.BRAWL, C.TEQUILA_CARD, C.WHISKY, C.SPRINGFIELD, C.RAG_TIME, C.AIM].includes(kind);
  }

  /** Cards that use up the one BANG! card of the turn. */
  private isBangCard(kind: string): boolean {
    return [C.SHOT, C.AIM, C.FANNING, C.KNIFE_REVOLVER, C.TRAIN_ROBBERY].includes(kind);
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
            options[card.id] = this.getValidTargets(seat, this.playKind(p, card), this.suit(card));
          }
        }
        break;
      case Phase.RESPOND:
        for (const card of p.hand) {
          if (this.pending.reason === REASON_TOLL || this.countsAs(p, card.kind, this.pending.needs)) options[card.id] = [];
        }
        // During Belle Star's turn the green cards in front of the others do nothing either.
        if (this.pending.needs === C.DODGE) for (const card of this.dodgeCards(p)) options[card.id] = [];
        if (this.pending.needs === C.SHOT) for (const card of this.shotCards(p)) options[card.id] = [];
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
    if (p.ghost) return 0;
    if (this.works(p, C.GR_GUN_BELT)) return 8;
    if (this.is(p, Ch.SEAN_MALLORY)) return 10;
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
      (this.is(p, Ch.SID_KETCHUM) || this.is(p, Ch.LEGEND_SID_KETCHUM)) &&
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
    if (this.turnLog.boasted) return actions.filter((a) => a.type === "feat_boast_place");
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
    if (this.is(p, Ch.VERA_CUSTER) && p.copied === "") {
      for (const target of this.veraTargets(p)) {
        choices.push({ type: "vera_copy", target, label: `Take ${Ch.displayName(this.players[target].character)}'s ability` });
      }
      return choices;
    }
    switch (this.drawAbility(p)) {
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
    total += this.equipDeck.length + this.equipMarket.length + this.railDeck.length + this.trainCars.length;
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
      const showsRole = revealedAll || this.threePlayer || p.seat === seat || p.role === R.WARDEN || !p.alive || p.revealed;
      return {
        seat: p.seat,
        name: p.name,
        gone: p.gone,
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
        load: p.load,
        ghost: p.alive && p.ghost !== "",
        deck_chars: [...p.deckChars],
        shown_hand: this.ev(Ev.SACAGAWAY) && p.alive ? clone(p.hand) : null,
      };
    });

    let myHand: Card[] = [];
    let myOffers: string[] = [];
    let myLook: Card[] = [];
    if (valid) {
      myHand = clone(this.players[seat].hand);
      if (this.phase === Phase.CHOOSE_CHARACTER && this.players[seat].character === "") {
        myOffers = [...this.players[seat].offers];
      }
      if (this.phase === Phase.DRAW && seat === this.currentSeat && this.kitLook.length > 0) {
        myLook = clone(this.kitLook);
      }
    }
    const choosing: number[] = [];
    if (this.phase === Phase.CHOOSE_CHARACTER) {
      for (const p of this.players) if (p.character === "") choosing.push(p.seat);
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
      flip: this.flipFor(seat),
      order: [...this.order],
      events: ["main", "west"].filter((pile) => this.eventNow[pile]).map((pile) => ({ id: this.eventNow[pile], left: this.eventPile[pile].length })),
      events_on: this.eventPile.main.length > 0 || this.eventPile.west.length > 0,
      armed: this.armed,
      train: this.trainOn ? { stations: [...this.stations], pos: this.trainPos, loco: this.loco, cars: clone(this.trainCars) } : null,
    };
  }

  /** The choice being made, without what is secret: cards from a hand, and the options of a question. */
  private flipFor(seat: number): FlipShown | null {
    const flip = clone(this.flipWaiting);
    if (!flip || flip.seat === seat) return flip;
    if (flip.kind === JAIL_HEART || flip.kind === CHOICE) flip.cards = [];
    if (flip.ask) flip.ask = { ...flip.ask, body: "", options: [] };
    return flip;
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
    const asks = this.sets.some((set) => ![C.SET_BASE, C.SET_DODGE_CITY, C.SET_GOLD_RUSH].includes(set));
    if (this.phase === Phase.GAME_OVER || !this.humanSeats.some((s) => asks || (this.players[s]?.alive && this.flipCount(this.players[s]) > 1))) {
      return this.applyActionNow(seat, action);
    }
    this.flipAnswers = [];
    return this.applyWithFlips(this.snapshot(), seat, action);
  }

  private applyWithFlips(before: Record<string, unknown>, seat: number, action: Action): string {
    this.flipNext = 0;
    this.live = true;
    try {
      return this.applyActionNow(seat, action);
    } catch (stop) {
      if (!(stop instanceof FlipChoice)) throw stop;
      this.flipWaiting = stop.flip;
      this.flipPaused = { before, seat, action: clone(action), logTotal: this.logTotal };
      this.phase = Phase.FLIP;
      return "";
    } finally {
      this.live = false;
    }
  }

  private chooseFlip(seat: number, action: Action): string {
    const paused = this.flipPaused!;
    if (seat !== this.flipWaiting!.seat) return "It is not your move.";
    const id = num(action, "card_id", -1);
    const asked = this.flipWaiting!.ask;
    if (asked && (str(action?.type) !== "choose_flip" || id < 0 || id >= asked.options.length)) return "Choose one of the options.";
    if (!asked && (str(action?.type) !== "choose_flip" || !(this.flipWaiting!.cards.some((c) => c.id === id) || (id === -1 && this.flipWaiting!.kind === JAIL_HEART)))) return "Choose one of the flipped cards.";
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
    const { humanSeats: _h, live: _l, flipWaiting: _w, flipPaused: _p, flipAnswers: _a, flipNext: _n, ...game } = this as unknown as Record<string, unknown>;
    return deepCopy(game);
  }

  /** The whole game as text, to be put back together by GameState.load. */
  save(): string {
    return JSON.stringify(this, (_key, v) => (v instanceof PlayerState ? { ...v, $: "player" } : v instanceof Rng ? { ...v, $: "rng" } : v));
  }

  static load(text: string): GameState {
    const game = JSON.parse(text, (_key, v) => {
      const kind = v && typeof v === "object" ? v.$ : undefined;
      if (kind === undefined) return v;
      delete v.$;
      return Object.assign(kind === "player" ? new PlayerState() : new Rng(1), v);
    });
    return Object.assign(new GameState(), game);
  }

  /**
   * Asks `p` something in the middle of an action and returns the number of the option they take.
   * A bot takes `suggested` at once. A person is shown the question: the action stops there and is
   * played again from the start with the answer, as with flipped cards (see applyAction).
   */
  choose(p: PlayerState, title: string, body: string, options: ChoiceOption[], suggested = 0): number {
    if (options.length <= 1) return options.length - 1;
    if (!this.live || !this.humanSeats.includes(p.seat)) return suggested;
    const answer = this.flipAnswers[this.flipNext++];
    if (!answer) throw new FlipChoice({ seat: p.seat, kind: CHOICE, cards: [], ask: { title, body, options: clone(options) }, suggested });
    for (const line of answer.news) this.addLog(line);
    return answer.id;
  }

  private yes(p: PlayerState, title: string, body: string, yes: string, no: string, suggested: boolean): boolean {
    return this.choose(p, title, body, [{ label: yes }, { label: no }], suggested ? 0 : 1) === 0;
  }

  /** `p` picks one of `cards`, or none when there is a `skip` option. */
  private chooseCard(p: PlayerState, title: string, body: string, cards: Card[], suggested: number, skip = ""): Card | null {
    const options: ChoiceOption[] = cards.map((card) => ({ label: C.displayName(card.kind), card }));
    if (skip) options.push({ label: skip });
    return cards[this.choose(p, title, body, options, suggested)] ?? null;
  }

  /** `p` picks one of `seats` (-1 with the `skip` option). Bots go for an enemy, or skip. */
  private chooseSeat(p: PlayerState, title: string, body: string, seats: number[], skip = "", friendly = false): number {
    const options: ChoiceOption[] = seats.map((seat) => ({ label: this.players[seat].name, seat }));
    if (skip) options.push({ label: skip });
    const enemy = pickEnemy(this, p.seat, seats);
    const at = friendly ? -1 : seats.indexOf(enemy);
    return seats[this.choose(p, title, body, options, at !== -1 ? at : skip ? seats.length : 0)] ?? -1;
  }

  private applyActionNow(seat: number, action: Action): string {
    if (this.phase === Phase.GAME_OVER) return "The game is over.";
    this.draws = [];
    if (!action || typeof action !== "object") return "Unknown action.";
    const type = str(action.type);
    if (type === "pick_character") return this.pickCharacter(seat, str(action.character));
    if (this.phase === Phase.CHOOSE_CHARACTER) return "Everyone must choose a character first.";
    if (type === "sid_heal") return this.sidHeal(seat, Array.isArray(action.card_ids) ? action.card_ids : []);
    if (type === "quit") return this.quit(seat);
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
      case "use":
        if (this.phase !== Phase.PLAY) return "You can only do that on your turn.";
        result = this.useMode(seat, action);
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
    const result = this.playCardNow(seat, cardId, target, targetCard, extraId);
    if (result === "") this.cardPlayed(this.lastPlayedCard);
    return result;
  }

  /** The current player has played a card from their hand. */
  private cardPlayed(card: Card | null): void {
    this.turnLog.bell = false; // The Bell Tower only helps with one card.
    this.turnLog.played = Number(this.turnLog.played ?? 0) + 1;
    if (card) (this.turnLog.kinds ??= []).push(card.kind);
  }

  private playCardNow(seat: number, cardId: number, target: number, targetCard: number, extraId: number): string {
    const p = this.players[seat];
    const card = this.findCard(p.hand, cardId);
    if (!card) return "You don't have that card.";
    const error = this.validatePlay(seat, card, target, targetCard, extraId);
    if (error !== "") return error;

    const kind = this.playKind(p, card);
    this.takeCard(p.hand, cardId);
    this.turnLog.repeat = null;
    if (card.kind !== C.MONEY_BAG && this.needsSecondCard(kind)) this.toss(this.takeCard(p.hand, extraId)!);
    if (HOSTILE_KINDS.includes(kind)) this.noteHostility(seat, target);

    if (C.isWeapon(kind)) {
      if (p.weapon) this.toss(p.weapon);
      p.weapon = card;
      this.addLog(`${p.name} equips a ${C.displayName(kind)}.`);
      this.putInPlay(p, card);
      return "";
    }
    if (C.PLACED_KINDS.includes(kind)) {
      this.players[target].equipment.push(card);
      this.addLog(`${p.name} puts a ${C.displayName(kind)} in front of ${this.players[target].name}.`);
      if (kind === C.GHOST) {
        this.players[target].alive = true;
        this.players[target].ghost = "card";
        this.addLog(`${this.players[target].name} is back in the game as a ghost.`);
      }
      this.putInPlay(p, card);
      return "";
    }
    if (C.isEquipment(kind)) {
      card.turn = this.turnNumber; // Green cards wait a turn before they can be used.
      p.equipment.push(card);
      this.addLog(`${p.name} equips a ${C.displayName(kind)}.`);
      this.putInPlay(p, card);
      return "";
    }

    this.toss(card);
    this.lastPlayedCard = card;
    if (this.isBangCard(kind)) this.shotsThisTurn += 1;
    this.brownEffect(seat, kind, card, target, targetCard);
    if (this.is(p, Ch.LEE_VAN_KLIFF)) this.turnLog.repeat = { kind, card: clone(card) };
    if (kind === C.STAGECOACH || kind === C.WAGON) this.reveal("west");
    return "";
  }

  /** What a brown card does once it is played. Lee Van Kliff can have it a second time. */
  private brownEffect(seat: number, kind: string, card: Card, target: number, targetCard: number): void {
    const p = this.players[seat];
    const t = this.players[target];
    if (AIMED_BROWN.includes(kind) && this.avoids(t, kind, card, seat, true)) return;
    switch (kind) {
      case C.SHOT: {
        // Calamity Janet and the like: say which card it really was.
        this.addLog(`${p.name} shoots at ${t.name}!${card.kind === C.SHOT ? "" : ` (${C.displayName(card.kind)})`}`);
        if (seat === this.currentSeat && this.distance(seat, target) >= 2) this.turnLog.far_bang = true;
        this.shootCard(seat, target, card);
        break;
      }
      case C.TONIC:
        this.heal(p, this.beerAmount(p));
        this.addLog(`${p.name} drinks a Birra (${p.hp}/${p.maxHp}).`);
        this.beerPlayed(p);
        break;
      case C.SALOON:
        for (const other of this.players) {
          // Apache Kid is unaffected by a Diamonds card played by someone else.
          const unaffected = other.seat !== seat && this.diamondShield(other) && this.suit(card) === "diamonds";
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
        if (taken) this.takeIntoHand(p, taken);
        this.addLog(`${p.name} takes a card from ${t.name} (Rag Time).`);
        break;
      }
      case C.PUNCH:
        this.addLog(`${p.name} punches ${t.name}!`);
        this.bang(seat, target);
        break;
      case C.HEIST: {
        const stolen = this.takeFromPlayer(t, targetCard);
        if (stolen) this.takeIntoHand(p, stolen);
        this.addLog(`${p.name} plays Panico! on ${t.name}.`);
        break;
      }
      case C.SABOTAGE: {
        const ruined = this.takeFromPlayer(t, targetCard);
        if (ruined) this.toss(ruined);
        this.addLog(`${p.name} plays Cat Balou on ${t.name}'s ${C.displayName(ruined ? ruined.kind : "")}.`);
        break;
      }
      case C.STANDOFF:
        this.addLog(`${p.name} challenges ${t.name} to a Duello!`);
        this.ask(REASON_STANDOFF, C.SHOT, target, seat, { opponent: seat });
        break;
      case C.STAMPEDE:
        this.addLog(`${p.name} starts an Indiani! attack!`);
        this.askEveryoneElse(REASON_STAMPEDE, C.SHOT, seat, this.suit(card), card);
        break;
      case C.VOLLEY:
        this.addLog(`${p.name} fires a Gatling!`);
        this.askEveryoneElse(REASON_VOLLEY, C.DODGE, seat, this.suit(card), card);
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
      default:
        this.newBrownEffect(seat, kind, card, target, targetCard);
    }
  }

  /** A BANG! card on its way to its target. */
  private shootCard(seat: number, target: number, card: Card): void {
    target = this.redirect(seat, target, card);
    if (this.is(this.players[target], Ch.LEGEND_PAUL_REGRET) && this.players[seat].hand.length > 0) {
      this.addLog(`${this.players[seat].name} must discard another card to shoot at ${this.players[target].name} (Paul Regret).`);
      this.ask(REASON_TOLL, "", seat, seat, { target, shot_card: card });
      return;
    }
    if (this.avoids(this.players[target], C.SHOT, card, seat, true)) return;
    this.bang(seat, target, { card });
  }

  /** Whether `t` avoids a brown card that `from` played at them (`single`) or at everyone. */
  private avoids(t: PlayerState, kind: string, card: Card, from: number, single: boolean): boolean {
    if (!t.alive || t.seat === from) return false;
    const name = C.displayName(kind);
    const who = this.players[from].name;
    if (this.is(t, Ch.LEGEND_JOURDONNAIS)) {
      if (kind !== C.SHOT) this.addLog(`${who} plays ${name} on ${t.name}.`);
      const flipped = this.judge(t, DRAW_JOURDONNAIS);
      const ignored = !!flipped && this.judgmentGood(DRAW_JOURDONNAIS, flipped);
      this.addLog(ignored ? `${t.name} ignores the card (Jourdonnais).` : `${t.name} can't ignore the card.`);
      if (ignored) return true;
    }
    const rank = card.rank ?? 0;
    if (single && this.is(t, Ch.MS_ABIGAIL) && (rank >= 11 || rank === 1)) {
      this.addLog(`${t.name} ignores the ${name} of ${who}: it is a ${RANK_NAMES[rank]} (Ms. Abigail).`);
      return true;
    }
    if (kind === C.SHOT) return false;
    const escapes = t.hand.filter((c) => c.kind === C.ESCAPE || (c.kind === C.DODGE && this.is(t, Ch.MICK_DEFENDER)));
    if (escapes.length === 0) return false;
    const used = this.chooseCard(t, name, `${who} plays ${name}${single ? " on you" : ""}. Avoid it?`, escapes, 0, "Don't avoid it");
    if (!used) return false;
    this.toss(this.takeCard(t.hand, used.id)!);
    this.addLog(`${t.name} avoids the ${name} of ${who} (${C.displayName(used.kind)}).`);
    this.mollyDraws(t, used, "");
    return true;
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
      if (this.suit(card) === "diamonds" && this.diamondShield(t)) return "Apache Kid is unaffected by Diamonds.";
      this.toss(this.takeCard(p.hand, cardId)!);
      this.anyCardBang(seat, target, card);
      return "";
    }
    // Rose Doolan
    const wanted = num(action, "target_card", RANDOM_HAND_CARD);
    if (wanted === RANDOM_HAND_CARD ? t.hand.length === 0 : !this.isInPlay(t, wanted)) return "Pick one of their cards.";
    const blue = this.findCard(p.hand, cardId) ? this.takeCard(p.hand, cardId)! : this.takeFromPlayer(p, cardId)!;
    this.toss(blue);
    p.roseUsed = true;
    this.noteHostility(seat, target);
    this.addLog(`${p.name} plays Panico! on ${t.name} with a ${C.displayName(blue.kind)} (Rose Doolan).`);
    if (this.avoids(t, C.HEIST, blue, seat, true)) return "";
    const stolen = this.takeFromPlayer(t, wanted);
    if (stolen) this.takeIntoHand(p, stolen);
    return "";
  }

  private validatePlay(seat: number, card: Card, target: number, targetCard: number, extraId = -1): string {
    const blocker = this.cardBlocker(seat, card);
    if (blocker !== "") return blocker;
    const kind = this.playKind(this.players[seat], card);
    if (card.kind !== C.MONEY_BAG && this.needsSecondCard(kind)) {
      if (extraId === card.id || !this.findCard(this.players[seat].hand, extraId)) return "Pick a second card to discard.";
      if (kind === C.AIM && this.findCard(this.players[seat].hand, extraId)!.kind !== C.SHOT) return "Aim goes with a BANG! card: pick that one.";
    }
    if (C.targetingOf(kind) === "none") return "";
    if (!this.getValidTargets(seat, kind, this.suit(card)).includes(target)) return `Pick a valid target for ${C.displayName(kind)}.`;
    if (kind === C.SQUAW || kind === C.SWITCH) {
      const them = this.players[target];
      const theirs = [...them.takeableEquipment(), ...(them.weapon ? [them.weapon] : [])].find((c) => c.id === targetCard);
      if (!theirs) return "Pick a card in play.";
      if (kind === C.SWITCH && this.swappable(this.players[seat], them, theirs).length === 0) return "You have nothing in play you can swap for that.";
    }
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
      this.toss(paid);
      const target = Number(this.pending.target);
      const shotCard: Card = this.pending.shot_card;
      this.pending = {};
      this.phase = Phase.PLAY;
      if (!this.avoids(this.players[target], C.SHOT, shotCard, seat, true)) this.bang(seat, target, { card: shotCard });
      return "";
    }
    if (cardId === -1) {
      this.giveUp(seat);
      return "";
    }
    const p = this.players[seat];
    // A Mancato!, from the hand or (the turn after it was played) a green one or a Crate in front of you.
    const card = this.pending.needs === C.DODGE ? this.dodgeCards(p).find((c) => c.id === cardId) ?? null : this.shotCards(p).find((c) => c.id === cardId) ?? null;
    if (!card) return this.findCard(p.hand, cardId) ? `You need a ${C.displayName(this.pending.needs)} for that.` : "You don't have that card.";
    if (this.pending.needs === C.DODGE) {
      this.dodge(p, card, Number(this.pending.attacker), reason);
      if (this.isOver()) return "";
    } else {
      if (this.findCard(p.hand, cardId)) {
        this.toss(this.takeCard(p.hand, cardId)!);
        this.mollyDraws(p, card, reason);
      } else {
        p.sleeperTurn = this.turnNumber; // The Sleeper Car.
        this.toss(this.takeOwn(p, cardId)!);
      }
    }

    // Named when it is not the usual card (a Sombrero, or Calamity Janet's Bang! as a Mancato!).
    const other = card.kind === this.pending.needs ? "" : ` (${C.displayName(card.kind)})`;
    switch (reason) {
      case REASON_SHOT:
        this.pending.answered = true;
        this.pending.dodges_left = Number(this.pending.dodges_left) - 1;
        if (this.pending.dodges_left > 0) this.addLog(`${p.name} dodges, but needs one more Mancato!${other}`);
        else {
          this.addLog(`${p.name} dodges the shot${other}.`);
          const spent = Number(this.pending.spent ?? -1);
          const evaded = this.pending.evaded === true;
          this.missed(this.pending, p);
          if (evaded && spent !== -1 && this.takeBack(p, spent)) this.addLog(`${p.name} takes the card that was canceled (Evaded!).`);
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
    for (let step = 1; step < this.players.length; step++) {
      const seat = this.seatAfter(attacker, step);
      if (this.players[seat].alive && this.players[seat].hasAnyCard()) this.pendingQueue.push(seat);
    }
    this.pendingQueue = this.exempting(this.players[attacker], this.pendingQueue.map((seat) => this.players[seat]), "Brawl").map((o) => o.seat);
    this.pending = { reason: REASON_BRAWL, needs: "", responder: -1, attacker, card: clone(this.lastPlayedCard) };
    this.brawlNext();
  }

  private brawlNext(): void {
    while (this.pendingQueue.length > 0) {
      const seat = this.pendingQueue.shift()!;
      if (this.players[seat].alive && this.players[seat].hasAnyCard() && !this.avoids(this.players[seat], C.BRAWL, this.pending.card, Number(this.pending.attacker), false)) {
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
    if (card) this.toss(card);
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
    if (!this.is(p, Ch.CHUCK_WENGAM)) return "Only Chuck Wengam can do that.";
    if (p.hp <= 1) return "He cannot lose his last life point this way.";
    this.damage(p, 1, seat, true);
    this.draw(p, 2);
    this.addLog(`${p.name} loses a life point and draws 2 cards.`);
    return "";
  }

  private joseDraw(seat: number, cardId: number): string {
    const p = this.players[seat];
    if (!this.is(p, Ch.JOSE_DELGADO)) return "Only José Delgado can do that.";
    if (p.joseUses >= 2) return "He can use this twice per turn.";
    const card = this.findCard(p.hand, cardId);
    if (!card) return "You don't have that card.";
    if (!this.isBlue(card.kind)) return "Only a blue-bordered card can be discarded for this.";
    this.toss(this.takeCard(p.hand, cardId)!);
    p.joseUses += 1;
    this.draw(p, 2);
    this.addLog(`${p.name} discards a ${C.displayName(card.kind)} and draws 2 cards.`);
    return "";
  }

  private holydayBang(seat: number, action: Action): string {
    const p = this.players[seat];
    if (!this.is(p, Ch.DOC_HOLYDAY)) return "Only Doc Holyday can do that.";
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
    if (this.diamondShield(this.players[target]) && cards.every((c) => this.suit(c) === "diamonds")) {
      return "Apache Kid needs one of the two cards to be something other than Diamonds.";
    }
    for (const id of ids) this.toss(this.takeCard(p.hand, id)!);
    p.docUsed = true;
    this.noteHostility(seat, target);
    this.addLog(`${p.name} discards two cards for a BANG! at ${this.players[target].name}.`);
    this.bang(seat, target);
    return "";
  }

  /** General Store: reveal one card per living player, then each takes one in turn order. */
  private startEmporio(attacker: number): void {
    const by = this.players[attacker];
    const players = this.exempting(by, [by, ...this.othersFrom(attacker)], "General Store");
    const revealed: Card[] = [];
    for (let i = 0; i < players.length; i++) {
      const card = this.flip();
      if (card) revealed.push(card);
    }
    if (revealed.length === 0) {
      this.addLog("The General Store is empty.");
      return;
    }
    this.pendingQueue = players.map((o) => o.seat);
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
  private bang(seat: number, target: number, shot: { card?: Card; damage?: number; flint?: number; dodges?: number; spent?: number } = {}): void {
    const p = this.players[seat];
    const victim = this.players[target];
    if (!victim.alive || this.isOver()) return;
    const info: Pending = { attacker: seat, bang_card: !!shot.card, damage: shot.damage ?? 1, flint: shot.flint ?? -1, spent: shot.spent ?? shot.card?.id ?? shot.flint ?? -1 };
    let sure = this.is(p, Ch.LEGEND_SLAB_THE_KILLER);
    if (shot.card) sure = this.weaponTricks(p, victim, shot.card, info) || sure;
    if (shot.card && this.is(p, Ch.COLORADO_BILL)) {
      const flipped = this.judge(p, DRAW_COLORADO);
      if (flipped && this.judgmentGood(DRAW_COLORADO, flipped)) sure = true;
    }
    if (sure) {
      this.addLog(`${p.name}'s BANG! cannot be canceled.`);
      if (victim.hp === victim.maxHp && seat === this.currentSeat) this.turnLog.full_hit = true;
      this.hit(victim, info.damage, seat);
      this.suppressed = -1;
      return;
    }
    let dodges = shot.dodges ?? (shot.card && this.is(p, Ch.SLAB_THE_KILLER) ? 2 : 1);
    if (this.barrelSaves(victim)) {
      dodges -= 1;
      if (dodges <= 0) {
        this.missed(info, victim);
        this.suppressed = -1;
        return;
      }
    }
    this.ask(REASON_SHOT, C.DODGE, target, seat, { ...info, dodges_left: dodges });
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
      this.toss(card);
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
        this.askEveryoneElse(REASON_VOLLEY, C.DODGE, seat, this.suit(card));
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
      const taken = this.takeFromPlayer(t, wanted);
      if (!taken) return "";
      if (card.kind === C.CONESTOGA) {
        this.takeIntoHand(p, taken);
        this.addLog(`${p.name} uses the Conestoga on ${t.name}.`);
      } else {
        this.toss(taken);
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
    return this.is(p, Ch.TEQUILA_JOE) ? 2 : 1;
  }

  /** Molly Stark draws when she plays a Mancato! or a BANG! out of turn. A BANG! used in a
   *  Duello! waits until the Duello! is over. */
  private mollyDraws(p: PlayerState, card: Card, reason: string): void {
    if (!this.is(p, Ch.MOLLY_STARK) || p.seat === this.currentSeat) return;
    let kind = card.kind;
    if (kind === C.BIBLE) kind = C.DODGE; // The Bible is a Mancato!, so it counts for Molly Stark too.
    if (kind === C.SHOT && reason === REASON_STANDOFF) {
      this.pending.molly_debt = Number(this.pending.molly_debt ?? 0) + 1;
      this.pending.molly_seat = p.seat;
    } else if ([C.DODGE, C.SCHIVATA, C.SHOT, C.BACKFIRE, C.DUCK, C.ESCAPE, C.CACTUS, C.EVADED].includes(kind)) {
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
    if (reason === REASON_STANDOFF && seat === this.currentSeat) this.turnLog.lost_duel = true;
    if (reason === REASON_SHOT || reason === REASON_VOLLEY) this.hit(p, Number(this.pending.damage ?? 1), source);
    else this.damage(p, 1, source);
    if (this.isOver()) return;
    if (continuesQueue) this.askNextInQueue();
    else this.finishRequest();
  }

  /** Law of the West: the card the current player still has to play, if they can. */
  mustPlay(): Card | null {
    const card = this.findCard(this.players[this.currentSeat].hand, Number(this.turnLog.must_play ?? -1));
    return card && this.phase === Phase.PLAY && this.cardBlocker(this.currentSeat, card) === "" ? card : null;
  }

  private endTurn(seat: number): string {
    const p = this.players[seat];
    const must = this.mustPlay();
    if (must && this.extraTurnSeat !== seat) return `Law of the West: you must play the ${C.displayName(must.kind)} first.`;
    if (this.ev(Ev.SUSANNA) && Number(this.turnLog.played ?? 0) < 3 && !this.turnLog.susanna) {
      this.turnLog.susanna = true;
      this.addLog(`${p.name} played fewer than 3 cards and loses 1 life point (Miss Susanna).`);
      this.damage(p, 1, -1);
      if (this.isOver() || !p.alive) return "";
    }
    if (p.ghost && p.hand.length > 0) {
      this.toss(...p.hand.splice(0));
      this.addLog(`${p.name} is a ghost and discards their hand.`);
    }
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
    const card = this.takeCard(p.hand, cardId)!;
    const looter = this.players.find((o) => o.alive && o.seat !== seat && this.is(o, Ch.GARY_LOOTER));
    if (looter) {
      looter.hand.push(card);
      this.addLog(`${looter.name} picks up a card ${p.name} discards (Gary Looter).`);
    } else this.toss(card);
    this.turnLog.excess = true;
    this.chooseLoad(p, 1);
    if (this.cardsToDiscard() === 0) this.nextTurn();
    return "";
  }

  /** The draw-phase choices of the characters who choose how to draw. */
  private drawChoice(seat: number, type: string, action: Action): string {
    const p = this.players[seat];
    switch (type) {
      case "draw_deck":
        if (![Ch.JESSE_JONES, Ch.PEDRO_RAMIREZ, Ch.PAT_BRENNAN].includes(this.drawAbility(p))) {
          return "You can't draw that way.";
        }
        this.drawTurnCards(p);
        this.addLog(`${p.name} draws from the deck.`);
        break;
      case "dutch_discard": {
        if (!this.is(p, Ch.DUTCH_WILL)) return "You can't do that.";
        const dutchCard = this.findCard(p.hand, num(action, "card_id", -1));
        if (!dutchCard || !p.dutchIds.includes(dutchCard.id)) return "Discard one of the two cards you drew.";
        this.toss(this.takeCard(p.hand, dutchCard.id)!);
        p.dutchIds = [];
        break;
      }
      case "legend_kit_give": {
        if (!this.is(p, Ch.LEGEND_KIT_CARLSON)) return "You can't do that.";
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
        if (!this.is(p, Ch.LEGEND_JESSE_JONES) || p.jesseLook !== -1) return "You can't draw that way.";
        if (!this.legendJesseTargets(p).includes(at)) return "Pick a player with cards in hand.";
        p.jesseLook = at;
        this.addLog(`${p.name} looks at ${this.players[at].name}'s hand (Jesse Jones).`);
        return "";
      }
      case "legend_jesse_take": {
        if (!this.is(p, Ch.LEGEND_JESSE_JONES)) return "You can't draw that way.";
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
        if (!this.is(p, Ch.LEGEND_KIT_CARLSON)) return "You can't do that.";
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
        if (!this.is(p, Ch.PAT_BRENNAN)) return "You can't draw that way.";
        const ownerSeat = num(action, "target", -1);
        const inPlayId = num(action, "card_id", -1);
        if (!this.isValidSeat(ownerSeat) || !this.isInPlay(this.players[ownerSeat], inPlayId)) return "That card is not in front of anyone.";
        const taken = this.takeFromPlayer(this.players[ownerSeat], inPlayId);
        if (this.isOver()) return "";
        if (taken) this.takeIntoHand(p, taken);
        this.addLog(`${p.name} takes a card from ${this.players[ownerSeat].name}'s play area.`);
        break;
      }
      case "draw_discard":
        if (!this.is(p, Ch.PEDRO_RAMIREZ)) return "You can't draw that way.";
        if (this.discardPile.length === 0) return "The discard pile is empty.";
        p.hand.push(this.discardPile.pop()!);
        this.draw(p, 1 - this.drawCut());
        this.addLog(`${p.name} draws from the discard pile.`);
        break;
      case "draw_hand": {
        if (!this.is(p, Ch.JESSE_JONES)) return "You can't draw that way.";
        const target = num(action, "target", -1);
        if (!this.isValidSeat(target) || target === seat || this.players[target].hand.length === 0) return "Pick a player with cards in hand.";
        const stolen = this.takeFromPlayer(this.players[target], RANDOM_HAND_CARD);
        if (this.isOver()) return "";
        if (stolen) p.hand.push(stolen);
        this.draw(p, 1 - this.drawCut());
        this.addLog(`${p.name} draws from ${this.players[target].name}'s hand.`);
        break;
      }
      case "kit_take": {
        if (!this.is(p, Ch.KIT_CARLSON)) return "You can't draw that way.";
        const cardId = num(action, "card_id", -1);
        const index = this.kitLook.findIndex((c) => c.id === cardId);
        if (index === -1) return "That card is not one of the cards you looked at.";
        p.hand.push(this.kitLook.splice(index, 1)[0]);
        this.kitTaken += 1;
        this.addLog(`${p.name} takes a card from the top of the deck.`);
        if (this.kitTaken < KIT_TAKE - this.drawCut() && this.kitLook.length > 0) return ""; // Kit still takes his second card.
        this.finishKitLook();
        break;
      }
    }
    if (p.alive) this.finishDraw(p);
    else this.phase = Phase.PLAY; // Henry Block shot back: the turn is over.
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
    if (!this.is(p, Ch.SID_KETCHUM) && !this.is(p, Ch.LEGEND_SID_KETCHUM)) return "Only Sid Ketchum can do that.";
    if (!p.alive) return "You are out.";
    if (p.hp >= p.maxHp) return "You are already at full health.";
    if (p.hand.length < 2) return "You need two cards in hand.";
    const ids = cardIds.map(Number);
    if (ids.length !== 2 || ids[0] === ids[1]) return "Choose two different cards.";
    for (const id of ids) if (!this.findCard(p.hand, id)) return "You don't have that card.";
    for (const id of ids) this.toss(this.takeCard(p.hand, id)!);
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

  private askEveryoneElse(reason: string, needs: string, attacker: number, suit = "", brown: Card | null = null): void {
    this.pendingQueue = [];
    for (let step = 1; step < this.players.length; step++) {
      const seat = this.seatAfter(attacker, step);
      // Apache Kid is unaffected by Diamonds, except in a Duello!
      const apache = suit === "diamonds" && this.diamondShield(this.players[seat]);
      const prisoner = brown !== null && reason === REASON_STAMPEDE && this.works(this.players[seat], C.RC_PRISONER);
      if (this.players[seat].alive && !apache && !prisoner) this.pendingQueue.push(seat);
    }
    this.pendingQueue = this.exempting(this.players[attacker], this.pendingQueue.map((seat) => this.players[seat]), reason === REASON_VOLLEY ? "Gatling!" : "Indiani!").map((o) => o.seat);
    this.pending = { reason, needs, responder: -1, attacker, brown: brown ? { ...brown } : null };
    this.askNextInQueue();
  }

  /** Moves a Gatling/Indiani!/General Store on to the next living player, or finishes it.
   *  A Gatling! is a Bang! to everyone: each player's Barrel gets a chance. */
  private askNextInQueue(): void {
    while (this.pendingQueue.length > 0) {
      const seat = this.pendingQueue.shift()!;
      if (!this.players[seat].alive) continue;
      if (this.pending.brown && this.avoids(this.players[seat], this.pending.reason === REASON_VOLLEY ? C.VOLLEY : C.STAMPEDE, this.pending.brown, Number(this.pending.attacker), false)) continue;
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
    this.suppressed = -1;
    if (this.phase !== Phase.GAME_OVER) this.phase = Phase.PLAY;
  }

  /** Housekeeping after every successful action. */
  continueAfterAction(): void {
    if (this.phase === Phase.GAME_OVER) return;
    // A ghost whose Ghost card is gone leaves the game again.
    for (const p of this.players) if (p.alive && ((p.ghost === "card" && !p.hasEquipment(C.GHOST)) || (p.ghost === "car" && !p.hasEquipment(C.RC_GHOST_CAR)))) this.vanish(p);
    // John Pain gets the cards of a "draw!" once what it was for is over.
    if (this.phase !== Phase.RESPOND && this.painIds.length > 0) {
      const john = this.players.find((o) => o.alive && this.is(o, Ch.JOHN_PAIN));
      for (const id of this.painIds) {
        if (!john || john.hand.length >= 6) break;
        const card = this.takeCard(this.discardPile, id);
        if (!card) continue;
        john.hand.push(card);
        this.addLog(`${john.name} takes the ${this.cardLabel(card)} that was drawn (John Pain).`);
      }
      this.painIds = [];
    }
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
      if (p.alive && this.is(p, Ch.LEGEND_SUZY_LAFAYETTE) && p.hand.length < 2) {
        const missing = 2 - p.hand.length;
        this.draw(p, missing);
        this.addLog(`${p.name} draws ${missing} to get back to 2 cards (Suzy Lafayette).`);
      }
    }
    for (const p of this.players) {
      if (busy(p)) continue;
      if (p.alive && this.is(p, Ch.SUZY_LAFAYETTE) && p.hand.length === 0) {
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
    const last = this.players[finished];
    if (last.alive) {
      for (const why of [...(this.works(last, C.STRONGBOX) ? ["Strongbox"] : []), ...(this.is(last, Ch.JIMMY_TEXAS) ? ["Jimmy Texas"] : [])]) {
        this.draw(last, 1);
        this.addLog(`${last.name} draws a card at the end of the turn (${why}).`);
      }
    }
    if (this.legendsOn && last.alive) {
      if (this.turnLog.excess) this.offerFeat(last, F.FEW_CARDS_MORE);
      // A turn lost to Jail still lets you boast.
      if (skipped && !last.legend && last.fame >= 1 && !this.turnLog.feat_done && this.yes(last, "In Jail", "Boast about a Feat before your turn ends?", "Boast", "No", true)) {
        this.featBoast(finished);
        const open = this.featRevealed.filter((f) => this.featTokens(f, finished) === 0);
        const at = this.choose(last, "Boast", "Which Feat gets your Fame token?", open.map((f) => ({ label: F.nameOf(f.kind) })), 0);
        if (this.turnLog.boast_pending) this.featBoastPlace(finished, { type: "", feat: open[at].kind });
      }
    }
    if (last.ghost === "town" || last.ghost === "shadow") this.vanish(last);
    // Gold Rush: a Gold Rush card gives the player another turn right after this one.
    if (this.extraTurnSeat === finished && this.players[finished].alive) {
      this.extraTurnSeat = -1;
      this.extraActive = true;
      this.addLog(`${this.players[finished].name} plays another turn (${this.extraWhy}).`);
      this.extraWhy = "Gold Rush";
      this.startTurn();
      return;
    }
    if (this.extraTurnSeat === finished) this.extraTurnSeat = -1; // They are gone: no extra turn.
    const wasExtra = this.extraActive;
    this.extraActive = false;
    // Don Bell: at the end of his turn he draws; on a Heart or a Diamond he plays an extra turn.
    if (!wasExtra && !skipped && this.players[finished].alive && this.is(this.players[finished], Ch.DON_BELL)) {
      const flipped = this.judge(this.players[finished], DRAW_DON_BELL);
      if (flipped && this.judgmentGood(DRAW_DON_BELL, flipped)) {
        this.extraActive = true;
        this.addLog(`${this.players[finished].name} plays an extra turn (Don Bell).`);
        this.startTurn();
        return;
      }
    }
    if (!wasExtra && !skipped && last.alive && this.ev(Ev.VENDETTA)) {
      const flipped = this.judge(last, DRAW_VENDETTA);
      if (flipped && this.judgmentGood(DRAW_VENDETTA, flipped)) {
        this.extraActive = true;
        this.addLog(`${last.name} plays another turn (Vendetta).`);
        this.startTurn();
        return;
      }
    }
    this.passTurn();
  }

  /** Moves on to the next player's turn, turning a new event when it comes round to the Sheriff. */
  private passTurn(): void {
    let at = this.currentSeat;
    for (let step = 0; step < 4 * this.players.length; step++) {
      at = this.seatAfter(at, this.ev(Ev.GOLD_FEVER) ? -1 : 1);
      if (at === this.roundSeat) this.reveal("main");
      if (this.isOver()) return;
      const p = this.players[at];
      if (!p.alive && !this.comesBack(p)) continue;
      if (p.skipTurn) {
        p.skipTurn = false;
        this.addLog(`${p.name} skips this turn (Lady Rose of Texas).`);
        if (p.ghost === "town" || p.ghost === "shadow") this.vanish(p);
        continue;
      }
      this.currentSeat = at;
      this.startTurn();
      return;
    }
  }

  private nextAliveSeat(seat: number): number {
    for (let step = 1; step <= this.players.length; step++) {
      const other = this.seatAfter(seat, step);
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
    p.used = {};
    this.turnLog = { hits: [], far_bang: false, full_hit: false, feat_done: false, boast_pending: false };
    this.addLog(`Turn ${this.turnNumber}: ${p.name}'s turn.`);
    if (this.trainOn && this.currentSeat === this.roundSeat && this.stands(p)) {
      this.advanceTrain(1);
      if (this.isOver()) return;
      if (!p.alive) {
        this.nextTurn(true);
        return;
      }
    }
    if (this.startEffects(p)) return;
    if (this.resolveJudgments(p)) return;
    if (this.works(p, C.RC_DINING) && p.hp < p.maxHp && !p.ghost) {
      const flipped = this.judge(p, C.RC_DINING);
      if (flipped && this.judgmentGood(C.RC_DINING, flipped)) {
        this.heal(p, 1);
        this.addLog(`${p.name} eats in the Dining Car and regains 1 life point.`);
      }
    }
    if (!this.isOver()) this.beginDraw(p);
  }

  /** Dynamite and Jail are checked at the start of the holder's turn.
   *  Returns true when the turn was passed on or the game ended. */
  private resolveJudgments(p: PlayerState): boolean {
    if (this.ev(Ev.LASSO)) return false; // Cards in play have no effect.
    const judged = [...p.equipment.filter((c) => c.kind === C.DYNAMITE), ...[C.JAIL, C.RATTLESNAKE, C.BOMB].flatMap((k) => p.equipment.filter((c) => c.kind === k))];
    for (const card of judged) {
      if (card.kind === C.RATTLESNAKE || card.kind === C.BOMB) {
        if (card.kind === C.BOMB) this.bombTicks(p, card);
        else {
          const flipped = this.judge(p, C.RATTLESNAKE);
          if (flipped && !this.judgmentGood(C.RATTLESNAKE, flipped)) {
            this.addLog(`${p.name} is bitten by the Rattlesnake and loses 1 life point.`);
            this.damage(p, 1, -1);
          }
        }
        if (this.isOver()) return true;
        if (!p.alive) {
          this.nextTurn();
          return true;
        }
      } else if (card.kind === C.JAIL) {
        this.takeCard(p.equipment, card.id);
        const heart = this.jailHeart(p);
        if (heart) {
          this.toss(this.takeCard(p.hand, heart)!, card);
          this.addLog(`${p.name} discards a Heart and leaves the Jail.`);
          continue;
        }
        const flipped = this.judge(p, C.JAIL);
        this.toss(card);
        if (flipped && this.judgmentGood(C.JAIL, flipped)) this.addLog(`${p.name} escapes from Jail with a Heart!`);
        else {
          this.addLog(`${p.name} is in Jail and loses the turn.`);
          this.nextTurn(true);
          return true;
        }
      } else if (card.kind === C.DYNAMITE) {
        this.takeCard(p.equipment, card.id);
        const flipped = this.judge(p, C.DYNAMITE);
        if (flipped && this.isExplosive(flipped)) {
          this.toss(card);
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
    const hearts = p.hand.filter((c) => this.suit(c) === "hearts");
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
    if (this.is(p, Ch.JOURDONNAIS)) chances += 1;
    if (this.works(p, C.BARREL)) chances += 1;
    let saved = false;
    for (let i = 0; i < chances; i++) {
      // A Barrel is a "draw!": Lucky Duke flips two cards and keeps the better one.
      const card = this.judge(p, C.BARREL);
      if (card && this.judgmentGood(C.BARREL, card)) {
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
    let chosen = this.judgeOnce(p, kind);
    // Armed & Dangerous: a Tumbleweed makes the "draw!" start over.
    for (let again = this.armed; again && chosen; ) {
      again = false;
      for (let step = 0; step < this.players.length; step++) {
        const o = this.players[this.seatAfter(p.seat, step)];
        const weed = o.alive && this.inFrontActive(o) ? this.findKind(o.equipment, C.TUMBLEWEED) : null;
        if (!weed) continue;
        const good = this.judgmentGood(kind, chosen);
        const enemy = o.seat !== p.seat && kind !== DRAW_HELENA && pickEnemy(this, o.seat, [p.seat]) === p.seat;
        const mine = o.seat === p.seat ? "You" : p.name;
        if (!this.yes(o, "Tumbleweed", `${mine} flipped the ${this.cardLabel(chosen)} for ${drawFor(kind)}. Repeat the “draw!”?`, "Repeat it (1 Load)", "Leave it", o.seat === p.seat ? !good : enemy && good)) continue;
        this.addLog(`${o.name} uses the Tumbleweed: ${p.name} must “draw!” again.`);
        this.loseLoad(o, weed, 1);
        chosen = this.judgeOnce(p, kind);
        again = true;
        break;
      }
    }
    return chosen;
  }

  private judgeOnce(p: PlayerState, kind: string): Card | null {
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
    if (this.players.some((o) => o.alive && this.is(o, Ch.JOHN_PAIN))) this.painIds.push(...flips.map((c) => c.id));
    this.draws.push({ seat: p.seat, kind, cards: clone(flips), chosen: chosen.id, good: this.judgmentGood(kind, chosen) });
    const all = flips.map((c) => `the ${this.cardLabel(c)}`).join(" and ");
    // Legend Lucky Duke: on his own turn the card he chooses is drawn; the other is discarded.
    if (this.is(p, Ch.LEGEND_LUCKY_DUKE) && this.currentSeat === p.seat && flips.length >= 2) {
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
    const lucky = this.is(p, Ch.LUCKY_DUKE) || this.is(p, Ch.LEGEND_LUCKY_DUKE);
    return (lucky ? 2 : 1) + (this.works(p, C.GR_HORSESHOE) ? 1 : 0);
  }

  /** The flipped card a bot would choose. */
  bestFlip(): number {
    const { kind, cards, suggested } = this.flipWaiting!;
    if (suggested !== undefined) return suggested;
    return (cards.find((c) => this.judgmentGood(kind, c)) ?? cards[0]).id;
  }

  private judgmentGood(kind: string, card: Card): boolean {
    const suit = this.suit(card);
    if (kind === C.JAIL || kind === C.BARREL || kind === JAIL_HEART || kind === DRAW_VENDETTA || kind === C.RC_DINING) return suit === "hearts";
    if ([DRAW_DON_BELL, DRAW_HELENA, DRAW_JULIE, C.BOMB, C.CACTUS].includes(kind)) return suit === "hearts" || suit === "diamonds";
    if (kind === DRAW_COLORADO) return suit === "spades";
    if (kind === C.RATTLESNAKE || kind === DRAW_TEREN || kind === C.MOST_WANTED) return suit !== "spades";
    if (kind === DRAW_JOURDONNAIS || kind === C.KNIFE_REVOLVER) return (card.rank ?? 0) >= 11 || card.rank === 1;
    return !this.isExplosive(card);
  }

  private isExplosive(card: Card): boolean {
    const rank = card.rank ?? 0;
    return this.suit(card) === "spades" && rank >= 2 && rank <= 9;
  }

  /** Draws the cards that start a turn, or waits for a choice where a character has one. */
  beginDraw(p: PlayerState): void {
    if (this.is(p, Ch.VERA_CUSTER) && p.copied === "" && this.veraTargets(p).length > 0) {
      this.phase = Phase.DRAW;
      return;
    }
    if (this.beforeDraw(p)) return;
    switch (this.drawAbility(p)) {
      case Ch.KIT_CARLSON:
        this.lookAtTop(KIT_LOOK);
        this.kitTaken = 0;
        if (this.kitLook.length > 0 && this.drawCut() < KIT_TAKE) this.phase = Phase.DRAW;
        else {
          this.finishKitLook();
          this.finishDraw(p);
        }
        break;
      case Ch.LEGEND_JESSE_JONES:
        if (this.legendJesseTargets(p).length === 0) {
          this.draw(p, 2 - this.drawCut());
          this.finishDraw(p);
        } else this.phase = Phase.DRAW;
        break;
      case Ch.LEGEND_KIT_CARLSON: {
        const before = p.hand.length;
        this.draw(p, 3 - this.drawCut());
        p.legendDrawIds = p.hand.slice(before).map((c) => c.id);
        this.phase = Phase.DRAW;
        break;
      }
      case Ch.LEGEND_PEDRO_RAMIREZ:
        this.draw(p, 2 - this.drawCut());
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
        this.draw(p, 2 - this.drawCut());
        p.dutchIds = p.hand.slice(before).map((c) => c.id);
        this.gainGold(p, 1);
        if (p.dutchIds.length < 2) this.finishDraw(p); // With one card there is nothing to choose between.
        else this.phase = Phase.DRAW;
        break;
      }
      default:
        this.drawTurnCards(p);
        this.finishDraw(p);
    }
  }

  /** The end of phase 1: a Pickaxe adds a card however the player drew. `skipped`: they gave up drawing. */
  private finishDraw(p: PlayerState, skipped = false): void {
    if (!skipped) {
      const extra =
        (this.works(p, C.GR_PICKAXE) ? 1 : 0) + (this.ev(Ev.TRAIN_ARRIVAL) ? 1 : 0) + (p.ghost === "town" ? 1 : 0) +
        (this.is(p, Ch.TUCO_FRANZISKANER) && ![...p.equipment, ...(p.weapon ? [p.weapon] : [])].some((c) => this.isBlue(c.kind) && !C.isGold(c.kind)) ? 2 : 0);
      this.draw(p, extra);
    }
    p.jesseLook = -1;
    this.phase = Phase.PLAY;
    this.afterDraw(p);
  }

  /** The usual draw of 2 cards, with the characters that draw differently. */
  drawTurnCards(p: PlayerState): void {
    const ability = this.drawAbility(p);
    const cut = this.drawCut();
    if (ability === Ch.BILL_NOFACE) {
      this.draw(p, 1 + (p.ghost ? 0 : p.maxHp - p.hp) - cut); // One card, plus one for each injury.
      return;
    }
    if (ability === Ch.PIXIE_PETE) {
      this.draw(p, 3 - cut);
      return;
    }
    if (ability !== Ch.BLACK_JACK || cut > 0) {
      this.draw(p, CARDS_PER_TURN - cut);
      return;
    }
    this.draw(p, 1);
    const before = p.hand.length;
    this.draw(p, 1);
    if (p.hand.length > before) {
      const second = p.hand[p.hand.length - 1];
      this.addLog(`${p.name} shows the ${this.cardLabel(second)}.`);
      if (this.suit(second) === "hearts" || this.suit(second) === "diamonds") {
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
    if (p.ghost) return;
    const before = p.hp;
    p.hp = Math.min(p.hp + amount, p.maxHp);
    // Legend Sid Ketchum: once during his turn, gaining a life point allows a free BANG!.
    if (p.hp > before && this.is(p, Ch.LEGEND_SID_KETCHUM) && this.currentSeat === p.seat && !p.freeBangUsed) {
      p.freeBang = true;
    }
  }

  /** `chosen`: they gave the life point up themselves (nobody can save them from it). */
  damage(p: PlayerState, amount: number, source: number, chosen = false): void {
    if (p.ghost || !p.alive) return; // A ghost has no life points to lose.
    if (!chosen) amount = this.savedFrom(p, amount);
    if (amount <= 0) return;
    if (this.isValidSeat(source) && source === this.currentSeat && source !== p.seat) {
      const hits: number[] = this.turnLog.hits ?? [];
      if (!hits.includes(p.seat)) hits.push(p.seat);
      this.turnLog.hits = hits;
    }
    p.hp -= amount;
    if (this.goldRush && this.isValidSeat(source) && source !== p.seat) this.gainGold(this.players[source], amount);
    if (this.goldRush && this.is(p, Ch.SIMEON_PICOS)) this.gainGold(p, amount);

    // Gold Rush: a Rucksack is used when the last life point is about to go.
    while (this.goldRush && p.hp <= 0 && this.works(p, C.GR_RUCKSACK) && p.gold >= 2) {
      this.payGold(p, 2);
      p.hp = Math.min(p.hp + 1, p.maxHp);
      this.addLog(`${p.name} pays 2 gold nuggets to regain 1 health (Rucksack).`);
    }

    // A Birra in hand is drunk automatically to survive, unless only two remain.
    while (p.hp <= 0 && this.aliveCount() > 2 && !this.ev(Ev.REVEREND)) {
      const tonic = this.findKind(p.hand, C.TONIC);
      if (!tonic) break;
      this.toss(this.takeCard(p.hand, tonic.id)!);
      p.hp = Math.min(p.hp + this.beerAmount(p), p.maxHp);
      this.addLog(`${p.name} gulps a Birra to stay on their feet!`);
      this.beerPlayed(p);
      if (this.is(p, Ch.MOLLY_STARK) && this.currentSeat !== p.seat) {
        this.draw(p, 1);
        this.addLog(`${p.name} draws a card (Molly Stark).`);
      }
    }

    // Sid Ketchum may discard 2 cards to regain a life point at any time, also to survive.
    // The cards he values least go first, as with the Birra above.
    while (p.hp <= 0 && (this.is(p, Ch.SID_KETCHUM) || this.is(p, Ch.LEGEND_SID_KETCHUM)) && p.hand.length >= 2) {
      const order = [...p.hand].sort((a, b) => sidKeep(a.kind) - sidKeep(b.kind));
      for (const card of order.slice(0, 2)) this.toss(this.takeCard(p.hand, card.id)!);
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
    if (p.hp <= 0 && this.is(p, Ch.TEREN_KILL)) {
      const flipped = this.judge(p, DRAW_TEREN);
      if (flipped && this.judgmentGood(DRAW_TEREN, flipped)) {
        p.hp = 1;
        this.draw(p, 1);
        this.addLog(`${p.name} stays at 1 life point and draws a card (Teren Kill).`);
      }
    }
    if (p.hp <= 0 && this.works(p, C.RC_GHOST_CAR)) {
      p.hp = 0;
      p.ghost = "car";
      p.revealed = true;
      this.addLog(`${p.name} has no life points left, but stays in the game as a ghost (Ghost Car).`);
      return;
    }
    if (p.hp <= 0) {
      this.eliminate(p, source);
      return;
    }

    // Gold Rush: Lucky Charm and Boots apply to every life point lost, except the last one.
    if (this.goldRush && this.works(p, C.GR_LUCKY_CHARM)) this.gainGold(p, amount);
    if (this.goldRush && this.works(p, C.GR_BOOTS)) this.draw(p, amount);

    if (this.is(p, Ch.LEGEND_BART_CASSIDY)) {
      this.draw(p, 2);
      this.addLog(`${p.name} draws 2 cards after being hit (Bart Cassidy).`);
    }
    if (this.is(p, Ch.BART_CASSIDY)) {
      this.draw(p, amount);
      this.addLog(`${p.name} draws ${amount} card${amount === 1 ? "" : "s"} from losing health.`);
    }
    // Legend El Gringo: a card hit draws 1 card from the hitter's hand and the card that hit him.
    if (this.is(p, Ch.LEGEND_EL_GRINGO) && this.isValidSeat(source) && source !== p.seat) {
      const hitter = this.players[source];
      if (hitter.hand.length > 0) p.hand.push(this.takeRandom(hitter.hand)!);
      if (!this.hitByFeat && this.lastPlayedCard) {
        const attack = this.findCard(this.discardPile, this.lastPlayedCard.id);
        if (attack) p.hand.push(this.takeCard(this.discardPile, attack.id)!);
      }
      this.addLog(`${p.name} draws from ${hitter.name} (El Gringo).`);
    }
    if (this.is(p, Ch.EL_GRINGO) && this.isValidSeat(source) && source !== p.seat) {
      const thiefTarget = this.players[source];
      for (let i = 0; i < amount; i++) {
        if (thiefTarget.hand.length === 0) break;
        p.hand.push(this.takeRandom(thiefTarget.hand)!);
        this.addLog(`${p.name} takes a card from ${thiefTarget.name}.`);
      }
    }
    if (!this.isValidSeat(source) || source === p.seat || !this.players[source].alive) return;
    if (this.armedWith(this.players[source])?.kind === C.SHOTGUN && source === this.currentSeat && p.hand.length > 0) {
      this.addLog(`${p.name} must discard a card (Shotgun).`);
      this.discardOne(p, "Shotgun");
    }
    if (this.is(p, Ch.JULIE_CUTTER)) {
      const flipped = this.judge(p, DRAW_JULIE);
      if (flipped && this.judgmentGood(DRAW_JULIE, flipped)) this.quickShot(p.seat, source, "Julie Cutter");
    }
  }

  eliminate(p: PlayerState, killer: number): void {
    p.alive = false;
    p.hp = 0;
    p.revealed = true;
    p.load = 0;
    if (this.firstOut === -1) this.firstOut = p.seat;
    // Gold Rush: whoever eliminates a Wanted player draws 2 cards and takes 1 nugget.
    if (p.hasEquipment(C.GR_WANTED) && this.isValidSeat(killer) && killer !== p.seat && this.players[killer].alive) {
      this.draw(this.players[killer], 2);
      this.gainGold(this.players[killer], 1);
      this.addLog(`${this.players[killer].name} collects the Wanted reward: 2 cards and a gold nugget.`);
    }
    this.collectCardsOf(p);
    this.addLog(`${p.name} is out! They were a ${R.displayName(p.role)}.`);

    if (this.freeForAll() ? this.checkLastStanding() : !this.threePlayer && this.checkGameOver()) return;

    for (const other of this.players) {
      if (other.alive && other.seat !== p.seat) {
        if (this.is(other, Ch.GREG_DIGGER)) {
          this.heal(other, 2);
          this.addLog(`${other.name} regains 2 health (Greg Digger).`);
        }
        if (this.is(other, Ch.HERB_HUNTER)) {
          this.draw(other, 2);
          this.addLog(`${other.name} draws 2 extra cards (Herb Hunter).`);
        }
      }
    }

    if (this.threePlayer && !this.freeForAll()) {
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

  /** Whether a player can walk out right now: not in the middle of a card or a choice. */
  canQuit(): boolean {
    return this.phase === Phase.PLAY && !this.joshCard && !this.turnLog.boast_pending;
  }

  /** A bot gives up and leaves the table for good: its character is out, and its place goes. */
  private quit(seat: number): string {
    const p = this.players[seat];
    if (!p || p.gone || this.humanSeats.includes(seat)) return "You can't do that.";
    if (!this.canQuit()) return "Not in the middle of something.";
    p.gone = true;
    p.ghost = "";
    this.addLog(`${p.name} has had enough and leaves the game.`);
    if (!p.alive) return ""; // Out already: only their place goes.
    const first = this.firstOut;
    this.eliminate(p, -1);
    this.firstOut = first; // The Dead Man is someone who can come back.
    this.continueAfterAction();
    return "";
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
    const place = (o: PlayerState) => this.order.indexOf(o.seat);
    const vultures = this.players
      .filter((o) => o.alive && o.seat !== p.seat && this.is(o, Ch.VULTURE_SAM))
      .sort((a, b) => ((place(a) - place(p) + count) % count) - ((place(b) - place(p) + count) % count));
    if (vultures.length === 0) {
      this.discardEverything(p);
      return;
    }
    const spoils = [...p.equipment, ...(p.weapon ? [p.weapon] : []), ...p.hand];
    spoils.forEach((card, i) => {
      delete card.load;
      const to = vultures[i % vultures.length];
      if (C.isRailcar(card.kind)) to.equipment.push(card); // Railcars never go into a hand.
      else to.hand.push(card);
    });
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
    if (this.standingCount() === 1) this.finishThreePlayer(this.players.find((o) => this.stands(o))!.role);
  }

  private finishThreePlayer(role: string): void {
    this.winners = role;
    this.phase = Phase.GAME_OVER;
    this.pending = {};
    this.pendingQueue = [];
    this.addLog(`Game over: ${R.winText(this.winners)}!`);
  }

  /** Wild West Show: the game goes on until one player is left. */
  private checkLastStanding(): boolean {
    const left = this.players.filter((p) => this.stands(p));
    if (left.length > 1) return false;
    this.winners = `seat:${left[0]?.seat ?? -1}`;
    this.phase = Phase.GAME_OVER;
    this.pending = {};
    this.pendingQueue = [];
    this.addLog(`Game over: ${left[0] ? `${left[0].name} is the last one in play and wins` : "nobody is left"}!`);
    return true;
  }

  private checkGameOver(): boolean {
    let wardenAlive = false;
    let outlawsAlive = 0;
    let drifterAlive = false;
    for (const p of this.players) {
      if (!this.stands(p)) continue;
      if (p.role === R.WARDEN) wardenAlive = true;
      else if (p.role === R.BANDIT) outlawsAlive += 1;
      else if (p.role === R.DRIFTER) {
        drifterAlive = true;
        outlawsAlive += 1;
      }
    }
    if (!wardenAlive) {
      // A Sheriff who walks out leaves the win to the Outlaws, or to the Renegade when none are left.
      const walkedOut = this.players.some((p) => p.role === R.WARDEN && p.gone);
      const outlaw = this.players.some((p) => this.stands(p) && p.role === R.BANDIT);
      this.winners = drifterAlive && (this.standingCount() === 1 || (walkedOut && !outlaw)) ? R.TEAM_DRIFTER : R.TEAM_BANDITS;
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
      if (this.turnLog.mine_draw && this.discardPile.length > 0) {
        p.hand.push(this.discardPile.pop()!); // The Abandoned Mine.
        continue;
      }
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

  /** Cards leaving someone's hand or play. With the Abandoned Mine, the player who drew from the
   *  discard pile puts the cards of phase 3 face down on the deck. (Only those: a Diligenza that
   *  went back on the deck as it was played would draw itself, over and over.) */
  private toss(...cards: Card[]): void {
    for (const card of cards) delete card.load;
    const cars = cards.filter((c) => C.isRailcar(c.kind));
    if (cars.length > 0) {
      this.railDeck.unshift(...cars);
      cards = cards.filter((c) => !C.isRailcar(c.kind));
      this.refillTrain();
    }
    if (this.turnLog.mine && this.phase === Phase.DISCARD) this.deck.push(...cards);
    else this.discardPile.push(...cards);
  }

  private discardEverything(p: PlayerState): void {
    this.toss(...p.hand, ...p.equipment);
    if (p.weapon) this.toss(p.weapon);
    p.hand = [];
    p.equipment = [];
    p.weapon = null;
  }

  /** Removes a card from a victim: a specific card in play, or a random hand card. */
  private takeFromPlayer(victim: PlayerState, cardId: number, by = this.currentSeat): Card | null {
    // Henry Block shoots at whoever draws or discards one of his cards, before they get it.
    if (by !== victim.seat && this.is(victim, Ch.HENRY_BLOCK) && victim.alive) {
      this.quickShot(victim.seat, by, "Henry Block");
      if (this.isOver() || !this.players[by].alive) return null;
    }
    const refund = by !== victim.seat && this.works(victim, C.REFUND) && (cardId !== RANDOM_HAND_CARD || victim.hand.length > 0);
    const card = this.takeFromPlayerNow(victim, cardId);
    if (card && refund) {
      this.draw(victim, 1);
      this.addLog(`${victim.name} draws a card (Refund).`);
    }
    return card;
  }

  private takeFromPlayerNow(victim: PlayerState, cardId: number): Card | null {
    if (cardId === RANDOM_HAND_CARD) return this.takeRandom(victim.hand);
    if (victim.weapon && victim.weapon.id === cardId) {
      const weapon = victim.weapon;
      victim.weapon = null;
      return weapon;
    }
    return this.takeCard(victim.equipment, cardId);
  }

  private takeIntoHand(p: PlayerState, card: Card): void {
    delete card.load;
    if (C.isRailcar(card.kind)) {
      if (card.kind === C.RC_GHOST_CAR && p.role === R.WARDEN) this.toss(card); // The Sheriff can't have it.
      else p.equipment.push(card);
      return;
    }
    if (C.isWeapon(card.kind) && p.seat === this.currentSeat) this.turnLog.weapon = true;
    p.hand.push(card);
  }

  /** Apache Kid, and anyone with a Calumet, are unaffected by Diamonds played by the others. */
  diamondShield(p: PlayerState): boolean {
    return this.is(p, Ch.APACHE_KID) || this.works(p, C.GR_CALUMET);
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
  private beerPlayed(by: PlayerState): void {
    for (const p of this.players) {
      if (p.alive && this.is(p, Ch.MADAM_YTO)) {
        this.draw(p, 1);
        this.addLog(`${p.name} draws a card (Madam Yto).`);
      }
    }
    for (const p of this.players) {
      if (!p.alive || p.ghost || p.seat === by.seat || p.hp >= p.maxHp || p.hand.length === 0 || !this.is(p, Ch.LEMONADE_JIM)) continue;
      const card = this.chooseCard(p, "Lemonade Jim", `${by.name} drinks a Birra. Discard a card to regain 1 life point?`, p.hand, worstIndex(p.hand), "No");
      if (!card) continue;
      this.toss(this.takeCard(p.hand, card.id)!);
      this.heal(p, 1);
      this.addLog(`${p.name} discards a card and regains 1 life point (Lemonade Jim).`);
    }
  }

  private goldCost(p: PlayerState, card: Card): number {
    const base = C.cost(card.kind);
    return this.luzenaDiscount(p, card) ? base - 1 : base;
  }

  private luzenaDiscount(p: PlayerState, card: Card): boolean {
    return this.is(p, Ch.PRETTY_LUZENA) && !p.luzenaUsed && C.cost(card.kind) > 0;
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
            const stolen = this.players[target].hand.length > 0 ? this.takeFromPlayer(this.players[target], RANDOM_HAND_CARD) : null;
            if (stolen) p.hand.push(stolen);
          } else {
            const taken = this.takeFromPlayer(this.players[target], targetCard);
            if (taken) this.takeIntoHand(p, taken);
          }
        }
        break;
      case C.GR_PARDNER:
        if (mode === "general") this.startEmporio(seat);
        else if (mode === "duel") this.ask(REASON_STANDOFF, C.SHOT, target, seat, { opponent: seat });
        else if (mode === "catbalou") {
          const forced = this.takeFromPlayer(this.players[target], targetCard);
          if (forced) this.toss(forced);
        }
        break;
      case C.GR_CORSA: // The turn ends at once: see goldAction.
        this.heal(p, p.maxHp - p.hp);
        this.extraTurnSeat = seat;
        this.addLog(`${p.name} regains all life points and will play another turn (Gold Rush).`);
        break;
      case C.GR_RHUM: {
        const flips: Card[] = [];
        for (let i = 0; i < 3 + this.flipCount(p); i++) {
          const card = this.flip();
          if (card) flips.push(card);
        }
        this.discardPile.push(...flips);
        const suits = new Set(flips.map((c) => this.suit(c))).size;
        this.heal(p, suits);
        this.addLog(`${p.name} flips ${flips.map((c) => `the ${this.cardLabel(c)}`).join(", ")}: ${suits} suit${suits === 1 ? "" : "s"} (Rhum), ${p.hp}/${p.maxHp}.`);
        break;
      }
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
    return p.gold >= 1 && ((this.works(p, C.GR_GOLD_PAN) && p.panUses < 2) || (this.is(p, Ch.RADDIE_SNAKE) && p.raddieUses < 2));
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
        if (this.ev(Ev.REVEREND)) return "The Reverend: nobody can play a Birra.";
        this.toss(this.takeCard(p.hand, beer.id)!);
        this.gainGold(p, 1);
        this.addLog(`${p.name} plays a Birra for a gold nugget.`);
        this.beerPlayed(p);
        return "";
      }
      case "gr_draw_gold":
        if (!(this.works(p, C.GR_GOLD_PAN) || this.is(p, Ch.RADDIE_SNAKE))) return "You have no Gold Pan, and you are not Raddie Snake.";
        if (!this.canPan(p)) return p.gold < 1 ? "You need a gold nugget." : "You have used that twice this turn already.";
        this.payGold(p, 1);
        // Raddie Snake with a Gold Pan has both: twice each.
        if (this.works(p, C.GR_GOLD_PAN) && p.panUses < 2) p.panUses += 1;
        else p.raddieUses += 1;
        this.draw(p, 1);
        this.addLog(`${p.name} pays a gold nugget to draw a card.`);
        return "";
      case "gr_rucksack":
        if (!this.works(p, C.GR_RUCKSACK) || p.gold < 2 || p.hp >= p.maxHp) return "The Rucksack can't help now.";
        this.payGold(p, 2);
        this.heal(p, 1);
        this.addLog(`${p.name} pays 2 gold nuggets to regain 1 life point (Rucksack).`);
        return "";
      case "gr_jacky": {
        const shotAt = num(a, "target", -1);
        if (!this.is(p, Ch.JACKY_MURIETA) || p.gold < 2) return "Jacky Murieta needs 2 gold nuggets.";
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
        if (!this.is(p, Ch.JOSH_MCCLOUD) || p.gold < 2) return "Josh McCloud needs 2 gold nuggets.";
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
      case C.GR_RHUM:
        out.push({ text: ": 4 “draw!”s, 1 health for each different suit" });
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
    if (beer && !this.ev(Ev.REVEREND)) actions.push({ type: "gr_beer_gold", card_id: beer.id, label: "Play a Birra for a gold nugget" });
    if (this.canPan(p)) {
      actions.push({ type: "gr_draw_gold", label: "Pay a gold nugget: draw a card" });
    }
    if (this.works(p, C.GR_RUCKSACK) && p.gold >= 2 && p.hp < p.maxHp) {
      actions.push({ type: "gr_rucksack", label: "Rucksack: pay 2 nuggets, regain 1 health" });
    }
    if (this.is(p, Ch.JACKY_MURIETA) && p.gold >= 2) {
      for (const other of this.players) {
        if (other.seat !== seat && other.alive && this.distance(seat, other.seat) <= this.weaponRange(seat)) {
          actions.push({ type: "gr_jacky", target: other.seat, label: `Jacky: an extra BANG! at ${other.name} (2 nuggets)` });
        }
      }
    }
    if (this.is(p, Ch.JOSH_MCCLOUD) && p.gold >= 2 && this.equipDeck.length > 0) {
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
      case F.SCRUGS_BALLAD:
      case F.WOUNDED_PRIDE:
        out.push({});
        break;
      case F.OREGON_TRAIL:
      case F.FEW_CARDS_MORE:
        if (this.turnLog.offer === kind) out.push({}); // Done as you draw, or as your turn ends: see offerFeat.
        break;
      case F.FIFTY_GUNS:
        if (this.turnLog.weapon) out.push({});
        for (const c of [...p.hand, ...(p.weapon ? [p.weapon] : [])]) if (C.isWeapon(c.kind)) out.push({ card_ids: [c.id] });
        break;
      case F.GOOD_COMPANY:
        for (const c of p.hand) if ((this.turnLog.kinds ?? []).includes(c.kind)) out.push({ card_ids: [c.id] });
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
            if (a.id !== b.id && a.kind === C.DODGE && this.suit(a) !== "" && this.suit(a) === this.suit(b)) out.push({ card_ids: [a.id, b.id] });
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
      case F.SCRUGS_BALLAD:
        if (!this.turnLog.lost_duel) return "Lose a Duello! this turn first.";
        break;
      case F.WOUNDED_PRIDE:
        if (!this.turnLog.wounded_pride) return "One of your BANG! cards must miss first.";
        break;
      case F.MAN_NO_NAME:
        if (p.hp <= 1 || p.ghost) return "You need more than one life point for that.";
        break;
    }
    return "";
  }

  private featApply(seat: number, kind: string, a: Action): void {
    const p = this.players[seat];
    const ids: number[] = Array.isArray(a.card_ids) ? a.card_ids.map(Number) : [];
    switch (kind) {
      case F.BORDERLANDS:
        this.toss(...p.hand);
        p.hand = [];
        this.addLog(`${p.name} discards their whole hand (Borderlands).`);
        break;
      case F.BOTTLENECK:
        this.toss(this.takeCard(p.hand, ids[0])!);
        this.addLog(`${p.name} discards a Birra (Bottleneck).`);
        break;
      case F.CHUCK_A_LUCK:
        this.toss(this.takeCard(p.hand, ids[0])!);
        this.addLog(`${p.name} discards a BANG! card (The Chuck-a-Luck).`);
        break;
      case F.GOOD_COMPANY:
        this.addLog(`${p.name} discards another ${C.displayName(this.findCard(p.hand, ids[0])!.kind)} (Good Company).`);
        this.toss(this.takeCard(p.hand, ids[0])!);
        break;
      case F.FIFTY_GUNS:
        if (ids.length === 0) break; // They took a weapon this turn.
        this.toss(this.findCard(p.hand, ids[0]) ? this.takeCard(p.hand, ids[0])! : this.takeFromPlayer(p, ids[0], seat)!);
        this.addLog(`${p.name} discards a weapon (Fifty Guns).`);
        break;
      case F.LAST_HERO: {
        const id = ids[0];
        if (p.weapon && p.weapon.id === id) {
          this.toss(p.weapon);
          p.weapon = null;
        } else this.toss(this.takeCard(p.equipment, id)!);
        this.addLog(`${p.name} discards a blue card in play (The Last Hero).`);
        break;
      }
      case F.MAN_NO_NAME:
        this.addLog(`${p.name} loses 1 health (The Man with No Name).`);
        this.damage(p, 1, -1, true);
        break;
      case F.THREE_FIFTEEN: {
        const victim = this.players[Number(a.draw_target)];
        const flipped = this.flip();
        if (flipped) this.toss(flipped);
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
            if (other.hp <= 1 && !this.is(p, Ch.LEGEND_SLAB_THE_KILLER)) continue;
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
    if (!p.legend && p.fame >= 1) out.push({ type: "feat_boast", label: "Boast about a Feat (then your turn ends)" });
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
    this.turnLog.boasted = true;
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
      if (this.players[target].hp <= 1 && !this.is(p, Ch.LEGEND_SLAB_THE_KILLER)) return "That Legend has only one life point left.";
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

  // ===========================================================================
  // Expansions: shots and answers they share
  // ===========================================================================

  /** Everything `p` can use as a Mancato! now: from the hand first, then green cards and a Crate in front of them. */
  dodgeCards(p: PlayerState): Card[] {
    const hand = p.hand.filter((c) => this.countsAs(p, c.kind, C.DODGE));
    hand.sort((a, b) => Number(b.kind === C.DODGE) - Number(a.kind === C.DODGE) || keepValue(a.kind) - keepValue(b.kind));
    if (!this.inFrontActive(p)) return hand;
    const inPlay = p.equipment.filter((c) =>
      c.kind === C.RC_BAGGAGE || (c.kind === C.CRATE ? Number(c.load ?? 0) >= C.LOAD_COST[C.CRATE] : this.isGreenMissed(c.kind) && (c.turn ?? -1) < this.turnNumber));
    // The Caboose: any other blue card in front of you.
    const blue = this.works(p, C.RC_CABOOSE) ? this.otherBlue(p, C.RC_CABOOSE).filter((c) => !inPlay.includes(c)) : [];
    blue.sort((a, b) => keepValue(a.kind) - keepValue(b.kind));
    return [...hand, ...inPlay, ...blue];
  }

  /** `p` uses `card` (one of their dodgeCards) against a shot by `source`. */
  private dodge(p: PlayerState, card: Card, source: number, reason = REASON_SHOT): void {
    if (card.kind === C.CRATE && !this.findCard(p.hand, card.id) && Number(card.load ?? 0) >= C.LOAD_COST[C.CRATE]) {
      this.addLog(`${p.name} hides behind the Crate.`);
      this.loseLoad(p, card, C.LOAD_COST[C.CRATE]);
      return;
    }
    const fromHand = this.findCard(p.hand, card.id) !== null;
    this.toss(this.takeOwn(p, card.id)!);
    if (this.missedDraws(card.kind)) {
      this.draw(p, 1);
      this.addLog(`${p.name} draws a card after the Mancato! (${C.displayName(card.kind)}).`);
    }
    this.mollyDraws(p, card, reason);
    if (card.kind === C.DUCK && this.upgrade(p, C.DUCK, "take the Duck! back in your hand")) {
      this.takeBack(p, card.id);
      this.addLog(`${p.name} takes the Duck! back.`);
    }
    if (card.kind === C.CACTUS && fromHand) {
      const flipped = this.judge(p, C.CACTUS);
      if (flipped && this.judgmentGood(C.CACTUS, flipped)) {
        this.heal(p, 1);
        this.addLog(`${p.name} regains 1 life point (Cactus).`);
      }
    }
    if (card.kind === C.EVADED && fromHand) {
      if (reason === REASON_SHOT && this.pending.reason === REASON_SHOT && Number(this.pending.responder) === p.seat) this.pending.evaded = true;
      // A Gatling! and the like: the card is taken at once, there is nothing its owner could do first.
      if (reason === REASON_VOLLEY && this.pending.brown && this.takeBack(p, Number(this.pending.brown.id))) this.addLog(`${p.name} takes the ${C.displayName(this.pending.brown.kind)} that was canceled (Evaded!).`);
    }
    if (card.kind === C.BACKFIRE && this.isValidSeat(source) && source !== p.seat) this.quickShot(p.seat, source, "Backfire");
  }

  /** A card just discarded goes back to `p`'s hand. */
  private takeBack(p: PlayerState, cardId: number): boolean {
    const card = this.takeCard(this.discardPile, cardId) ?? this.takeCard(this.deck, cardId);
    if (card) p.hand.push(card);
    return card !== null;
  }

  /** A BANG! that comes from an effect and is over at once. `source` -1: nobody fires it. Returns whether it hit. */
  private quickShot(source: number, target: number, why: string): boolean {
    const t = this.players[target];
    if (!t.alive || this.isOver()) return false;
    const by = this.isValidSeat(source) ? this.players[source] : null;
    this.addLog(by ? `${by.name} shoots at ${t.name}! (${why})` : `${t.name} is the target of a BANG! (${why}).`);
    if (!by || !this.is(by, Ch.LEGEND_SLAB_THE_KILLER)) {
      if (this.barrelSaves(t)) return false;
      const cards = this.dodgeCards(t);
      if (cards.length > 0) {
        const card = this.chooseCard(t, "You're shot at!", `${by ? by.name : "A BANG!"} (${why}). Play a Mancato! or take the hit.`, cards, 0, "Take the hit (lose 1 health)");
        if (card) {
          this.addLog(`${t.name} dodges the shot${card.kind === C.DODGE ? "" : ` (${C.displayName(card.kind)})`}.`);
          this.dodge(t, card, source);
          return false;
        }
      }
    }
    this.addLog(`${t.name} is hit!`);
    this.hit(t, 1, source);
    return true;
  }

  /** A BANG! hits: the damage, and the Bounty for the shooter. */
  private hit(t: PlayerState, amount: number, source: number): void {
    const bounty = this.works(t, C.BOUNTY);
    this.damage(t, amount, source);
    if (!bounty || !this.isValidSeat(source) || source === t.seat || !this.players[source].alive || this.isOver()) return;
    this.draw(this.players[source], 1);
    this.addLog(`${this.players[source].name} draws a card for the Bounty on ${t.name}.`);
  }

  /** A shot by the attacker in `info` was canceled by `t`. */
  private missed(info: Pending, t: PlayerState): void {
    const p = this.players[Number(info.attacker)];
    if (info.bang_card && p.seat === this.currentSeat) this.turnLog.wounded_pride = true;
    if (info.bang_card && this.is(p, Ch.BLOODY_MARY)) {
      this.draw(p, 1);
      this.addLog(`${p.name} draws a card for the canceled BANG! (Bloody Mary).`);
    }
    if (info.buntline && t.alive && t.hand.length > 0) {
      this.addLog(`${t.name} must discard a card (Buntline Special).`);
      this.discardOne(t, "Buntline Special");
    }
    if (Number(info.flint ?? -1) !== -1 && this.upgrade(p, C.FLINTLOCK, "take the Flintlock back in your hand") && this.takeBack(p, Number(info.flint))) {
      this.addLog(`${p.name} takes the Flintlock back.`);
    }
  }

  /** `p` discards a card of their choice from their hand. */
  private discardOne(p: PlayerState, why: string): Card | null {
    if (p.hand.length === 0) return null;
    const card = this.chooseCard(p, why, "Choose a card to discard.", p.hand, worstIndex(p.hand))!;
    this.toss(this.takeCard(p.hand, card.id)!);
    return card;
  }

  /** The other living players, starting on `seat`'s left. */
  private othersFrom(seat: number): PlayerState[] {
    return this.players.map((_, i) => this.players[this.seatAfter(seat, i)]).filter((o) => o.seat !== seat && o.alive);
  }

  /** Living players in reach of `seat`'s weapon. */
  private inRange(seat: number): number[] {
    return this.aliveSeats().filter((t) => t !== seat && this.distance(seat, t) <= this.weaponRange(seat));
  }

  /** A card that is not a BANG! card, played as one (Legend Calamity Janet, Lemat, Showdown). */
  private anyCardBang(seat: number, target: number, card: Card): void {
    const p = this.players[seat];
    this.lastPlayedCard = card;
    this.shotsThisTurn += 1;
    this.noteHostility(seat, target);
    this.addLog(`${p.name} shoots at ${this.players[target].name}!${card.kind === C.SHOT ? "" : ` (${C.displayName(card.kind)})`}`);
    if (this.distance(seat, target) >= 2) this.turnLog.far_bang = true;
    this.shootCard(seat, target, card);
  }

  // ===========================================================================
  // Expansions: brown cards
  // ===========================================================================

  /** The brown cards of The Valley of Shadows and Armed & Dangerous. */
  private newBrownEffect(seat: number, kind: string, card: Card, target: number, targetCard: number): void {
    const p = this.players[seat];
    const t = this.players[target];
    if (C.setOf(kind) === C.SET_TRAIN) return this.trainBrownEffect(seat, kind, card, target, targetCard);
    switch (kind) {
      case C.AIM:
        this.addLog(`${p.name} takes Aim and shoots at ${t.name}!`);
        if (this.distance(seat, target) >= 2) this.turnLog.far_bang = true;
        this.bang(seat, this.redirect(seat, target, card), { card, damage: 2 });
        break;
      case C.FANNING: {
        this.addLog(`${p.name} fires at ${t.name} (Fanning)!`);
        // The second shot is mandatory. It is settled first, so the game can then wait for the first one.
        const near = this.aliveSeats().filter((o) => o !== seat && o !== target && this.distance(target, o) === 1);
        const second = this.chooseSeat(p, "Fanning", `Who next to ${t.name} is shot at too?`, near);
        if (second !== -1) {
          this.noteHostility(seat, second);
          this.quickShot(seat, second, "Fanning");
        }
        this.bang(seat, target);
        break;
      }
      case C.TOMAHAWK:
        this.addLog(`${p.name} throws a Tomahawk at ${t.name}!`);
        this.bang(seat, target, { spent: card.id });
        break;
      case C.LAST_CALL:
        this.heal(p, 1);
        this.addLog(`${p.name} has a Last Call and regains 1 health (${p.hp}/${p.maxHp}).`);
        break;
      case C.BANDIDOS:
        this.addLog(`${p.name} calls the Bandidos!`);
        for (const o of this.exempting(p, [...this.othersFrom(seat), p], "Bandidos")) {
          if (this.isOver()) return;
          if (!o.alive || this.cantBeTouched(o, card) || this.avoids(o, kind, card, seat, false)) continue;
          const n = Math.min(2, o.hand.length);
          const pay = n > 0 && this.yes(o, "Bandidos", `Discard ${n} card${n === 1 ? "" : "s"}, or lose 1 life point?`, `Discard ${n}`, "Lose 1 health", o.hp <= 2 || o.hand.length > o.hp);
          if (pay) {
            for (let i = 0; i < n; i++) this.discardOne(o, "Bandidos");
            this.addLog(`${o.name} discards ${n} card${n === 1 ? "" : "s"} for the Bandidos.`);
          } else {
            this.addLog(`${o.name} is hit by the Bandidos and loses 1 life point.`);
            this.damage(o, 1, o === p ? -1 : seat);
          }
        }
        break;
      case C.POKER: {
        this.addLog(`${p.name} starts a Poker game.`);
        const played: Card[] = [];
        for (const o of this.exempting(p, this.othersFrom(seat), "Poker")) {
          if (o.hand.length === 0 || this.cantBeTouched(o, card) || this.avoids(o, kind, card, seat, false)) continue;
          const given = this.chooseCard(o, "Poker", "Choose a card to discard. Without an Ace on the table, the dealer takes up to 2 of them.", o.hand, worstIndex(o.hand))!;
          played.push(this.takeCard(o.hand, given.id)!);
        }
        if (played.length > 0) this.addLog(`The others discard ${played.map((c) => `the ${this.cardLabel(c)}`).join(", ")}.`);
        if (played.some((c) => c.rank === 1)) this.addLog("There is an Ace: nobody draws them.");
        else {
          for (let i = 0; i < 2 && played.length > 0; i++) {
            const won = this.chooseCard(p, "Poker", `There is no Ace: take ${i === 0 ? "up to 2 cards" : "one more"}.`, played, bestIndex(played), "No more");
            if (!won) break;
            p.hand.push(this.takeCard(played, won.id)!);
            this.addLog(`${p.name} takes the ${this.cardLabel(won)} from the Poker table.`);
          }
        }
        this.toss(...played);
        break;
      }
      case C.TORNADO:
        this.addLog(`A Tornado hits the town: everyone discards a card and draws 2.`);
        for (const o of this.exempting(p, [p, ...this.othersFrom(seat)], "Tornado")) {
          if (this.cantBeTouched(o, card)) continue;
          this.discardOne(o, "Tornado");
          this.draw(o, 2);
        }
        break;
      case C.NIP: {
        let points = 1;
        while (p.hp + points < p.maxHp && this.upgrade(p, C.NIP, "regain 1 more life point")) points += 1;
        this.heal(p, points);
        this.addLog(`${p.name} drinks A Little Nip (${p.hp}/${p.maxHp}).`);
        break;
      }
      case C.CARAVAN: {
        const more = this.upgrade(p, C.CARAVAN, "draw 1 more card") ? 1 : 0;
        this.draw(p, 2 + more);
        this.addLog(`${p.name} meets the Caravan and draws ${2 + more}.`);
        break;
      }
      case C.ARROW:
        for (const at of this.withExtra(p, C.ARROW, target, this.aliveSeats().filter((o) => o !== seat && o !== target))) {
          const o = this.players[at];
          if (!o.alive || this.isOver()) continue;
          this.addLog(`${p.name} shoots an Arrow at ${o.name}!`);
          const bangs = o.hand.filter((c) => this.countsAs(o, c.kind, C.SHOT));
          const used = bangs.length > 0 ? this.chooseCard(o, "Arrow", `${p.name} shoots an Arrow at you. Discard a BANG! card or lose 1 life point.`, bangs, 0, "Lose 1 health") : null;
          if (used) {
            this.toss(this.takeCard(o.hand, used.id)!);
            this.addLog(`${o.name} discards a ${C.displayName(used.kind)} against the Arrow.`);
            this.mollyDraws(o, used, "");
          } else {
            this.addLog(`${o.name} is hit by the Arrow.`);
            this.damage(o, 1, seat);
          }
        }
        break;
      case C.QUICK_SHOT: {
        const at = this.withExtra(p, C.QUICK_SHOT, target, this.inRange(seat).filter((o) => o !== target));
        for (const other of at.slice(1)) this.quickShot(seat, other, "Quick Shot");
        this.addLog(`${p.name} fires a Quick Shot at ${t.name}!`);
        this.bang(seat, target, { spent: card.id });
        break;
      }
      case C.FLINTLOCK:
        this.addLog(`${p.name} fires the Flintlock at ${t.name}!`);
        this.bang(seat, target, { flint: card.id });
        break;
      case C.RELOADING:
        this.addLog(`${p.name} is Reloading.`);
        this.chooseLoad(p, 3);
        break;
      case C.RUST:
        this.addLog(`${p.name} plays Rust: everyone else loses Loads.`);
        for (const o of this.exempting(p, this.othersFrom(seat), "Rust")) {
          if (this.isOver()) return;
          if (this.cantBeTouched(o, card) || this.avoids(o, kind, card, seat, false)) continue;
          let moved = 0;
          if (o.load > 0) moved += this.loseLoad(o, null, 1);
          for (const c of this.dangerousOf(o, true)) moved += this.loseLoad(o, c, 1);
          this.addLoad(p, null, moved);
        }
        break;
      case C.SQUAW: {
        const taken = this.takeFromPlayer(t, targetCard);
        if (!taken) break;
        if (this.upgrade(p, C.SQUAW, `take the ${C.displayName(taken.kind)} in your hand`)) this.takeIntoHand(p, taken);
        else this.toss(taken);
        this.addLog(`${p.name} removes the ${C.displayName(taken.kind)} of ${t.name} (Squaw).`);
        break;
      }
    }
  }

  /** Diamonds do nothing to Apache Kid. */
  private cantBeTouched(o: PlayerState, card: Card): boolean {
    return o.seat !== this.currentSeat && this.suit(card) === "diamonds" && this.diamondShield(o);
  }

  /** The target and, for a Load each, more of them (Arrow, Quick Shot). */
  private withExtra(p: PlayerState, kind: string, target: number, others: number[]): number[] {
    const all = [target];
    let left = [...others];
    while (left.length > 0 && this.pool(p) >= C.LOAD_COST[kind]) {
      const next = this.chooseSeat(p, C.displayName(kind), `Pay ${C.LOAD_COST[kind]} Load to shoot another player too? You have ${this.pool(p)}.`, left, "No");
      if (next === -1) break;
      this.payPool(p, C.LOAD_COST[kind]);
      this.noteHostility(p.seat, next);
      all.push(next);
      left = left.filter((o) => o !== next);
    }
    return all;
  }

  /** Saved!: someone else may keep `p` from losing a life point. Returns what they still lose. */
  private savedFrom(p: PlayerState, amount: number): number {
    for (const o of this.othersFrom(p.seat)) {
      while (amount > 0) {
        const card = this.findKind(o.hand, C.SAVED);
        if (!card) break;
        const dying = p.hp - amount <= 0;
        const lawful = o.role === R.WARDEN || o.role === R.DEPUTY;
        const friend = !this.freeForAll() && p.role === R.WARDEN && (lawful || (o.role === R.DRIFTER && this.standingCount() > 2));
        if (!this.yes(o, "Saved!", `${p.name} is about to lose ${amount === 1 ? "a life point" : `${amount} life points`}${dying ? " and be eliminated" : ""}. Prevent 1?`, "Play Saved!", "No", friend)) break;
        this.toss(this.takeCard(o.hand, card.id)!);
        amount -= 1;
        this.addLog(`${o.name} plays Saved! and keeps ${p.name} from losing 1 life point.`);
        this.mollyDraws(o, card, "");
        if (dying && p.hp - amount > 0) {
          const hand = p.hand.length > 0 && this.choose(o, "Saved!", `Draw 2 cards: from where?`, [{ label: "From the deck" }, { label: `From ${p.name}'s hand` }], 0) === 1;
          for (let i = 0; i < 2; i++) {
            if (!hand) this.draw(o, 1);
            else {
              const taken = this.takeRandom(p.hand);
              if (taken) o.hand.push(taken);
            }
          }
          this.addLog(`${o.name} draws 2 cards from ${hand ? `${p.name}'s hand` : "the deck"}.`);
        }
      }
    }
    return amount;
  }

  // ===========================================================================
  // Armed & Dangerous: Loads
  // ===========================================================================

  /** Loads left in the supply. */
  supply(): number {
    let out = 0;
    for (const p of this.players) {
      out += p.load + Number(p.weapon?.load ?? 0);
      for (const c of p.equipment) out += Number(c.load ?? 0);
    }
    return LOADS - out;
  }

  /** The orange cards in front of `p`. A Bomb is not theirs to use. */
  dangerousOf(p: PlayerState, withBomb = false): Card[] {
    return [...p.equipment, ...(p.weapon ? [p.weapon] : [])].filter((c) => C.DANGEROUS_KINDS.includes(c.kind) && (withBomb || c.kind !== C.BOMB));
  }

  /** All the Loads `p` can pay with. */
  pool(p: PlayerState): number {
    return p.load + this.dangerousOf(p).reduce((sum, c) => sum + Number(c.load ?? 0), 0);
  }

  /** Adds Loads to a card of theirs, or to the character (null). */
  private addLoad(p: PlayerState, card: Card | null, amount: number): void {
    const has = card ? Number(card.load ?? 0) : p.load;
    const n = Math.max(0, Math.min(amount, MAX_LOAD - has, this.supply()));
    if (card) card.load = has + n;
    else p.load += n;
  }

  /** Takes Loads off a card in front of `p`, or off the character. An empty card is discarded; an empty Bomb explodes. */
  private loseLoad(p: PlayerState, card: Card | null, amount: number): number {
    if (!card) {
      const n = Math.min(amount, p.load);
      p.load -= n;
      return n;
    }
    if (!this.isInPlay(p, card.id)) return 0; // Gone already: an exploding Bomb eliminated them, say.
    const n = Math.min(amount, Number(card.load ?? 0));
    card.load = Number(card.load ?? 0) - n;
    if (card.load > 0) return n;
    if (p.weapon?.id === card.id) p.weapon = null;
    else this.takeCard(p.equipment, card.id);
    this.toss(card);
    if (card.kind === C.BOMB) {
      this.addLog(`The Bomb explodes in front of ${p.name}!`);
      this.damage(p, 2, -1);
    } else this.addLog(`${p.name}'s ${C.displayName(card.kind)} has no Loads left and is discarded.`);
    return n;
  }

  /** Pays from the character first, then from the fullest cards, so no card runs out before it must. */
  private payPool(p: PlayerState, amount: number): void {
    let due = amount - this.loseLoad(p, null, amount);
    while (due > 0) {
      const card = this.dangerousOf(p).sort((a, b) => Number(b.load ?? 0) - Number(a.load ?? 0))[0];
      if (!card) return;
      due -= this.loseLoad(p, card, 1);
    }
  }

  /** Offers the upgrade of a brown card, and pays for it. */
  private upgrade(p: PlayerState, kind: string, what: string): boolean {
    const cost = C.LOAD_COST[kind];
    if (this.pool(p) < cost) return false;
    if (!this.yes(p, C.displayName(kind), `Pay ${cost} Load${cost === 1 ? "" : "s"} to ${what}? You have ${this.pool(p)}.`, `Pay ${cost}`, "No", true)) return false;
    this.payPool(p, cost);
    return true;
  }

  /** `p` puts up to `amount` Loads from the supply on their orange cards and character, one by one. */
  private chooseLoad(p: PlayerState, amount: number, onlyCards = false, fromSelf = false): void {
    if (!this.armed || !p.alive) return;
    for (let i = 0; i < amount; i++) {
      if (fromSelf ? p.load === 0 : this.supply() === 0) return;
      const cards = this.dangerousOf(p).filter((c) => Number(c.load ?? 0) < MAX_LOAD);
      const options: ChoiceOption[] = cards.map((card) => ({ label: `${C.displayName(card.kind)} (${card.load ?? 0})`, card }));
      if (!onlyCards && p.load < MAX_LOAD) options.push({ label: `${Ch.displayName(p.character)} (${p.load})` });
      if (options.length === 0) return;
      const low = cards.reduce((best, c, at) => (Number(c.load ?? 0) < Number(cards[best].load ?? 0) ? at : best), 0);
      const at = this.choose(p, "Load", amount === 1 ? "Where does the Load go?" : `Load ${i + 1} of ${amount}: where does it go?`, options, low);
      if (fromSelf) this.loseLoad(p, null, 1);
      this.addLoad(p, cards[at] ?? null, 1);
    }
  }

  /** A blue or orange card has been put in play by `p`. */
  private putInPlay(p: PlayerState, card: Card): void {
    if (!this.armed || C.GREEN_KINDS.includes(card.kind)) return;
    if (C.DANGEROUS_KINDS.includes(card.kind)) card.load = Math.min(3, this.supply());
    else this.chooseLoad(p, 1);
    for (const o of this.othersFrom(p.seat)) {
      if (!this.is(o, Ch.AL_PREACHER) || this.pool(o) < 2) continue;
      if (!this.yes(o, "Al Preacher", `${p.name} plays a ${C.displayName(card.kind)}. Pay 2 Loads to draw a card? You have ${this.pool(o)}.`, "Pay 2: draw 1", "No", true)) continue;
      this.payPool(o, 2);
      this.draw(o, 1);
      this.addLog(`${o.name} pays 2 Loads and draws a card (Al Preacher).`);
    }
  }

  /** An orange weapon's trick with a BANG! card. Returns true when the shot can't be canceled. */
  private weaponTricks(p: PlayerState, t: PlayerState, card: Card, info: Pending): boolean {
    const weapon = p.seat === this.currentSeat ? this.armedWith(p) : null;
    if (!weapon || !C.DANGEROUS_KINDS.includes(weapon.kind) || Number(weapon.load ?? 0) < 1) return false;
    if (weapon.kind === C.DOUBLE_BARREL && this.suit(card) !== "diamonds") return false;
    const what: Record<string, string> = {
      [C.BIG_FIFTY]: `${t.name}'s ability and cards in play do nothing against it`,
      [C.BUNTLINE]: `if it is canceled, ${t.name} discards a card`,
      [C.DOUBLE_BARREL]: "it can't be canceled",
      [C.THUNDERER]: "you take the BANG! card back",
    };
    const useful = weapon.kind !== C.BIG_FIFTY || this.is(t, Ch.JOURDONNAIS) || t.equipment.some((c) => c.kind === C.BARREL || c.kind === C.CRATE || this.isGreenMissed(c.kind));
    if (!this.yes(p, C.displayName(weapon.kind), `Pay 1 Load: ${what[weapon.kind]}. It has ${weapon.load}.`, "Pay 1", "No", useful)) return false;
    this.addLog(`${p.name} uses the ${C.displayName(weapon.kind)}.`);
    this.loseLoad(p, weapon, 1);
    if (weapon.kind === C.BIG_FIFTY) this.suppressed = t.seat;
    if (weapon.kind === C.BUNTLINE) info.buntline = true;
    if (weapon.kind === C.THUNDERER) this.takeBack(p, card.id);
    return weapon.kind === C.DOUBLE_BARREL;
  }

  /** The Bomb in front of `p` at the start of their turn. */
  private bombTicks(p: PlayerState, card: Card): void {
    const flipped = this.judge(p, C.BOMB);
    if (!flipped) return;
    if (this.judgmentGood(C.BOMB, flipped)) {
      const free = this.aliveSeats().filter((o) => o !== p.seat && !this.players[o].hasEquipment(C.BOMB));
      const next = this.chooseSeat(p, "Bomb", "Who gets the Bomb?", free);
      if (next === -1) return;
      this.players[next].equipment.push(this.takeCard(p.equipment, card.id)!);
      this.addLog(`${p.name} passes the Bomb to ${this.players[next].name}.`);
      return;
    }
    this.addLog(`The Bomb in front of ${p.name} ticks: it loses 2 Loads.`);
    this.loseLoad(p, card, 2);
  }

  // ===========================================================================
  // Expansions: what a player can do in their turn, besides playing cards
  // ===========================================================================

  /** The modes the expansions add. They all go through useMode. */
  private extraModes(p: PlayerState): Mode[] {
    const modes: Mode[] = [];
    const seat = p.seat;
    const add = (id: string, label: string, more: Partial<Mode> = {}) => {
      const mode: Mode = { id, label, cards: [], aim: false, targets: [], choice: false, action: { type: "use", use: id }, ...more };
      if (mode.aim && mode.targets.length === 0) return;
      modes.push(mode);
    };
    const hand = p.hand.filter((c) => !this.turnLog.cuffs || this.suit(c) === this.turnLog.cuffs);
    const ids = (cards: Card[]) => cards.map((c) => c.id);
    const range = this.inRange(seat);
    const sermon = this.ev(Ev.SERMON);
    const bangs = sermon ? [] : hand.filter((c) => this.countsAs(p, c.kind, C.SHOT));
    const others = this.aliveSeats().filter((o) => o !== seat);
    const withPlay = others.filter((o) => this.players[o].takeableEquipment().length > 0 || this.players[o].weapon);

    const lemat = this.armedWith(p)?.kind === C.LEMAT;
    if ((lemat || this.ev(Ev.SHOWDOWN)) && !sermon && hand.length > 0 && this.canShootAgain(seat)) {
      add("any_bang", "Any card as a BANG!", { cards: ids(hand), aim: true, targets: this.getValidTargets(seat, C.SHOT) });
    }
    if (this.ev(Ev.SNIPER) && bangs.length >= 2 && this.canShootAgain(seat)) add("sniper", "Sniper: 2 BANG! cards", { cards: ids(bangs), aim: true, targets: range });
    if (this.ev(Ev.RICOCHET) && bangs.length > 0) add("ricochet", "Ricochet a card in play", { cards: ids(bangs), aim: true, targets: withPlay, choice: true, in_play: true });
    if (this.ev(Ev.LADY_ROSE) && !p.used.lady_rose && others.length > 0) {
      add("lady_rose", `Swap places with ${this.players[this.onTheRight(seat)].name}, who skips a turn`);
    }
    if (this.ev(Ev.DOROTHY) && !p.used.dorothy) add("dorothy", "Dorothy Rage: force a card", { aim: true, targets: others.filter((o) => this.players[o].hand.length > 0) });

    const clubs = sermon ? [] : hand.filter((c) => this.suit(c) === "clubs");
    if (this.is(p, Ch.BLACK_FLOWER) && !p.used.flower && clubs.length > 0) add("flower", "A Clubs card as an extra BANG!", { cards: ids(clubs), aim: true, targets: range });
    if (this.is(p, Ch.DER_SPOT) && !p.used.der_spot && bangs.length > 0) add("der_spot", "A BANG! card as a Gatling!", { cards: ids(bangs) });
    if (this.is(p, Ch.FLINT_WESTWOOD) && !p.used.flint && p.hand.length > 0) {
      add("flint", "Trade a card for 2 of someone's", { cards: ids(p.hand), aim: true, targets: others.filter((o) => this.players[o].hand.length > 0) });
    }
    const last = this.turnLog.repeat as { kind: string; card: Card } | null;
    if (last && this.is(p, Ch.LEE_VAN_KLIFF)) {
      const cards = p.hand.filter((c) => c.kind === C.SHOT || this.ev(Ev.SHOWDOWN));
      const aim = C.targetingOf(last.kind) !== "none";
      if (cards.length > 0 && !(last.kind === C.TONIC && (this.aliveCount() <= 2 || p.hp >= p.maxHp))) {
        add("repeat", `Discard a BANG! card: ${C.displayName(last.kind)} again`, {
          cards: ids(cards), aim, targets: aim ? this.getValidTargets(seat, last.kind, this.suit(last.card)) : [],
          choice: [C.HEIST, C.SABOTAGE, C.RAG_TIME, C.SQUAW, C.SWITCH].includes(last.kind), in_play: last.kind === C.SQUAW || last.kind === C.SWITCH,
        });
      }
    }
    if (this.trainOn) this.trainModes(p, add);
    if (!this.armed) return modes;

    if (this.is(p, Ch.MEXICALI_KID) && !p.used.mexicali && this.pool(p) >= 2) add("mexicali", "Pay 2 Loads: an extra BANG!", { aim: true, targets: range });
    if (this.is(p, Ch.BASS_GREEVES) && !p.used.bass && p.hand.length > 0 && this.supply() > 0) add("bass", "Discard a card: 2 Loads", { cards: ids(p.hand) });
    if (this.is(p, Ch.FRANKIE_CANTON) && !p.used.frankie && p.load < MAX_LOAD && this.frankieSources(p).length > 0) add("frankie", "Take 1 Load from any card");
    if (this.is(p, Ch.RED_RINGO) && !p.used.ringo && p.load > 0 && this.dangerousOf(p).some((c) => Number(c.load ?? 0) < MAX_LOAD)) add("ringo", "Move up to 2 Loads to your cards");
    if (!this.inFrontActive(p)) return modes;
    for (const card of p.equipment) {
      const cost = C.LOAD_COST[card.kind];
      if (!C.DANGEROUS_KINDS.includes(card.kind) || !cost || Number(card.load ?? 0) < cost) continue;
      const id = `load_${card.kind}`;
      const pay = `${C.displayName(card.kind)} (${cost})`;
      if (card.kind === C.ACE_SLEEVE) add(id, `${pay}: draw 1`);
      if (card.kind === C.BANDOLIER && !p.used.bandolier) add(id, `${pay}: extra BANG!`);
      if (card.kind === C.BEER_KEG && p.hp < p.maxHp && !p.ghost) add(id, `${pay}: +1 health`);
      if (card.kind === C.BELL_TOWER && !this.turnLog.bell) add(id, `${pay}: all at distance 1`);
      if (card.kind === C.LOCK_PICK) add(id, `${pay}: draw from a hand`, { aim: true, targets: others.filter((o) => this.players[o].hand.length > 0) });
      if (card.kind === C.WHIP) add(id, `${pay}: remove a card`, { aim: true, targets: withPlay, choice: true, in_play: true });
    }
    return modes;
  }

  private onTheRight(seat: number): number {
    for (let step = 1; step < this.players.length; step++) {
      const other = this.seatAfter(seat, -step);
      if (this.players[other].alive) return other;
    }
    return seat;
  }

  /** Everything Frankie Canton can take a Load from. */
  private frankieSources(p: PlayerState): { owner: PlayerState; card: Card | null }[] {
    return this.players.filter((o) => o.alive).flatMap((o) => [
      ...(o.seat !== p.seat && o.load > 0 ? [{ owner: o, card: null }] : []),
      ...this.dangerousOf(o, true).map((card) => ({ owner: o, card })),
    ]);
  }

  private useMode(seat: number, action: Action): string {
    const p = this.players[seat];
    const mode = this.getModes(seat).find((m) => m.action.type === "use" && m.id === str(action.use));
    if (!mode) return "You can't do that right now.";
    const target = num(action, "target", -1);
    if (mode.aim && !mode.targets.includes(target)) return "Pick a valid target.";
    const cardId = num(action, "card_id", -1);
    if (mode.cards.length > 0 && !mode.cards.includes(cardId)) return "Pick one of your cards for that.";
    const targetCard = num(action, "target_card", RANDOM_HAND_CARD);
    const t = this.players[target];
    if (mode.in_play && !this.isInPlay(t, targetCard)) return "Pick a card in play.";
    if (mode.choice && !mode.in_play && (targetCard === RANDOM_HAND_CARD ? t.hand.length === 0 : !this.isInPlay(t, targetCard))) return "Pick one of their cards.";
    const spend = () => {
      const card = this.takeCard(p.hand, cardId)!;
      this.toss(card);
      this.lastPlayedCard = card;
      return card;
    };

    if (["train", "sancho", "zippy"].includes(mode.id) || mode.id.startsWith("rc_")) return this.useTrainMode(p, mode.id, cardId, t, targetCard);
    if (mode.id.startsWith("load_")) {
      const card = this.findKind(p.equipment, mode.id.slice(5))!;
      this.loseLoad(p, card, C.LOAD_COST[card.kind]);
      return this.dangerousEffect(p, card.kind, t, targetCard);
    }
    switch (mode.id) {
      case "any_bang": {
        const card = this.findCard(p.hand, cardId)!;
        if (this.cantBeTouched(t, card)) return "Apache Kid is unaffected by Diamonds.";
        spend();
        this.anyCardBang(seat, target, card);
        this.cardPlayed(card);
        return "";
      }
      case "sniper": {
        const first = spend();
        const second = p.hand.find((c) => c.kind === C.SHOT) ?? p.hand.find((c) => this.countsAs(p, c.kind, C.SHOT))!;
        this.toss(this.takeCard(p.hand, second.id)!);
        this.shotsThisTurn += 1;
        this.noteHostility(seat, target);
        this.addLog(`${p.name} shoots at ${t.name}! It takes 2 Mancato! cards to cancel it (Sniper).`);
        this.cardPlayed(first);
        this.cardPlayed(second);
        this.bang(seat, target, { card: first, dodges: 2 });
        return "";
      }
      case "ricochet": {
        const inPlay = [...t.equipment, ...(t.weapon ? [t.weapon] : [])].find((c) => c.id === targetCard)!;
        const card = spend();
        this.cardPlayed(card);
        this.noteHostility(seat, target);
        this.addLog(`${p.name} shoots at ${t.name}'s ${C.displayName(inPlay.kind)} (Ricochet).`);
        const cards = this.dodgeCards(t);
        const saved = cards.length > 0 ? this.chooseCard(t, "Ricochet", `${p.name} shoots at your ${C.displayName(inPlay.kind)}. Play a Mancato! to keep it?`, cards, keepValue(inPlay.kind) >= 4 ? 0 : cards.length, "Let it go") : null;
        if (saved) {
          this.addLog(`${t.name} plays a Mancato! and keeps it.`);
          this.dodge(t, saved, seat);
        } else {
          const gone = this.takeFromPlayer(t, targetCard);
          if (gone) this.toss(gone);
          this.addLog(`${t.name} loses the ${C.displayName(inPlay.kind)}.`);
        }
        return "";
      }
      case "lady_rose": {
        p.used.lady_rose = true;
        const other = this.onTheRight(seat);
        const a = this.order.indexOf(seat);
        const b = this.order.indexOf(other);
        [this.order[a], this.order[b]] = [this.order[b], this.order[a]];
        this.players[other].skipTurn = true;
        this.addLog(`${p.name} swaps places with ${this.players[other].name}, who will skip a turn (Lady Rose of Texas).`);
        return "";
      }
      case "dorothy":
        p.used.dorothy = true;
        this.forcePlay(p, t);
        return "";
      case "flower":
        p.used.flower = true;
        this.cardPlayed(spend());
        this.noteHostility(seat, target);
        this.addLog(`${p.name} shoots an extra BANG! at ${t.name} with a Clubs card (Black Flower).`);
        this.bang(seat, target);
        return "";
      case "der_spot": {
        p.used.der_spot = true;
        const card = spend();
        this.cardPlayed(card);
        this.addLog(`${p.name} fires a Gatling! with a BANG! card (Der Spot Burst Ringer).`);
        this.askEveryoneElse(REASON_VOLLEY, C.DODGE, seat, this.suit(card));
        return "";
      }
      case "flint": {
        p.used.flint = true;
        const given = this.takeCard(p.hand, cardId)!;
        this.noteHostility(seat, target);
        const got: Card[] = [];
        for (let i = 0; i < 2 && t.hand.length > 0; i++) {
          const card = this.takeFromPlayer(t, RANDOM_HAND_CARD);
          if (card) got.push(card);
          if (this.isOver() || !p.alive) break;
        }
        if (!p.alive || this.isOver()) {
          this.toss(given, ...got);
          return "";
        }
        p.hand.push(...got);
        t.hand.push(given);
        this.addLog(`${p.name} trades a card for ${got.length} from ${t.name}'s hand (Flint Westwood).`);
        return "";
      }
      case "repeat": {
        const { kind, card } = this.turnLog.repeat as { kind: string; card: Card };
        this.turnLog.repeat = null;
        this.toss(this.takeCard(p.hand, cardId)!);
        this.cardPlayed(null);
        this.addLog(`${p.name} discards a BANG! card to repeat the ${C.displayName(kind)} (Lee Van Kliff).`);
        if (HOSTILE_KINDS.includes(kind)) this.noteHostility(seat, target);
        this.brownEffect(seat, kind, card, target, targetCard);
        return "";
      }
      case "mexicali":
        p.used.mexicali = true;
        this.payPool(p, 2);
        this.noteHostility(seat, target);
        this.addLog(`${p.name} pays 2 Loads and shoots an extra BANG! at ${t.name} (Mexicali Kid).`);
        this.bang(seat, target);
        return "";
      case "bass": {
        p.used.bass = true;
        this.toss(this.takeCard(p.hand, cardId)!);
        // Both Loads go to the same place.
        const cards = this.dangerousOf(p).filter((c) => Number(c.load ?? 0) < MAX_LOAD);
        const at = this.choose(p, "Bass Greeves", "Where do the 2 Loads go?", [...cards.map((card) => ({ label: `${C.displayName(card.kind)} (${card.load ?? 0})`, card })), { label: `Bass Greeves (${p.load})` }], 0);
        this.addLoad(p, cards[at] ?? null, 2);
        this.addLog(`${p.name} discards a card for 2 Loads (Bass Greeves).`);
        return "";
      }
      case "frankie": {
        p.used.frankie = true;
        const sources = this.frankieSources(p);
        const theirs = sources.findIndex((s) => s.owner.seat !== seat);
        const from = sources[this.choose(p, "Frankie Canton", "Take 1 Load from where?", sources.map((s) => ({ label: `${s.owner.name}: ${s.card ? C.displayName(s.card.kind) : Ch.displayName(s.owner.character)} (${s.card ? s.card.load : s.owner.load})`, card: s.card ?? undefined })), Math.max(theirs, 0))];
        this.addLoad(p, null, 1);
        this.addLog(`${p.name} takes a Load from ${from.owner.name}'s ${from.card ? C.displayName(from.card.kind) : "character"} (Frankie Canton).`);
        this.loseLoad(from.owner, from.card, 1);
        return "";
      }
      case "ringo":
        p.used.ringo = true;
        this.chooseLoad(p, 2, true, true);
        this.addLog(`${p.name} moves Loads to their cards (Red Ringo).`);
        return "";
    }
    return "Unknown action.";
  }

  /** What an orange object does, once its Loads are paid. */
  private dangerousEffect(p: PlayerState, kind: string, t: PlayerState, targetCard: number): string {
    switch (kind) {
      case C.ACE_SLEEVE:
        this.draw(p, 1);
        this.addLog(`${p.name} has an Ace up the Sleeve and draws a card.`);
        break;
      case C.BANDOLIER:
        p.used.bandolier = true;
        this.turnLog.extra_shots = Number(this.turnLog.extra_shots ?? 0) + 1;
        this.addLog(`${p.name} uses the Bandolier: one more BANG! card this turn.`);
        break;
      case C.BEER_KEG:
        this.heal(p, 1);
        this.addLog(`${p.name} drinks from the Beer Keg (${p.hp}/${p.maxHp}).`);
        break;
      case C.BELL_TOWER:
        this.turnLog.bell = true;
        this.addLog(`${p.name} climbs the Bell Tower: everyone is at distance 1 for the next card.`);
        break;
      case C.LOCK_PICK: {
        this.noteHostility(p.seat, t.seat);
        const taken = this.takeFromPlayer(t, RANDOM_HAND_CARD);
        if (taken) p.hand.push(taken);
        this.addLog(`${p.name} takes a card from ${t.name}'s hand (Lock Pick).`);
        break;
      }
      case C.WHIP: {
        this.noteHostility(p.seat, t.seat);
        const gone = this.takeFromPlayer(t, targetCard);
        if (gone) this.toss(gone);
        this.addLog(`${p.name} knocks away ${t.name}'s ${C.displayName(gone?.kind ?? "")} (Whip).`);
        break;
      }
    }
    return "";
  }

  /** Dorothy Rage: `p` names a card, and `t` plays it as if it were their turn. */
  private forcePlay(p: PlayerState, t: PlayerState): void {
    const kinds = [...new Set(C.buildDeck(this.sets).map((c) => c.kind))]
      .filter((k) => !C.GREEN_KINDS.includes(k) && ![C.DODGE, C.SCHIVATA, C.BACKFIRE, C.DUCK, C.ESCAPE, C.SAVED, C.AIM, C.CACTUS, C.EVADED].includes(k))
      .sort((a, b) => C.displayName(a).localeCompare(C.displayName(b)));
    const kind = kinds[this.choose(p, "Dorothy Rage", `Which card must ${t.name} play?`, kinds.map((k) => ({ label: C.displayName(k) })), Math.max(kinds.indexOf(C.SHOT), 0))];
    this.addLog(`${p.name} tells ${t.name} to play a ${C.displayName(kind)} (Dorothy Rage).`);
    const card = this.findKind(t.hand, kind);
    if (!card) {
      this.addLog(`${t.name} doesn't have one and shows their hand: ${t.hand.map((c) => C.displayName(c.kind)).join(", ")}.`);
      return;
    }
    const shots = this.shotsThisTurn;
    const cuffs = this.turnLog.cuffs;
    this.shotsThisTurn = 0;
    this.turnLog.cuffs = "";
    const problem = this.cardBlocker(t.seat, card);
    if (problem !== "") this.addLog(`${t.name} can't play it now.`);
    else {
      const targets = this.getValidTargets(t.seat, this.playKind(t, card), this.suit(card));
      const target = targets.length > 0 ? this.chooseSeat(p, C.displayName(kind), `Who does ${t.name} play it on?`, targets) : -1;
      let targetCard = RANDOM_HAND_CARD;
      if ([C.HEIST, C.SABOTAGE, C.RAG_TIME, C.SQUAW, C.SWITCH].includes(this.playKind(t, card))) {
        const them = this.players[target];
        const inPlay = [...(them.weapon ? [them.weapon] : []), ...them.takeableEquipment()];
        const canHand = ![C.SQUAW, C.SWITCH].includes(this.playKind(t, card)) && them.hand.length > 0;
        targetCard = this.chooseCard(p, C.displayName(kind), `Which card of ${them.name}?`, inPlay, 0, canHand ? "A card from their hand" : "")?.id ?? RANDOM_HAND_CARD;
      }
      const spare = t.hand.filter((c) => c.id !== card.id);
      const extra = this.needsSecondCard(kind) ? spare[worstIndex(spare)].id : -1;
      const refused = this.playCardNow(t.seat, card.id, target, targetCard, extra);
      if (refused !== "") this.addLog(`${t.name} can't play it now.`);
    }
    this.shotsThisTurn = shots;
    this.turnLog.cuffs = cuffs;
  }

  // ===========================================================================
  // Events: High Noon, A Fistful of Cards and Wild West Show
  // ===========================================================================

  /** Turns the next event card of a pile, if there is one, and does what it does at once. */
  private reveal(pile: "main" | "west"): void {
    const id = this.eventPile[pile].pop();
    if (!id) return;
    this.eventNow[pile] = id;
    this.addLog(`Event: ${Ev.nameOf(id)}.`);
    const round = [this.players[this.roundSeat], ...this.othersFrom(this.roundSeat)].filter((p) => p.alive);
    switch (id) {
      case Ev.DALTONS:
        for (const p of round) {
          const blue = [...p.takeableEquipment(), ...(p.weapon ? [p.weapon] : [])].filter((c) => this.isBlue(c.kind));
          if (blue.length === 0) continue;
          const card = this.chooseCard(p, "The Daltons", "Choose one of your cards in play to discard.", blue, worstIndex(blue))!;
          this.toss(this.takeFromPlayer(p, card.id, p.seat)!);
          this.addLog(`${p.name} discards the ${C.displayName(card.kind)} (The Daltons).`);
        }
        break;
      case Ev.DOCTOR: {
        const hurt = round.filter((p) => !p.ghost);
        const least = Math.min(...hurt.map((p) => p.hp));
        for (const p of hurt) {
          if (p.hp !== least || p.hp >= p.maxHp) continue;
          this.heal(p, 1);
          this.addLog(`${p.name} regains 1 life point (The Doctor).`);
        }
        break;
      }
      case Ev.ROULETTE:
        for (let i = 0; round.length > 0; i++) {
          const p = round[i % round.length];
          const cards = this.dodgeCards(p).filter((c) => this.findCard(p.hand, c.id) || this.isGreenMissed(c.kind) || c.kind === C.RC_BAGGAGE);
          const card = cards.length > 0 ? this.chooseCard(p, "Russian Roulette", "Discard a Mancato!, or lose 2 life points and end it.", cards, 0, "Lose 2 health") : null;
          if (!card) {
            this.addLog(`${p.name} has no Mancato! to discard and loses 2 life points (Russian Roulette).`);
            this.damage(p, 2, -1);
            break;
          }
          this.toss(this.takeOwn(p, card.id)!);
          this.addLog(`${p.name} discards a ${C.displayName(card.kind)} (Russian Roulette).`);
        }
        break;
      case Ev.HELENA: {
        const flipped = this.judge(this.players[this.currentSeat], DRAW_HELENA);
        if (!flipped || !this.judgmentGood(DRAW_HELENA, flipped)) break;
        const mixed = round.filter((p) => p.role !== R.WARDEN && !p.ghost);
        const roles = mixed.map((p) => p.role);
        this.rng.shuffle(roles);
        mixed.forEach((p, i) => {
          p.role = roles[i];
          p.revealed = false;
        });
        this.addLog("The roles of the players in play, except the Sheriff's, are dealt again (Helena Zontero). Look at yours!");
        break;
      }
      case Ev.SHOW:
        this.addLog("Everyone's goal is now to be the last one in play!");
        break;
    }
  }

  /** Whether an eliminated player gets this turn after all. */
  private comesBack(p: PlayerState): boolean {
    if (p.gone) return false;
    if (this.ev(Ev.GHOST_TOWN)) {
      p.alive = true;
      p.ghost = "town";
      this.addLog(`${p.name} is back for one turn as a ghost (Ghost Town).`);
      return true;
    }
    if (this.ev(Ev.DEAD_MAN) && this.firstOut === p.seat && !p.used.dead_man) {
      this.returnToPlay(p, 2);
      this.draw(p, 2);
      this.addLog(`${p.name} comes back with 2 life points and 2 cards (Dead Man).`);
      p.used.dead_man = true;
      this.firstOut = -2; // Only once.
      return true;
    }
    if (this.ev(Ev.BONE_ORCHARD)) {
      const dead = this.players.filter((o) => !o.alive && !o.gone);
      const other = dead[this.rng.range(0, dead.length - 1)];
      [p.role, other.role] = [other.role, p.role];
      this.returnToPlay(p, 1);
      p.revealed = p.role === R.WARDEN;
      this.addLog(`${p.name} is back in the game with 1 life point and a new role (Bone Orchard).`);
      return true;
    }
    if (this.shadows) {
      p.alive = true;
      p.ghost = "shadow";
      this.addLog(`${p.name} is back for one turn as a shadow-gunslinger.`);
      this.shadowSide(p);
      return true;
    }
    return false;
  }

  private returnToPlay(p: PlayerState, hp: number): void {
    p.alive = true;
    p.ghost = "";
    p.hp = Math.min(hp, p.maxHp);
  }

  /** A ghost leaves the game again. Nobody has eliminated them: no rewards, and nothing for Vulture Sam. */
  private vanish(p: PlayerState): void {
    const counted = this.stands(p);
    p.alive = false;
    p.ghost = "";
    for (const card of [...p.equipment]) {
      if (!C.isGold(card.kind)) continue;
      this.takeCard(p.equipment, card.id);
      this.equipBottom(card);
    }
    this.discardEverything(p);
    p.load = 0;
    this.addLog(`${p.name}'s ghost leaves the game.`);
    if (!counted || this.isOver()) return;
    // They were in the game for all purposes: it may be over now.
    if (this.freeForAll()) this.checkLastStanding();
    else if (!this.threePlayer) this.checkGameOver();
    else if (this.standingCount() === 1) this.finishThreePlayer(this.players.find((o) => this.stands(o))!.role);
  }

  /** What happens at the start of a turn, before Dynamite and Jail. Returns true if the turn is already over. */
  private startEffects(p: PlayerState): boolean {
    if (p.character === Ch.GREYGORY_DECK && !this.ev(Ev.HANGOVER)) {
      const names = p.deckChars.map(Ch.displayName).join(" and ");
      if (p.deckChars.length === 0 || this.yes(p, "Greygory Deck", `You are ${names}. Draw two new characters?`, "Draw 2 new ones", "Keep them", false)) {
        const free = Ch.BASE_IDS.filter((id) => !this.players.some((o) => o.character === id));
        this.rng.shuffle(free);
        p.deckChars = free.slice(0, 2);
        this.addLog(`${p.name} has the abilities of ${p.deckChars.map(Ch.displayName).join(" and ")} (Greygory Deck).`);
      }
    }
    if (this.ev(Ev.NEW_IDENTITY) && !p.ghost) {
      const other = p.offers.find((id) => id !== p.character && !id.startsWith("legend_"));
      if (other && !p.legend && this.yes(p, "New Identity", `Become ${Ch.displayName(other)}, with 2 life points? ${Ch.cardText(other)}`, `Become ${Ch.displayName(other)}`, `Stay ${Ch.displayName(p.character)}`, p.hp < 2)) {
        this.addLog(`${p.name} was ${Ch.displayName(p.character)} and is now ${Ch.displayName(other)} (New Identity).`);
        p.offers = [other, p.character];
        p.character = other;
        p.copied = "";
        p.deckChars = [];
        p.maxHp = Ch.baseHp(other) + (p.role === R.WARDEN ? 1 : 0);
        p.hp = Math.min(2, p.maxHp);
      }
    }
    if (this.ev(Ev.HIGH_NOON) && !p.ghost) {
      this.addLog(`${p.name} loses 1 life point (High Noon).`);
      this.damage(p, 1, -1);
    }
    if (this.ev(Ev.FISTFUL)) {
      for (let n = p.hand.length; n > 0 && p.alive && !this.isOver(); n--) this.quickShot(-1, p.seat, "A Fistful of Cards");
    }
    if (this.isOver()) return true;
    if (!p.alive) {
      this.nextTurn(true);
      return true;
    }
    if (this.ev(Ev.BLOOD_BROTHERS) && p.hp > 1 && !p.ghost) {
      const hurt = this.aliveSeats().filter((o) => o !== p.seat && this.players[o].hp < this.players[o].maxHp && !this.players[o].ghost);
      // Bots only help the Sheriff, and only when they can spare it.
      const sheriff = hurt.includes(this.wardenSeat()) && p.role === R.DEPUTY && p.hp >= 3 && !this.freeForAll();
      const options: ChoiceOption[] = [...hurt.map((seat) => ({ label: this.players[seat].name, seat })), { label: "No" }];
      const to = hurt[this.choose(p, "Blood Brothers", "Lose 1 life point to give it to another player?", options, sheriff ? hurt.indexOf(this.wardenSeat()) : hurt.length)];
      if (hurt.length > 0 && to !== undefined) {
        this.damage(p, 1, p.seat, true);
        this.heal(this.players[to], 1);
        this.addLog(`${p.name} gives 1 life point to ${this.players[to].name} (Blood Brothers).`);
      }
    }
    return false;
  }

  /** How many cards fewer the current player draws in phase 1. */
  private drawCut(): number {
    return (this.ev(Ev.THIRST) ? 1 : 0) + Number(this.turnLog.cut ?? 0);
  }

  /** What comes before drawing, or instead of it. Returns true when phase 1 is already settled. */
  private beforeDraw(p: PlayerState): boolean {
    if (this.ev(Ev.VALENTINE) && p.hand.length > 0) {
      const n = p.hand.length;
      this.toss(...p.hand.splice(0));
      this.draw(p, n);
      this.addLog(`${p.name} discards their hand and draws ${n} (Darling Valentine).`);
    }
    if (this.is(p, Ch.YOUL_GRINNER)) {
      const mine = p.hand.length;
      for (const o of this.othersFrom(p.seat)) {
        if (o.hand.length <= mine) continue;
        const card = this.chooseCard(o, "Youl Grinner", `You have more cards than ${p.name}: give him one.`, o.hand, worstIndex(o.hand))!;
        p.hand.push(this.takeCard(o.hand, card.id)!);
        this.addLog(`${o.name} gives a card to ${p.name} (Youl Grinner).`);
      }
    }
    if (this.works(p, C.MAP)) {
      const top: Card[] = [];
      for (let i = 0; i < 2; i++) {
        const card = this.flip();
        if (card) top.push(card);
      }
      const card = this.chooseCard(p, "Map", "The next 2 cards of the deck. Discard one of them?", top, top.length > 0 && keepValue(top[worstIndex(top)].kind) <= 3 ? worstIndex(top) : top.length, "Keep both");
      if (card) {
        this.toss(this.takeCard(top, card.id)!);
        this.addLog(`${p.name} looks at the Map and discards the ${C.displayName(card.kind)}.`);
      }
      this.deck.push(...top.reverse());
    }
    this.turnLog.had = p.hand.map((c) => c.id);
    this.turnLog.mine_draw = this.ev(Ev.MINE) && this.discardPile.length > 0;
    if (this.ev(Ev.HARD_LIQUOR) && p.hp < p.maxHp && !p.ghost && this.yes(p, "Hard Liquor", "Skip drawing to regain 1 life point?", "Regain 1 life point", "Draw as usual", p.hp === 1)) {
      this.heal(p, 1);
      this.addLog(`${p.name} skips drawing and regains 1 life point (Hard Liquor).`);
      this.finishDraw(p, true);
      return true;
    }
    if (this.ev(Ev.PEYOTE)) {
      for (;;) {
        const red = this.choose(p, "Peyote", "Is the next card red or black?", [{ label: "Red (Hearts, Diamonds)" }, { label: "Black (Clubs, Spades)" }], this.deck.length % 2) === 0;
        const card = this.flip();
        if (!card) break;
        const right = red === ["hearts", "diamonds"].includes(this.suit(card));
        this.addLog(`${p.name} says ${red ? "red" : "black"}: it is the ${this.cardLabel(card)} (Peyote).`);
        if (!right) {
          this.discardPile.push(card);
          break;
        }
        p.hand.push(card);
      }
      this.finishDraw(p, true);
      return true;
    }
    if (this.legendsOn && this.offerFeat(p, F.OREGON_TRAIL)) this.turnLog.cut = 1;
    if (this.is(p, Ch.EVELYN_SHEBANG)) {
      const most = Math.min(CARDS_PER_TURN - this.drawCut(), this.inRange(p.seat).length);
      const give = most <= 0 ? 0 : this.choose(p, "Evelyn Shebang", "How many cards do you give up? For each, you shoot a BANG! at a different player.", Array.from({ length: most + 1 }, (_, i) => ({ label: i === 0 ? "None: draw as usual" : `${i}` })), 0);
      const shot: number[] = [];
      for (let i = 0; i < give && p.alive && !this.isOver(); i++) {
        const targets = this.inRange(p.seat).filter((o) => !shot.includes(o));
        const target = this.chooseSeat(p, "Evelyn Shebang", "Who do you shoot at?", targets);
        if (target === -1) break;
        shot.push(target);
        this.noteHostility(p.seat, target);
        this.quickShot(p.seat, target, "Evelyn Shebang");
      }
      this.turnLog.cut = Number(this.turnLog.cut ?? 0) + give;
      if (this.isOver()) return true;
      if (!p.alive) {
        this.nextTurn(true);
        return true;
      }
    }
    return false;
  }

  /** What comes right after drawing. */
  private afterDraw(p: PlayerState): void {
    const had: number[] = this.turnLog.had ?? [];
    this.turnLog.mine = !!this.turnLog.mine_draw; // Their discards in phase 3 go on the deck.
    this.turnLog.mine_draw = false;
    const drawn = p.hand.filter((c) => !had.includes(c.id));
    if (this.ev(Ev.LAW_WEST) && drawn.length >= 2) {
      this.turnLog.must_play = drawn[1].id;
      this.addLog(`${p.name} shows the ${C.displayName(drawn[1].kind)} (${this.cardLabel(drawn[1])}) and must play it if they can (Law of the West).`);
    }
    if (this.ev(Ev.HANDCUFFS)) {
      const suits = ["hearts", "diamonds", "clubs", "spades"];
      const count = (s: string) => p.hand.filter((c) => this.suit(c) === s && ![C.DODGE, C.SCHIVATA].includes(c.kind)).length;
      const best = suits.reduce((a, b) => (count(b) > count(a) ? b : a));
      this.turnLog.cuffs = suits[this.choose(p, "Handcuffs", "Name a suit: this turn you can only play cards of that suit.", suits.map((s) => ({ label: `${capitalize(s)} (${p.hand.filter((c) => this.suit(c) === s).length} in hand)` })), suits.indexOf(best))];
      this.addLog(`${p.name} can only play ${capitalize(this.turnLog.cuffs)} this turn (Handcuffs).`);
    }
    if (this.ev(Ev.RANCH) && p.hand.length > 0) {
      const gone: Card[] = [];
      for (;;) {
        const left = p.hand.filter((c) => !gone.includes(c));
        if (left.length === 0) break;
        const worst = worstIndex(left);
        const card = this.chooseCard(p, "Ranch", `Choose cards to discard, then draw as many. Chosen: ${gone.length}.`, left, keepValue(left[worst].kind) <= 2 ? worst : left.length, gone.length > 0 ? `Discard ${gone.length} and draw ${gone.length}` : "Keep them all");
        if (!card) break;
        gone.push(card);
      }
      if (gone.length > 0) {
        for (const card of gone) this.toss(this.takeCard(p.hand, card.id)!);
        this.draw(p, gone.length);
        this.addLog(`${p.name} discards ${gone.length} card${gone.length === 1 ? "" : "s"} and draws as many (Ranch).`);
      }
    }
  }

  /** Legends: a Feat that can only be done at one moment (as you draw, or as your turn ends) is offered then. */
  private offerFeat(p: PlayerState, kind: string): boolean {
    const f = this.revealedFeat(kind);
    if (!f || this.turnLog.feat_done || !p.alive) return false;
    if (!p.legend && (this.featTokens(f, p.seat) > 0 || p.fame < 1)) return false;
    if (!this.yes(p, F.nameOf(kind), `${F.textOf(kind)} ${p.legend ? "Claim" : "Perform"} this Feat?`, p.legend ? "Claim it" : "Perform it", "No", kind === F.FEW_CARDS_MORE)) return false;
    this.turnLog.offer = kind;
    if (p.legend) {
      const others = this.players.filter((o) => o.alive && o.legend && o.seat !== p.seat && (o.hp > 1 || this.is(p, Ch.LEGEND_SLAB_THE_KILLER))).map((o) => o.seat);
      const target = others.length > 0 ? this.chooseSeat(p, F.nameOf(kind), "Which Legend loses 1 life point?", others, "Nobody") : -1;
      this.featClaim(p.seat, { type: "", feat: kind, target });
    } else this.featPerform(p.seat, { type: "", feat: kind });
    this.turnLog.offer = "";
    return true;
  }

  // ===========================================================================
  // The Great Train Robbery
  // ===========================================================================

  /** Lays out a new line: Stations face up, the Locomotive at the first one, 3 Railcars behind it. */
  private newLine(): void {
    this.railDeck.push(...this.trainCars.splice(0));
    this.rng.shuffle(this.railDeck);
    const all = Object.keys(C.STATIONS);
    this.rng.shuffle(all);
    this.stations = all.slice(0, this.players.length);
    this.trainPos = 0;
    this.refillTrain();
  }

  private refillTrain(): void {
    while (this.trainOn && this.trainCars.length < 3 && this.railDeck.length > 0) this.trainCars.push(this.railDeck.pop()!);
  }

  /** The Station each Railcar of the train stands at, with the train `ahead` Stations further on. */
  private carsAtStations(ahead = 0): { car: Card; station: string }[] {
    return this.trainCars.flatMap((car, i) => {
      const station = this.stations[this.trainPos + ahead - 1 - i];
      return station ? [{ car, station }] : [];
    });
  }

  /** The cards that pay for a Station: from the hand and in front of `p`. */
  private fares(p: PlayerState, station: string): Card[] {
    const mine = [...p.hand, ...p.takeableEquipment(), ...(p.weapon ? [p.weapon] : [])];
    const rank = (c: Card) => c.rank ?? 0;
    switch (station) {
      case "boom_town": return mine.filter((c) => c.kind === C.SHOT);
      case "catico": return mine.filter((c) => c.kind === C.SABOTAGE || c.kind === C.HEIST);
      case "crowns_hole": return mine.filter((c) => c.kind === C.TONIC);
      case "deathwood": return mine.filter((c) => this.isBlue(c.kind));
      case "dodgeville": return mine.filter((c) => c.kind === C.DODGE);
      case "creepy_creek": return mine.filter((c) => this.suit(c) === "spades");
      case "frisco": return mine.filter((c) => this.suit(c) === "clubs");
      case "miners_oath": return mine.filter((c) => this.suit(c) === "diamonds");
      case "san_tafe": return mine.filter((c) => this.suit(c) === "hearts");
      case "fort_wroth": return mine.filter((c) => rank(c) >= 10 || rank(c) === 1);
      case "yooma": return mine.filter((c) => rank(c) >= 2 && rank(c) <= 9);
      case "virginia_town": return mine;
    }
    return [];
  }

  private canPay(p: PlayerState, station: string): boolean {
    if (station === "tombrock") return p.hp > 1 && !p.ghost;
    return this.fares(p, station).length >= (station === "virginia_town" ? 2 : 1);
  }

  private pay(p: PlayerState, station: string): void {
    if (station === "tombrock") {
      this.addLog(`${p.name} loses 1 life point at Tombrock.`);
      this.damage(p, 1, -1, true);
      return;
    }
    for (let i = 0; i < (station === "virginia_town" ? 2 : 1); i++) {
      const cards = this.fares(p, station);
      const card = this.chooseCard(p, C.STATIONS[station].name, `${C.STATIONS[station].cost}. Which one?`, cards, worstIndex(cards))!;
      this.toss(this.takeOwn(p, card.id)!);
      this.addLog(`${p.name} pays with a ${C.displayName(card.kind)} at ${C.STATIONS[station].name}.`);
    }
  }

  /** Takes one of `p`'s own cards, from the hand or in front of them. */
  private takeOwn(p: PlayerState, cardId: number): Card | null {
    return this.takeCard(p.hand, cardId) ?? this.takeFromPlayer(p, cardId, p.seat);
  }

  /** What `p` can take from the train now: at the Station it stands at, or after advancing it. */
  private trainOffers(p: PlayerState, free: boolean, advance: boolean): { car: Card; station: string; ahead: number }[] {
    const offers = this.carsAtStations().map((o) => ({ ...o, ahead: 0 }));
    if (advance && !this.turnLog.advanced && this.trainPos < this.stations.length) offers.push(...this.carsAtStations(1).map((o) => ({ ...o, ahead: 1 })));
    return offers.filter((o) => free || this.canPay(p, o.station));
  }

  /** What the best Railcar on offer is worth to a bot, less what it would pay for it. */
  private railcarWorth(p: PlayerState, o: { car: Card; station: string }, free: boolean): number {
    if (free) return keepValue(o.car.kind);
    if (o.station === "tombrock") return keepValue(o.car.kind) - (p.hp > 2 ? 6 : 10);
    const cards = this.fares(p, o.station).map((c) => keepValue(c.kind)).sort((a, b) => a - b);
    return keepValue(o.car.kind) - cards[0] - (o.station === "virginia_town" ? cards[1] : 0);
  }

  /** Whether a bot would pay for one of the Railcars it can take now. */
  trainWorthIt(seat: number): boolean {
    const p = this.players[seat];
    return !this.turnLog.car && this.trainOffers(p, false, true).some((o) => this.railcarWorth(p, o, false) > 0);
  }

  /** `p` picks a Railcar and pays for it. Returns whether they took one. */
  private takeRailcar(p: PlayerState, title: string, free: boolean, advance: boolean, skip = ""): boolean {
    const offers = this.trainOffers(p, free, advance);
    if (offers.length === 0) return false;
    const worth = (o: { car: Card; station: string }) => this.railcarWorth(p, o, free);
    const best = offers.reduce((b, o, i) => (worth(o) > worth(offers[b]) ? i : b), 0);
    // The same Railcar can be on offer twice: here, and at the next Station.
    const options: ChoiceOption[] = offers.map((o) => ({
      label: `${C.displayName(o.car.kind)}${free ? "" : `. ${C.STATIONS[o.station].name}: ${C.STATIONS[o.station].cost}`}${o.ahead ? " (the train advances first)" : ""}`,
      card: o.car,
    }));
    if (skip) options.push({ label: skip });
    const offer = offers[this.choose(p, title, "Which Railcar do you take?", options, skip && worth(offers[best]) < 0 ? offers.length : best)];
    if (!offer) return false;
    if (offer.ahead) {
      this.turnLog.advanced = true;
      this.advanceTrain(1, false);
      if (this.isOver() || !p.alive) return true;
    }
    if (!free) this.pay(p, offer.station);
    if (this.isOver() || !p.alive) return true;
    const car = this.takeCard(this.trainCars, offer.car.id);
    if (car) {
      this.refillTrain();
      this.addLog(`${p.name} takes the ${C.displayName(car.kind)} from the train.`);
      this.placeCar(p, car);
    }
    return true;
  }

  /** A Railcar goes in play: in front of `p`, or of a player they choose. */
  private placeCar(p: PlayerState, car: Card, mustGive = false): void {
    let to = p.seat;
    if (car.kind === C.RC_GHOST_CAR || car.kind === C.RC_LUMBER || mustGive) {
      const seats = this.players
        .filter((o) => !o.gone && (car.kind === C.RC_GHOST_CAR ? o.role !== R.WARDEN || this.freeForAll() : o.alive) && !(mustGive && o.seat === p.seat))
        .map((o) => o.seat);
      const enemy = pickEnemy(this, p.seat, seats.filter((o) => this.players[o].alive));
      const liked = car.kind === C.RC_LUMBER ? enemy : seats.includes(p.seat) ? p.seat : seats.find((o) => o !== enemy && this.players[o].alive) ?? -1;
      const at = Math.max(seats.indexOf(liked), 0);
      to = seats[this.choose(p, C.displayName(car.kind), "Who do you put it in front of?", seats.map((seat) => ({ label: this.players[seat].name, seat })), at)] ?? -1;
      if (to === -1) {
        this.toss(car);
        return;
      }
    }
    const t = this.players[to];
    t.equipment.push(car);
    if (to !== p.seat) this.addLog(`${p.name} puts the ${C.displayName(car.kind)} in front of ${t.name}.`);
    if (car.kind === C.RC_GHOST_CAR && !t.alive) {
      t.alive = true;
      t.ghost = "car";
      this.addLog(`${t.name} is back in the game as a ghost.`);
    }
  }

  /** The train moves on. Returns true once the End of the Line has been reached and dealt with. */
  private advanceTrain(steps: number, resolve = true, twice = -1): boolean {
    if (!this.trainOn || this.trainPos >= this.stations.length) return resolve && this.trainOn ? this.endOfLine(twice) : false;
    this.trainPos = Math.min(this.trainPos + steps, this.stations.length);
    const end = this.trainPos >= this.stations.length;
    this.addLog(end ? "The train reaches the End of the Line." : `The train advances: the Locomotive is at ${C.STATIONS[this.stations[this.trainPos]].name}.`);
    for (const p of this.players) {
      if (!p.alive || p.seat === this.currentSeat || p.hand.length === 0 || !this.is(p, Ch.SHADE_OCONNOR)) continue;
      const card = this.chooseCard(p, "Shade O'Connor", "The train advances. Discard a card to draw a card?", p.hand, keepValue(p.hand[worstIndex(p.hand)].kind) <= 4 ? worstIndex(p.hand) : p.hand.length, "No");
      if (!card) continue;
      this.toss(this.takeCard(p.hand, card.id)!);
      this.draw(p, 1);
      this.addLog(`${p.name} swaps a card for a new one (Shade O'Connor).`);
    }
    if (!end) return false;
    for (const p of this.players) {
      if (!p.alive || !this.is(p, Ch.MANUELITA)) continue;
      this.draw(p, 2);
      this.addLog(`${p.name} draws 2 cards (Manuelita).`);
    }
    return resolve ? this.endOfLine(twice) : false;
  }

  /** The End of the Line: a last chance to take a Railcar, the Locomotive's effect, and a new line.
   *  `times`: how often the effect happens (-1: once; Full Steam chooses). */
  private endOfLine(times = -1): boolean {
    const p = this.players[this.currentSeat];
    if (p.alive && !this.turnLog.car && this.takeRailcar(p, "End of the Line", false, false, "Take none")) this.turnLog.car = true;
    for (let i = 0; i < (times === -1 ? 1 : times) && !this.isOver(); i++) {
      if (this.loco === "ironhorse") {
        this.addLog("Ironhorse: every player is the target of a BANG!.");
        for (const o of this.exempting(p, [p, ...this.othersFrom(p.seat)], "Ironhorse")) if (o.alive && !this.isOver()) this.quickShot(-1, o.seat, "Ironhorse");
      } else this.storeNow(p);
    }
    if (this.isOver()) return true;
    this.loco = this.loco === "ironhorse" ? "leland" : "ironhorse";
    this.newLine();
    this.addLog(`A new line is laid out, and the ${C.LOCOMOTIVES[this.loco].name} leaves from ${C.STATIONS[this.stations[0]].name}.`);
    return true;
  }

  /** Leland's General Store, settled at once: it can come in the middle of something else. */
  private storeNow(p: PlayerState): void {
    this.addLog("Leland: a General Store for everyone.");
    const players = this.exempting(p, [p, ...this.othersFrom(p.seat)].filter((o) => o.alive), "General Store");
    const cards: Card[] = [];
    for (let i = 0; i < players.length; i++) {
      const card = this.flip();
      if (card) cards.push(card);
    }
    for (const o of players) {
      const card = this.chooseCard(o, "General Store", "Choose a card to take.", cards, bestIndex(cards));
      if (!card) break;
      o.hand.push(this.takeCard(cards, card.id)!);
      this.addLog(`${o.name} takes the ${C.displayName(card.kind)} from the General Store.`);
    }
    this.discardPile.push(...cards);
  }

  /** Sgt. Blaze, in his turn, may leave one player out of what hits several. */
  private exempting(by: PlayerState, players: PlayerState[], what: string): PlayerState[] {
    if (by.seat !== this.currentSeat || !this.is(by, Ch.SGT_BLAZE) || players.length < 2) return players;
    const options: ChoiceOption[] = [...players.map((o) => ({ label: o.name, seat: o.seat })), { label: "Nobody" }];
    const sheriff = players.findIndex((o) => o.role === R.WARDEN && o.seat !== by.seat);
    const self = players.indexOf(by);
    const kind = what !== "General Store";
    const liked = !kind ? players.length : self !== -1 ? self : by.role === R.DEPUTY && sheriff !== -1 ? sheriff : players.length;
    const out = players[this.choose(by, "Sgt. Blaze", `${what}: leave one player out?`, options, liked)];
    if (!out) return players;
    this.addLog(`${by.name} leaves ${out.name} out of it (Sgt. Blaze).`);
    return players.filter((o) => o !== out);
  }

  /** Evan Babbit turns a BANG! card on someone next to him. Returns who it is aimed at in the end. */
  private redirect(from: number, target: number, card: Card): number {
    const t = this.players[target];
    if (!this.is(t, Ch.EVAN_BABBIT) || this.standingCount() <= 2) return target;
    const near = this.aliveSeats().filter((o) => o !== target && o !== from && this.distance(target, o) === 1);
    const cards = t.hand.filter((c) => this.suit(c) === this.suit(card));
    if (near.length === 0 || cards.length === 0) return target;
    const enemy = pickEnemy(this, target, near);
    const used = this.chooseCard(t, "Evan Babbit", `${this.players[from].name} plays a BANG! of ${capitalize(this.suit(card))} on you. Discard a card of that suit to turn it on someone else?`, cards, enemy === -1 ? cards.length : worstIndex(cards), "No");
    if (!used) return target;
    this.toss(this.takeCard(t.hand, used.id)!);
    const next = this.chooseSeat(t, "Evan Babbit", "Who is the new target?", near);
    this.addLog(`${t.name} turns the BANG! on ${this.players[next].name} (Evan Babbit).`);
    return next;
  }

  /** Everything `p` can discard as a BANG!: BANG! cards, and with the Sleeper Car a blue card once a turn. */
  shotCards(p: PlayerState): Card[] {
    const hand = p.hand.filter((c) => this.countsAs(p, c.kind, C.SHOT));
    if (!this.works(p, C.RC_SLEEPER) || p.sleeperTurn === this.turnNumber) return hand;
    return [...hand, ...this.otherBlue(p, C.RC_SLEEPER)];
  }

  /** The blue cards in front of `p` other than the one of this kind. */
  private otherBlue(p: PlayerState, kind: string): Card[] {
    return [...p.takeableEquipment(), ...(p.weapon ? [p.weapon] : [])].filter((c) => this.isBlue(c.kind) && c.kind !== kind);
  }

  /** What a Money Bag would copy: the brown card on top of the discard pile. */
  private moneyBagKind(): string {
    const top = this.discardPile[this.discardPile.length - 1];
    if (!top || C.typeOf(top.kind) !== "action" || top.kind === C.MONEY_BAG || top.kind === C.AIM) return C.MONEY_BAG;
    return top.kind;
  }

  /** The cards in front of `p` they could swap for this card of `t`. */
  private swappable(p: PlayerState, t: PlayerState, card: Card): Card[] {
    const ok = (to: PlayerState, c: Card, instead: Card) =>
      !(to.role === R.WARDEN && (c.kind === C.JAIL || c.kind === C.RC_GHOST_CAR)) && (C.isWeapon(c.kind) || c.kind === instead.kind || !to.hasEquipment(c.kind));
    return [...p.takeableEquipment(), ...(p.weapon ? [p.weapon] : [])].filter((c) => ok(t, c, card) && ok(p, card, c));
  }

  /** Puts a card in front of `p`, as it is. A weapon replaces the one they have. */
  private setInFront(p: PlayerState, card: Card): void {
    if (!C.isWeapon(card.kind)) {
      p.equipment.push(card);
      return;
    }
    if (p.weapon) this.toss(p.weapon);
    p.weapon = card;
  }

  /** The train's own buttons, and those of the Railcars in front of `p`. */
  private trainModes(p: PlayerState, add: (id: string, label: string, more?: Partial<Mode>) => void): void {
    const seat = p.seat;
    const others = this.aliveSeats().filter((o) => o !== seat);
    const withCards = (seats: number[]) => seats.filter((o) => this.players[o].hasAnyCard());
    if ((!this.turnLog.car || this.is(p, Ch.BENNY_BRAWLER)) && this.trainOffers(p, false, true).length > 0) add("train", "Take a Railcar from the train");
    if (this.is(p, Ch.SANCHO) && !p.used.sancho && !this.turnLog.car && this.trainOffers(p, true, true).length > 0) add("sancho", "Sancho: take a Railcar for free");
    if (this.is(p, Ch.ZIPPY_ROY) && !p.used.zippy) add("zippy", "Zippy Roy: advance the train");
    const range = this.inRange(seat);
    for (const card of this.inFrontActive(p) ? p.equipment : []) {
      const name = C.displayName(card.kind);
      switch (card.kind) {
        case C.RC_BAGGAGE:
          add("rc_baggage_bang", `${name}: an extra BANG!`, { aim: true, targets: range });
          add("rc_baggage_panic", `${name}: a Panico!`, { aim: true, targets: withCards(others.filter((o) => this.distance(seat, o) <= 1)), choice: true });
          add("rc_baggage_cat", `${name}: a Cat Balou`, { aim: true, targets: withCards(others), choice: true });
          break;
        case C.RC_CATTLE:
          if (this.discardPile.length > 0) add(card.kind, `${name}: take 1 of the top 3 discards`);
          break;
        case C.RC_CIRCUS:
          add(card.kind, `${name}: the others discard a card in play`);
          break;
        case C.RC_COAL:
          add(card.kind, `${name}: draw 1, discard a Railcar`);
          break;
        case C.RC_EXPRESS:
          if (!this.extraActive) add(card.kind, `${name}: discard your hand, play again`);
          break;
        case C.RC_LOUNGE:
          if (this.railDeck.length > 0) add(card.kind, `${name}: 2 Railcars, 1 for someone else`);
          break;
        case C.RC_MAIL:
          add(card.kind, `${name}: draw 3, give 1`);
          break;
        case C.RC_PASSENGER:
          add(card.kind, `${name}: draw a card from a player`, { aim: true, targets: withCards(others), choice: true });
          break;
        case C.RC_SLEEPER: {
          const blue = this.otherBlue(p, card.kind);
          if (p.sleeperTurn !== this.turnNumber && blue.length > 0) add(card.kind, `${name}: a blue card as a BANG!`, { cards: blue.map((c) => c.id), aim: true, targets: range });
          break;
        }
      }
    }
  }

  private useTrainMode(p: PlayerState, id: string, cardId: number, t: PlayerState, targetCard: number): string {
    const seat = p.seat;
    switch (id) {
      case "train":
        if (!this.takeRailcar(p, "The train", false, true, "Never mind")) return "";
        this.turnLog.car = true;
        this.afterVoluntaryAdvance();
        return "";
      case "sancho":
        if (!this.takeRailcar(p, "Sancho", true, true, "Never mind")) return "";
        p.used.sancho = true;
        this.turnLog.car = true;
        this.afterVoluntaryAdvance();
        return "";
      case "zippy":
        p.used.zippy = true;
        this.addLog(`${p.name} advances the train (Zippy Roy).`);
        this.advanceTrain(1);
        return "";
      case C.RC_SLEEPER: {
        p.sleeperTurn = this.turnNumber;
        const blue = this.takeOwn(p, cardId)!;
        this.toss(blue);
        this.noteHostility(seat, t.seat);
        this.addLog(`${p.name} discards a ${C.displayName(blue.kind)} and shoots at ${t.name}! (Sleeper Car)`);
        this.bang(seat, t.seat);
        return "";
      }
    }
    const kind = id.startsWith("rc_baggage") ? C.RC_BAGGAGE : id;
    const cattle = kind === C.RC_CATTLE ? this.discardPile.slice(-3).reverse() : [];
    this.toss(this.takeCard(p.equipment, this.findKind(p.equipment, kind)!.id)!);
    this.addLog(`${p.name} uses the ${C.displayName(kind)}.`);
    if (t && t.seat !== seat) this.noteHostility(seat, t.seat);
    switch (id) {
      case "rc_baggage_bang":
        this.addLog(`${p.name} shoots at ${t.name}! (Baggage Car)`);
        this.bang(seat, t.seat);
        break;
      case "rc_baggage_cat": {
        const gone = this.takeFromPlayer(t, targetCard);
        if (gone) this.toss(gone);
        this.addLog(`${t.name} loses a card (Baggage Car).`);
        break;
      }
      case "rc_baggage_panic":
      case C.RC_PASSENGER: {
        const taken = this.takeFromPlayer(t, targetCard);
        if (taken) this.takeIntoHand(p, taken);
        this.addLog(`${p.name} takes a card from ${t.name} (${C.displayName(kind)}).`);
        break;
      }
      case C.RC_CATTLE: {
        const card = this.chooseCard(p, "Cattle Truck", "Take one of the top cards of the discard pile.", cattle, bestIndex(cattle));
        if (card) p.hand.push(this.takeCard(this.discardPile, card.id)!);
        break;
      }
      case C.RC_CIRCUS:
        for (const o of this.exempting(p, this.othersFrom(seat), "Circus Wagon")) {
          const cards = [...o.takeableEquipment(), ...(o.weapon ? [o.weapon] : [])];
          if (cards.length === 0 || !o.alive) continue;
          const card = this.chooseCard(o, "Circus Wagon", "Discard one of your cards in play.", cards, worstIndex(cards))!;
          this.toss(this.takeOwn(o, card.id)!);
          this.addLog(`${o.name} discards the ${C.displayName(card.kind)} (Circus Wagon).`);
        }
        break;
      case C.RC_COAL: {
        this.draw(p, 1);
        const cars = this.players.flatMap((o) => o.equipment.filter((c) => C.isRailcar(c.kind)).map((card) => ({ owner: o, card })));
        if (cars.length === 0) break;
        const enemy = pickEnemy(this, seat, cars.map((c) => c.owner.seat));
        const at = this.choose(p, "Coal Hopper", "Which Railcar is discarded?", cars.map((c) => ({ label: `${c.owner.name}: ${C.displayName(c.card.kind)}`, card: c.card })), Math.max(cars.findIndex((c) => (enemy === -1 ? c.owner.seat !== seat : c.owner.seat === enemy)), 0));
        const { owner, card } = cars[at];
        const gone = this.takeFromPlayer(owner, card.id);
        if (gone) this.toss(gone);
        this.addLog(`${p.name} discards the ${C.displayName(card.kind)} of ${owner.name} (Coal Hopper).`);
        break;
      }
      case C.RC_EXPRESS:
        this.toss(...p.hand.splice(0));
        this.extraTurnSeat = seat;
        this.extraWhy = "Express Car";
        return this.endTurn(seat);
      case C.RC_LOUNGE: {
        const cars: Card[] = [];
        // Not itself: it has just gone back under the deck.
        const others = this.railDeck.filter((c) => c.kind !== C.RC_LOUNGE);
        while (cars.length < 2 && others.length > 0) cars.push(this.takeCard(this.railDeck, others.pop()!.id)!);
        // A Sheriff can't keep the Ghost Car.
        const mine = cars.filter((c) => !(c.kind === C.RC_GHOST_CAR && p.role === R.WARDEN));
        const keep = mine.length > 0 ? this.chooseCard(p, "Lounge Car", "Which Railcar do you keep? The other goes to another player.", mine, bestIndex(mine)) : null;
        if (keep) p.equipment.push(keep);
        for (const car of cars) if (car !== keep) this.placeCar(p, car, true);
        break;
      }
      case C.RC_MAIL: {
        const had = p.hand.map((c) => c.id);
        this.draw(p, 3);
        const drawn = p.hand.filter((c) => !had.includes(c.id));
        const card = drawn.length > 0 ? this.chooseCard(p, "Mail Car", "Which of the 3 cards do you give away?", drawn, worstIndex(drawn)) : null;
        if (!card) break;
        const to = this.chooseSeat(p, "Mail Car", "Who gets it?", this.othersFrom(seat).map((o) => o.seat));
        if (to === -1) break;
        this.players[to].hand.push(this.takeCard(p.hand, card.id)!);
        this.addLog(`${p.name} draws 3 cards and gives 1 to ${this.players[to].name} (Mail Car).`);
        break;
      }
    }
    return "";
  }

  /** The free advance can take the train to the End of the Line: that is settled once the Railcar is taken. */
  private afterVoluntaryAdvance(): void {
    if (!this.isOver() && this.trainPos >= this.stations.length) this.endOfLine();
  }

  /** The brown cards of The Great Train Robbery. */
  private trainBrownEffect(seat: number, kind: string, card: Card, target: number, targetCard: number): void {
    const p = this.players[seat];
    const t = this.players[target];
    switch (kind) {
      case C.KNIFE_REVOLVER: {
        this.addLog(`${p.name} fires the Knife Revolver at ${t.name}!`);
        const flipped = this.judge(p, C.KNIFE_REVOLVER);
        if (flipped && this.judgmentGood(C.KNIFE_REVOLVER, flipped) && this.takeBack(p, card.id)) this.addLog(`${p.name} takes the Knife Revolver back.`);
        this.bang(seat, target, { spent: card.id });
        break;
      }
      case C.MOST_WANTED:
        this.addLog(`${p.name} puts up the Most Wanted posters.`);
        this.draw(p, 1);
        for (const o of this.exempting(p, [p, ...this.othersFrom(seat)], "Most Wanted")) {
          if (this.isOver()) return;
          if (!o.alive || this.cantBeTouched(o, card) || (o !== p && this.avoids(o, kind, card, seat, false))) continue;
          const flipped = this.judge(o, C.MOST_WANTED);
          if (!flipped || this.judgmentGood(C.MOST_WANTED, flipped)) continue;
          this.addLog(`${o.name} loses 1 life point (Most Wanted).`);
          this.damage(o, 1, o === p ? -1 : seat);
        }
        break;
      case C.NEXT_STOP:
        this.draw(p, 1);
        this.addLog(`${p.name} draws a card and calls the Next Stop.`);
        this.advanceTrain(1);
        break;
      case C.FULL_STEAM: {
        const effect = C.LOCOMOTIVES[this.loco].name;
        const twice = this.choose(p, "Full Steam", `To the End of the Line! ${C.LOCOMOTIVES[this.loco].text}`, [{ label: `Ignore the ${effect}` }, { label: `Apply the ${effect} twice` }], this.loco === "leland" ? 1 : 0) === 1;
        this.addLog(`${p.name} goes Full Steam: the ${effect} ${twice ? "counts twice" : "is ignored"}.`);
        this.advanceTrain(this.stations.length, true, twice ? 2 : 0);
        break;
      }
      case C.WATER_TOWER:
        this.addLog(`${p.name} stops the train at the Water Tower.`);
        this.takeRailcar(p, "Water Tower", true, false);
        break;
      case C.SWITCH: {
        const theirs = [...t.equipment, ...(t.weapon ? [t.weapon] : [])].find((c) => c.id === targetCard);
        const mine = theirs ? this.swappable(p, t, theirs) : [];
        if (!theirs || mine.length === 0) break;
        const given = this.chooseCard(p, "Switch", `What do you give for the ${C.displayName(theirs.kind)}?`, mine, worstIndex(mine))!;
        const got = this.takeFromPlayer(t, theirs.id);
        if (!got) break;
        this.setInFront(t, this.takeOwn(p, given.id)!);
        this.setInFront(p, got);
        this.addLog(`${p.name} swaps the ${C.displayName(given.kind)} for ${t.name}'s ${C.displayName(got.kind)} (Switch).`);
        break;
      }
      case C.TRAIN_ROBBERY: {
        this.addLog(`${p.name} starts a Train Robbery against ${t.name}!`);
        for (const c of [...t.takeableEquipment(), ...(t.weapon ? [t.weapon] : [])]) {
          if (this.isOver() || !t.alive || !p.alive) return;
          if (!this.isInPlay(t, c.id)) continue; // Used up against one of the BANG!s.
          const name = C.displayName(c.kind);
          const keep = keepValue(c.kind) >= 4 && t.hp > 1 && this.dodgeCards(t).length > 0;
          if (this.yes(t, "Train Robbery", `Your ${name}: discard it, or be the target of a BANG! to keep it?`, `Discard the ${name}`, "Take a BANG!", !keep)) {
            this.toss(this.takeOwn(t, c.id)!);
            this.addLog(`${t.name} gives up the ${name}.`);
          } else this.quickShot(seat, target, "Train Robbery");
        }
        break;
      }
    }
  }

  // ===========================================================================
  // Shadow-Gunslingers: eliminated players play their turns (Gold Rush rulebook)
  // ===========================================================================

  /** An eliminated Renegade joins the side with more role cards face up; on a tie, the Outlaws. */
  private shadowSide(p: PlayerState): void {
    if (this.threePlayer || (p.role !== R.DRIFTER && !p.shadowRenegade)) return;
    p.shadowRenegade = true;
    const up = this.players.filter((o) => o !== p && (o.role === R.WARDEN || o.revealed));
    const law = up.filter((o) => o.role === R.WARDEN || o.role === R.DEPUTY).length;
    const outlaws = up.filter((o) => o.role === R.BANDIT).length;
    p.role = law > outlaws ? R.DEPUTY : R.BANDIT;
    this.addLog(`${p.name} is a shadow ${R.displayName(p.role)} now.`);
  }
}
