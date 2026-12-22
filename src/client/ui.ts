// Small helpers shared by the screens: where the art is, names, colours, log tags.

import * as C from "../shared/cards";
import * as Ch from "../shared/characters";
import * as R from "../shared/roles";
import * as Ev from "../shared/events";

const ART = `${import.meta.env.BASE_URL}game`;

export const cardArt = (kind: string) => `${ART}/cards/${kind}.webp`;
/** Legend characters use the art of the character they are a legend of. */
const baseCharacter = (id: string) => id.replace(/^legend_/, "");
export const characterArt = (id: string) => `${ART}/characters/${baseCharacter(id)}.webp`;
/** The newer expansions have no separate portraits: the picture on the character card is shown instead. */
export const hasPortrait = (id: string) => [Ch.BASE_IDS, Ch.DODGE_CITY_PLAYABLE, Ch.GOLD_RUSH_IDS].some((set) => set.includes(baseCharacter(id)));
export const faceArt = (id: string) => (hasPortrait(id) ? `${ART}/portraits/${baseCharacter(id)}_face.webp` : characterArt(id));
export const eventArt = (id: string) => `${ART}/events/${id}.webp`;
export const trainArt = (id: string) => `${ART}/train/${id}.webp`;
export const eventBack = (set: string) => `${ART}/events/back_${set}.webp`;
export const roleArt = (role: string) => `${ART}/roles/${role}.webp`;
export const cardBack = `${ART}/card_back.webp`;
export const characterBack = `${ART}/character_back.webp`;
export const roleBack = `${ART}/role_back.webp`;
// Drawn for the web version: the bullet.webp in the game is cropped through the tip.
export { default as bulletArt } from "./assets/bullet.svg";

const RANK_FILES: Record<number, string> = { 1: "A", 11: "J", 12: "Q", 13: "K" };
export const rankArt = (rank: number) => `${ART}/misc/rank_${RANK_FILES[rank] ?? rank}.webp`;
export const suitArt = (suit: string) => `${ART}/misc/suit_${suit}.webp`;

export const ROLE_ICONS: Record<string, string> = {
  [R.WARDEN]: `${ART}/icons/icon_sheriff.png`,
  [R.DEPUTY]: `${ART}/icons/icon_deputy.png`,
  [R.BANDIT]: `${ART}/icons/icon_outlaw.png`,
  [R.DRIFTER]: `${ART}/icons/icon_renegade.png`,
};

export const ROLE_COLORS: Record<string, string> = {
  [R.WARDEN]: "#c98a1d",
  [R.DEPUTY]: "#3f7ea6",
  [R.BANDIT]: "#b8321f",
  [R.DRIFTER]: "#4f8a3a",
};

/** A player's name without the " (bot)" suffix. */
export const playerName = (raw: string) => raw.replace(/ \(bot\)$/, "");
export const isBotName = (raw: string) => raw.endsWith(" (bot)");
export const cleanText = (text: string) => text.replaceAll(" (bot)", "");

export const cardName = C.displayName;
export const characterName = Ch.displayName;

/** What each card does, short: the line printed on the real card where there is one, with its
 *  symbols put into words; other cards have only symbols, so just those in words. */
