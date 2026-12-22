// A simple, rule-abiding AI. Port of bot_brain.gd. It fills empty seats, replaces
// disconnected players and plays for anyone who is away too long.
//
// It only uses information its seat is allowed to know: its own hand and role,
// plus everything public (the Sheriff, revealed roles, equipment, health).

import * as C from "./cards";
import * as Ch from "./characters";
import * as F from "./feats";
import * as R from "./roles";
import { GameState, Phase, REASON_EMPORIO, RANDOM_HAND_CARD, type Action, type PlayerState } from "./game";
import type { Card } from "./cards";

/** How much a bot wants to keep a card when it must discard (higher = keep). */
const KEEP_VALUE: Record<string, number> = {
  [C.DODGE]: 9,
  [C.TONIC]: 8,
  [C.JAIL]: 1,
  [C.DYNAMITE]: 1,
  [C.SHOT]: 7,
  [C.VOLLEY]: 6,
  [C.STAMPEDE]: 6,
  [C.STANDOFF]: 5,
  [C.HEIST]: 5,
  [C.WAGON]: 5,
  [C.MUSTANG]: 4,
  [C.BARREL]: 5,
  [C.HIDEOUT]: 4,
  [C.BINOCULAR]: 4,
  [C.SOMBRERO]: 5,
  [C.DERRINGER]: 4,
  [C.PONY_EXPRESS]: 4,
  [C.EMPORIO]: 5,
  [C.SABOTAGE]: 4,
  [C.STAGECOACH]: 4,
  [C.SCOPE]: 3,
  [C.LONG_RIFLE]: 3,
  [C.RIFLE]: 3,
  [C.REPEATER]: 3,
  [C.CARBINE]: 2,
  [C.SALOON]: 2,
};

/** Order in which a bot tries to play its cards during its turn. */
const PLAY_ORDER = [
  C.LONG_RIFLE, C.RIFLE, C.CARBINE, C.REPEATER,
  C.MUSTANG, C.SCOPE, C.BARREL, C.EMPORIO, C.JAIL,
  C.HIDEOUT, C.BINOCULAR, C.SOMBRERO, C.TEN_GALLON_HAT, C.IRON_PLATE, C.BIBLE,
  C.PONY_EXPRESS, C.CANTEEN, C.HOWITZER, C.CONESTOGA, C.CAN_CAN, C.DERRINGER, C.KNIFE, C.PEPPERBOX, C.BUFFALO_RIFLE,
  C.WAGON, C.STAGECOACH,
  C.TONIC, C.SALOON,
  C.HEIST, C.SABOTAGE,
  C.VOLLEY, C.STAMPEDE, C.STANDOFF,
  C.PUNCH, C.SHOT,
];

/** Returns a legal action for `seat`, which must be the seat that acts next. */
export function chooseAction(state: GameState, seat: number): Action {
  switch (state.phase) {
    case Phase.RESPOND:
      return chooseResponse(state, seat);
    case Phase.DISCARD:
      return chooseDiscard(state, seat);
    case Phase.PLAY:
      return choosePlay(state, seat);
    case Phase.DRAW:
      return chooseDraw(state, seat);
    case Phase.FLIP:
      return { type: "choose_flip", card_id: state.bestFlip() };
  }
  return { type: "end_turn" };
}

/** Bots take the offered character with the most health (the first one on a tie). */
export function botPick(p: PlayerState): string {
  let best = p.offers[0];
  for (const c of p.offers) if (Ch.baseHp(c) > Ch.baseHp(best)) best = c;
  return best;
}

function chooseDraw(state: GameState, seat: number): Action {
  const me = state.players[seat];
  if (me.character === Ch.VERA_CUSTER && me.copied === "") {
    const choice = state.getDrawChoices(seat).find((c) => c.type === "vera_copy");
    if (choice) return choice;
  }
  switch (state.abilityOf(me)) {
    case Ch.DUTCH_WILL: {
      let worstId = me.dutchIds[0];
      for (const card of me.hand) {
        if (me.dutchIds.includes(card.id) && keepValue(card.kind) < keepValue(findKindById(me.hand, worstId))) worstId = card.id;
      }
      return { type: "dutch_discard", card_id: worstId };
    }
    case Ch.KIT_CARLSON: {
      let best = state.kitLook[0];
      for (const card of state.kitLook) if (keepValue(card.kind) > keepValue(best.kind)) best = card;
      return { type: "kit_take", card_id: best.id };
    }
    case Ch.PEDRO_RAMIREZ:
      if (state.discardPile.length > 0 && keepValue(state.discardPile[state.discardPile.length - 1].kind) >= 5) {
        return { type: "draw_discard" };
      }
      break;
    case Ch.LEGEND_KIT_CARLSON:
      return { type: "legend_kit_keep" };
    case Ch.LEGEND_JESSE_JONES: {
      const choice = state.getDrawChoices(seat)[0];
      if (choice) return choice;
      break;
    }
  }
  return { type: "draw_deck" };
}

