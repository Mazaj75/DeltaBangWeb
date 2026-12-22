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

/** How likely `by` is to attack `on`, compared with an average target, by their roles. */
const ATTACKS: Record<string, Record<string, number>> = {
  [R.WARDEN]: { [R.DEPUTY]: 0.7, [R.BANDIT]: 1.6, [R.DRIFTER]: 1.3 },
  [R.DEPUTY]: { [R.WARDEN]: 0.05, [R.DEPUTY]: 0.6, [R.BANDIT]: 1.8, [R.DRIFTER]: 1.4 },
  [R.BANDIT]: { [R.WARDEN]: 5, [R.DEPUTY]: 1.5, [R.BANDIT]: 0.4, [R.DRIFTER]: 0.9 },
  [R.DRIFTER]: { [R.WARDEN]: 0.5, [R.DEPUTY]: 1.2, [R.BANDIT]: 1.3, [R.DRIFTER]: 1 },
};
/** After this many attacks on the same person, another one says nothing new. */
const ENOUGH = 3;

/**
 * What `seat` can make of the others: for each player, how likely they are to have each role.
 * It uses only what a person at the table knows: their own role, the line-up, the roles shown so
 * far and who has attacked whom. Every way to deal the hidden roles is weighed by how well it
 * explains the attacks.
 */
export function readRoles(state: GameState, seat: number): Record<string, number>[] {
  const open = (t: number) => t === seat || !state.players[t].alive || state.players[t].revealed || state.players[t].role === R.WARDEN;
  const hidden = state.players.map((p) => p.seat).filter((t) => !open(t));
  // Which roles are left is public; who has which is not.
  const left: Record<string, number> = {};
  for (const t of hidden) left[state.players[t].role] = (left[state.players[t].role] ?? 0) + 1;
  const kinds = Object.keys(left).sort();
  const role = state.players.map((p) => (open(p.seat) ? p.role : ""));
  const odds = state.players.map((p): Record<string, number> => (open(p.seat) ? { [p.role]: 1 } : {}));
  if (hidden.length === 0) return odds;
  const attacks: [number, number, number][] = [];
  state.hostility.forEach((row, by) => row.forEach((n, on) => {
    if (n > 0 && by !== seat && (role[by] === "" || role[on] === "")) attacks.push([by, on, Math.min(n, ENOUGH)]);
  }));
  let total = 0;
  const deal = (i: number) => {
    if (i < hidden.length) {
      for (const k of kinds) {
        if (left[k] === 0) continue;
        left[k]--;
        role[hidden[i]] = k;
        deal(i + 1);
        left[k]++;
      }
      role[hidden[i]] = "";
      return;
    }
    let weight = 1;
    for (const [by, on, n] of attacks) weight *= (ATTACKS[role[by]]?.[role[on]] ?? 1) ** n;
    total += weight;
    for (const t of hidden) odds[t][role[t]] = (odds[t][role[t]] ?? 0) + weight;
  };
  deal(0);
  for (const t of hidden) for (const k of kinds) odds[t][k] = (odds[t][k] ?? 0) / total;
  return odds;
}

/** What `seat` gains if `t`, with that role, loses a life point; below 0 it hurts their own side. */
function gain(state: GameState, seat: number, t: number, role: string): number {
  const me = state.players[seat].role;
  const last = state.players[t].hp <= 1;
  if (me === R.WARDEN || me === R.DEPUTY) {
    if (role === R.WARDEN) return -9;
    // The Sheriff loses all his cards with a Deputy.
    if (role === R.DEPUTY) return last ? (me === R.WARDEN ? -4 : -2.5) : -1.1;
    return (role === R.BANDIT ? 1 : 0.7) * (last ? 1.5 : 1);
  }
  if (me === R.BANDIT) {
    if (role === R.WARDEN) return 2 + (state.players[t].maxHp - state.players[t].hp) * 0.5;
    if (role === R.BANDIT) return last ? -2 : -1;
    return (role === R.DEPUTY ? 0.7 : 0.1) * (last ? 1.3 : 1);
  }
  // The Renegade needs both sides to wear each other down, and the Sheriff to go last.
  const standing = state.players.filter((p) => p.alive && !p.ghost && p.seat !== seat);
  if (role === R.WARDEN) return standing.length === 1 ? 3 : -9;
  const law = standing.filter((p) => p.role === R.WARDEN || p.role === R.DEPUTY).length; // public: the line-up and the dead
  const others = standing.length - law;
  const ahead = role === R.DEPUTY ? law > others : others >= law;
  return ahead || others === 0 ? 1 : 0.1;
}

