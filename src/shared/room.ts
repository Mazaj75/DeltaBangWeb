// A table: the lobby and the running match. Port of game_session.gd.
//
// The room is the single source of truth. It owns the GameState, validates every
// action and sends each player a view containing only what that player may see.
// It runs on the server for online games and inside the browser for offline ones;
// `deliver` is how it reaches each member.
//
// Bots, disconnected players and players who are away too long are all played by
// the bot brain. A lost connection is not the same as leaving: the seat is kept for a
// moment, and the page comes back to it by itself with the secret key it joined with.
// After that a bot plays the seat, until someone joins again with the same name.
// With nobody at the table at all, the game is paused, and deleted if nobody comes back.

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
/** How long a seat waits for a lost connection before a bot takes it, and a place in the lobby. */
export const DROP_GRACE = 20_000;
export const LOBBY_GRACE = 90_000;
/** With nobody at the table the game is paused, and after this long the table is deleted. */
export const EMPTY_GRACE = 5 * 60_000;
export const BOT_NAMES = ["Dusty", "Rattler", "Jinx", "Mesa", "Corky", "Hatch", "Pike"];

export interface Member {
  id: string;
  name: string;
  connected: boolean;
  /** Known only to the member's own page: proves that a new connection is them. */
  key: string;
}

export interface LobbySettings {
  seats: number;
  sets: string[];
}

export interface LobbyInfo {
  code: string;
  you: string;
  host: string;
  members: { id: string; name: string; away: boolean }[];
  settings: LobbySettings;
  in_game: boolean;
}

/** What someone said at the table. `n` counts up, so a page knows which lines are new to it. */
export interface ChatLine {
  n: number;
  name: string;
  text: string;
}
/** Bots that mind being talked to: what they answer, and from which message on one of them walks out. */
export const BOT_REPLY = "Stfu";
export const BOT_GOODBYE = "Fuck this game";
export const BOT_PATIENCE = 5;
const REPLY_AFTER = 700;
const REPLY_EVERY = 350;

/** Only to keep a table small enough to save; what people write is up to them. */
export const MAX_CHAT_LENGTH = 500;
const CHAT_KEPT = 100;

/** Messages a room sends to one member. */
export type ServerMessage =
  | { t: "lobby"; lobby: LobbyInfo }
  | { t: "started" }
  /** New lines, or everything so far (`all`) for someone who has just sat down. */
  | { t: "chat"; lines: ChatLine[]; all?: boolean }
  | { t: "view"; view: View }
  | { t: "error"; message: string }
  | { t: "closed"; reason: string };