function chooseResponse(state: GameState, seat: number): Action {
  if (String(state.pending.reason ?? "") === REASON_EMPORIO) {
    // General Store: take the most useful revealed card.
    const cards: Card[] = state.pending.cards;
    let best = cards[0];
    for (const card of cards) if (keepValue(card.kind) > keepValue(best.kind)) best = card;
    return { type: "take_revealed", card_id: best.id };
  }
  if (String(state.pending.reason ?? "") === "brawl") {
    const victim = state.players[Number(state.pending.victim)];
    if (victim.weapon) return { type: "brawl_take", card_id: victim.weapon.id };
    const eq = victim.takeableEquipment();
    if (eq.length > 0) return { type: "brawl_take", card_id: eq[0].id };
    return { type: "brawl_take", card_id: RANDOM_HAND_CARD };
  }
  const ids = Object.keys(state.getOptions(seat));
  if (ids.length === 0) return { type: "respond", card_id: -1 };
  return { type: "respond", card_id: Number(ids[0]) };
}

function chooseDiscard(state: GameState, seat: number): Action {
  const hand = state.players[seat].hand;
  let worst = hand[0];
  for (const card of hand) if (keepValue(card.kind) < keepValue(worst.kind)) worst = card;
  return { type: "discard", card_id: worst.id };
}

function choosePlay(state: GameState, seat: number): Action {
  const me = state.players[seat];
  const options = state.getOptions(seat);

  // A Fame token to place after boasting: on any Feat.
  const placing = state.getActions(seat).find((a) => a.type === "feat_boast_place");
  if (placing) return placing;

  // Green cards in front of him, and a Legend's free BANG!.
  for (const mode of state.getModes(seat)) {
    if (mode.id !== "legend_bang" && !mode.id.startsWith("green")) continue;
    if (!mode.aim) return mode.action;
    const target = pickEnemy(state, seat, mode.targets);
    if (target !== -1) return { ...mode.action, target, target_card: mode.choice ? pickCardToTake(state, target) : RANDOM_HAND_CARD };
  }

  // Chuck Wengam: losing a point to draw two is worth it while he is healthy.
  if (state.abilityOf(me) === Ch.CHUCK_WENGAM && me.hp >= 3) return { type: "chuck_draw" };
  // Sid Ketchum: trade two weak cards for a point of health.
  if (state.canSidHeal(seat) && me.hand.length >= 3) {
    const weakest = weakestCards(me.hand, 2);
    return { type: "sid_heal", card_ids: [weakest[0].id, weakest[1].id] };
  }

  for (const kind of PLAY_ORDER) {
    for (const card of me.hand) {
      if (state.playKindOf(seat, card) !== kind || !(card.id in options)) continue;
      if (!worthPlaying(state, seat, kind)) continue;
      const targets = options[card.id];
      if (targets.length === 0) return { type: "play", card_id: card.id };
      const target = pickEnemy(state, seat, targets);
      if (target === -1) continue;
      return { type: "play", card_id: card.id, target, target_card: pickCardToTake(state, target) };
    }
  }
  return chooseFeat(state, seat) ?? { type: "end_turn" };
}

/** Feats a bot does whenever it can: they cost nothing, or little. */
const EASY_FEATS = [F.WILHELM, F.OLD_WEST_GANG, F.QUICK_DEATH, F.THREE_FIFTEEN];

/** Legends, at the end of the turn: perform or claim an easy Feat, otherwise boast. */
function chooseFeat(state: GameState, seat: number): Action | null {
  if (!state.legendsOn) return null;
  const feats = state.getActions(seat).filter((a) => a.type.startsWith("feat_"));
  const claims = feats.filter((a) => a.type === "feat_claim" && EASY_FEATS.includes(String(a.feat)));
  if (claims.length > 0) {
    const enemy = pickEnemy(state, seat, claims.map((a) => Number(a.target ?? -1)).filter((t) => t !== -1));
    return claims.find((a) => Number(a.target ?? -1) === enemy) ?? null;
  }
  return feats.find((a) => a.type === "feat_perform" && EASY_FEATS.includes(String(a.feat))) ?? feats.find((a) => a.type === "feat_boast") ?? null;
}

function worthPlaying(state: GameState, seat: number, kind: string): boolean {
  const me = state.players[seat];
  if (C.isWeapon(kind)) {
    if (kind === C.REPEATER) return me.weapon === null;
    return C.weaponRange(kind) > state.weaponRange(seat);
  }
  if (kind === C.SALOON || kind === C.TONIC) return me.hp < me.maxHp;
  return true;
}

