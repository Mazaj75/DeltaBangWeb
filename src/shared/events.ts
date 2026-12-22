// The event cards of High Noon, A Fistful of Cards and Wild West Show. The texts are the cards',
// worded with this game's card names. The rules are in game.ts, under each card's id.

export interface EventInfo {
  name: string;
  set: string;
  text: string;
}

export const BLESSING = "blessing";
export const CURSE = "curse";
export const DALTONS = "daltons";
export const DOCTOR = "doctor";
export const GHOST_TOWN = "ghost_town";
export const GOLD_FEVER = "gold_fever";
export const HANDCUFFS = "handcuffs";
export const HANGOVER = "hangover";
export const NEW_IDENTITY = "new_identity";
export const REVEREND = "reverend";
export const SERMON = "sermon";
export const SHOOTOUT = "shootout";
export const THIRST = "thirst";
export const TRAIN_ARRIVAL = "train_arrival";
export const HIGH_NOON = "high_noon";
export const AMBUSH = "ambush";
export const SNIPER = "sniper";
export const DEAD_MAN = "dead_man";
export const BLOOD_BROTHERS = "blood_brothers";
export const JUDGE = "judge";
export const LASSO = "lasso";
export const LAW_WEST = "law_west";
export const HARD_LIQUOR = "hard_liquor";
export const MINE = "mine";
export const PEYOTE = "peyote";
export const RANCH = "ranch";
export const RICOCHET = "ricochet";
export const ROULETTE = "roulette";
export const VENDETTA = "vendetta";
export const FISTFUL = "fistful";
export const GAG = "gag";
export const BONE_ORCHARD = "bone_orchard";
export const VALENTINE = "valentine";
export const DOROTHY = "dorothy";
export const HELENA = "helena";
export const LADY_ROSE = "lady_rose";
export const SUSANNA = "susanna";
export const SHOWDOWN = "showdown";
export const SACAGAWAY = "sacagaway";
export const SHOW = "show";

