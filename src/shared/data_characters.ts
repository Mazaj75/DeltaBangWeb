// Characters, ported from game/scripts/core/character_db.gd.
export interface CharacterInfo { name: string; hp: number; text: string; legend?: string }

export const CHARACTER_DATA: Record<string, CharacterInfo> = {
  "bart_cassidy": {
    "name": "Bart Cassidy",
    "hp": 4,
    "text": "Each time he loses a life point, he immediately draws a card from the deck."
  },
  "black_jack": {
    "name": "Black Jack",
    "hp": 4,
    "text": "During phase 1 of his turn, he must show the second card he draws: if it's Heart or Diamonds (just like a 'draw!'), he draws one additional card (without revealing it)."
  },
  "calamity_janet": {
    "name": "Calamity Janet",
    "hp": 4,
    "text": "She can use BANG! cards as Mancato! cards and vice versa. If she plays a Mancato! as a BANG! , she cannot play another BANG! card that turn (unless she has a Volcanic in play)."
  },
  "el_gringo": {
    "name": "El Gringo",
    "hp": 3,
    "text": "Each time he loses a life point due to a card played by another player, he draws a random card from the hands of that player (one card for each life point). If that player has no more cards, too bad!, he does not draw. Note that Dynamite damages are not caused by any player."
  },
  "jesse_jones": {
    "name": "Jesse Jones",
    "hp": 4,
    "text": "During phase 1 of his turn, he may choose to draw the first card from the deck, or randomly from the hand of any other player. Then he draws the second card from the deck."
  },
  "jourdonnais": {
    "name": "Jourdonnais",
    "hp": 4,
    "text": "He is considered to have a Barrel in play at all times; he can 'draw!' when he is the target of a BANG! , and on a Heart he is missed. If he has another real Barrel card in play, he can count both of them, giving him two chances to cancel the BANG! before playing a Mancato! ."
  },
  "kit_carlson": {
    "name": "Kit Carlson",
    "hp": 4,
    "text": "During phase 1 of his turn, he looks at the top three cards of the deck: he chooses 2 to draw, and puts the other one back on the top of the deck, face down."
  },
  "lucky_duke": {
    "name": "Lucky Duke",
    "hp": 4,
    "text": "Each time he is required to 'draw!', he flips the top two cards from the deck, and chooses the result he prefers. Discard both cards afterwards."
  },
  "paul_regret": {
    "name": "Paul Regret",
    "hp": 3,
    "text": "He is considered to have a Mustang in play at all times; all other players must add 1 to the distance to him. If he has another real Mustang in play, he can count both of them, increasing all distances to him by a total of 2."
  },
  "pedro_ramirez": {
    "name": "Pedro Ramirez",
    "hp": 4,
    "text": "During phase 1 of his turn, he may choose to draw the first card from the top of the discard pile or from the deck. Then, he draws the second card from the deck."
  },
  "rose_doolan": {
    "name": "Rose Doolan",
    "hp": 4,
    "text": "She is considered to have a Mirino in play at all times; she sees the other players at a distance decreased by 1. If she has another real Mirino in play, she can count both of them, reducing her distance to all other players by a total of 2."
  },
  "sid_ketchum": {
    "name": "Sid Ketchum",
    "hp": 4,
    "text": "At any time, he may discard 2 cards from his hand to regain one life point. If he is willing and able, he can use this ability more than once at a time. But remember: you cannot have more life points than your starting amount!"
  },
  "slab_the_killer": {
    "name": "Slab the Killer",
    "hp": 4,
    "text": "Players trying to cancel his BANG! cards need to play 2 Mancato! . The Barrel effect, if successfully used, only counts as one Mancato! ."
  },
  "suzy_lafayette": {
    "name": "Suzy Lafayette",
    "hp": 4,
    "text": "As soon as she has no cards in her hand, she draws a card from the draw pile."
  },
  "vulture_sam": {
    "name": "Vulture Sam",
    "hp": 4,
    "text": "Whenever a character is eliminated from the game, Sam takes all the cards that player had in his hand and in play, and adds them to his hand."
  },
  "apache_kid": {
    "name": "Apache Kid",
    "hp": 3,
    "text": "He is unaffected by cards from the suit of Diamonds played by the other players. During a Duello!, his ability does not work."
  },
  "belle_star": {
    "name": "Belle Star",
    "hp": 4,
    "text": "During her turn, no card in front of any other player has any effect. This applies both to the blue- as well as to the green-bordered cards."
  },
  "bill_noface": {
    "name": "Bill Noface",
    "hp": 4,
    "text": "During phase 1 of his turn, he draws 1 card, plus 1 card for each injury (lost life point) he currently suffers. So, if he is at full life, he draws 1 card; with one life point less, he draws 2 cards; with two life points less, he draws 3 cards, and so forth."
  },
  "elena_fuente": {
    "name": "Elena Fuente",
    "hp": 3,
    "text": "She can use any card in her hand as a Mancato!."
  },
  "greg_digger": {
    "name": "Greg Digger",
    "hp": 4,
    "text": "Each time another character is eliminated, he regains 2 life points. As usual, he cannot exceed his initial number of life points in this way."
  },
  "herb_hunter": {
    "name": "Herb Hunter",
    "hp": 4,
    "text": "Each time another character is eliminated, he draws 2 extra cards from the deck. So, if he kills an Outlaw himself, he draws 5 cards."
  },
  "molly_stark": {
    "name": "Molly Stark",
    "hp": 4,
    "text": "Each time she plays or voluntarily discards a Mancato!, Birra, or BANG! card when it is not her turn, she draws one card from the deck. If she discards a BANG! during a Duello!, she does not draw her replacement cards until the end of the Duello!, when she would draw one card for each BANG! she used during the Duello! Cards that she is forced to discard due to cards like Cat Balou, Brawl, or Can-Can are not considered voluntarily discarded!"
  },
  "pixie_pete": {
    "name": "Pixie Pete",
    "hp": 3,
    "text": "During phase 1 of his turn, he draws 3 cards instead of 2."
  },
  "sean_mallory": {
    "name": "Sean Mallory",
    "hp": 3,
    "text": "In phase 3 of his turn, he can hold up to 10 cards in his hand. He does not have to discard any cards if he has more cards than the number of life points he has left, but less than 11."
  },
  "tequila_joe": {
    "name": "Tequila Joe",
    "hp": 4,
    "text": "Each time he plays a Birra, he regains 2 life points instead of 1. He only regains 1 life point from similar cards like Saloon, Tequila, or Canteen."
  },
  "chuck_wengam": {
    "name": "Chuck Wengam",
    "hp": 4,
    "text": "During his turn, he can choose to lose 1 life point to draw 2 cards from the deck. He may also use this ability more than once in the same turn; however, he cannot choose to lose his last life point this way."
  },
  "doc_holyday": {
    "name": "Doc Holyday",
    "hp": 4,
    "text": "Once during his turn, he can discard any two cards from his hand for the effect of a BANG! against a player within range of his weapon. This ability does not count towards his limit of one BANG! card per turn. To hit Apache Kid in this way, at least one of the two discarded cards must not be a Diamond."
  },
  "jose_delgado": {
    "name": "Jose Delgado",
    "hp": 4,
    "text": "During his turn he can discard a blue-bordered card from his hand to draw 2 cards from the deck. He may use this ability twice per turn."
  },
  "pat_brennan": {
    "name": "Pat Brennan",
    "hp": 4,
    "text": "During phase 1 of his turn, he may choose to draw the usual two cards from the deck, or, instead draw one card (and this one card only) from in play and add it to his hand. The card can be in front of any player, and can be either a blue-bordered card or a green-bordered card."
  },
  "vera_custer": {
    "name": "Vera Custer",
    "hp": 3,
    "text": "At the beginning of her turn, before drawing any cards (in phase 1), she chooses any other character still in play. Until her next turn, she has the same ability as that character."
  },
  "don_bell": {
    "name": "Don Bell",
    "hp": 4,
    "text": "At the end of his turn, he \"draws!\": on Hearts or Diamonds, he plays an extra turn."
  },
  "dutch_will": {
    "name": "Dutch Will",
    "hp": 4,
    "text": "He draws 2 cards, discards 1, and takes 1 gold nugget."
  },
  "jacky_murieta": {
    "name": "Jacky Murieta",
    "hp": 4,
    "text": "During his turn, he may pay 2 gold nuggets to shoot 1 extra BANG!."
  },
  "josh_mccloud": {
    "name": "Josh McCloud",
    "hp": 4,
    "text": "He may draw the top equipment from the deck by paying 2 gold nuggets. He may draw it only during his turn; if he draws a black-bordered equipment card he already has, he must discard it."
  },
  "madam_yto": {
    "name": "Madam Yto",
    "hp": 4,
    "text": "Each time a Birra card is played, she draws 1 card from the deck."
  },
  "pretty_luzena": {
    "name": "Pretty Luzena",
    "hp": 4,
    "text": "Once per turn, she may buy 1 equipment at a cost reduced by 1 gold nugget."
  },
  "raddie_snake": {
    "name": "Raddie Snake",
    "hp": 4,
    "text": "During his turn, he may discard 1 gold nugget to draw 1 card from the deck (up to 2 times)."
  },
  "simeon_picos": {
    "name": "Simeon Picos",
    "hp": 4,
    "text": "Each time he loses 1 life point, he takes 1 gold nugget."
  },
  "willy_the_kid": {
    "name": "Willy the Kid",
    "hp": 4,
    "text": "He can play any number of BANG! cards during his turn."
  },
  "big_spencer": {"name": "Big Spencer", "hp": 9, "text": "He starts the game with 5 cards. He can't play Mancato! cards."},
  "flint_westwood": {"name": "Flint Westwood", "hp": 4, "text": "Once during his turn, he may trade a card from his hand for 2 cards at random from the hand of another player."},
  "gary_looter": {"name": "Gary Looter", "hp": 5, "text": "He draws all the excess cards discarded by the other players at the end of their turn."},
  "greygory_deck": {"name": "Greygory Deck", "hp": 4, "text": "At the start of his turn, he may draw 2 base game characters at random. He has all their abilities."},
  "john_pain": {"name": "John Pain", "hp": 4, "text": "If he has fewer than 6 cards in hand, each time any player \"draws!\", he adds the card just drawn to his hand."},
  "lee_van_kliff": {"name": "Lee Van Kliff", "hp": 4, "text": "During his turn, he may discard a BANG! card to repeat the effect of a brown card he has just played."},
  "teren_kill": {"name": "Teren Kill", "hp": 3, "text": "Each time he would be eliminated, he \"draws!\". If it isn't Spades, he stays at 1 life point and draws 1 card."},
  "youl_grinner": {"name": "Youl Grinner", "hp": 4, "text": "Before drawing, each player with more cards in hand than him must give him one card of their choice."},
  "black_flower": {"name": "Black Flower", "hp": 4, "text": "Once during her turn, she may shoot an extra BANG! using a card of Clubs."},
  "colorado_bill": {"name": "Colorado Bill", "hp": 4, "text": "Each time he plays a BANG! card, he \"draws!\": on Spades, the shot can't be avoided."},
  "der_spot": {"name": "Der Spot Burst Ringer", "hp": 4, "text": "Once during his turn, he may use a BANG! card as a Gatling!."},
  "evelyn_shebang": {"name": "Evelyn Shebang", "hp": 4, "text": "She may give up cards in her draw phase. For each one, she shoots a BANG! at a different target within her range."},
  "henry_block": {"name": "Henry Block", "hp": 4, "text": "Any player who draws or discards one of Henry's cards, in hand or in play, is the target of a BANG!."},
  "lemonade_jim": {"name": "Lemonade Jim", "hp": 4, "text": "Each time another player plays a Birra, he may discard any card from his hand to regain 1 life point."},
  "mick_defender": {"name": "Mick Defender", "hp": 4, "text": "If he is a target of a brown card other than a BANG! card, he may use a Mancato! card to avoid it."},
  "tuco_franziskaner": {"name": "Tuco Franziskaner", "hp": 5, "text": "In his draw phase, if he has no blue cards in play, he draws 2 extra cards."},
  "al_preacher": {"name": "Al Preacher", "hp": 4, "text": "When another player plays a blue or orange card, he may pay 2 Loads to draw 1 card."},
  "bass_greeves": {"name": "Bass Greeves", "hp": 4, "text": "Once during his turn, he may discard 1 card from his hand to add 2 Loads to one of his cards or to himself."},
  "bloody_mary": {"name": "Bloody Mary", "hp": 4, "text": "Each time one of her BANG! cards is canceled, she draws 1 card."},
  "frankie_canton": {"name": "Frankie Canton", "hp": 4, "text": "Once during his turn, he may take 1 Load from any card and move it here."},
  "julie_cutter": {"name": "Julie Cutter", "hp": 4, "text": "Each time a player makes her lose life points, she \"draws!\": on Hearts or Diamonds, that player is the target of a BANG!."},
  "mexicali_kid": {"name": "Mexicali Kid", "hp": 4, "text": "Once during his turn, he may pay 2 Loads to shoot an extra BANG! (no card required)."},
  "ms_abigail": {"name": "Ms. Abigail", "hp": 4, "text": "She may ignore brown cards of value J, Q, K and A if she is the only target."},
  "red_ringo": {"name": "Red Ringo", "hp": 5, "text": "He starts with 4 Loads. Once during his turn, he may move up to 2 Loads from here to his cards."},
  "benny_brawler": {"name": "Benny Brawler", "hp": 4, "text": "During his turn, he may take any number of Railcars from the train, paying for each."},
  "evan_babbit": {"name": "Evan Babbit", "hp": 4, "text": "When he is the target of a BANG! card, he may discard a card of the same suit to turn it on another player at distance 1 from him."},
  "jimmy_texas": {"name": "Jimmy Texas", "hp": 4, "text": "At the end of his turn, he draws 1 card."},
  "manuelita": {"name": "Manuelita", "hp": 4, "text": "Each time the train reaches the End of the Line, she draws 2 cards."},
  "sancho": {"name": "Sancho", "hp": 3, "text": "Once during his turn, he may take 1 Railcar from the train for free."},
  "sgt_blaze": {"name": "Sgt. Blaze", "hp": 5, "text": "When he targets several players with a card or an effect, he may exempt one of them."},
  "shade_oconnor": {"name": "Shade O'Connor", "hp": 4, "text": "Each time the train advances out of his turn, he may discard 1 card from his hand to draw 1 card."},
  "zippy_roy": {"name": "Zippy Roy", "hp": 5, "text": "Once during his turn, he may advance the train 1 Station."},
};

