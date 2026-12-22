// Characters: starting health and one ability each. Port of character_db.gd.
// The abilities are implemented in game.ts, keyed by these ids.

import { CHARACTER_DATA, LEGEND_CHARACTER_DATA } from "./data_characters";

export const BART_CASSIDY = "bart_cassidy";
export const BLACK_JACK = "black_jack";
export const CALAMITY_JANET = "calamity_janet";
export const EL_GRINGO = "el_gringo";
export const JESSE_JONES = "jesse_jones";
export const JOURDONNAIS = "jourdonnais";
export const KIT_CARLSON = "kit_carlson";
export const LUCKY_DUKE = "lucky_duke";
export const PAUL_REGRET = "paul_regret";
export const PEDRO_RAMIREZ = "pedro_ramirez";
export const ROSE_DOOLAN = "rose_doolan";
export const SID_KETCHUM = "sid_ketchum";
export const SLAB_THE_KILLER = "slab_the_killer";
export const SUZY_LAFAYETTE = "suzy_lafayette";
export const VULTURE_SAM = "vulture_sam";
export const WILLY_THE_KID = "willy_the_kid";
// Gold Rush
export const DON_BELL = "don_bell";
export const DUTCH_WILL = "dutch_will";
export const JACKY_MURIETA = "jacky_murieta";
export const JOSH_MCCLOUD = "josh_mccloud";
export const MADAM_YTO = "madam_yto";
export const PRETTY_LUZENA = "pretty_luzena";
export const RADDIE_SNAKE = "raddie_snake";
export const SIMEON_PICOS = "simeon_picos";
// Dodge City
export const APACHE_KID = "apache_kid";
export const BELLE_STAR = "belle_star";
export const BILL_NOFACE = "bill_noface";
export const ELENA_FUENTE = "elena_fuente";
export const GREG_DIGGER = "greg_digger";
export const HERB_HUNTER = "herb_hunter";
export const MOLLY_STARK = "molly_stark";
export const PIXIE_PETE = "pixie_pete";
export const SEAN_MALLORY = "sean_mallory";
export const TEQUILA_JOE = "tequila_joe";
export const CHUCK_WENGAM = "chuck_wengam";
export const DOC_HOLYDAY = "doc_holyday";
export const JOSE_DELGADO = "jose_delgado";
export const PAT_BRENNAN = "pat_brennan";
export const VERA_CUSTER = "vera_custer";
// Wild West Show
export const BIG_SPENCER = "big_spencer";
export const FLINT_WESTWOOD = "flint_westwood";
export const GARY_LOOTER = "gary_looter";
export const GREYGORY_DECK = "greygory_deck";
export const JOHN_PAIN = "john_pain";
export const LEE_VAN_KLIFF = "lee_van_kliff";
export const TEREN_KILL = "teren_kill";
export const YOUL_GRINNER = "youl_grinner";
// The Valley of Shadows
export const BLACK_FLOWER = "black_flower";
export const COLORADO_BILL = "colorado_bill";
export const DER_SPOT = "der_spot";
export const EVELYN_SHEBANG = "evelyn_shebang";
export const HENRY_BLOCK = "henry_block";
export const LEMONADE_JIM = "lemonade_jim";
export const MICK_DEFENDER = "mick_defender";
export const TUCO_FRANZISKANER = "tuco_franziskaner";
// Armed & Dangerous
export const AL_PREACHER = "al_preacher";
export const BASS_GREEVES = "bass_greeves";
export const BLOODY_MARY = "bloody_mary";
export const FRANKIE_CANTON = "frankie_canton";
export const JULIE_CUTTER = "julie_cutter";
export const MEXICALI_KID = "mexicali_kid";
export const MS_ABIGAIL = "ms_abigail";
export const RED_RINGO = "red_ringo";
// The Great Train Robbery
export const BENNY_BRAWLER = "benny_brawler";
export const EVAN_BABBIT = "evan_babbit";
export const JIMMY_TEXAS = "jimmy_texas";
export const MANUELITA = "manuelita";
export const SANCHO = "sancho";
export const SGT_BLAZE = "sgt_blaze";
export const SHADE_OCONNOR = "shade_oconnor";
export const ZIPPY_ROY = "zippy_roy";
// Legends
export const LEGEND_BART_CASSIDY = "legend_bart_cassidy";
export const LEGEND_BLACK_JACK = "legend_black_jack";
export const LEGEND_CALAMITY_JANET = "legend_calamity_janet";
export const LEGEND_EL_GRINGO = "legend_el_gringo";
export const LEGEND_JESSE_JONES = "legend_jesse_jones";
export const LEGEND_JOURDONNAIS = "legend_jourdonnais";
export const LEGEND_KIT_CARLSON = "legend_kit_carlson";
export const LEGEND_LUCKY_DUKE = "legend_lucky_duke";
export const LEGEND_PAUL_REGRET = "legend_paul_regret";
export const LEGEND_PEDRO_RAMIREZ = "legend_pedro_ramirez";
export const LEGEND_ROSE_DOOLAN = "legend_rose_doolan";
export const LEGEND_SID_KETCHUM = "legend_sid_ketchum";
export const LEGEND_SLAB_THE_KILLER = "legend_slab_the_killer";
export const LEGEND_SUZY_LAFAYETTE = "legend_suzy_lafayette";
export const LEGEND_VULTURE_SAM = "legend_vulture_sam";
export const LEGEND_WILLY_THE_KID = "legend_willy_the_kid";

