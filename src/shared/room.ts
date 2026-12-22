// A table: the lobby and the running match. Port of game_session.gd.
//
// The room is the single source of truth. It owns the GameState, validates every
// action and sends each player a view containing only what that player may see.
// It runs on the server for online games and inside the browser for offline ones;
// `deliver` is how it reaches each member.
//
// Bots, disconnected players and players who are away too long are all played by
// the bot brain. A player who drops out of a running game gets their seat back by
// joining again with the same name.

import { GameState, Phase, type Action, type View } from "./game";
import { chooseAction, botPick } from "./bot";
import * as C from "./cards";

export const MAX_ROSTER = 8;
export const MAX_NAME_LENGTH = 16;
/** Base pause before a bot acts, scaled by what there is to read first (readingPace). */
export const DEFAULT_BOT_DELAY = 1000;
export const BOT_PACE = { silent: 0.35, routine: 0.8, turn_start: 1.4, play: 1.6, attack: 2.1, out: 3.0, about_you: 0.4 };

/**
 * How long to leave the last step on the table before a bot moves on, from the log lines it
 * added: shots, hits and dodges stay longest (a bit more when they are about a human), drawing
 * and discarding hardly pause, so the bots are easy to follow without a wait.
 */
export function readingPace(lines: string[], humans: string[]): number {
  if (lines.length === 0) return BOT_PACE.silent;
  let pace = 0;
  for (const line of lines) {
    let p = BOT_PACE.play;
    if (/ is out\b/.test(line)) p = BOT_PACE.out;
    else if (/^Turn \d+:/.test(line)) p = BOT_PACE.turn_start;
    else if (/ must discard | draws from the deck| from the General Store/.test(line)) p = BOT_PACE.routine;
    else if (/ shoots | is hit|dodges|misses|challenges|fires|backs down|trampled|flips the|explodes| Jail in front|plays (Panico!|Cat Balou|Indiani!|Gatling!)/.test(line)) p = BOT_PACE.attack;
    if (/ flips .* chooses /.test(line)) p += BOT_PACE.about_you; // two cards to look at
    if (p >= BOT_PACE.play && humans.some((n) => line.includes(n))) p += BOT_PACE.about_you;
    pace = Math.max(pace, p);
  }
  return pace;
}
/** Milliseconds before a silent human is played by a bot. */
export const AFK_TIMEOUT = 60_000;
/** Milliseconds to choose a character before a bot picks for you. */
export const PICK_TIMEOUT = 30_000;
export const BOT_NAMES = ["Dusty", "Rattler", "Jinx", "Mesa", "Corky", "Hatch", "Pike"];

export interface Member {
  id: string;
  name: string;
  connected: boolean;
}

export interface LobbySettings {
  seats: number;
  sets: string[];
}

export interface LobbyInfo {
  code: string;
  you: string;
  host: string;
  members: { id: string; name: string }[];
  settings: LobbySettings;
  in_game: boolean;
}

/** Messages a room sends to one member. */
export type ServerMessage =
  | { t: "lobby"; lobby: LobbyInfo }
  | { t: "started" }
  | { t: "view"; view: View }
  | { t: "error"; message: string }
  | { t: "closed"; reason: string };

/** Messages a member sends to the room. */
export type ClientMessage =
  | { t: "create"; name: string }
  | { t: "join"; code: string; name: string }
  | { t: "settings"; seats: number; sets: string[] }
  | { t: "start" }
  | { t: "action"; action: Action }
  | { t: "leave" };

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function cleanName(raw: string, fallbackNumber: number): string {
  let cleaned = "";
  for (const ch of String(raw ?? "").trim()) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 32 && code !== 127 && ch !== "<" && ch !== ">") cleaned += ch;
  }
  cleaned = Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join("").trim();
  return cleaned !== "" ? cleaned : `Player ${fallbackNumber}`;
}

export function seatLimits(sets: string[]): [number, number] {
  return GameState.playerLimits(sets);
}