/** Bang! Legends: "text" is the normal side (A), "legend" the legend side (B). */
export const LEGEND_CHARACTER_DATA: Record<string, CharacterInfo> = {
  "legend_bart_cassidy": {
    "name": "Bart Cassidy",
    "hp": 4,
    "text": "If you are hit, draw 2 cards.",
    "legend": ""
  },
  "legend_black_jack": {
    "name": "Black Jack",
    "hp": 4,
    "text": "You may flip cards until their sum is higher than 21. Draw all those cards.",
    "legend": "For the sum of values, royalty (J, Q, K) are worth 10 and aces 11. If you score 21, you can reveal 1 more card before drawing all of them."
  },
  "legend_calamity_janet": {
    "name": "Calamity Janet",
    "hp": 4,
    "text": "Each of your cards counts as a BANG! or Mancato!",
    "legend": ""
  },
  "legend_el_gringo": {
    "name": "El Gringo",
    "hp": 3,
    "text": "If you are hit by a player, draw 1 card from their hand and the card that hit you.",
    "legend": "Your ability triggers even when a Feat is claimed and forces you to lose a life point. In this case, only draw the card from the player who hit you."
  },
  "legend_jesse_jones": {
    "name": "Jesse Jones",
    "hp": 4,
    "text": "Look at any player's hand, draw 1 card from there, then draw 1 from the deck.",
    "legend": ""
  },
  "legend_jourdonnais": {
    "name": "Jourdonnais",
    "hp": 4,
    "text": "If you are the target of a brown card, you may \"Draw!\": J, Q, K, A = ignore the card.",
    "legend": "You may use your ability even against Indiani!, Gatling!, Cat Balou, Panico!, etc."
  },
  "legend_kit_carlson": {
    "name": "Kit Carlson",
    "hp": 4,
    "text": "Draw 3 cards. You may give 1 of them to any other player.",
    "legend": ""
  },
  "legend_lucky_duke": {
    "name": "Lucky Duke",
    "hp": 4,
    "text": "If a card requires a \"Draw!\", you flip 2 cards and choose 1 to use. If it is your turn, draw the chosen card.",
    "legend": "Your ability does not work with other character abilities (for example: Jourdonnais), but works any time a player wants to or should \"Draw!\" because of a card. If this happens during your turn, draw the card used to resolve the \"Draw!\" only after resolving any effect caused by the \"Draw!\"."
  },
  "legend_paul_regret": {
    "name": "Paul Regret",
    "hp": 3,
    "text": "Others see you at distance +1. To play a BANG! against you, a player must discard an extra card from their hand.",
    "legend": "Legendary Rose Doolan ignores distance, so she sees you at distance 1."
  },
  "legend_pedro_ramirez": {
    "name": "Pedro Ramirez",
    "hp": 4,
    "text": "Draw 2 cards plus the top card from the discard pile.",
    "legend": ""
  },
  "legend_rose_doolan": {
    "name": "Rose Doolan",
    "hp": 4,
    "text": "You may see all other players at distance 1. Once during your turn, you may discard one of your blue cards, in hand or in play, as a Panico!",
    "legend": "Your ability works even with other cards (Mustang, Mirino, etc.) and other character abilities (for example: Paul Regret)."
  },
  "legend_sid_ketchum": {
    "name": "Sid Ketchum",
    "hp": 4,
    "text": "You may discard 2 cards to gain 1 life point. Once during your turn, if you gain 1 life point, you may shoot a free BANG!",
    "legend": "You don't need a BANG! card to shoot the free BANG! It doesn't matter how you regained the life point (using your ability, a Birra, or anything else)."
  },
  "legend_slab_the_killer": {
    "name": "Slab the Killer",
    "hp": 4,
    "text": "Your BANG! cannot be canceled. If you claim a Feat, you may remove even a player's last life point.",
    "legend": "If you try to force a player to lose their last life point (either with a BANG! or by claiming a Feat), that player can play a Birra to remain in the game (as usual, except when only 2 players are left)."
  },
  "legend_suzy_lafayette": {
    "name": "Suzy Lafayette",
    "hp": 4,
    "text": "If you have less than 2 cards in hand, draw until you are back to 2 cards.",
    "legend": ""
  },
  "legend_vulture_sam": {
    "name": "Vulture Sam",
    "hp": 4,
    "text": "If a player is eliminated, take in hand all of their cards. If you are eliminated, stay in play with 4 life points, but return to the normal side.",
    "legend": "You stay in play without Fame tokens, so you cannot become a Legend again. If you are the Sheriff, you do not get the extra life point given by your role."
  },
  "legend_willy_the_kid": {
    "name": "Willy the Kid",
    "hp": 4,
    "text": "You may play any number of BANG! cards. Instead of claiming a Feat, you may shoot a free BANG!",
    "legend": "You don't need a BANG! card to shoot the free BANG! You may choose to shoot the free BANG! or claim a Feat, never both."
  }
};
