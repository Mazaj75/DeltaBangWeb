// The catalogue of every card in Delta Bang. Port of game/scripts/core/card_db.gd.
//
// A card in play is a small object: { id, kind, rank?, suit?, turn? }.
// "id" is unique within a game; "kind" is one of the constants below and
// indexes into CARD_DATA for everything else (name, rules text, type, ...).

import { CARD_DATA } from "./data_cards";
import { PRINTED_ARMED, PRINTED_BASE, PRINTED_DODGE_CITY, PRINTED_VALLEY } from "./printed";

export type CardType = "action" | "equipment" | "weapon";
/** Who a card may be aimed at. */
export type Targeting = "none" | "in_range" | "adjacent" | "within_2" | "any_other" | "eliminated" | "in_play";
export type Suit = "hearts" | "diamonds" | "clubs" | "spades";

export interface CardInfo {
  name: string;
  type: CardType;
  targeting: Targeting;
  copies: number;
  text: string;
  range?: number;
  cost?: number;
}

export interface Card {
  id: number;
  kind: string;
  rank?: number;
  suit?: string;
  /** Green cards: the turn number they were put in play (usable from the next turn). */
  turn?: number;
  /** Armed & Dangerous: the Load tokens on an orange card in play. */
  load?: number;
}

// --- Actions ---------------------------------------------------------------
export const SHOT = "shot"; // Bang!
export const DODGE = "dodge"; // Mancato!
export const TONIC = "tonic"; // Birra
export const SALOON = "saloon";
export const STAGECOACH = "stagecoach";
export const WAGON = "wagon"; // Wells Fargo
export const HEIST = "heist"; // Panico!
export const SABOTAGE = "sabotage"; // Cat Balou
export const STANDOFF = "standoff"; // Duello!
export const STAMPEDE = "stampede"; // Indiani!
export const VOLLEY = "volley"; // Gatling!
export const EMPORIO = "emporio"; // General Store
// --- Equipment -------------------------------------------------------------
export const MUSTANG = "mustang";
export const SCOPE = "scope"; // Mirino
export const BARREL = "barrel";
export const DYNAMITE = "dynamite";
export const JAIL = "jail";
// --- Weapons ---------------------------------------------------------------
export const REPEATER = "repeater"; // Volcanic
export const CARBINE = "carbine"; // Schofield
export const RIFLE = "rifle"; // Remington
export const REVOLVER_CARBINE = "revolver_carbine";
export const LONG_RIFLE = "long_rifle"; // Winchester
// --- Dodge City ------------------------------------------------------------
export const SOMBRERO = "sombrero";
export const DERRINGER = "derringer";
export const HIDEOUT = "hideout";
export const BINOCULAR = "binocular";
export const PONY_EXPRESS = "pony_express";
export const BIBLE = "bible";
export const SCHIVATA = "schivata";
export const HOWITZER = "howitzer";
export const CANTEEN = "canteen";
export const TEN_GALLON_HAT = "ten_gallon_hat";
export const WHISKY = "whisky";
export const SPRINGFIELD = "springfield";
export const CONESTOGA = "conestoga";
export const RAG_TIME = "rag_time";
export const PEPPERBOX = "pepperbox";
export const PUNCH = "punch";
export const KNIFE = "knife";
export const BUFFALO_RIFLE = "buffalo_rifle";
export const IRON_PLATE = "iron_plate";
export const CAN_CAN = "can_can";
export const BRAWL = "brawl";
export const TEQUILA_CARD = "tequila_card";
// --- Gold Rush -------------------------------------------------------------
export const GR_SHOT = "gr_shot";
export const GR_BOTTLE = "gr_bottle";
export const GR_PARDNER = "gr_pardner";
export const GR_CORSA = "gr_corsa";
export const GR_GUN_BELT = "gr_gun_belt";
export const GR_CALUMET = "gr_calumet";
export const GR_HORSESHOE = "gr_horseshoe";
export const GR_PICKAXE = "gr_pickaxe";
export const GR_WANTED = "gr_wanted";
export const GR_GOLD_PAN = "gr_gold_pan";
export const GR_BOOTS = "gr_boots";
export const GR_LUCKY_CHARM = "gr_lucky_charm";
export const GR_UNION_PACIFIC = "gr_union_pacific";
export const GR_RUCKSACK = "gr_rucksack";
export const GR_RHUM = "gr_rhum";
// --- The Valley of Shadows -------------------------------------------------
export const AIM = "aim";
export const BACKFIRE = "backfire";
export const BANDIDOS = "bandidos";
export const BOUNTY = "bounty";
export const ESCAPE = "escape";
export const FANNING = "fanning";
export const GHOST = "ghost";
export const LAST_CALL = "last_call";
export const LEMAT = "lemat";
export const POKER = "poker";
export const RATTLESNAKE = "rattlesnake";
export const SAVED = "saved";
export const SHOTGUN = "shotgun";
export const TOMAHAWK = "tomahawk";
export const TORNADO = "tornado";
// --- Armed & Dangerous -----------------------------------------------------
export const ACE_SLEEVE = "ace_sleeve";
export const BANDOLIER = "bandolier";
export const BEER_KEG = "beer_keg";
export const BELL_TOWER = "bell_tower";
export const BIG_FIFTY = "big_fifty";
export const BOMB = "bomb";
export const BUNTLINE = "buntline";
export const CRATE = "crate";
export const DOUBLE_BARREL = "double_barrel";
export const LOCK_PICK = "lock_pick";
export const THUNDERER = "thunderer";
export const TUMBLEWEED = "tumbleweed";
export const WHIP = "whip";
export const NIP = "nip";
export const ARROW = "arrow";
export const CARAVAN = "caravan";
export const DUCK = "duck";
export const FLINTLOCK = "flintlock";
export const QUICK_SHOT = "quick_shot";
export const RELOADING = "reloading";
export const RUST = "rust";
export const SQUAW = "squaw";