export class Room {
  readonly code: string;
  members: Member[] = [];
  hostId = "";
  settings: LobbySettings = { seats: 5, sets: [C.SET_BASE] };
  state: GameState | null = null;
  /** seat -> member id; "" means the seat is played by a bot. */
  seatOwners: string[] = [];
  /** A seat being auto-played because its human went quiet. */
  autopilotSeat = -1;
  /** Seats whose human left mid-game, by lower-case name, so they can rejoin. */
  leftSeats = new Map<string, number>();
  botDelay: number;
  /** log total when the last bot pause was set: later lines are what there is to read. */
  private pacedLog = 0;
  /** Testing: the character the player gets in a bot game. Only the offline connection sets it. */
  testCharacter = "";
  private botTimer: unknown = null;
  private afkTimer: unknown = null;
  private closed = false;

  constructor(
    code: string,
    private deliver: (memberId: string, msg: ServerMessage) => void,
    private timers: Timers = realTimers,
    botDelay = DEFAULT_BOT_DELAY,
    /** Called once the room has nobody left in it. */
    private onEmpty: () => void = () => {},
  ) {
    this.code = code;
    this.botDelay = botDelay;
  }

  get inGame(): boolean {
    return this.state !== null;
  }

  // ===========================================================================
  // Lobby
  // ===========================================================================

  /** A member arrives. Returns "" or why they were turned away. */
  join(memberId: string, rawName: string): string {
    if (this.closed) return "That table has closed.";
    if (this.state) return this.rejoin(memberId, cleanName(rawName, 0));
    if (this.members.length >= MAX_ROSTER) return "That table is full.";
    let name = cleanName(rawName, this.members.length + 1);
    // Two people with the same name would make rejoining ambiguous.
    const taken = (n: string) => this.members.some((m) => m.name.toLowerCase() === n.toLowerCase());
    if (taken(name)) {
      let i = 2;
      while (taken(`${name} ${i}`)) i++;
      name = `${name} ${i}`;
    }
    this.members.push({ id: memberId, name, connected: true });
    if (!this.hostId) this.hostId = memberId;
    this.broadcastLobby();
    return "";
  }

  /** The host changes how many seats there are and which sets are in. */
  changeSettings(memberId: string, seats: number, sets: string[]): string {
    if (memberId !== this.hostId) return "Only the host can change the table.";
    if (this.state) return "The game has already started.";
    const clean = [C.SET_BASE, ...C.ALL_SETS.filter((s) => s !== C.SET_BASE && sets.includes(s))];
    const [lo, hi] = seatLimits(clean);
    this.settings = { seats: Math.max(lo, Math.min(hi, Math.round(Number(seats) || lo))), sets: clean };
    this.broadcastLobby();
    return "";
  }

  /** The host deals the cards. Empty seats up to the seat count are filled with bots. */
  start(memberId: string): string {
    if (memberId !== this.hostId) return "Only the host can start the game.";
    if (this.state) return "The game has already started.";
    const humans = this.members.filter((m) => m.connected);
    const [lo, hi] = seatLimits(this.settings.sets);
    if (humans.length > hi) return "Too many players for these card sets.";
    const seats = Math.max(lo, Math.min(hi, Math.max(this.settings.seats, humans.length)));

    const entries: { id: string; name: string }[] = humans.map((m) => ({ id: m.id, name: m.name }));
    const botNames = shuffled(BOT_NAMES);
    while (entries.length < seats) entries.push({ id: "", name: `${botNames.pop()} (bot)` });
    const order = shuffled(entries);

    const state = new GameState();
    const error = state.setup(order.map((e) => e.name), 0, true, this.settings.sets);
    if (error) return error;
    this.state = state;
    this.seatOwners = order.map((e) => e.id);
    state.humanSeats = this.seatOwners.flatMap((owner, seat) => (owner === "" ? [] : [seat]));
    this.leftSeats.clear();
    this.autopilotSeat = -1;
    this.pacedLog = 0;
    if (this.testCharacter) {
      const seat = this.seatOwners.findIndex((owner) => owner !== "");
      const problem = state.forceCharacter(seat, this.testCharacter);
      if (problem) {
        this.state = null;
        return problem;
      }
    }
    this.pickForBots();
    for (const m of this.members) if (m.connected) this.deliver(m.id, { t: "started" });
    this.broadcastLobby();
    this.publish();
    return "";
  }