/**
 * Chooses who to attack among `targets`, or -1 to hold fire. Bots only know what a person at
 * the table would know: the Sheriff's role, the roles of dead players, and who has attacked
 * whom so far (state.hostility). So, like real players:
 * - the Sheriff and Deputies don't shoot blindly in the first round; they go after players who
 *   have attacked the Sheriff (or them), and only later pick someone when nobody has shown
 *   their hand. A lone lawman (the only Deputy, or a Sheriff with no Deputies) knows everyone
 *   else is an enemy and shoots freely, but in the first round makes one targeted attack at
 *   most, and not at anyone his Gatling!/Indiani! already wounded that turn;
 * - Outlaws go for the Sheriff, then for whoever defends him;
 * - the Renegade lies low in the first round, then thins out everyone but the Sheriff;
 * - everyone holds a grudge against whoever attacked them;
 * - ties are broken differently each turn, so one seat isn't picked over and over.
 */
function pickEnemy(state: GameState, seat: number, targets: number[]): number {
  const me = state.players[seat];
  const warden = state.wardenSeat();
  const hostile = (from: number, to: number) => state.hostility[from]?.[to] ?? 0;
  const firstRound = state.turnNumber <= state.players.length;
  // How much `t` has acted against the Sheriff, and for him (attacking his attackers).
  const againstLaw = (t: number) => hostile(t, warden);
  const forLaw = (t: number) =>
    state.players.reduce((sum, _p, other) => sum + (againstLaw(other) > 0 ? hostile(t, other) : 0), 0);

  const lawful = me.role === R.WARDEN || me.role === R.DEPUTY;
  const scored: [number, number][] = [];
  for (const t of targets) {
    const them = state.players[t];
    if (!them.alive || t === seat) continue;
    const known = t === warden ? R.WARDEN : "";
    let score = 2 * hostile(t, seat); // a grudge
    if (lawful) {
      if (known === R.WARDEN) continue; // never shoot the Sheriff
      score += (me.role === R.WARDEN ? 3 : 1.5) * againstLaw(t) - forLaw(t);
      // A lone lawman knows everyone but the Sheriff is against him, so he shoots freely, but
      // in the first round he wounds at most one player, once.
      if (isLoneLawman(state, seat)) {
        if (firstRound && attacksThisRound(state, seat) > 0) continue;
        // ...and doesn't shoot someone his Gatling! or Indiani! already wounded this turn.
        if (firstRound && woundedByMeThisTurn(state, seat).includes(t)) continue;
        score += 1;
      } else if (score <= 0 && firstRound) continue; // nobody has shown their hand yet
    } else if (me.role === R.BANDIT) {
      if (known === R.WARDEN) score += 6 + (them.maxHp - them.hp);
      else score += 2 * forLaw(t) - 2 * againstLaw(t);
      // Fellow attackers of the Sheriff are probably fellow Outlaws: leave them alone.
      if (known !== R.WARDEN && againstLaw(t) > 0 && hostile(t, seat) === 0) continue;
    } else {
      // Renegade: thin out the others, keep the Sheriff for last, and don't start fights in
      // the first round.
      if (known === R.WARDEN && state.aliveCount() > 2) continue;
      if (score <= 0 && firstRound) continue;
      score += 1;
    }
    // Finishing off a wounded enemy is worth a little, but not enough to gang up for no reason.
    score += (them.maxHp - them.hp) * 0.25;
    scored.push([t, score]);
  }
  if (scored.length === 0) return -1;
  const top = Math.max(...scored.map(([, sc]) => sc));
  const best = scored.filter(([, sc]) => top - sc < 0.5).map(([t]) => t);
  return best[(state.turnNumber * 7 + seat * 3) % best.length];
}

/** The only Deputy in the game, or a Sheriff with no Deputies: everyone else is an enemy. */
function isLoneLawman(state: GameState, seat: number): boolean {
  const role = state.players[seat].role;
  const deputies = state.players.filter((p) => p.role === R.DEPUTY).length;
  return (role === R.DEPUTY && deputies === 1) || (role === R.WARDEN && deputies === 0);
}

/** How many targeted attacks this bot has made so far (they all count in the first round). */
function attacksThisRound(state: GameState, seat: number): number {
  return (state.hostility[seat] ?? []).reduce((a, b) => a + b, 0);
}

/** Players this bot has wounded during its current turn (by any card). */
function woundedByMeThisTurn(state: GameState, seat: number): number[] {
  return state.currentSeat === seat ? (state.turnLog.hits ?? []) : [];
}

/** For Panico!/Cat Balou: prefer the target's weapon or equipment, else a random hand card. */
function pickCardToTake(state: GameState, target: number): number {
  const them = state.players[target];
  if (them.weapon) return them.weapon.id;
  const eq = them.takeableEquipment();
  if (eq.length > 0) return eq[0].id;
  return RANDOM_HAND_CARD;
}

function findKindById(hand: Card[], id: number): string {
  return hand.find((c) => c.id === id)?.kind ?? "";
}

function weakestCards(hand: Card[], count: number): Card[] {
  return [...hand].sort((a, b) => keepValue(a.kind) - keepValue(b.kind)).slice(0, count);
}

function keepValue(kind: string): number {
  return KEEP_VALUE[kind] ?? 1;
}