/** What `seat` can expect from `t` losing a life point, not knowing their role for sure. */
function expected(state: GameState, seat: number, t: number, odds: Record<string, number>): number {
  // The longer nobody shows their hand, the more of a risk they take: a table where everyone waits
  // for the others would never finish. (Someone sure to be on their side is never worth it.)
  const rounds = state.turnNumber / state.players.length;
  const care = Math.max(0.1, 1 - Math.max(0, rounds - 4) * 0.12);
  return Object.entries(odds).reduce((sum, [role, chance]) => {
    const g = gain(state, seat, t, role);
    return sum + chance * (g < 0 && role !== R.WARDEN ? g * care : g);
  }, 0);
}

/** Whether something that hits everybody else (a Gatling!, Indiani!) does more good than harm. */
export function worthHittingAll(state: GameState, seat: number): boolean {
  if (state.freeForAll() || state.threePlayer) return true;
  const roles = readRoles(state, seat);
  return state.players.reduce((sum, p) => (p.seat === seat || !p.alive || p.ghost ? sum : sum + expected(state, seat, p.seat, roles[p.seat])), 0) > 0;
}

/**
 * Chooses who to attack among `targets`, or -1 to hold fire: whoever is most worth hitting, going
 * by readRoles. On top of that:
 * - the Sheriff and Deputies don't shoot blindly in the first round, only at someone who has
 *   attacked them or the Sheriff. A lone lawman (the only Deputy, or a Sheriff with no Deputies)
 *   knows everyone else is an enemy and shoots freely, but in the first round makes one targeted
 *   attack at most, and not at anyone his Gatling!/Indiani! already wounded that turn;
 * - the Renegade doesn't start fights in the first round;
 * - ties are broken differently each turn, so one seat isn't picked over and over.
 */
export function pickEnemy(state: GameState, seat: number, targets: number[]): number {
  const me = state.players[seat];
  const warden = state.wardenSeat();
  const hostile = (from: number, to: number) => state.hostility[from]?.[to] ?? 0;
  const firstRound = state.turnNumber <= state.players.length;
  const open = targets.filter((t) => t !== seat && state.players[t].alive && !state.players[t].ghost);

  // Wild West Show: it is everyone for themselves.
  if (state.freeForAll()) return open.sort((a, b) => state.players[a].hp - state.players[b].hp)[0] ?? -1;
  // Three players: everyone's role is known, and one of the others is the one to eliminate.
  if (state.threePlayer) return open.find((t) => state.players[t].role === R.THREE_PLAYER_GOAL[me.role]) ?? open[0] ?? -1;

  const lone = isLoneLawman(state, seat);
  const roles = readRoles(state, seat);
  const scored: [number, number][] = [];
  for (const t of open) {
    if (firstRound && me.role !== R.BANDIT) {
      if (lone) {
        if (attacksThisRound(state, seat) > 0 || woundedByMeThisTurn(state, seat).includes(t)) continue;
      } else if (hostile(t, seat) === 0 && (me.role === R.DRIFTER || hostile(t, warden) === 0)) continue;
    }
    const score = expected(state, seat, t, roles[t]);
    if (score > 0) scored.push([t, score]);
  }
  if (scored.length === 0) return -1;
  const top = Math.max(...scored.map(([, sc]) => sc));
  const best = scored.filter(([, sc]) => top - sc < 0.1).map(([t]) => t);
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

/** How much a bot would like to draw a card: cards that bring cards come first. */
export function wantValue(kind: string): number {
  return kind === C.WAGON ? 11 : kind === C.STAGECOACH ? 10 : kind === C.BARREL ? 9.5 : kind === C.MUSTANG ? 7.5 : keepValue(kind);
}
