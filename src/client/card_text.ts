// The text in the empty space of the cards. The lines are those printed on the real cards
// (4th edition card list); Gold Rush and Legends use their rule text. Some Dodge City
// characters are missing here because their art already includes the text.
// box: left, top, width, height in % of the card; size: font size on a 250 px wide card,
// the largest that fits the box.

export interface PrintedText {
  text: string;
  box: [number, number, number, number];
  size: number;
}

export const CARD_TEXTS: Record<string, PrintedText> = {
  mustang: { text: "Others view you at distance +1.", box: [13, 73, 74, 20], size: 21 },
  scope: { text: "You view others at distance -1.", box: [13, 73, 74, 20], size: 21 },
  jail: { text: "Discard the Jail, play normally. Else discard the Jail and skip your turn.", box: [32, 73.5, 54, 17.5], size: 15.75 },
  dynamite: { text: "Lose 3 life points. Else pass the Dynamite on your left.", box: [32, 73.5, 54, 17.5], size: 17.5 },
  repeater: { text: "You can play any number of BANG!", box: [14, 63, 72, 9], size: 16.25 },
  emporio: { text: "Reveal as many cards as players. Each player draws one.", box: [13, 73, 74, 20], size: 21 },
  stampede: { text: "All other players discard a BANG! or lose 1 life point.", box: [13, 73, 74, 20], size: 21 },
  standoff: { text: "A target player discards a BANG!, then you, etc. First player failing to discard a BANG! loses 1 life point.", box: [12, 71.5, 76, 20], size: 17.75 },
  gr_shot: { text: "A player of your choice (even you) regains 1 life point.", box: [12, 69, 76, 15.5], size: 18.5 },
  gr_bottle: { text: "May be played as Panico!, Birra or BANG!. It is not a Panico!, a Birra or a BANG! card: a BANG! played with it does not count towards your one BANG! per turn.", box: [9, 68.5, 70, 22], size: 14 },
  gr_pardner: { text: "May be played as General Store, Duello! or Cat Balou.", box: [12, 69, 76, 15.5], size: 19.25 },
  gr_corsa: { text: "Your turn ends. Regain all of your life points, then play another turn.", box: [12, 69, 76, 15.5], size: 18.5 },
  gr_gun_belt: { text: "Your hand size limit at the end of your turn is 8.", box: [12, 69, 76, 15.5], size: 21 },
  gr_calumet: { text: "Cards of Diamonds played by the other players have no effect on you. This equipment has no effect during a Duello!", box: [9, 68.5, 70, 22], size: 16.5 },
  gr_horseshoe: { text: "Each time you “draw!”, flip one additional card and choose the result.", box: [12, 69, 76, 15.5], size: 18.5 },
  gr_pickaxe: { text: "During phase 1 of your turn, draw 1 additional card.", box: [12, 69, 76, 15.5], size: 18.5 },
  gr_wanted: { text: "Play on any player. Whoever eliminates that player draws 2 cards and takes 1 gold nugget.", box: [9, 68.5, 70, 22], size: 19.75 },
  gr_gold_pan: { text: "Pay 1 gold nugget to draw 1 card from the deck. You may use this ability up to 2 times per turn.", box: [9, 68.5, 70, 22], size: 18.75 },
  gr_boots: { text: "Each time you lose 1 life point, draw 1 card from the deck. Does not apply to the last life point you lose.", box: [9, 68.5, 70, 22], size: 18.25 },
  gr_lucky_charm: { text: "Each time you lose 1 life point, take 1 gold nugget from the heap. Does not apply to the last life point you lose.", box: [9, 68.5, 70, 22], size: 16.25 },
  gr_union_pacific: { text: "Draw 4 cards from the deck.", box: [12, 69, 76, 15.5], size: 21 },
  gr_rucksack: { text: "Pay 2 gold nuggets to regain 1 life point. May be used out of turn when you are losing your last life point.", box: [9, 68.5, 70, 22], size: 17.25 },
};

