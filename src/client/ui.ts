// Small helpers shared by the screens: where the art is, names, colours, log tags.

import * as C from "../shared/cards";
import * as Ch from "../shared/characters";
import * as R from "../shared/roles";

const ART = `${import.meta.env.BASE_URL}game`;

export const cardArt = (kind: string) => `${ART}/cards/${kind}.webp`;
/** Legend characters use the art of the character they are a legend of. */
const baseCharacter = (id: string) => id.replace(/^legend_/, "");
export const characterArt = (id: string) => `${ART}/characters/${baseCharacter(id)}.webp`;
export const faceArt = (id: string) => `${ART}/portraits/${baseCharacter(id)}_face.webp`;
export const roleArt = (role: string) => `${ART}/roles/${role}.webp`;
export const cardBack = `${ART}/card_back.webp`;
export const characterBack = `${ART}/character_back.webp`;
export const roleBack = `${ART}/role_back.webp`;
export const bulletArt = `${ART}/bullet.webp`;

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

/** Short card wording for the pop-ups. Mustang and Mirino are the lines printed on the cards;
 *  the rest is cut from the official rulebook text in data_cards.ts (BANG! itself has only
 *  symbols on the card, so it uses the wording of those symbols). */
const SHORT_TEXT: Record<string, string> = {
  [C.SHOT]: "A BANG! to any one player at a reachable distance.",
  [C.DODGE]: "If you are hit by a BANG! you may immediately play a Mancato! to cancel the shot.",
  [C.TONIC]: "This card lets you regain one life point. Birra has no effect if there are only 2 players left in the game.",
  [C.SALOON]: "All players in play regain one life point.",
  [C.STAGECOACH]: "Draw two cards from the top of the deck.",
  [C.WAGON]: "Draw three cards from the top of the deck.",
  [C.HEIST]: "Draw a card from a player at distance 1.",
  [C.SABOTAGE]: "Force any one player to discard a card, regardless of the distance.",
  [C.STANDOFF]: "Challenge any other player, regardless of the distance. The first player failing to discard a BANG! card loses one life point.",
  [C.STAMPEDE]: "Each player, excluding the one who played this card, may discard a BANG! card, or lose one life point.",
  [C.VOLLEY]: "Shoots a BANG! to all the other players, regardless of the distance.",
  [C.EMPORIO]: "Turn as many cards from the deck face up as the players still playing. Starting with you, each player chooses one of those cards.",
  [C.MUSTANG]: "Others view you at distance +1.",
  [C.SCOPE]: "You view others at distance -1.",
  [C.BARREL]: "\"Draw!\" when you are the target of a BANG!: if you draw a Heart card, the shot misses you.",
  [C.DYNAMITE]: "When you start your next turn, \"draw!\": on Spades between 2 and 9, lose 3 life points. Otherwise, pass the Dynamite to the player on your left.",
  [C.JAIL]: "\"Draw!\" before the beginning of your turn: if you draw a Heart card, you escape from jail. Otherwise discard the Jail and skip your turn. Jail cannot be played on the Sheriff.",
  [C.REPEATER]: "You may play any number of BANG! cards during your turn.",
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
  if (C.isWeapon(kind)) return { text: `WEAPON · RANGE ${C.weaponRange(kind)}`, color: "#8a6a45" };
  if (C.isEquipment(kind)) return { text: "STAYS IN PLAY", color: "#3f7f86" };
  return { text: "PLAY ONCE", color: "#6b4026" };
}

/** The tag shown beside a log line: [label, colour]. The label is the card that was used;
 *  a line without one keeps a general word (and a hit is always HIT). */
export function logKind(line: string): [string, string] {
  const [word, color] = logGroup(line);
  if (["HIT", "OUT", "END", "PICK"].includes(word)) return [word, color];
  return [usedCard(line)?.toUpperCase() ?? word, color];
}

/** The card a log line is about, as printed in its name, or null. */
export function usedCard(line: string): string | null {
  if (line.startsWith("Turn ") || / flips | is the Sheriff|^A new Feat/.test(line)) return null;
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