export const CHARACTERS = CHARACTER_DATA;
export const LEGEND_CHARACTERS = LEGEND_CHARACTER_DATA;

/** The base game's 16 characters. */
export const BASE_IDS = [
  BART_CASSIDY, BLACK_JACK, CALAMITY_JANET, EL_GRINGO, JESSE_JONES, JOURDONNAIS, KIT_CARLSON, LUCKY_DUKE,
  PAUL_REGRET, PEDRO_RAMIREZ, ROSE_DOOLAN, SID_KETCHUM, SLAB_THE_KILLER, SUZY_LAFAYETTE, VULTURE_SAM, WILLY_THE_KID,
];
export const GOLD_RUSH_IDS = [DON_BELL, DUTCH_WILL, JACKY_MURIETA, JOSH_MCCLOUD, MADAM_YTO, PRETTY_LUZENA, RADDIE_SNAKE, SIMEON_PICOS];
/** The Dodge City characters. */
export const DODGE_CITY_PLAYABLE = [
  APACHE_KID, BELLE_STAR, BILL_NOFACE, ELENA_FUENTE, GREG_DIGGER, HERB_HUNTER, MOLLY_STARK, PIXIE_PETE,
  SEAN_MALLORY, TEQUILA_JOE, CHUCK_WENGAM, DOC_HOLYDAY, JOSE_DELGADO, PAT_BRENNAN, VERA_CUSTER,
];

/** The characters each expansion adds to the base game's. */
export const SET_CHARACTERS: Record<string, string[]> = {
  base: BASE_IDS,
  dodge_city: DODGE_CITY_PLAYABLE,
  gold_rush: GOLD_RUSH_IDS,
  wild_west: [BIG_SPENCER, FLINT_WESTWOOD, GARY_LOOTER, GREYGORY_DECK, JOHN_PAIN, LEE_VAN_KLIFF, TEREN_KILL, YOUL_GRINNER],
  valley: [BLACK_FLOWER, COLORADO_BILL, DER_SPOT, EVELYN_SHEBANG, HENRY_BLOCK, LEMONADE_JIM, MICK_DEFENDER, TUCO_FRANZISKANER],
  armed: [AL_PREACHER, BASS_GREEVES, BLOODY_MARY, FRANKIE_CANTON, JULIE_CUTTER, MEXICALI_KID, MS_ABIGAIL, RED_RINGO],
  train: [BENNY_BRAWLER, EVAN_BABBIT, JIMMY_TEXAS, MANUELITA, SANCHO, SGT_BLAZE, SHADE_OCONNOR, ZIPPY_ROY],
};