const SHORT_TEXT: Record<string, string> = {
  [C.SHOT]: "A BANG! to any one player at a reachable distance. Only one BANG! card per turn.",
  [C.DODGE]: "Cancels a BANG! aimed at you.",
  [C.TONIC]: "Regain 1 life point. Also out of turn, when you lose your last life point. No effect with only 2 players left.",
  [C.SALOON]: "All players regain 1 life point.",
  [C.STAGECOACH]: "Draw 2 cards.",
  [C.WAGON]: "Draw 3 cards.",
  [C.HEIST]: "Draw a card from a player at distance 1.",
  [C.SABOTAGE]: "Any one player discards a card.",
  [C.STANDOFF]: "A target player discards a BANG!, then you, etc. First player failing to discard a BANG! loses 1 life point.",
  [C.STAMPEDE]: "All other players discard a BANG! or lose 1 life point.",
  [C.VOLLEY]: "A BANG! to all other players.",
  [C.EMPORIO]: "Reveal as many cards as players. Each player draws one.",
  [C.MUSTANG]: "Others view you at distance +1.",
  [C.SCOPE]: "You view others at distance -1.",
  [C.BARREL]: "\"Draw!\" when you are the target of a BANG!. On a Heart: missed.",
  [C.DYNAMITE]: "\"Draw!\" at the start of your turn. On 2-9 of Spades: lose 3 life points. Else pass the Dynamite on your left.",
  [C.JAIL]: "\"Draw!\" at the start of your turn. On a Heart: discard the Jail, play normally. Else discard the Jail and skip your turn. Not on the Sheriff.",
  [C.REPEATER]: "You can play any number of BANG!",
  // Green cards wait in front of you until your next turn.
  [C.SOMBRERO]: "From your next turn: discard it as a Mancato!",
  [C.TEN_GALLON_HAT]: "From your next turn: discard it as a Mancato!",
  [C.IRON_PLATE]: "From your next turn: discard it as a Mancato!",
  [C.BIBLE]: "From your next turn: discard it as a Mancato! and draw a card.",
  [C.CANTEEN]: "From your next turn: discard it to regain 1 life point. Not out of turn.",
  [C.DERRINGER]: "From your next turn: discard it for a BANG! at distance 1 and draw a card.",
  [C.KNIFE]: "From your next turn: discard it for a BANG! at distance 1.",
  [C.BUFFALO_RIFLE]: "From your next turn: discard it for a BANG! at any one player.",
  [C.CONESTOGA]: "From your next turn: discard it to draw a card from any one player.",
  [C.SCHIVATA]: "A Mancato! and draw a card.",
  [C.PUNCH]: "A BANG! at distance 1. Does not count as your one BANG! card per turn.",
  [C.HOWITZER]: "From your next turn: discard it for a BANG! to all other players.",
  [C.CAN_CAN]: "From your next turn: discard it to make any one player discard a card.",
  [C.PEPPERBOX]: "From your next turn: discard it for a BANG! to any one player within your range.",
  [C.PONY_EXPRESS]: "From your next turn: discard it to draw 3 cards.",
  [C.SPRINGFIELD]: "Discard another card too: a BANG! to any one player within your range.",
  [C.RAG_TIME]: "Discard another card too: draw a card from any one player.",
  [C.BRAWL]: "Discard another card too: all other players discard a card you choose.",
  [C.GR_RHUM]: "\"Draw!\" 4 cards: regain 1 life point for each different suit.",
  [C.GR_BOTTLE]: "May be played as Panico!, Birra or BANG!. Does not count as your one BANG! card per turn.",
};

/** The short text for a card's pop-up. */
export function shortText(kind: string): string {
  return SHORT_TEXT[kind] ?? effectText(kind);
}

/** The full rulebook text, as shown in the Rules screen. */
export function effectText(kind: string): string {
  let text = C.rulesText(kind);
  if (C.isWeapon(kind)) {
    text = text.replace(`Weapon, range ${C.weaponRange(kind)}.`, "").trim();
    if (text === "") text = "Lets you shoot farther.";
  }
  return text;
}

export function typeBadge(kind: string): { text: string; color: string } {
  if (C.isRailcar(kind)) return { text: "RAILCAR", color: "#9c3324" };
  if (C.DANGEROUS_KINDS.includes(kind)) return { text: `${C.isWeapon(kind) ? `WEAPON · RANGE ${C.weaponRange(kind)}` : "STAYS IN PLAY"} · 3 LOADS`, color: "#c8720f" };
  if (C.isWeapon(kind)) return { text: `WEAPON · RANGE ${C.weaponRange(kind)}`, color: "#8a6a45" };
  if (C.isEquipment(kind)) return { text: "STAYS IN PLAY", color: "#3f7f86" };
  return { text: "PLAY ONCE", color: "#6b4026" };
}

