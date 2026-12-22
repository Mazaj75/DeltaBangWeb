// Legends: the Feat cards the engine can perform, boast about and claim. Port of feats.gd.

export const BORDERLANDS = "borderlands"; // Discard your entire hand (even if it is empty).
export const BOTTLENECK = "bottleneck"; // Discard a Birra.
export const LAST_HERO = "last_hero"; // Discard a blue card in play.
export const CHUCK_A_LUCK = "chuck_a_luck"; // Discard a BANG! card.
export const MAN_NO_NAME = "man_no_name"; // Lose 1 life point (not your last one).
export const THOUSAND_WAYS = "thousand_ways"; // Show a Mancato! and another card of the same suit.
export const WILHELM = "wilhelm"; // Play a BANG! at distance 2 or more this turn.
export const OLD_WEST_GANG = "old_west_gang"; // Hit 2 or more players this turn.
export const QUICK_DEATH = "quick_death"; // Hit another player at full life with a BANG!
export const THREE_FIFTEEN = "three_fifteen"; // Make another player do a "Draw!".

export const FIFTY_GUNS = "fifty_guns"; // Take or discard a weapon.
export const GOOD_COMPANY = "good_company"; // Discard a card and play one with the same name.
export const OREGON_TRAIL = "oregon_trail"; // Don't draw the first card of your draw phase.
export const FEW_CARDS_MORE = "few_cards_more"; // Discard an excess card at the end of your turn.
export const WOUNDED_PRIDE = "wounded_pride"; // Another player makes one of your BANG! cards miss.
export const SCRUGS_BALLAD = "scrugs_ballad"; // Lose a Duello!

export const ALL = [
  BORDERLANDS, BOTTLENECK, LAST_HERO, CHUCK_A_LUCK, MAN_NO_NAME,
  THOUSAND_WAYS, WILHELM, OLD_WEST_GANG, QUICK_DEATH, THREE_FIFTEEN,
  FIFTY_GUNS, GOOD_COMPANY, OREGON_TRAIL, FEW_CARDS_MORE, WOUNDED_PRIDE, SCRUGS_BALLAD,
];

export const NAMES: Record<string, string> = {
  borderlands: "Borderlands",
  bottleneck: "Bottleneck",
  last_hero: "The Last Hero",
  chuck_a_luck: "The Chuck-a-Luck",
  man_no_name: "The Man with No Name",
  thousand_ways: "A Thousand Ways to Die",
  wilhelm: "Wilhelm Scream",
  old_west_gang: "Old West Gang",
  quick_death: "A Quick Death",
  fifty_guns: "Fifty Guns",
  good_company: "Good Company",
  oregon_trail: "The Oregon Trail",
  few_cards_more: "For a Few Cards More",
  wounded_pride: "Wounded Pride",
  scrugs_ballad: "Scrugs Ballad",
  three_fifteen: "3:15 to Yooma",
};

export const TEXTS: Record<string, string> = {
  borderlands: "Discard your entire hand (even if you have 0 cards).",
  bottleneck: "Discard a Birra card.",
  last_hero: "Discard a blue card in play.",
  chuck_a_luck: "Discard a BANG! card.",
  man_no_name: "Lose 1 life point (not your last one).",
  thousand_ways: "Show from your hand a Mancato! card and another card of the same suit.",
  wilhelm: "Play a BANG! card at distance 2 or more.",
  old_west_gang: "Hit 2 or more players in the same turn.",
  quick_death: "Hit another player at full life using a BANG! card.",
  fifty_guns: "Take or discard a weapon.",
  good_company: "Play a card and discard another one with the same name.",
  oregon_trail: "In your draw phase, do not draw the first card.",
  few_cards_more: "Discard at least 1 excess card at the end of your turn.",
  wounded_pride: "Another player causes one of your BANG! cards to miss.",
  scrugs_ballad: "Lose a Duello!",
  three_fifteen: 'Do or make another player do a "Draw!" (even at the start of your turn).',
};

export function nameOf(kind: string): string {
  return NAMES[kind] ?? kind;
}

export function textOf(kind: string): string {
  return TEXTS[kind] ?? "";
}