/** Messages a member sends to the room. */
export type ClientMessage =
  | { t: "create"; name: string; key?: string }
  | { t: "join"; code: string; name: string; key?: string }
  | { t: "settings"; seats: number; sets: string[] }
  | { t: "start" }
  | { t: "action"; action: Action }
  /** After a game: back to the lobby with everyone, for another one. */
  | { t: "again" }
  | { t: "chat"; text: string }
  /** In the lobby: a new name for the same seat. */
  | { t: "rename"; name: string }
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
  chat: ChatLine[] = [];
  /** Games against bots: the bots answer in the chat, and give up in the end. */
  touchyBots = false;
  /** Everyone plays on one device: no bot takes over from someone who is slow, or still being handed it. */
  noClock = false;
  private saidToBots = 0;
  /** Bots that have said goodbye and leave as soon as the game allows it. */
  private leaving: number[] = [];
  /** Bots picked to leave: from then on their goodbye is all they say. */
  private fedUpBots = new Set<number>();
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
  private dropTimers = new Map<string, unknown>();
  private emptyTimer: unknown = null;
  dropGrace = DROP_GRACE;
  lobbyGrace = LOBBY_GRACE;
  /** 0: whoever runs the room sees to empty tables. */
  emptyGrace = EMPTY_GRACE;

  constructor(
    code: string,
    private deliver: (memberId: string, msg: ServerMessage) => void,
    private timers: Timers = realTimers,
    botDelay = DEFAULT_BOT_DELAY,
    /** Called once the room has nobody left in it. */
    private onEmpty: () => void = () => {},
    /** Called after every change, for saving. */
    private onChange: () => void = () => {},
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
  join(memberId: string, rawName: string, key = ""): string {
    if (this.closed) return "That table has closed.";
    if (key && this.resume(memberId, key)) return "";
    if (this.state) return this.rejoin(memberId, cleanName(rawName, 0), key);
    if (this.members.length >= MAX_ROSTER) return "That table is full.";
    let name = cleanName(rawName, this.members.length + 1);
    // Two people with the same name would make rejoining ambiguous.
    const taken = (n: string) => this.members.some((m) => m.name.toLowerCase() === n.toLowerCase());
    if (taken(name)) {
      let i = 2;
      while (taken(`${name} ${i}`)) i++;
      name = `${name} ${i}`;
    }
    this.members.push({ id: memberId, name, connected: true, key });
    if (!this.hostId) this.hostId = memberId;
    this.wake();
    this.broadcastLobby();
    this.sendChat(memberId);
    return "";
  }

  /** A new name, while everyone is still in the lobby. What they said before goes with it. */
  rename(memberId: string, rawName: string): string {
    const member = this.members.find((m) => m.id === memberId);
    if (!member) return "You are not at this table.";
    if (this.state) return "You can only change your name in the lobby.";
    const name = cleanName(rawName, 0);
    if (name === cleanName("", 0)) return "Type a name first.";
    if (name === member.name) return "";
    if (this.members.some((m) => m !== member && m.name.toLowerCase() === name.toLowerCase())) return "Someone at this table already has that name.";
    this.chat = this.chat.map((l) => (l.name === member.name ? { ...l, name } : l));
    member.name = name;
    this.broadcastLobby();
    for (const m of this.members) if (m.connected) this.sendChat(m.id);
    this.onChange();
    return "";
  }

  /** Whether someone who was here can come back: with their key, to a lobby with room, or to the seat they left. */
  canReturn(rawName: string, key = ""): boolean {
    if (this.closed) return false;
    if (key && this.members.some((m) => m.key === key)) return true;
    if (!this.state) return this.members.length < MAX_ROSTER;
    return this.leftSeats.has(cleanName(rawName, 0).toLowerCase());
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
    // Someone whose connection has just dropped still gets a seat: they may only be sharing the link.
    const humans = this.members;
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
    this.wake();
    this.broadcastLobby();
    this.publish();
    return "";
  }

  /** The game is over: the host takes everyone back to the lobby. */
  again(memberId: string): string {
    if (memberId !== this.hostId) return "Only the host can start another game.";
    if (!this.state?.isOver()) return "The game is still running.";
    this.stopTimers();
    this.state = null;
    this.seatOwners = [];
    this.leftSeats.clear();
    this.autopilotSeat = -1;
    this.wake();
    this.broadcastLobby();
    return "";
  }

  /** A member says something to everyone at the table. */
  say(memberId: string, text: string): void {
    const member = this.members.find((m) => m.id === memberId);
    const said = Array.from(String(text ?? "").trim()).slice(0, MAX_CHAT_LENGTH).join("");
    if (!member || !said) return;
    this.addChat(member.name, said);
    if (this.touchyBots) this.annoyBots();
  }

  private addChat(name: string, text: string): void {
    const line = { n: (this.chat.at(-1)?.n ?? 0) + 1, name, text };
    this.chat = [...this.chat, line].slice(-CHAT_KEPT);
    for (const m of this.members) if (m.connected) this.deliver(m.id, { t: "chat", lines: [line] });
    this.onChange();
  }

  /** Every bot answers, one after another; from the fifth message on, one of them leaves the game. */
  private annoyBots(): void {
    const state = this.state;
    if (!state || state.isOver()) return;
    this.saidToBots += 1;
    const playing = () => !this.closed && this.state === state && !state.isOver();
    const say = (seat: number, text: string) => this.addChat(state.players[seat].name.replace(/ \(bot\)$/, ""), text);
    const bots = shuffled(state.players.filter((p) => this.seatOwners[p.seat] === "" && !p.gone && !this.fedUpBots.has(p.seat)).map((p) => p.seat));
    const quitter = this.saidToBots >= BOT_PATIENCE ? bots.pop() : undefined;
    if (quitter !== undefined) this.fedUpBots.add(quitter);
    bots.forEach((seat, i) => {
      this.timers.set(() => {
        if (playing() && !this.fedUpBots.has(seat)) say(seat, BOT_REPLY);
      }, REPLY_AFTER + i * REPLY_EVERY);
    });
    if (quitter === undefined) return;
    this.timers.set(() => {
      if (!playing()) return;
      say(quitter, BOT_GOODBYE);
      this.leaving.push(quitter);
      this.publish();
    }, REPLY_AFTER + bots.length * REPLY_EVERY + REPLY_AFTER);
  }

  private letBotsLeave(): void {
    const state = this.state!;
    while (this.leaving.length > 0 && state.canQuit()) state.applyAction(this.leaving.shift()!, { type: "quit" });
  }

  private sendChat(memberId: string): void {
    this.deliver(memberId, { t: "chat", lines: this.chat, all: true });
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

  /** The connection of a member is gone, for now or for good: their place waits a moment. */
  drop(memberId: string): void {
    const member = this.members.find((m) => m.id === memberId);
    if (!member || !member.connected) return;
    member.connected = false;
    this.wake();
    this.broadcastLobby();
    this.onChange();
  }

  /** A new connection of a member who is still here. */
  private resume(memberId: string, key: string): boolean {
    const member = this.members.find((m) => m.key === key);
    if (!member) return false;
    const old = member.id;
    member.id = memberId;
    member.connected = true;
    if (this.hostId === old) this.hostId = memberId;
    this.seatOwners = this.seatOwners.map((owner) => (owner === old ? memberId : owner));
    this.wake();
    if (this.state) this.deliver(memberId, { t: "started" });
    this.broadcastLobby();
    this.sendChat(memberId);
    this.publish();
    return true;
  }

  /** Sets the clocks after someone came, went or lost their connection. */
  private wake(): void {
    for (const t of this.dropTimers.values()) this.timers.clear(t);
    this.dropTimers.clear();
    if (this.emptyTimer !== null) this.timers.clear(this.emptyTimer);
    this.emptyTimer = null;
    if (this.closed) return;
    if (!this.members.some((m) => m.connected)) {
      // Nobody is looking: the table waits as it is.
      this.stopTimers();
      if (this.emptyGrace > 0) this.emptyTimer = this.timers.set(() => this.close("Everyone left."), this.emptyGrace);
      return;
    }
    for (const m of this.members) {
      if (m.connected) continue;
      this.dropTimers.set(m.id, this.timers.set(() => this.disconnect(m.id), this.state ? this.dropGrace : this.lobbyGrace));
    }
  }

  /** The table as text, to be put back together by `restore`. */
  save(): string {
    const { members, hostId, settings, seatOwners, autopilotSeat, pacedLog, chat } = this;
    return JSON.stringify({ members, hostId, settings, seatOwners, autopilotSeat, pacedLog, chat, leftSeats: [...this.leftSeats], state: this.state?.save() ?? null });
  }

  /** Continues a saved table. `isHere` tells which members still have a connection. */
  restore(text: string, isHere: (memberId: string) => boolean): void {
    const { leftSeats, state, ...rest } = JSON.parse(text);
    Object.assign(this, rest);
    this.leftSeats = new Map(leftSeats);
    this.state = state === null ? null : GameState.load(state);
    for (const m of this.members) m.connected = isHere(m.id);
    this.wake();
    this.scheduleAutomation();
  }

  /** A member is gone. In a running game a bot takes their seat until they come back
   *  under the same name. */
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
    if (this.hostId === memberId) this.hostId = (this.members.find((m) => m.connected) ?? this.members[0])?.id ?? "";
    this.wake();
    this.broadcastLobby();
  }

  /** A member leaves on purpose: nobody waits for them. */
  leave(memberId: string): void {
    this.disconnect(memberId);
  }

  close(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.stopTimers();
    for (const m of this.members) this.deliver(m.id, { t: "closed", reason });
    this.members = [];
    this.wake();
    this.state = null;
    this.onEmpty();
  }

  lobbyFor(memberId: string): LobbyInfo {
    return {
      code: this.code,
      you: memberId,
      host: this.hostId,
      members: this.members.map((m) => ({ id: m.id, name: m.name, away: !m.connected })),
      settings: { ...this.settings, sets: [...this.settings.sets] },
      in_game: this.state !== null,
    };
  }

  private broadcastLobby(): void {
    for (const m of this.members) if (m.connected) this.deliver(m.id, { t: "lobby", lobby: this.lobbyFor(m.id) });
    this.onChange();
  }

  /** A member joins a running game: if their name matches a seat whose player left, they take it back. */
  private rejoin(memberId: string, name: string, secret: string): string {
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
    this.members.push({ id: memberId, name: state.players[seat].name, connected: true, key: secret });
    if (!this.hostId) this.hostId = memberId;
    this.wake();
    state.addLog(`${state.players[seat].name} is back at the table.`);
    this.deliver(memberId, { t: "started" });
    this.broadcastLobby();
    this.sendChat(memberId);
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
    this.letBotsLeave();
    this.seatOwners.forEach((owner, seat) => {
      if (owner) this.deliver(owner, { t: "view", view: state.getView(seat) });
    });
    this.scheduleAutomation();
    this.onChange();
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
    if (!state || state.isOver() || !this.members.some((m) => m.connected)) return;
    if (state.phase === Phase.CHOOSE_CHARACTER) {
      if (this.noClock) return;
      // Everyone picks at once; for a human who stalls, a bot picks.
      this.afkTimer = this.timers.set(() => this.onAfkTimer(), PICK_TIMEOUT);
      return;
    }
    const actor = state.getActorSeat();
    // Autopilot only lasts while the away player keeps the move.
    if (actor !== this.autopilotSeat) this.autopilotSeat = -1;
    if (this.seatOwners[actor] === "" || actor === this.autopilotSeat) {
      this.botTimer = this.timers.set(() => this.onBotTimer(), this.botDelay * this.botPace());
    } else if (!this.noClock) {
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
