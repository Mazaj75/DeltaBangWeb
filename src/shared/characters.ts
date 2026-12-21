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
/** The Dodge City characters whose abilities are built (the rest wait for their own buttons). */
export const DODGE_CITY_PLAYABLE = [
  APACHE_KID, BELLE_STAR, BILL_NOFACE, ELENA_FUENTE, GREG_DIGGER, HERB_HUNTER, MOLLY_STARK, PIXIE_PETE,
  SEAN_MALLORY, TEQUILA_JOE,
];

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
  return Object.keys(CHARACTERS).filter(
    (id) =>
      BASE_IDS.includes(id) ||
      (sets.includes("dodge_city") && DODGE_CITY_PLAYABLE.includes(id)) ||
      (sets.includes("gold_rush") && GOLD_RUSH_IDS.includes(id)),
  );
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

export function baseHp(id: string): number {
  return info(id)?.hp ?? 0;
}
