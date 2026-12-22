// How the bots judge cards and people. The engine uses it too, for the choices a bot makes in the
// middle of someone's action (see GameState.choose).

import * as C from "./cards";
import type { Card } from "./cards";
import * as R from "./roles";
import type { GameState } from "./game";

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
  [C.AIM]: 4, [C.BACKFIRE]: 9, [C.BANDIDOS]: 6, [C.BOUNTY]: 3, [C.ESCAPE]: 7, [C.FANNING]: 7, [C.GHOST]: 2, [C.LAST_CALL]: 7,
  [C.LEMAT]: 4, [C.POKER]: 5, [C.RATTLESNAKE]: 3, [C.SAVED]: 5, [C.SHOTGUN]: 3, [C.TOMAHAWK]: 7, [C.TORNADO]: 5,
  [C.ACE_SLEEVE]: 5, [C.BANDOLIER]: 4, [C.BEER_KEG]: 6, [C.BELL_TOWER]: 3, [C.BIG_FIFTY]: 4, [C.BOMB]: 4, [C.BUNTLINE]: 3, [C.CRATE]: 6,
  [C.DOUBLE_BARREL]: 2, [C.LOCK_PICK]: 4, [C.THUNDERER]: 4, [C.TUMBLEWEED]: 3, [C.WHIP]: 4, [C.NIP]: 6, [C.ARROW]: 6, [C.CARAVAN]: 5,
  [C.CACTUS]: 9, [C.EVADED]: 9, [C.FULL_STEAM]: 3, [C.KNIFE_REVOLVER]: 7, [C.MONEY_BAG]: 4, [C.MOST_WANTED]: 5, [C.NEXT_STOP]: 4, [C.SWITCH]: 2,
  [C.TRAIN_ROBBERY]: 6, [C.WATER_TOWER]: 5, [C.MAP]: 4, [C.REFUND]: 4, [C.STRONGBOX]: 6, [C.DRAGOON]: 5,
  [C.RC_BAGGAGE]: 7, [C.RC_CABOOSE]: 6, [C.RC_CATTLE]: 5, [C.RC_CIRCUS]: 5, [C.RC_COAL]: 5, [C.RC_DINING]: 6, [C.RC_EXPRESS]: 7, [C.RC_GHOST_CAR]: 9,
  [C.RC_LOUNGE]: 6, [C.RC_LUMBER]: 4, [C.RC_MAIL]: 8, [C.RC_OBSERVATION]: 7, [C.RC_PASSENGER]: 6, [C.RC_PRISONER]: 6, [C.RC_PRIVATE]: 4, [C.RC_SLEEPER]: 5,
  [C.DUCK]: 9, [C.FLINTLOCK]: 7, [C.QUICK_SHOT]: 7, [C.RELOADING]: 3, [C.RUST]: 3, [C.SQUAW]: 4,
};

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
export function pickEnemy(state: GameState, seat: number, targets: number[]): number {
  const me = state.players[seat];
  const warden = state.wardenSeat();
  const hostile = (from: number, to: number) => state.hostility[from]?.[to] ?? 0;
  const firstRound = state.turnNumber <= state.players.length;
  // How much `t` has acted against the Sheriff, and for him (attacking his attackers).
  const againstLaw = (t: number) => hostile(t, warden);
  const forLaw = (t: number) =>
    state.players.reduce((sum, _p, other) => sum + (againstLaw(other) > 0 ? hostile(t, other) : 0), 0);

  // Wild West Show: it is everyone for themselves.
  if (state.freeForAll()) {
    const open = targets.filter((t) => t !== seat && state.players[t].alive && !state.players[t].ghost);
    return open.sort((a, b) => state.players[a].hp - state.players[b].hp)[0] ?? -1;
  }

  const lawful = me.role === R.WARDEN || me.role === R.DEPUTY;
  const scored: [number, number][] = [];
  for (const t of targets) {
    const them = state.players[t];
    if (!them.alive || them.ghost || t === seat) continue;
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
      if (known === R.WARDEN && state.standingCount() > 2) continue;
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

export function keepValue(kind: string): number {
  return KEEP_VALUE[kind] ?? 1;
}

/** The place in `cards` of the one a bot would give up first. */
export function worstIndex(cards: Card[]): number {
  let worst = 0;
  cards.forEach((c, i) => {
    if (keepValue(c.kind) < keepValue(cards[worst].kind)) worst = i;
  });
  return worst;
}

/** The place in `cards` of the one a bot would like most. */
export function bestIndex(cards: Card[]): number {
  let best = 0;
  cards.forEach((c, i) => {
    if (keepValue(c.kind) > keepValue(cards[best].kind)) best = i;
  });
  return best;
}