/** The tag shown beside a log line: [label, colour]. The label is the card that was used;
 *  a line without one keeps a general word (and a hit is always HIT). */
export function logKind(line: string): [string, string] {
  if (line.startsWith("Event: ")) return ["EVENT", "#8a3a86"];
  if (/^(The train |A new line )/.test(line)) return ["TRAIN", "#9c3324"];
  const [word, color] = logGroup(line);
  if (["HIT", "OUT", "END", "PICK"].includes(word)) return [word, color];
  return [usedCard(line)?.toUpperCase() ?? word, color];
}

/** The card a log line is about, as printed in its name, or null. */
export function usedCard(line: string): string | null {
  if (line.startsWith("Turn ") || Object.values(Ev.EVENTS).some((e) => line.includes(`(${e.name})`)) || / flips | is the Sheriff|^A new Feat/.test(line)) return null;
  // An answer or a Bang!: the line names the card only when it is not the usual one.
  const named = line.match(/ \(([^()]+)\)\.?$/)?.[1];
  const special = named && CARD_NAMES.includes(named) ? named : null;
  if (/ dodges/.test(line)) return special ?? C.displayName(C.DODGE);
  if (/ fires back/.test(line) || / shoots /.test(line)) return special ?? C.displayName(C.SHOT);
  if (line.includes(" punches ")) return C.displayName(C.PUNCH);
  // Otherwise the first card named in the line is the one played.
  let best: string | null = null;
  let at = Infinity;
  for (const card of CARD_NAMES) {
    const m = new RegExp(`(?<![A-Za-z])${card.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z])`).exec(line.replaceAll("BANG!", "Bang!"));
    if (m && m.index < at) {
      best = card;
      at = m.index;
    }
  }
  return best;
}

/** The kind of a log line and its colour. Same rules as the Godot table. */
function logGroup(line: string): [string, string] {
  if (line.startsWith("Game over")) return ["END", "#a87f30"];
  if (line.includes(" has chosen") || line.includes("chooses a character") || line.includes("took too long;")) return ["PICK", "#80583e"];
  if (line.includes(" is out")) return ["OUT", "#7a1f14"];
  if (line.includes(" is hit") || line.includes("caught by") || line.includes("trampled") || line.includes("backs down") || line.includes("loses every card")) {
    return ["HIT", "#c4422c"];
  }
  if (line.includes("dodges") || line.includes("turns them") || line.includes("fires back") || line.includes("the Bang! misses")) return ["DODGE", "#3f7ea6"];
  if (line.includes("shoots at") || line.includes("Gatling!") || line.includes("Indiani!") || line.includes("Duello!") || line.includes("fires the") || line.includes("punches")) {
    return ["SHOT", "#a87328"];
  }
  if (line.includes("Birra") || line.includes("Saloon") || line.includes("heal") || line.includes("regains") || line.includes("Whisky") || line.includes("Tequila")) {
    return ["HEAL", "#5a8f43"];
  }
  if (line.includes("Panico!") || line.includes("Cat Balou") || line.includes("takes a card") || line.includes("Can Can") || line.includes("Rag Time")) {
    return ["STEAL", "#7d55b5"];
  }
  if (line.includes("equips") || line.includes("buys")) return ["GEAR", "#3f7f86"];
  if (line.includes("draw") || line.includes("Diligenza") || line.includes("Wells Fargo") || line.includes("bounty")) return ["DRAW", "#7a4d30"];
  if (line.includes("discard") || line.includes("shuffled")) return ["CARDS", "#6b4026"];
  return ["NEWS", "#5d4532"];
}

/** Every card's name, longest first, for putting names in bold in log lines. */
export const CARD_NAMES = Object.keys(C.CARDS)
  .map((k) => C.displayName(k))
  .sort((a, b) => b.length - a.length);
