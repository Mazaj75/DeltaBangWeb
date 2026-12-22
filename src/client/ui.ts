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

/** Short card wording, as in the official rules' card summaries, for the cards whose stored
 *  text is a long rulebook passage. Everything else is already card-length. */
const SHORT_TEXT: Record<string, string> = {
  [C.SHOT]: "Shoot a player within your range. Only one BANG! per turn.",
  [C.DODGE]: "Cancel a BANG! aimed at you.",
  [C.TONIC]: "Regain 1 life point. No effect when only 2 players are left.",
  [C.SALOON]: "All players regain 1 life point.",
  [C.STAGECOACH]: "Draw 2 cards.",
  [C.WAGON]: "Draw 3 cards.",
  [C.HEIST]: "Take a card from a player at distance 1 (from their hand or in play).",
  [C.SABOTAGE]: "Make any player discard a card (from their hand or in play).",
  [C.STANDOFF]: "Challenge any player: you take turns discarding a BANG!. The first who doesn't loses 1 life point.",
  [C.STAMPEDE]: "Every other player discards a BANG! or loses 1 life point.",
  [C.VOLLEY]: "A BANG! to every other player.",
  [C.EMPORIO]: "Reveal a card for each player still in play. Starting with you, each takes one.",
  [C.MUSTANG]: "Others see you at distance +1.",
  [C.SCOPE]: "You see others at distance -1.",
  [C.BARREL]: "When you are shot, \"draw!\": on a Heart, you are missed.",
  [C.DYNAMITE]: "At the start of your turn, \"draw!\": on 2–9 of Spades it explodes (3 life points). Otherwise pass it to your left.",
  [C.JAIL]: "Put any player but the Sheriff in jail. At the start of their turn they \"draw!\": on a Heart they escape, otherwise they skip the turn.",
  [C.REPEATER]: "You may play any number of BANG! cards.",
};

/** The card's rules, as shown in pop-ups and the rules. */
export function effectText(kind: string): string {
  let text = SHORT_TEXT[kind] ?? C.rulesText(kind);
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

/** The tag shown beside a log line: [label, colour]. Same rules as the Godot table. */
export function logKind(line: string): [string, string] {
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
