// Card catalogue, ported from game/scripts/core/card_db.gd (names, rules text, copies, ranges, gold costs).
// Generated from the Godot source; edit card_db.gd and regenerate, or edit here and keep both in step.
import type { CardInfo } from "./cards";

export const CARD_DATA: Record<string, CardInfo> = {
  "shot": {
    "name": "Bang!",
    "type": "action",
    "targeting": "in_range",
    "copies": 25,
    "text": "BANG! cards are the main method to reduce other players' life points. If you want to play a BANG! card to hit one of the players, determine: a) what the distance to that player is; and b) if your weapon is capable of reaching that distance."
  },
  "dodge": {
    "name": "Mancato!",
    "type": "action",
    "targeting": "none",
    "copies": 12,
    "text": "Mancato! If you are hit by a BANG! you may immediately play a Mancato! - even though it is not your turn! - to cancel the shot. If you do not, you lose one life point (discard a bullet). Discarded bullet go into a pile in the middle of the table. If you have no more bullets left, i.e. you lose your last life point, you are out of the game , unless you play immediately a Birra (see next paragraph). You can only cancel shots aimed at you. The BANG! card is discarded, even when cancelled."
  },
  "tonic": {
    "name": "Birra",
    "type": "action",
    "targeting": "none",
    "copies": 6,
    "text": "Birra This card lets you regain one life point – take a bullet from the pile. You cannot gain more life points than your starting amount! The Birra cannot be used to help other players. The Birra can be played in two ways: • as usual, during your turn; • out of turn, but only if you have just received a hit that is lethal (i.e. a hit that takes away your last life point), and not if you are simply hit. Birra has no effect if there are only 2 players left in the game; in other words, if you play a Birra you do not gain any life point."
  },
  "saloon": {
    "name": "Saloon",
    "type": "action",
    "targeting": "none",
    "copies": 1,
    "text": "Cards with symbols on two lines have two simultaneous effects, one for each line. Here symbols say: 'Regain one life point', and this applies to 'All the other players', and on the next line: '[You] regain one life point'. The overall effect is that all players in play regain one life point . You cannot play a Saloon out of turn when you are losing your last life point: the Saloon is not a Birra !"
  },
  "stagecoach": {
    "name": "Diligenza",
    "type": "action",
    "targeting": "none",
    "copies": 2,
    "text": "Diligenza Draw two cards from the top of the deck"
  },
  "wagon": {
    "name": "Wells Fargo",
    "type": "action",
    "targeting": "none",
    "copies": 1,
    "text": "Draw three cards from the top of the deck"
  },
  "heist": {
    "name": "Panico!",
    "type": "action",
    "targeting": "adjacent",
    "copies": 4,
    "text": "Panico! The symbols state: 'Draw a card' from 'a player at distance 1'. Remember that this distance is not modified by weapons, but only by cards such as Mustang and/or Mirino ."
  },
  "sabotage": {
    "name": "Cat Balou",
    "type": "action",
    "targeting": "any_other",
    "copies": 4,
    "text": "Force 'any one player' to 'discard a card', regardless of the distance."
  },
  "standoff": {
    "name": "Duello!",
    "type": "action",
    "targeting": "any_other",
    "copies": 3,
    "text": "Duello! With this card you can challenge any other player (staring him in the eyes!), regardless of the distance. The challenged player may discard a BANG! card (even though it is not his turn!). If he does, you may discard a BANG! card, and so on: the first player failing to discard a BANG! card loses one life point , and the duel is over. You cannot play Mancato! or use the Barrel during a duel. The Duello! is not a BANG! card. BANG! cards discarded during a Duello! are not accounted towards the 'one BANG! card' limitation."
  },
  "stampede": {
    "name": "Indiani!",
    "type": "action",
    "targeting": "none",
    "copies": 2,
    "text": "Indiani! Each player, excluding the one who played this card, may discard a BANG! card, or lose one life point. Neither Mancato! nor Barrel have effect in this case."
  },
  "volley": {
    "name": "Gatling!",
    "type": "action",
    "targeting": "none",
    "copies": 1,
    "text": "The Gatling! shoots 'a BANG!' to 'all the other players', regardless of the distance. Even though the Gatling! shoots a BANG! to all the other players, it is not considered a BANG! card . During your turn you can play any number of Gatling! , but only one BANG! card."
  },
  "emporio": {
    "name": "General Store",
    "type": "action",
    "targeting": "none",
    "copies": 2,
    "text": "General Store When you play this card, turn as many cards from the deck face up as the players still playing. Starting with you and proceeding clockwise, each player chooses one of those cards and puts it in his hands."
  },
  "mustang": {
    "name": "Mustang",
    "type": "equipment",
    "targeting": "none",
    "copies": 2,
    "text": "When you have a Mustang horse in play the distance between other players and you is increased by 1. However, you still see the other players at the normal distance."
  },
  "scope": {
    "name": "Mirino",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Mirino When you have a Mirino in play, you see all the other players at a distance decreased by 1. However, other players still see you at the normal distance. Distances less than 1 are considered to be 1."
  },
  "barrel": {
    "name": "Barrel",
    "type": "equipment",
    "targeting": "none",
    "copies": 2,
    "text": "Barrel The Barrel allows you to 'draw!' when you are the target of a BANG!: - if you draw a Heart card, the shot misses you (just like if you played a Mancato! card); - otherwise nothing happens."
  },
  "dynamite": {
    "name": "Dynamite",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Dynamite Play this card in front of you: the Dynamite will stay there for a whole turn. When you start your next turn (you have the Dynamite already in play), before the first phase you must 'draw!': - if you draw a card showing Spades and a number between 2 and 9, the Dynamite explodes! Discard it and lose 3 life points; - otherwise, pass the Dynamite to the player on your left (who will 'draw!' on his turn, etc.). Players keep passing the Dynamite around until it explodes, with the effect explained above, or it is drawn or discarded by a Panico! or a Cat Balou . If you have both the Dynamite and a Jail in play, check the Dynamite first. If you are damaged (or even eliminated!) by a Dynamite , this damage is not considered to be caused by any player."
  },
  "jail": {
    "name": "Jail",
    "type": "equipment",
    "targeting": "any_other",
    "copies": 3,
    "text": "Jail Play this card in front of any player regardless of the distance: you put him in jail! If you are in jail, you must 'draw!' before the beginning of your turn: - if you draw a Heart card, you escape from jail: discard the Jail , and continue your turn as normal; - otherwise discard the Jail and skip your turn. If you are in Jail you remain a possible target for BANG! cards and can still play response cards (e.g. Mancato! and Birra ) out of your turn, if necessary. Jail cannot be played on the Sheriff ."
  },
  "repeater": {
    "name": "Volcanic",
    "type": "weapon",
    "targeting": "none",
    "copies": 2,
    "range": 1,
    "text": "with this card in play you may play any number of BANG! cards during your turn. These BANG! cards can be aimed at the same or different targets, but are limited to a distance of 1."
  },
  "carbine": {
    "name": "Schofield",
    "type": "weapon",
    "targeting": "none",
    "copies": 3,
    "range": 2,
    "text": ""
  },
  "rifle": {
    "name": "Remington",
    "type": "weapon",
    "targeting": "none",
    "copies": 1,
    "range": 3,
    "text": ""
  },
  "revolver_carbine": {
    "name": "Rev. Carabine",
    "type": "weapon",
    "targeting": "none",
    "copies": 1,
    "range": 4,
    "text": ""
  },
  "sombrero": {
    "name": "Sombrero",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Green-bordered: starting with the next turn, you can discard it to play a Mancato!. Only it can be used out of turn."
  },
  "derringer": {
    "name": "Derringer",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Green-bordered: starting with the next turn, you can discard it to cause a BANG! on a player at distance 1, and draw a card."
  },
  "hideout": {
    "name": "Hideout",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Others view you at distance +1."
  },
  "binocular": {
    "name": "Binocular",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "You view others at distance -1."
  },
  "pony_express": {
    "name": "Pony Express",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "You can discard this card to draw 3 cards from the top of the deck."
  },
  "bible": {
    "name": "Bible",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Green-bordered: starting with the next turn, you can discard it and another card to play a Mancato!."
  },
  "schivata": {
    "name": "Dodge",
    "type": "action",
    "targeting": "none",
    "copies": 2,
    "text": "Discard it and another card to play a Mancato! when you are shot at."
  },
  "howitzer": {
    "name": "Howitzer",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "BANG! for everyone: every other player plays a Mancato! or loses 1 health, regardless of distance. Not a BANG! card."
  },
  "canteen": {
    "name": "Canteen",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Green-bordered: starting with the next turn, you can discard it to regain 1 life point. Not out of turn, like Saloon and Tequila."
  },
  "ten_gallon_hat": {
    "name": "Ten Gallon Hat",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Green-bordered: starting with the next turn, you can discard it to play a Mancato!. Only it can be used out of turn."
  },
  "whisky": {
    "name": "Whisky",
    "type": "action",
    "targeting": "none",
    "copies": 1,
    "text": "Discard another card too. You regain two life points."
  },
  "springfield": {
    "name": "Springfield",
    "type": "action",
    "targeting": "in_range",
    "copies": 1,
    "text": "Discard another card too. Shoot a player within your range: a BANG!, which does not count towards your one BANG! card per turn."
  },
  "conestoga": {
    "name": "Conestoga",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Green-bordered: starting with the next turn, you can discard it to draw a card (from the hand or in play) from any one player, regardless of distance."
  },
  "rag_time": {
    "name": "Rag Time",
    "type": "action",
    "targeting": "any_other",
    "copies": 1,
    "text": "Discard another card too. Draw a card (from the hand or in play) from any one player, regardless of distance."
  },
  "pepperbox": {
    "name": "Pepperbox",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Discard this card to have the effect of a BANG! on a player at a reachable distance."
  },
  "punch": {
    "name": "Punch",
    "type": "action",
    "targeting": "adjacent",
    "copies": 1,
    "text": "Shoot a player at distance 1. Not a BANG! card: it does not count towards your one BANG! per turn."
  },
  "knife": {
    "name": "Knife",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Green-bordered: starting with the next turn, you can discard it to shoot a player at distance 1."
  },
  "buffalo_rifle": {
    "name": "Buffalo Rifle",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Green-bordered: starting with the next turn, you can discard it to shoot a player at any distance."
  },
  "iron_plate": {
    "name": "Iron Plate",
    "type": "equipment",
    "targeting": "none",
    "copies": 2,
    "text": "Green-bordered: starting with the next turn, you can discard it to cancel a BANG! (a Mancato!)."
  },
  "gr_shot": {
    "name": "Shot",
    "type": "action",
    "targeting": "none",
    "copies": 3,
    "cost": 1,
    "text": "A player of your choice (even you) regains 1 life point."
  },
  "gr_bottle": {
    "name": "Bottle",
    "type": "action",
    "targeting": "none",
    "copies": 3,
    "cost": 2,
    "text": "May be played as Panico!, Birra or BANG!. It is not a Panico!, a Birra or a BANG! card: a BANG! played with it does not count towards your one BANG! per turn."
  },
  "gr_pardner": {
    "name": "Pardner",
    "type": "action",
    "targeting": "none",
    "copies": 3,
    "cost": 2,
    "text": "May be played as General Store, Duello! or Cat Balou."
  },
  "gr_corsa": {
    "name": "Gold Rush",
    "type": "action",
    "targeting": "none",
    "copies": 1,
    "cost": 5,
    "text": "Your turn ends. Regain all of your life points, then play another turn."
  },
  "gr_gun_belt": {
    "name": "Gun Belt",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "cost": 2,
    "text": "Your hand size limit at the end of your turn is 8."
  },
  "gr_calumet": {
    "name": "Calumet",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "cost": 3,
    "text": "Cards of Diamonds played by the other players have no effect on you. This equipment has no effect during a Duello!"
  },
  "gr_horseshoe": {
    "name": "Horseshoe",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "cost": 2,
    "text": "Each time you \"draw!\", flip one additional card and choose the result."
  },
  "gr_pickaxe": {
    "name": "Pickaxe",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "cost": 4,
    "text": "During phase 1 of your turn, draw 1 additional card."
  },
  "gr_wanted": {
    "name": "Wanted",
    "type": "equipment",
    "targeting": "any_other",
    "copies": 3,
    "cost": 2,
    "text": "Play on any player. Whoever eliminates that player draws 2 cards and takes 1 gold nugget."
  },
  "gr_gold_pan": {
    "name": "Gold Pan",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "cost": 3,
    "text": "Pay 1 gold nugget to draw 1 card from the deck. You may use this ability up to 2 times per turn."
  },
  "gr_boots": {
    "name": "Boots",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "cost": 3,
    "text": "Each time you lose 1 life point, draw 1 card from the deck. Does not apply to the last life point you lose."
  },
  "gr_lucky_charm": {
    "name": "Lucky Charm",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "cost": 3,
    "text": "Each time you lose 1 life point, take 1 gold nugget from the heap. Does not apply to the last life point you lose."
  },
  "gr_union_pacific": {
    "name": "Union Pacific",
    "type": "action",
    "targeting": "none",
    "copies": 1,
    "cost": 4,
    "text": "Draw 4 cards from the deck."
  },
  "gr_rucksack": {
    "name": "Rucksack",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "cost": 3,
    "text": "Pay 2 gold nuggets to regain 1 life point. May be used out of turn when you are losing your last life point."
  },
  "can_can": {
    "name": "Can Can",
    "type": "equipment",
    "targeting": "none",
    "copies": 1,
    "text": "Force any one player to discard a card (a random one from the hand, or one in front of them), regardless of distance. Green-bordered cards can be removed this way."
  },
  "brawl": {
    "name": "Brawl",
    "type": "action",
    "targeting": "none",
    "copies": 1,
    "text": "Discard another card too. Every other player discards a card, from his hand or from play, chosen by you (you can choose differently for each player)."
  },
  "tequila_card": {
    "name": "Tequila",
    "type": "action",
    "targeting": "any_other",
    "copies": 1,
    "text": "Discard another card too. Any one player (you can choose yourself) regains one life point."
  },
  "long_rifle": {
    "name": "Winchester",
    "type": "weapon",
    "targeting": "none",
    "copies": 1,
    "range": 5,
    "text": ""
  },
  "gr_rhum": {"name": "Rhum", "type": "equipment", "targeting": "none", "copies": 2, "cost": 3, "text": "\"Draw!\" 4 cards: regain 1 life point for each different suit."},
  // The Valley of Shadows
  "aim": {"name": "Aim", "type": "action", "targeting": "in_range", "copies": 1, "text": "Play it together with a BANG! card. If the target is hit, they lose 2 life points."},
  "backfire": {"name": "Backfire", "type": "action", "targeting": "none", "copies": 1, "text": "Counts as a Mancato!. The player who shot you is the target of a BANG!."},
  "bandidos": {"name": "Bandidos", "type": "action", "targeting": "none", "copies": 1, "text": "Each player, you included, chooses: discard 2 cards from hand (or 1, if they have only one), or lose 1 life point."},
  "bounty": {"name": "Bounty", "type": "equipment", "targeting": "any_other", "copies": 1, "text": "Play in front of any player. If that player is hit by a BANG!, the shooter draws 1 card."},
  "escape": {"name": "Escape", "type": "action", "targeting": "none", "copies": 1, "text": "Play it to avoid the effect of a brown card, other than a BANG! card, that includes you as a target."},
  "fanning": {"name": "Fanning", "type": "action", "targeting": "in_range", "copies": 1, "text": "Counts as your one BANG! card this turn. A player of your choice at distance 1 from the target (not you) is also the target of a BANG!."},
  "ghost": {"name": "Ghost", "type": "equipment", "targeting": "eliminated", "copies": 2, "text": "Play on any eliminated player. They are back in the game, but can't gain or lose life points."},
  "last_call": {"name": "Last Call", "type": "action", "targeting": "none", "copies": 1, "text": "Regain 1 life point. It works with only 2 players left, but never out of turn."},
  "lemat": {"name": "Lemat", "type": "weapon", "targeting": "none", "copies": 1, "text": "During your turn, you may use any card in your hand as a BANG! card.", "range": 1},
  "poker": {"name": "Poker", "type": "action", "targeting": "none", "copies": 1, "text": "All other players discard a card from hand, at the same time. If there is no Ace among them, draw up to 2 of those cards."},
  "rattlesnake": {"name": "Rattlesnake", "type": "equipment", "targeting": "any_other", "copies": 1, "text": "Play in front of any player. At the start of their turn, that player \"draws!\": on Spades, they lose 1 life point."},
  "saved": {"name": "Saved!", "type": "action", "targeting": "none", "copies": 1, "text": "Prevent another player from losing 1 life point. If it was their last one, draw 2 cards from their hand or from the deck."},
  "shotgun": {"name": "Shotgun", "type": "weapon", "targeting": "none", "copies": 1, "text": "Each time you wound a player, they must discard a card from their hand.", "range": 1},
  "tomahawk": {"name": "Tomahawk", "type": "action", "targeting": "within_2", "copies": 1, "text": "A BANG! to a player at distance 2 or less. Does not count as your one BANG! card per turn."},
  "tornado": {"name": "Tornado", "type": "action", "targeting": "none", "copies": 1, "text": "Each player discards a card from hand (if possible), then draws 2 cards."},
  // Armed & Dangerous
  "ace_sleeve": {"name": "Ace up the Sleeve", "type": "equipment", "targeting": "none", "copies": 1, "text": "2 Loads: draw 1 card."},
  "bandolier": {"name": "Bandolier", "type": "equipment", "targeting": "none", "copies": 1, "text": "1 Load: once during your turn, you may play one extra BANG! card."},
  "beer_keg": {"name": "Beer Keg", "type": "equipment", "targeting": "none", "copies": 1, "text": "3 Loads: regain 1 life point."},
  "bell_tower": {"name": "Bell Tower", "type": "equipment", "targeting": "none", "copies": 1, "text": "1 Load: you see all players at distance 1 for the next card you play."},
  "big_fifty": {"name": "Big Fifty", "type": "weapon", "targeting": "none", "copies": 1, "text": "1 Load, with a BANG! card: cancel the target's ability and cards in play.", "range": 6},
  "bomb": {"name": "Bomb", "type": "equipment", "targeting": "any_other", "copies": 1, "text": "Play in front of any player. At the start of your turn, \"draw!\". On Hearts or Diamonds: pass the Bomb to anyone. On Spades or Clubs: discard 2 Loads from it. When it is empty, lose 2 life points."},
  "buntline": {"name": "Buntline Special", "type": "weapon", "targeting": "none", "copies": 1, "text": "1 Load, with a BANG! card: if it is canceled, the target must discard a card of their choice from hand.", "range": 2},
  "crate": {"name": "Crate", "type": "equipment", "targeting": "none", "copies": 1, "text": "2 Loads: a Mancato!"},
  "double_barrel": {"name": "Double Barrel", "type": "weapon", "targeting": "none", "copies": 1, "text": "1 Load, with a BANG! card of Diamonds: it can't be canceled.", "range": 1},
  "lock_pick": {"name": "Lock Pick", "type": "equipment", "targeting": "none", "copies": 1, "text": "3 Loads: draw 1 card from the hand of any player."},
  "thunderer": {"name": "Thunderer", "type": "weapon", "targeting": "none", "copies": 1, "text": "1 Load, with a BANG! card: take that BANG! card back in hand.", "range": 3},
  "tumbleweed": {"name": "Tumbleweed", "type": "equipment", "targeting": "none", "copies": 1, "text": "1 Load: make any player repeat a \"draw!\"."},
  "whip": {"name": "Whip", "type": "equipment", "targeting": "none", "copies": 1, "text": "3 Loads: discard any card in play."},
  "nip": {"name": "A Little Nip", "type": "action", "targeting": "none", "copies": 1, "text": "Regain 1 life point. Each 3 Loads: regain 1 more. Never out of turn."},
  "arrow": {"name": "Arrow", "type": "action", "targeting": "any_other", "copies": 1, "text": "The target player discards a BANG! card or loses 1 life point. 1 Load: target one additional, different player."},
  "caravan": {"name": "Caravan", "type": "action", "targeting": "none", "copies": 1, "text": "Draw 2 cards. 2 Loads: draw 1 more."},
  "duck": {"name": "Duck!", "type": "action", "targeting": "none", "copies": 1, "text": "A Mancato!. 2 Loads: take this card back in hand."},
  "flintlock": {"name": "Flintlock", "type": "action", "targeting": "in_range", "copies": 1, "text": "A BANG! to a player within your range. It is not a BANG! card. 2 Loads: if it is canceled, take this card back in hand."},
  "quick_shot": {"name": "Quick Shot", "type": "action", "targeting": "in_range", "copies": 1, "text": "A BANG! to a player within your range. It is not a BANG! card. 1 Load: shoot an additional, different player."},
  "reloading": {"name": "Reloading", "type": "action", "targeting": "none", "copies": 1, "text": "Add 3 Loads to your cards and/or your character."},
  "rust": {"name": "Rust", "type": "action", "targeting": "none", "copies": 1, "text": "All other players move 1 Load from their character and from each of their orange cards to your character."},
  "squaw": {"name": "Squaw", "type": "action", "targeting": "in_play", "copies": 1, "text": "Discard any card in play. 2 Loads: take it in hand instead."},
  // The Great Train Robbery
  "cactus": {"name": "Cactus", "type": "action", "targeting": "none", "copies": 1, "text": "A Mancato!. Then \"draw!\": on Hearts or Diamonds, regain 1 life point."},
  "evaded": {"name": "Evaded!", "type": "action", "targeting": "none", "copies": 1, "text": "A Mancato!. Take in hand the card you have just canceled."},
  "full_steam": {"name": "Full Steam", "type": "action", "targeting": "none", "copies": 1, "text": "Send the train to the End of the Line. Then choose: ignore the Locomotive's effect, or apply it twice."},
  "knife_revolver": {"name": "Knife Revolver", "type": "action", "targeting": "in_range", "copies": 1, "text": "Counts as your one BANG! card this turn. \"Draw!\": on J, Q, K or A, take this card back in hand."},
  "money_bag": {"name": "Money Bag", "type": "action", "targeting": "none", "copies": 1, "text": "If the top card of the discard pile has a brown border, copy its effect."},
  "most_wanted": {"name": "Most Wanted", "type": "action", "targeting": "none", "copies": 1, "text": "Draw 1 card. Then every player, you included, \"draws!\": on Spades, they lose 1 life point."},
  "next_stop": {"name": "Next Stop", "type": "action", "targeting": "none", "copies": 2, "text": "Draw 1 card. Then advance the train 1 Station."},
  "switch": {"name": "Switch", "type": "action", "targeting": "in_play", "copies": 1, "text": "Swap a card in play in front of you with a card in play in front of another player."},
  "train_robbery": {"name": "Train Robbery", "type": "action", "targeting": "any_other", "copies": 2, "text": "Counts as your one BANG! card this turn. For each card in front of them, the target player discards it or is the target of a BANG!."},
  "water_tower": {"name": "Water Tower", "type": "action", "targeting": "none", "copies": 1, "text": "Take 1 Railcar from the train for free."},
  "map": {"name": "Map", "type": "equipment", "targeting": "none", "copies": 1, "text": "Before drawing in phase 1, look at the top 2 cards of the deck: you may discard one of them."},
  "refund": {"name": "Refund", "type": "equipment", "targeting": "none", "copies": 1, "text": "When another player draws or discards a card of yours, from your hand or in play, draw a card."},
  "strongbox": {"name": "Strongbox", "type": "equipment", "targeting": "none", "copies": 1, "text": "At the end of your turn, draw a card."},
  "dragoon": {"name": "Dragoon", "type": "weapon", "targeting": "none", "copies": 1, "text": "You may play 1 additional BANG! card during your turn.", "range": 2},
  "rc_baggage": {"name": "Baggage Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "Discard it for a Mancato!, a Panico!, a Cat Balou or an extra BANG!"},
  "rc_caboose": {"name": "Caboose", "type": "equipment", "targeting": "none", "copies": 1, "text": "You may discard another blue card in front of you, Railcars included, as a Mancato!"},
  "rc_cattle": {"name": "Cattle Truck", "type": "equipment", "targeting": "none", "copies": 1, "text": "Discard it: look at the top 3 cards of the discard pile and take 1."},
  "rc_circus": {"name": "Circus Wagon", "type": "equipment", "targeting": "none", "copies": 1, "text": "Discard it: each other player must discard a card they have in play."},
  "rc_coal": {"name": "Coal Hopper", "type": "equipment", "targeting": "none", "copies": 1, "text": "Discard it: draw a card, and discard a Railcar in front of any player."},
  "rc_dining": {"name": "Dining Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "At the start of your turn, \"draw!\": on Hearts, regain 1 life point."},
  "rc_express": {"name": "Express Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "Discard it and your whole hand, then play another turn."},
  "rc_ghost_car": {"name": "Ghost Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "Play it on anyone except the Sheriff. If they are eliminated, they stay in the game but can't gain or lose life points."},
  "rc_lounge": {"name": "Lounge Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "Discard it: draw 2 Railcars from the deck. Put 1 in front of you and 1 in front of another player."},
  "rc_lumber": {"name": "Lumber Flatcar", "type": "equipment", "targeting": "none", "copies": 1, "text": "Play it on any player, even yourself. That player views all others at distance +1."},
  "rc_mail": {"name": "Mail Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "Discard it: draw 3 cards and give 1 of them to another player."},
  "rc_observation": {"name": "Observation Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "You view others at distance -1. Others view you at distance +1."},
  "rc_passenger": {"name": "Passenger Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "Discard it: draw a card from any other player, from their hand or in play."},
  "rc_prisoner": {"name": "Prisoner Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "Duello! and Indiani! cards played by the others have no effect on you."},
  "rc_private": {"name": "Private Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "If you have no cards in hand, you can't be the target of BANG! cards."},
  "rc_sleeper": {"name": "Sleeper Car", "type": "equipment", "targeting": "none", "copies": 1, "text": "Once per turn, you may discard another blue card in front of you, Railcars included, as a BANG!"},
};