/** Gold Rush equipment kinds (24 cards). */
export const GOLD_KINDS = [
  GR_SHOT, GR_BOTTLE, GR_PARDNER, GR_CORSA, GR_GUN_BELT, GR_CALUMET, GR_HORSESHOE, GR_PICKAXE,
  GR_WANTED, GR_GOLD_PAN, GR_BOOTS, GR_LUCKY_CHARM, GR_UNION_PACIFIC, GR_RUCKSACK, GR_RHUM,
];
/** The brown-bordered Gold Rush cards: their effect happens as they are bought. */
export const GR_BROWN = [GR_SHOT, GR_BOTTLE, GR_PARDNER, GR_CORSA, GR_UNION_PACIFIC, GR_RHUM];

/** Range of the revolver everyone carries when no weapon card is equipped. */
export const DEFAULT_RANGE = 1;

export const SET_BASE = "base";
export const SET_DODGE_CITY = "dodge_city";
export const SET_GOLD_RUSH = "gold_rush";
export const SET_LEGENDS = "legends";
export const SET_HIGH_NOON = "high_noon";
export const SET_FISTFUL = "fistful";
export const SET_WILD_WEST = "wild_west";
export const SET_VALLEY = "valley";
export const SET_ARMED = "armed";
export const ALL_SETS = [SET_BASE, SET_DODGE_CITY, SET_GOLD_RUSH, SET_LEGENDS, SET_HIGH_NOON, SET_FISTFUL, SET_WILD_WEST, SET_VALLEY, SET_ARMED];
export const SET_NAMES: Record<string, string> = {
  [SET_BASE]: "Base game",
  [SET_DODGE_CITY]: "Dodge City",
  [SET_GOLD_RUSH]: "Gold Rush",
  [SET_LEGENDS]: "Legends",
  [SET_HIGH_NOON]: "High Noon",
  [SET_FISTFUL]: "A Fistful of Cards",
  [SET_WILD_WEST]: "Wild West Show",
  [SET_VALLEY]: "The Valley of Shadows",
  [SET_ARMED]: "Armed & Dangerous",
};
/** The cards each set shuffles into the deck. */
const PRINTED: Record<string, Record<string, [number, string][]>> = {
  [SET_BASE]: PRINTED_BASE,
  [SET_DODGE_CITY]: PRINTED_DODGE_CITY,
  [SET_VALLEY]: PRINTED_VALLEY,
  [SET_ARMED]: PRINTED_ARMED,
};