export const EVENTS: Record<string, EventInfo> = {
  blessing: { name: "Blessing", set: "high_noon", text: "The suit of all cards is Hearts." },
  curse: { name: "Curse", set: "high_noon", text: "The suit of all cards is Spades." },
  daltons: { name: "The Daltons", set: "high_noon", text: "When The Daltons enter play, each player with blue cards in front of them chooses one and discards it." },
  doctor: { name: "The Doctor", set: "high_noon", text: "When The Doctor enters play, the player(s) with the fewest life points regain 1 life point." },
  ghost_town: { name: "Ghost Town", set: "high_noon", text: "During their turn, eliminated players return to the game as ghosts. They draw 3 cards instead of 2 and can't die. At the end of their turn, they are out again." },
  gold_fever: { name: "Gold Rush", set: "high_noon", text: "The game proceeds counter-clockwise for one round, starting with the Sheriff. Card effects still proceed clockwise." },
  handcuffs: { name: "Handcuffs", set: "high_noon", text: "After drawing, each player names a suit: they can only play cards of that suit during their turn." },
  hangover: { name: "Hangover", set: "high_noon", text: "All characters lose their abilities." },
  new_identity: { name: "New Identity", set: "high_noon", text: "At the start of their turn, each player may swap their character for the other one they were offered, starting again with 2 life points." },
  reverend: { name: "The Reverend", set: "high_noon", text: "Players can't play any Birra cards." },
  sermon: { name: "The Sermon", set: "high_noon", text: "Players can't use BANG! cards during their turn." },
  shootout: { name: "Shootout", set: "high_noon", text: "Each player can play a second BANG! card during their turn." },
  thirst: { name: "Thirst", set: "high_noon", text: "Each player draws only their first card in the draw phase." },
  train_arrival: { name: "Train Arrival", set: "high_noon", text: "Each player draws one extra card at the end of the draw phase." },
  high_noon: { name: "High Noon", set: "high_noon", text: "Each player loses 1 life point at the start of their turn. This card stays until the end of the game." },
  ambush: { name: "Ambush", set: "fistful", text: "The distance between any two players is 1. Only cards in play can change it." },
  sniper: { name: "Sniper", set: "fistful", text: "During their turn, a player may discard 2 BANG! cards together against a player: it counts as one BANG!, but needs 2 Mancato! cards to cancel it." },
  dead_man: { name: "Dead Man", set: "fistful", text: "During their turn, the player who was eliminated first comes back with 2 life points and 2 cards." },
  blood_brothers: { name: "Blood Brothers", set: "fistful", text: "At the start of their turn, each player may lose 1 life point (not the last one) to give 1 life point to any other player." },
  judge: { name: "The Judge", set: "fistful", text: "No cards can be played in front of anyone." },
  lasso: { name: "Lasso", set: "fistful", text: "Cards in play in front of players have no effect." },
  law_west: { name: "Law of the West", set: "fistful", text: "Each player shows the second card they draw. If they can play it this turn, they must." },
  hard_liquor: { name: "Hard Liquor", set: "fistful", text: "Each player may skip their draw phase to regain 1 life point." },
  mine: { name: "Abandoned Mine", set: "fistful", text: "Players draw from the discard pile, if they can. Whoever does discards the excess cards at the end of their turn face down onto the deck." },
  peyote: { name: "Peyote", set: "fistful", text: "Instead of drawing, players guess red or black, then show the top card. If they are right they keep it and guess again; if not, the draw phase ends." },
  ranch: { name: "Ranch", set: "fistful", text: "At the end of their draw phase, each player may once discard any number of cards and draw as many." },
  ricochet: { name: "Ricochet", set: "fistful", text: "Players may shoot BANG! cards at cards in play: the card is discarded unless its owner plays a Mancato!." },
  roulette: { name: "Russian Roulette", set: "fistful", text: "When it enters play, starting with the Sheriff, each player discards a Mancato!. The first who can't loses 2 life points, and it stops." },
  vendetta: { name: "Vendetta", set: "fistful", text: "At the end of their turn, each player \"draws!\": on Hearts, they play another turn (only once)." },
  fistful: { name: "A Fistful of Cards", set: "fistful", text: "At the start of their turn, each player is the target of as many BANG!s as the cards in their hand. This card stays until the end of the game." },
  gag: { name: "Gag", set: "wild_west", text: "Players may not talk (but may gesture and mumble). Whoever talks loses 1 life point. In this version it is on your honour." },
  bone_orchard: { name: "Bone Orchard", set: "wild_west", text: "Each eliminated player returns to the game on their turn with 1 life point and a random role from those of the eliminated players." },
  valentine: { name: "Darling Valentine", set: "wild_west", text: "At the start of their turn, each player discards their hand and draws as many cards from the deck." },
  dorothy: { name: "Dorothy Rage", set: "wild_west", text: "During their turn, each player can force another player to play a card." },
  helena: { name: "Helena Zontero", set: "wild_west", text: "When Helena enters play, \"draw!\": on Hearts or Diamonds, shuffle the roles of the players still in play, except the Sheriff's, and deal them at random." },
  lady_rose: { name: "Lady Rose of Texas", set: "wild_west", text: "During their turn, each player may swap places with the player on their right, who skips their next turn." },
  susanna: { name: "Miss Susanna", set: "wild_west", text: "During their turn, each player must play at least 3 cards. Whoever doesn't loses 1 life point." },
  showdown: { name: "Showdown", set: "wild_west", text: "All cards can be played as BANG! cards. BANG! cards can be played as Mancato! cards." },
  sacagaway: { name: "Sacagaway", set: "wild_west", text: "All players play with their hands revealed." },
  show: { name: "Wild West Show", set: "wild_west", text: "The goal of each player becomes: be the last one in play! This card stays until the end of the game." },
};

/** Each of these goes to the bottom of its pile and, once it is out, stays for the rest of the game. */
export const FINALS = [HIGH_NOON, FISTFUL, SHOW];

export function eventsOf(set: string): string[] {
  return Object.keys(EVENTS).filter((id) => EVENTS[id].set === set);
}

export const nameOf = (id: string): string => EVENTS[id]?.name ?? "";
export const textOf = (id: string): string => EVENTS[id]?.text ?? "";