export const CHARACTER_TEXTS: Record<string, PrintedText> = {
  bart_cassidy: { text: "Each time he is hit, he draws a card.", box: [13, 61.5, 74, 31], size: 21 },
  black_jack: { text: "He shows the second card he draws. On Heart or Diamonds, he draws one more card.", box: [13, 61.5, 74, 31], size: 21 },
  calamity_janet: { text: "She can use BANG! cards as Mancato! cards and vice versa.", box: [13, 61.5, 74, 31], size: 21 },
  el_gringo: { text: "Each time he is hit by a player, he draws a card from the hand of that player.", box: [13, 61.5, 74, 31], size: 21 },
  jesse_jones: { text: "He may draw his first card from the hand of a player.", box: [13, 61.5, 74, 31], size: 21 },
  jourdonnais: { text: "Whenever he is the target of a BANG!, he may “draw!”: on a Heart, he is missed.", box: [13, 61.5, 74, 31], size: 21 },
  kit_carlson: { text: "He looks at the top three cards of the deck and chooses the 2 to draw.", box: [13, 61.5, 74, 31], size: 21 },
  lucky_duke: { text: "Each time he “draws!”, he flips the top two cards and chooses one.", box: [13, 61.5, 74, 31], size: 21 },
  paul_regret: { text: "All players see him at a distance increased by 1.", box: [13, 61.5, 74, 31], size: 21 },
  pedro_ramirez: { text: "He may draw his first card from the discard pile.", box: [13, 61.5, 74, 31], size: 21 },
  rose_doolan: { text: "She sees all players at a distance decreased by 1.", box: [13, 61.5, 74, 31], size: 21 },
  sid_ketchum: { text: "He may discard 2 cards to regain one life point.", box: [13, 61.5, 74, 31], size: 21 },
  slab_the_killer: { text: "Players need 2 Mancato! cards to cancel his BANG! card.", box: [13, 61.5, 74, 31], size: 21 },
  suzy_lafayette: { text: "As soon as she has no cards in hand, she draws a card.", box: [13, 61.5, 74, 31], size: 21 },
  vulture_sam: { text: "Whenever a player is eliminated from play, he takes in hand all the cards of that player.", box: [13, 61.5, 74, 31], size: 21 },
  chuck_wengam: { text: "During his turn, he may choose to lose 1 life point to draw 2 cards.", box: [13, 61.5, 74, 31], size: 21 },
  doc_holyday: { text: "During his turn, he may discard once 2 cards from the hand to shoot a BANG!", box: [13, 61.5, 74, 31], size: 21 },
  jose_delgado: { text: "Twice in his turn, he may discard a blue card from the hand to draw 2 cards.", box: [13, 61.5, 74, 31], size: 21 },
  pat_brennan: { text: "He may draw only one card in play in front of any one player.", box: [13, 61.5, 74, 31], size: 21 },
  vera_custer: { text: "For one whole round, she gains the same ability of another character in play of her choice.", box: [13, 61.5, 74, 31], size: 21 },
  don_bell: { text: "At the end of his turn, he “draws!”: on Hearts or Diamonds, he plays an extra turn.", box: [13, 61.5, 74, 31], size: 21 },
  dutch_will: { text: "He draws 2 cards, discards 1, and takes 1 gold nugget.", box: [13, 61.5, 74, 31], size: 21 },
  jacky_murieta: { text: "During his turn, he may pay 2 gold nuggets to shoot 1 extra BANG!.", box: [13, 61.5, 74, 31], size: 21 },
  josh_mccloud: { text: "He may draw the top equipment from the deck by paying 2 gold nuggets. He may draw it only during his turn; if he draws a black-bordered equipment card he already has, he must discard it.", box: [13, 61.5, 74, 31], size: 15.75 },
  madam_yto: { text: "Each time a Birra card is played, she draws 1 card from the deck.", box: [13, 61.5, 74, 31], size: 21 },
  pretty_luzena: { text: "Once per turn, she may buy 1 equipment at a cost reduced by 1 gold nugget.", box: [13, 61.5, 74, 31], size: 21 },
  raddie_snake: { text: "During his turn, he may discard 1 gold nugget to draw 1 card from the deck (up to 2 times).", box: [13, 61.5, 74, 31], size: 21 },
  simeon_picos: { text: "Each time he loses 1 life point, he takes 1 gold nugget.", box: [13, 61.5, 74, 31], size: 21 },
  willy_the_kid: { text: "He can play any number of BANG! cards.", box: [13, 61.5, 74, 31], size: 21 },
  legend_bart_cassidy: { text: "If you are hit, draw 2 cards.", box: [13, 61.5, 74, 31], size: 21 },
  legend_black_jack: { text: "You may flip cards until their sum is higher than 21. Draw all those cards.", box: [13, 61.5, 74, 31], size: 21 },
  legend_calamity_janet: { text: "Each of your cards counts as a BANG! or Mancato!", box: [13, 61.5, 74, 31], size: 21 },
  legend_el_gringo: { text: "If you are hit by a player, draw 1 card from their hand and the card that hit you.", box: [13, 61.5, 74, 31], size: 21 },
  legend_jesse_jones: { text: "Look at any player’s hand, draw 1 card from there, then draw 1 from the deck.", box: [13, 61.5, 74, 31], size: 21 },
  legend_jourdonnais: { text: "If you are the target of a brown card, you may “Draw!”: J, Q, K, A = ignore the card.", box: [13, 61.5, 74, 31], size: 21 },
  legend_kit_carlson: { text: "Draw 3 cards. You may give 1 of them to any other player.", box: [13, 61.5, 74, 31], size: 21 },
  legend_lucky_duke: { text: "If a card requires a “Draw!”, you flip 2 cards and choose 1 to use. If it is your turn, draw the chosen card.", box: [13, 61.5, 74, 31], size: 21 },
  legend_paul_regret: { text: "Others see you at distance +1. To play a BANG! against you, a player must discard an extra card from their hand.", box: [13, 61.5, 74, 31], size: 20 },
  legend_pedro_ramirez: { text: "Draw 2 cards plus the top card from the discard pile.", box: [13, 61.5, 74, 31], size: 21 },
  legend_rose_doolan: { text: "You may see all other players at distance 1. Once during your turn, you may discard one of your blue cards, in hand or in play, as a Panico!", box: [13, 61.5, 74, 31], size: 18.5 },
  legend_sid_ketchum: { text: "You may discard 2 cards to gain 1 life point. Once during your turn, if you gain 1 life point, you may shoot a free BANG!", box: [13, 61.5, 74, 31], size: 21 },
  legend_slab_the_killer: { text: "Your BANG! cannot be canceled. If you claim a Feat, you may remove even a player’s last life point.", box: [13, 61.5, 74, 31], size: 21 },
  legend_suzy_lafayette: { text: "If you have less than 2 cards in hand, draw until you are back to 2 cards.", box: [13, 61.5, 74, 31], size: 21 },
  legend_vulture_sam: { text: "If a player is eliminated, take in hand all of their cards. If you are eliminated, stay in play with 4 life points, but return to the normal side.", box: [13, 61.5, 74, 31], size: 18.5 },
  legend_willy_the_kid: { text: "You may play any number of BANG! cards. Instead of claiming a Feat, you may shoot a free BANG!", box: [13, 61.5, 74, 31], size: 21 },
};