/** How many characters each player is offered at the start. */
export const OFFERS_PER_PLAYER = 2;

export function legendIds(): string[] {
  return Object.keys(LEGEND_CHARACTERS);
}

export function ids(): string[] {
  return Object.keys(CHARACTERS);
}

/** The characters that can be dealt in a game with these card sets. */
export function pool(sets: string[]): string[] {
  // Legends is played with its own 16 characters: the base ones, with a Legend side.
  if (sets.includes("legends")) return [...BASE_IDS];
  return ["base", ...sets.filter((s) => s !== "base")].flatMap((s) => SET_CHARACTERS[s] ?? []);
}

function info(id: string) {
  return CHARACTERS[id] ?? LEGEND_CHARACTERS[id];
}

export function displayName(id: string): string {
  return info(id)?.name ?? "Choosing...";
}

export function abilityText(id: string): string {
  return info(id)?.text ?? "";
}

/** The short wording printed on the character card (official English cards, with this game's
 *  card names). Falls back to the rulebook text, which is already card-length for Gold Rush
 *  and the Legends. The Rules screen keeps the longer rulebook explanation. */
const CARD_TEXT: Record<string, string> = {
  bart_cassidy: "Each time he is hit, he draws a card.",
  black_jack: "He shows the second card he draws. On Heart or Diamonds, he draws one more card.",
  calamity_janet: "She can use BANG! cards as Mancato! cards and vice versa.",
  el_gringo: "Each time he is hit by a player, he draws a card from the hand of that player.",
  jesse_jones: "He may draw his first card from the hand of a player.",
  jourdonnais: "Whenever he is the target of a BANG!, he may \"draw!\": on a Heart, he is missed.",
  kit_carlson: "He looks at the top three cards of the deck and chooses the 2 to draw.",
  lucky_duke: "Each time he \"draws!\", he flips the top two cards and chooses one.",
  paul_regret: "All players see him at a distance increased by 1.",
  pedro_ramirez: "He may draw his first card from the discard pile.",
  rose_doolan: "She sees all players at a distance decreased by 1.",
  sid_ketchum: "He may discard 2 cards to regain one life point.",
  slab_the_killer: "Players need 2 Mancato! cards to cancel his BANG! card.",
  suzy_lafayette: "As soon as she has no cards in hand, she draws a card.",
  vulture_sam: "Whenever a player is eliminated from play, he takes in hand all the cards of that player.",
  willy_the_kid: "He can play any number of BANG! cards.",
  apache_kid: "Cards of Diamonds played by other players do not affect him.",
  belle_star: "During her turn, cards in play in front of other players have no effect.",
  bill_noface: "He draws 1 card, plus 1 card for each wound he has.",
  chuck_wengam: "During his turn, he may choose to lose 1 life point to draw 2 cards.",
  doc_holyday: "During his turn, he may discard once 2 cards from the hand to shoot a BANG!",
  elena_fuente: "She may use any card as Mancato!.",
  greg_digger: "Each time another player is eliminated, he regains 2 life points.",
  herb_hunter: "Each time another player is eliminated, he draws 2 extra cards.",
  jose_delgado: "Twice in his turn, he may discard a blue card from the hand to draw 2 cards.",
  molly_stark: "Each time she uses a card from her hand out of turn, she draws a card.",
  pat_brennan: "He may draw only one card in play in front of any one player.",
  pixie_pete: "He draws 3 cards instead of 2.",
  sean_mallory: "He may hold in his hand up to 10 cards.",
  josh_mccloud: "He may draw the top equipment from the deck by paying 2 gold nuggets.",
  tequila_joe: "Each time he plays a Birra, he regains 2 life points instead of 1.",
  vera_custer: "For one whole round, she gains the same ability of another character in play of her choice.",
};

export function cardText(id: string): string {
  return CARD_TEXT[id] ?? abilityText(id);
}

export function baseHp(id: string): number {
  return info(id)?.hp ?? 0;
}