export const CARDS = CARD_DATA;

/** The Gold Rush equipment deck (24 cards), with ids from `startId` on. */
export function buildEquipment(startId: number): Card[] {
  const cards: Card[] = [];
  let next = startId;
  for (const kind of GOLD_KINDS) {
    for (let i = 0; i < CARDS[kind].copies; i++) cards.push({ id: next++, kind });
  }
  return cards;
}

export function isGold(kind: string): boolean {
  return GOLD_KINDS.includes(kind);
}

export function cost(kind: string): number {
  return CARDS[kind]?.cost ?? 0;
}

/** A fresh, unshuffled deck with unique card ids for the given sets. Each card
 *  carries the suit and rank printed on it. */
export function buildDeck(sets: string[] = [SET_BASE]): Card[] {
  const deck: Card[] = [];
  let next = 0;
  for (const set of sets) {
    const printed = PRINTED[set] ?? {}; // The other sets have decks of their own.
    for (const kind of Object.keys(printed)) {
      for (const [rank, suit] of printed[kind]) {
        deck.push({ id: next++, kind, rank, suit });
      }
    }
  }
  return deck;
}

export function deckSize(sets: string[] = [SET_BASE]): number {
  let total = buildDeck(sets).length;
  if (sets.includes(SET_GOLD_RUSH)) total += buildEquipment(0).length;
  return total;
}

export function exists(kind: string): boolean {
  return kind in CARDS;
}

export function displayName(kind: string): string {
  return CARDS[kind]?.name ?? "?";
}

export function rulesText(kind: string): string {
  return CARDS[kind]?.text ?? "";
}

export function typeOf(kind: string): CardType {
  return CARDS[kind].type;
}

export function targetingOf(kind: string): Targeting {
  return CARDS[kind].targeting;
}

export function isEquipment(kind: string): boolean {
  return CARDS[kind]?.type === "equipment";
}

export function isWeapon(kind: string): boolean {
  return CARDS[kind]?.type === "weapon";
}

/** Range a weapon card grants. Non-weapons return the default revolver range. */
export function weaponRange(kind: string): number {
  return CARDS[kind]?.range ?? DEFAULT_RANGE;
}

/** Green-bordered cards (used from the turn after they are put in play). */
export const GREEN_KINDS = [SOMBRERO, DERRINGER, CANTEEN, TEN_GALLON_HAT, BIBLE, CONESTOGA, KNIFE, BUFFALO_RIFLE, IRON_PLATE, PONY_EXPRESS, HOWITZER, PEPPERBOX, CAN_CAN];

/** Armed & Dangerous: the orange cards. They work like blue ones, but hold Load tokens. */
export const DANGEROUS_KINDS = [ACE_SLEEVE, BANDOLIER, BEER_KEG, BELL_TOWER, BIG_FIFTY, BOMB, BUNTLINE, CRATE, DOUBLE_BARREL, LOCK_PICK, THUNDERER, TUMBLEWEED, WHIP];
/** Loads each orange card (or upgrade of a brown one) costs. */
export const LOAD_COST: Record<string, number> = {
  [ACE_SLEEVE]: 2, [BANDOLIER]: 1, [BEER_KEG]: 3, [BELL_TOWER]: 1, [BIG_FIFTY]: 1, [BUNTLINE]: 1, [CRATE]: 2, [DOUBLE_BARREL]: 1,
  [LOCK_PICK]: 3, [THUNDERER]: 1, [TUMBLEWEED]: 1, [WHIP]: 3, [NIP]: 3, [ARROW]: 1, [CARAVAN]: 2, [DUCK]: 2, [FLINTLOCK]: 2, [QUICK_SHOT]: 1, [SQUAW]: 2,
};
/** Blue and orange cards you put in front of someone else. */
export const PLACED_KINDS = [JAIL, RATTLESNAKE, BOUNTY, BOMB, GHOST];
/** The set whose deck a card comes from. */
export function setOf(kind: string): string {
  if (isGold(kind)) return SET_GOLD_RUSH;
  return Object.keys(PRINTED).find((set) => kind in PRINTED[set]) ?? SET_BASE;
}
