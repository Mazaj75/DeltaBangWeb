// A simple, rule-abiding AI. Port of bot_brain.gd. It fills empty seats, replaces
// disconnected players and plays for anyone who is away too long.
//
// It only uses information its seat is allowed to know: its own hand and role,
// plus everything public (the Sheriff, revealed roles, equipment, health).

import * as C from "./cards";
import * as Ch from "./characters";
import * as F from "./feats";
import { GameState, Phase, REASON_EMPORIO, RANDOM_HAND_CARD, type Action, type PlayerState } from "./game";
import type { Card } from "./cards";
import { keepValue, pickEnemy, worstIndex, worthHittingAll, wantValue } from "./sense";
import * as R from "./roles";

/** Order in which a bot tries to play its cards during its turn. */
const PLAY_ORDER = [
  C.LONG_RIFLE, C.RIFLE, C.CARBINE, C.REPEATER, C.BIG_FIFTY, C.THUNDERER, C.BUNTLINE, C.SHOTGUN, C.DRAGOON, C.LEMAT, C.DOUBLE_BARREL,
  C.STRONGBOX, C.MAP, C.REFUND, C.NEXT_STOP, C.WATER_TOWER,
  C.CRATE, C.BEER_KEG, C.ACE_SLEEVE, C.BANDOLIER, C.WHIP, C.LOCK_PICK, C.TUMBLEWEED, C.BELL_TOWER, C.RELOADING, C.RUST,
  C.MUSTANG, C.SCOPE, C.BARREL, C.EMPORIO, C.JAIL,
  C.HIDEOUT, C.BINOCULAR, C.SOMBRERO, C.TEN_GALLON_HAT, C.IRON_PLATE, C.BIBLE,
  C.PONY_EXPRESS, C.CANTEEN, C.HOWITZER, C.CONESTOGA, C.CAN_CAN, C.DERRINGER, C.KNIFE, C.PEPPERBOX, C.BUFFALO_RIFLE,
  C.WAGON, C.STAGECOACH, C.CARAVAN,
  C.TONIC, C.SALOON, C.LAST_CALL, C.NIP,
  C.GHOST, C.BOUNTY, C.RATTLESNAKE, C.BOMB,
  C.HEIST, C.SABOTAGE, C.SQUAW,
  C.POKER, C.TORNADO, C.BANDIDOS, C.TRAIN_ROBBERY, C.MOST_WANTED, C.FULL_STEAM,
  C.VOLLEY, C.STAMPEDE, C.STANDOFF,
  C.PUNCH, C.TOMAHAWK, C.FLINTLOCK, C.QUICK_SHOT, C.ARROW, C.KNIFE_REVOLVER, C.AIM, C.FANNING, C.SHOT,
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
  switch (state.drawAbility(me)) {
    case Ch.DUTCH_WILL: {
      let worstId = me.dutchIds[0];
      for (const card of me.hand) {
        if (me.dutchIds.includes(card.id) && keepValue(card.kind) < keepValue(findKindById(me.hand, worstId))) worstId = card.id;
      }
      return { type: "dutch_discard", card_id: worstId };
    }
    case Ch.KIT_CARLSON: {
      let best = state.kitLook[0];
      for (const card of state.kitLook) if (wantValue(card.kind) > wantValue(best.kind)) best = card;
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
    for (const card of cards) if (wantValue(card.kind) > wantValue(best.kind)) best = card;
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
    const ghost = mode.choice ? ghostToRemove(state, seat, mode.targets) : null;
    if (ghost) return { ...mode.action, ...ghost };
    const target = pickEnemy(state, seat, mode.targets);
    if (target !== -1) return { ...mode.action, target, target_card: mode.choice ? pickCardToTake(state, target, mode.in_play) : RANDOM_HAND_CARD };
  }
  const extra = chooseExtra(state, seat);
  if (extra) return extra;

  // Chuck Wengam: losing a point to draw two is worth it while he is healthy.
  if (state.is(me, Ch.CHUCK_WENGAM) && me.hp >= 3) return { type: "chuck_draw" };
  // Sid Ketchum: trade two weak cards for a point of health.
  if (state.canSidHeal(seat) && me.hand.length >= 3) {
    const weakest = weakestCards(me.hand, 2);
    return { type: "sid_heal", card_ids: [weakest[0].id, weakest[1].id] };
  }

  for (const kind of PLAY_ORDER) {
    for (const card of me.hand) {
      if (state.playKindOf(seat, card) !== kind || !(card.id in options)) continue;
      if (!worthPlaying(state, seat, kind)) continue;
      if (state.turnLog.cuffs && state.suit(card) !== state.turnLog.cuffs) continue;
      const targets = options[card.id];
      if (kind === C.GHOST) {
        const friend = targets.find((t) => sameSide(me, state.players[t]));
        if (friend === undefined || state.freeForAll()) continue;
        return { type: "play", card_id: card.id, target: friend };
      }
      if (targets.length === 0) return { type: "play", card_id: card.id };
      const ghost = [C.HEIST, C.SABOTAGE, C.SQUAW].includes(kind) ? ghostToRemove(state, seat, targets) : null;
      if (ghost) return { type: "play", card_id: card.id, ...ghost };
      // A Duello! only with as many BANG! cards as they are likely to have.
      const fair = kind === C.STANDOFF ? targets.filter((t) => shotsIn(state, seat, card.id) >= Math.ceil(state.players[t].hand.length / 3)) : targets;
      const target = pickEnemy(state, seat, fair);
      if (target === -1) continue;
      const pair = kind === C.AIM ? { extra_card_id: me.hand.find((c) => c.kind === C.SHOT)!.id } : {};
      return { type: "play", card_id: card.id, target, target_card: pickCardToTake(state, target, kind === C.SQUAW || kind === C.SWITCH), ...pair };
    }
  }
  return forcedPlay(state, seat) ?? chooseFeat(state, seat) ?? { type: "end_turn" };
}

/** The BANG! cards (or what counts as one) in the bot's hand, without the card being played. */
function shotsIn(state: GameState, seat: number, without: number): number {
  return state.players[seat].hand.filter((c) => c.id !== without && state.playKindOf(seat, c) === C.SHOT).length;
}

/** Law of the West: a card that must be played, even if the bot would rather not. */
function forcedPlay(state: GameState, seat: number): Action | null {
  const card = state.mustPlay();
  if (!card) return null;
  const me = state.players[seat];
  const targets = state.getOptions(seat)[card.id] ?? [];
  const kind = state.playKindOf(seat, card);
  const spare = me.hand.filter((c) => c.id !== card.id && (kind !== C.AIM || c.kind === C.SHOT));
  const pair = state.needsSecondCard(kind) ? { extra_card_id: spare[worstIndex(spare)].id } : {};
  if (targets.length === 0) return { type: "play", card_id: card.id, ...pair };
  const enemy = pickEnemy(state, seat, targets);
  const target = enemy !== -1 ? enemy : targets.find((t) => t !== state.wardenSeat()) ?? targets[0];
  return { type: "play", card_id: card.id, target, target_card: pickCardToTake(state, target, kind === C.SQUAW || kind === C.SWITCH), ...pair };
}

function sameSide(a: PlayerState, b: PlayerState): boolean {
  const law = (role: string) => role === R.WARDEN || role === R.DEPUTY;
  return (law(a.role) && law(b.role)) || (a.role === R.BANDIT && b.role === R.BANDIT);
}

/** The expansions' abilities and orange cards a bot uses, when they help. */
const EXTRAS = ["load_beer_keg", "load_ace_sleeve", "frankie", "ringo", "bass", "flint", "load_lock_pick", "load_whip", "load_bandolier", "flower", "mexicali", "der_spot", "repeat", "any_bang",
  "sancho", "train", C.RC_MAIL, C.RC_LOUNGE, C.RC_COAL, C.RC_CATTLE, C.RC_PASSENGER, "rc_baggage_bang", C.RC_CIRCUS, C.RC_EXPRESS];

function chooseExtra(state: GameState, seat: number): Action | null {
  const me = state.players[seat];
  const modes = state.getModes(seat);
  for (const id of EXTRAS) {
    const mode = modes.find((m) => m.id === id);
    if (!mode) continue;
    const cards = me.hand.filter((c) => mode.cards.includes(c.id));
    const worst = cards.length > 0 ? cards[worstIndex(cards)] : null;
    if ((id === "bass" || id === "flint") && worst && keepValue(worst.kind) > 4) continue;
    if (id === "bass" && state.dangerousOf(me).length === 0 && me.load >= 2) continue;
    // A real BANG! card comes first; giving up a good card for one isn't worth it.
    if (id === "any_bang" && (me.hand.some((c) => c.kind === C.SHOT) || !worst || keepValue(worst.kind) > 5)) continue;
    if (id === "load_bandolier" && (state.canShootAgain(seat) || !me.hand.some((c) => c.kind === C.SHOT))) continue;
    if (id === "train" && !state.trainWorthIt(seat)) continue;
    if (id === C.RC_EXPRESS && me.hand.length > 1) continue; // After playing what there is to play.
    if (id === C.RC_CIRCUS && me.role === R.DEPUTY) continue;
    const card = worst ? { card_id: worst.id } : {};
    if (!mode.aim) return { ...mode.action, ...card };
    const ghost = mode.choice ? ghostToRemove(state, seat, mode.targets) : null;
    if (ghost) return { ...mode.action, ...card, ...ghost };
    const immune = (t: number) => id === "any_bang" && worst !== null && state.suit(worst) === "diamonds" && state.diamondShield(state.players[t]);
    const target = pickEnemy(state, seat, mode.targets.filter((t) => !immune(t)));
    if (target !== -1) return { ...mode.action, ...card, target, target_card: mode.choice ? pickCardToTake(state, target, mode.in_play) : RANDOM_HAND_CARD };
  }
  return null;
}

/** Feats a bot does whenever it can: they cost nothing, or little. */
const EASY_FEATS = [F.WILHELM, F.OLD_WEST_GANG, F.QUICK_DEATH, F.THREE_FIFTEEN, F.SCRUGS_BALLAD, F.WOUNDED_PRIDE];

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
  if ([C.SALOON, C.TONIC, C.LAST_CALL, C.NIP].includes(kind)) return me.hp < me.maxHp;
  if (kind === C.VOLLEY || kind === C.STAMPEDE) return worthHittingAll(state, seat);
  if (kind === C.RUST) return state.players.some((p) => p.seat !== seat && p.alive && state.pool(p) > 0);
  return true;
}

