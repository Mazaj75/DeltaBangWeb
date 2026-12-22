// The catalogue of every card in Delta Bang. Port of game/scripts/core/card_db.gd.
//
// A card in play is a small object: { id, kind, rank?, suit?, turn? }.
// "id" is unique within a game; "kind" is one of the constants below and
// indexes into CARD_DATA for everything else (name, rules text, type, ...).

import { CARD_DATA } from "./data_cards";
import { PRINTED_BASE, PRINTED_DODGE_CITY } from "./printed";

export type CardType = "action" | "equipment" | "weapon";
/** Who a card may be aimed at. */
export type Targeting = "none" | "in_range" | "adjacent" | "any_other";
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

/** Gold Rush equipment kinds (22 cards; Rhum is not built). */
export const GOLD_KINDS = [
  GR_SHOT, GR_BOTTLE, GR_PARDNER, GR_CORSA, GR_GUN_BELT, GR_CALUMET, GR_HORSESHOE, GR_PICKAXE,
  GR_WANTED, GR_GOLD_PAN, GR_BOOTS, GR_LUCKY_CHARM, GR_UNION_PACIFIC, GR_RUCKSACK,
];
/** The brown-bordered Gold Rush cards: their effect happens as they are bought. */
export const GR_BROWN = [GR_SHOT, GR_BOTTLE, GR_PARDNER, GR_CORSA, GR_UNION_PACIFIC];

/** Range of the revolver everyone carries when no weapon card is equipped. */
export const DEFAULT_RANGE = 1;

export const SET_BASE = "base";
export const SET_DODGE_CITY = "dodge_city";
export const SET_GOLD_RUSH = "gold_rush";
export const SET_LEGENDS = "legends";
export const ALL_SETS = [SET_BASE, SET_DODGE_CITY, SET_GOLD_RUSH, SET_LEGENDS];

export const CARDS = CARD_DATA;

/** The Gold Rush equipment deck (22 cards), with ids from `startId` on. */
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
    if (set === SET_GOLD_RUSH || set === SET_LEGENDS) continue; // Gold Rush has its own deck.
    const printed = set === SET_BASE ? PRINTED_BASE : PRINTED_DODGE_CITY;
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