  /** A member sends a move. */
  act(memberId: string, action: Action): void {
    if (!this.state) return;
    const seat = this.seatOwners.indexOf(memberId);
    if (seat === -1) return;
    const error = this.state.applyAction(seat, action);
    if (error) {
      this.deliver(memberId, { t: "error", message: error });
      return;
    }
    if (seat === this.autopilotSeat) this.autopilotSeat = -1; // They are back.
    this.publish();
  }

  /** A member closes the page or loses the connection. In a running game a bot
   *  takes their seat until they come back under the same name. */
  disconnect(memberId: string): void {
    const member = this.members.find((m) => m.id === memberId);
    if (!member) return;
    this.members = this.members.filter((m) => m.id !== memberId);
    if (this.state) {
      const seat = this.seatOwners.indexOf(memberId);
      if (seat !== -1) {
        this.seatOwners[seat] = "";
        this.leftSeats.set(this.state.players[seat].name.toLowerCase(), seat);
        this.state.addLog(`${this.state.players[seat].name} left; a bot plays their seat until they rejoin.`);
        this.pickForBots();
        this.publish();
      }
    }
    if (this.hostId === memberId) this.hostId = this.members[0]?.id ?? "";
    if (this.members.length === 0) {
      this.close("Everyone left.");
      return;
    }
    this.broadcastLobby();
  }

  /** A member leaves on purpose: same as a disconnect. */
  leave(memberId: string): void {
    this.disconnect(memberId);
  }

  close(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.stopTimers();
    for (const m of this.members) this.deliver(m.id, { t: "closed", reason });
    this.members = [];
    this.state = null;
    this.onEmpty();
  }

  lobbyFor(memberId: string): LobbyInfo {
    return {
      code: this.code,
      you: memberId,
      host: this.hostId,
      members: this.members.map((m) => ({ id: m.id, name: m.name })),
      settings: { ...this.settings, sets: [...this.settings.sets] },
      in_game: this.state !== null,
    };
  }

  private broadcastLobby(): void {
    for (const m of this.members) if (m.connected) this.deliver(m.id, { t: "lobby", lobby: this.lobbyFor(m.id) });
  }

  /** A member joins a running game: if their name matches a seat whose player left, they take it back. */
  private rejoin(memberId: string, name: string): string {
    const state = this.state!;
    const key = name.toLowerCase();
    let seat = this.leftSeats.get(key);
    if (seat === undefined) {
      // A dropped connection may not have been noticed yet: a seat whose owner is
      // not in the room any more is free for the player of that name.
      seat = state.players.findIndex((p, i) => p.name.toLowerCase() === key && this.seatOwners[i] !== "" && !this.members.some((m) => m.id === this.seatOwners[i]));
      if (seat === -1) {
        return "That game has already started. To get your seat back, join with the exact name you played under.";
      }
    }
    this.leftSeats.delete(key);
    this.seatOwners[seat] = memberId;
    if (this.autopilotSeat === seat) this.autopilotSeat = -1;
    this.members.push({ id: memberId, name: state.players[seat].name, connected: true });
    state.addLog(`${state.players[seat].name} is back at the table.`);
    this.deliver(memberId, { t: "started" });
    this.broadcastLobby();
    this.publish();
    return "";
  }

  // ===========================================================================
  // Views, bots, autopilot
  // ===========================================================================

  /** Sends every human the view for their own seat, then wakes up any bot. */
  publish(): void {
    const state = this.state;
    if (!state) return;
    this.seatOwners.forEach((owner, seat) => {
      if (owner) this.deliver(owner, { t: "view", view: state.getView(seat) });
    });
    this.scheduleAutomation();
  }