/** A ghost who keeps the other side in the game goes only when their Ghost card (or Ghost Car) does. */
function ghostToRemove(state: GameState, seat: number, targets: number[]): { target: number; target_card: number } | null {
  const me = state.players[seat];
  if (me.role === R.BANDIT && !state.freeForAll()) return null; // The Outlaws only need the Sheriff.
  for (const t of targets) {
    const them = state.players[t];
    if (them.ghost !== "card" && them.ghost !== "car") continue;
    if (!state.freeForAll() && me.role !== R.DRIFTER && sameSide(me, them)) continue;
    const card = them.equipment.find((c) => c.kind === C.GHOST || c.kind === C.RC_GHOST_CAR);
    if (card) return { target: t, target_card: card.id };
  }
  return null;
}

/** For Panico!/Cat Balou: a Barrel or Mustang, else a card from their hand (it may be the Mancato!
 *  they need), else whatever is in front of them. */
function pickCardToTake(state: GameState, target: number, inPlayOnly = false): number {
  const them = state.players[target];
  const all = them.takeableEquipment();
  const shield = all.find((c) => c.kind === C.BARREL) ?? all.find((c) => c.kind === C.MUSTANG);
  if (shield) return shield.id;
  if (!inPlayOnly && them.hand.length > 0) return RANDOM_HAND_CARD;
  // Not what only hurts them.
  const bad = [C.JAIL, C.DYNAMITE, C.RATTLESNAKE, C.BOMB, C.BOUNTY];
  const good = all.find((c) => !bad.includes(c.kind));
  return them.weapon?.id ?? (good ?? all[0])?.id ?? RANDOM_HAND_CARD;
}

function findKindById(hand: Card[], id: number): string {
  return hand.find((c) => c.id === id)?.kind ?? "";
}

function weakestCards(hand: Card[], count: number): Card[] {
  return [...hand].sort((a, b) => keepValue(a.kind) - keepValue(b.kind)).slice(0, count);
}