  private stopTimers(): void {
    if (this.botTimer !== null) this.timers.clear(this.botTimer);
    if (this.afkTimer !== null) this.timers.clear(this.afkTimer);
    this.botTimer = null;
    this.afkTimer = null;
  }

  private scheduleAutomation(): void {
    this.stopTimers();
    const state = this.state;
    if (!state || state.isOver()) return;
    if (state.phase === Phase.CHOOSE_CHARACTER) {
      // Everyone picks at once; for a human who stalls, a bot picks.
      this.afkTimer = this.timers.set(() => this.onAfkTimer(), PICK_TIMEOUT);
      return;
    }
    const actor = state.getActorSeat();
    // Autopilot only lasts while the away player keeps the move.
    if (actor !== this.autopilotSeat) this.autopilotSeat = -1;
    if (this.seatOwners[actor] === "" || actor === this.autopilotSeat) {
      this.botTimer = this.timers.set(() => this.onBotTimer(), this.botDelay * this.botPace());
    } else {
      this.afkTimer = this.timers.set(() => this.onAfkTimer(), AFK_TIMEOUT);
    }
  }

  private botPace(): number {
    const state = this.state!;
    const fresh = Math.min(state.logTotal - this.pacedLog, state.logLines.length);
    this.pacedLog = state.logTotal;
    const humans = state.players.filter((_, seat) => this.seatOwners[seat] !== "").map((p) => p.name);
    return readingPace(fresh > 0 ? state.logLines.slice(-fresh) : [], humans);
  }

  private onBotTimer(): void {
    this.botTimer = null;
    const state = this.state;
    if (!state || state.isOver()) return;
    const seat = state.getActorSeat();
    const error = state.applyAction(seat, chooseAction(state, seat));
    if (error) this.playSafeMove(seat); // Should never happen; fall back to the safest legal move.
    this.publish();
  }

  private pickForBots(): void {
    const state = this.state!;
    this.seatOwners.forEach((owner, seat) => {
      if (state.phase !== Phase.CHOOSE_CHARACTER) return;
      if (owner === "" && state.players[seat].character === "") state.pickCharacter(seat, botPick(state.players[seat]));
    });
  }

  private onAfkTimer(): void {
    this.afkTimer = null;
    const state = this.state;
    if (!state || state.isOver()) return;
    if (state.phase === Phase.CHOOSE_CHARACTER) {
      for (const p of state.players) {
        if (state.phase !== Phase.CHOOSE_CHARACTER) break;
        if (p.character === "") {
          state.addLog(`${p.name} took too long; a bot picked for them.`);
          state.pickCharacter(p.seat, botPick(p));
        }
      }
      this.publish();
      return;
    }
    this.autopilotSeat = state.getActorSeat();
    state.addLog(`${state.players[this.autopilotSeat].name} is away; a bot plays for them until they return.`);
    this.onBotTimer();
  }

  private playSafeMove(seat: number): void {
    const state = this.state!;
    switch (state.phase) {
      case Phase.RESPOND:
        if (state.applyAction(seat, { type: "respond", card_id: -1 }) === "") return;
        if (state.pending.reason === "emporio") state.applyAction(seat, { type: "take_revealed", card_id: state.pending.cards[0].id });
        else if (state.pending.reason === "toll") state.applyAction(seat, { type: "respond", card_id: state.players[seat].hand[0].id });
        else if (state.pending.reason === "brawl") state.applyAction(seat, { type: "brawl_take", card_id: -1 });
        break;
      case Phase.FLIP:
        state.applyAction(seat, { type: "choose_flip", card_id: state.bestFlip() });
        break;
      case Phase.PLAY:
        state.applyAction(seat, { type: "end_turn" });
        break;
      case Phase.DISCARD:
        state.applyAction(seat, { type: "discard", card_id: state.players[seat].hand[0].id });
        break;
      case Phase.DRAW: {
        const choice = state.getDrawChoices(seat)[0];
        if (choice) state.applyAction(seat, choice);
        break;
      }
    }
  }
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
