// The game table. It only draws the view and turns clicks into actions; all rules
// live in the engine. Port of table_screen.gd.
//
// Playing a card that needs a target is a short wizard:
//   pick card -> pick player (click their seat) -> (Panico!/Cat Balou/Rag Time/Can Can) pick which of their cards.
// Tap the selected card again, press Escape or right-click to put it back.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as C from "../../shared/cards";
import type { Card } from "../../shared/cards";
import * as Ch from "../../shared/characters";
import * as R from "../../shared/roles";
import * as F from "../../shared/feats";
import * as Ev from "../../shared/events";
import { CHOICE, DRAW_COLORADO, DRAW_DON_BELL, DRAW_HELENA, DRAW_JOURDONNAIS, DRAW_JULIE, DRAW_TEREN, DRAW_VENDETTA, drawFor, JAIL_HEART, Phase, REASON_TOLL, REASON_BRAWL, REASON_EMPORIO, REASON_SHOT, REASON_STAMPEDE, REASON_STANDOFF, REASON_VOLLEY, RANDOM_HAND_CARD, type Action, type Mode, type View } from "../../shared/game";
import { CardBack, CardFace, CharacterCard, EventCard, RoleCard } from "../components/Cards";
import { Overlay } from "../components/Overlay";
import { Rules } from "../components/Rules";
import { Seat, type Callout } from "../components/Seat";
import { Train } from "../components/Train";
import * as Sound from "../sound";
import { CARD_NAMES, cardName, characterName, cleanText, isBotName, logKind, playerName, ROLE_COLORS, shortText, trainArt, typeBadge } from "../ui";

type Mood = "you" | "danger" | "neutral" | "win" | "lose";
interface Status {
  head: string;
  body: string;
  mood: Mood;
  cards?: Card[];
  playable?: boolean;
  /** The action that takes one of `cards` (General Store by default). */
  take?: string;
  /** What to write under each of `cards`, when the name on the card is not enough. */
  labels?: string[];
}

type Pop =
  | { kind: "rules" }
  | { kind: "log" }
  | { kind: "leave" }
  /** What I can do besides playing cards; `market`: only buying that card. */
  | { kind: "abilities"; market?: number }
  | { kind: "card"; card: Card; seat: number }
  | { kind: "character"; seat: number }
  | { kind: "event"; id: string }
  | { kind: "station"; id: string }
  | { kind: "loco" }
  | { kind: "identity"; which: "role" | "character" }
  | { kind: "pick" }
  | { kind: "results" }
  | null;

const HISTORY_LIMIT = 300;
const FEED_SIZE = 3;

const needsExtra = (kind: string) => [C.BRAWL, C.TEQUILA_CARD, C.WHISKY, C.SPRINGFIELD, C.RAG_TIME, C.AIM].includes(kind);
/** Whether `card` can go along with a card that needs a second one: Aim takes a BANG! card. */
const fitsWith = (kind: string, card: Card) => kind !== C.AIM || card.kind === C.SHOT;
const needsCardChoice = (kind: string) => [C.HEIST, C.SABOTAGE, C.RAG_TIME, C.SQUAW, C.SWITCH].includes(kind);

export function Table({ view, shared = false, chat, send, onLeave, onAgain, error, tableCode, online }: {
  view: View;
  /** The chat button, at an online table. */
  chat: React.ReactNode;
  send: (action: Action) => void;
  onLeave: () => void;
  /** The host of an online table, after a game: back to the lobby with everyone. */
  onAgain?: () => void;
  /** Hot seat: whoever holds the device, the result is for everyone looking. */
  shared?: boolean;
  error: { message: string; key: number } | null;
  tableCode: string;
  online: boolean;
}) {
  const [selected, setSelected] = useState<Card | null>(null);
  const [selectedTarget, setSelectedTarget] = useState(-1);
  /** A green card in play or a character's own shot being used (instead of a hand card). */
  const [mode, setMode] = useState<Mode | null>(null);
  const [modeCard, setModeCard] = useState(-1);
  const [selectedExtra, setSelectedExtra] = useState(-1);
  const [sidMode, setSidMode] = useState(false);
  const [sidPicks, setSidPicks] = useState<number[]>([]);
  const [docMode, setDocMode] = useState(false);
  const [docPicks, setDocPicks] = useState<number[]>([]);
  const [pop, setPop] = useState<Pop>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [feed, setFeed] = useState<string[]>([]);
  const [callouts, setCallouts] = useState<Record<number, Callout>>({});
  const [roleOff, setRoleOff] = useState(false);
  /** Hot seat: while others play, everyone is looking. The hand and the role lie face down until the next move. */
  const covered = shared && view.actor_seat !== view.my_seat && view.phase !== Phase.GAME_OVER && view.offers.length === 0;
  const hideRole = roleOff || covered;
  const [muted, setMutedState] = useState(Sound.isMuted());
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [toast, setToast] = useState<string | null>(null);
  const lastTotal = useRef(-1);
  const pickShown = useRef(false);
  const resultsShown = useRef(false);
  const calloutKey = useRef(0);
  const areaRef = useRef<HTMLDivElement>(null);
  const wasOval = useRef(false);
  const middleRef = useRef<HTMLDivElement>(null);
  // The small table: the middle takes the room between the plates above and below it, whatever they
  // hold, and leaves out the last move and then the piles when that is not enough.
  useLayoutEffect(() => {
    const el = middleRef.current;
    if (!el) return;
    const table = el.closest<HTMLElement>(".oval");
    el.dataset.fit = "0";
    if (!table) {
      if (el.dataset.placed) el.style.top = el.style.bottom = "";
      delete el.dataset.placed;
      return;
    }
    const above = table.querySelector<HTMLElement>(".plate.on-top");
    const own = table.querySelector<HTMLElement>(".plate.me");
    const choosing = el.classList.contains("choosing");
    el.dataset.placed = "1";
    el.style.top = `${choosing ? 4 : above ? above.offsetTop + above.offsetHeight + 6 : 16}px`;
    el.style.bottom = `${choosing ? 4 : own ? table.clientHeight - own.offsetTop + 6 : 16}px`;
    const parts = [...el.children] as HTMLElement[];
    for (let fit = 1; fit <= 3; fit++) {
      const shown = parts.filter((c) => c.offsetHeight > 0);
      if (shown.reduce((h, c) => h + c.offsetHeight, 6 * (shown.length - 1)) <= el.clientHeight) break;
      el.dataset.fit = String(fit);
    }
  });
  const [area, setArea] = useState({ w: 900, h: 500 });

  const compact = size.w < 980 || size.h < 600;
  const players = view.players;
  const mySeat = view.my_seat;
  const me = players[mySeat];
  const myMove = view.actor_seat === mySeat;

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // The table area's own size decides where the seats go and what fits in the middle.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setArea({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, [compact]);

  // Engine refusals show for a few seconds.
  useEffect(() => {
    if (!error) return;
    setToast(error.message);
    Sound.play("invalid");
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [error]);

  const cancelSelection = useCallback(() => {
    setSelected(null);
    setSelectedTarget(-1);
    setSelectedExtra(-1);
    setMode(null);
    setModeCard(-1);
  }, []);

  const doSend = useCallback(
    (action: Action) => {
      cancelSelection();
      setToast(null);
      const { label: _label, ...clean } = action;
      send(clean as Action);
    },
    [send, cancelSelection],
  );

  // New log lines: history, feed, sounds and the callouts on the seats.
  useEffect(() => {
    const total = view.log_total;
    if (lastTotal.current === -1) {
      setHistory(view.log.slice(-HISTORY_LIMIT));
      setFeed(view.log.slice(-FEED_SIZE).reverse());
      lastTotal.current = total;
      if (view.phase === Phase.CHOOSE_CHARACTER) Sound.play("gamestart");
      return;
    }
    const fresh = Math.min(total - lastTotal.current, view.log.length);
    lastTotal.current = total;
    if (fresh <= 0) return;
    const lines = view.log.slice(-fresh);
    setHistory((h) => [...h, ...lines].slice(-HISTORY_LIMIT));
    setFeed((f) => [...[...lines].reverse(), ...f].slice(0, FEED_SIZE));
    for (const line of lines) Sound.playForLine(line);
    const names = view.players.map((p) => p.name);
    const next: Record<number, Callout> = {};
    for (const line of lines) {
      const [label, color] = logKind(line);
      if (label === "NEWS" || label === "PICK") continue;
      const who = names.findIndex((n) => line.startsWith(n + " ") || line.startsWith(n + "'s "));
      if (who !== -1) next[who] = { text: label, color, key: ++calloutKey.current };
      const shot = line.match(/ (?:shoots at|challenges|punches|fires the \w+(?: \w+)? at|plays Panico! on|plays Cat Balou on) (.+?)(?:!|'s |\.| to )/);
      if (shot) {
        const target = names.findIndex((n) => n === shot[1]);
        if (target !== -1) next[target] = { text: "TARGET", color: "#c4422c", key: ++calloutKey.current };
      }
    }
    if (Object.keys(next).length > 0) setCallouts((c) => ({ ...c, ...next }));
  }, [view]);

  // Callouts fade after a while.
  useEffect(() => {
    if (Object.keys(callouts).length === 0) return;
    const t = setTimeout(() => setCallouts({}), 2600);
    return () => clearTimeout(t);
  }, [callouts]);

  // Drop a half-finished selection once it no longer makes sense.
  useEffect(() => {
    if (selected) {
      const options = view.options;
      const stillValid =
        (view.phase === Phase.PLAY && selected.id in options && (selectedTarget === -1 || options[selected.id].includes(selectedTarget))) ||
        (view.phase === Phase.PLAY && needsExtra(selected.kind) && view.hand.some((c) => c.id === selected.id));
      if (!stillValid) cancelSelection();
    }
    if (mode && !view.modes.some((m) => m.id === mode.id)) cancelSelection();
    if (sidMode && !view.sid_heal_ok) {
      setSidMode(false);
      setSidPicks([]);
    }
    if (docMode && !(view.phase === Phase.PLAY && myMove)) {
      setDocMode(false);
      setDocPicks([]);
    }
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  // The character pick opens once at the start; the results once at the end.
  useEffect(() => {
    if (view.phase === Phase.CHOOSE_CHARACTER && view.offers.length > 0 && !pickShown.current) {
      pickShown.current = true;
      setPop({ kind: "pick" });
    }
    if (view.phase !== Phase.CHOOSE_CHARACTER && pop?.kind === "pick") setPop(null);
    if (view.phase === Phase.GAME_OVER && !resultsShown.current) {
      resultsShown.current = true;
      setTimeout(() => setPop({ kind: "results" }), 900);
    }
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape or a right-click puts a selected card back.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pop && (selected || mode || sidMode || docMode)) {
        cancelSelection();
        setSidMode(false);
        setSidPicks([]);
        setDocMode(false);
        setDocPicks([]);
      }
    };
    const menu = (e: MouseEvent) => {
      if (!pop && (selected || mode || sidMode || docMode)) {
        e.preventDefault();
        cancelSelection();
        setSidMode(false);
        setSidPicks([]);
        setDocMode(false);
        setDocPicks([]);
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("contextmenu", menu);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("contextmenu", menu);
    };
  }, [selected, mode, sidMode, docMode, pop, cancelSelection]);

  const name = (seat: number) => playerName(players[seat]?.name ?? "");

  // ===========================================================================
  // Input
  // ===========================================================================

  /** What a card does now: a Money Bag copies the brown card on top of the discard pile. */
  const playedAs = (card: Card) => (card.kind === C.MONEY_BAG && view.discard_top ? view.discard_top.kind : card.kind);
  /** The mode still needs one of my cards. */
  const modeWantsCard = mode !== null && mode.cards.length > 1 && modeCard === -1;
  const aiming = mode !== null || selected !== null;
  /** Only cards in front of a player will do, not one from their hand. */
  const onlyInPlay = mode ? !!mode.in_play : selected !== null && [C.SQUAW, C.SWITCH].includes(playedAs(selected));
  const aimsAtCards = mode ? mode.choice : selected !== null && needsCardChoice(playedAs(selected));
  const startMode = (m: Mode) => {
    cancelSelection();
    if (!m.aim && m.cards.length <= 1) return doSend(m.cards.length === 1 ? { ...m.action, card_id: m.cards[0] } : m.action);
    setMode(m);
    if (m.cards.length === 1) setModeCard(m.cards[0]);
  };

  const onCardPressed = (card: Card) => {
    if (mode) {
      if (!mode.aim && mode.cards.includes(card.id)) doSend({ ...mode.action, card_id: card.id });
      else if (mode.cards.length > 1 && mode.cards.includes(card.id)) setModeCard(card.id === modeCard ? -1 : card.id);
      else cancelSelection();
      return;
    }
    if (sidMode) {
      setSidPicks((p) => (p.includes(card.id) ? p.filter((x) => x !== card.id) : p.length < 2 ? [...p, card.id] : p));
      return;
    }
    if (docMode) {
      setDocPicks((p) => (p.includes(card.id) ? p.filter((x) => x !== card.id) : p.length < 2 ? [...p, card.id] : p));
      return;
    }
    // Brawl, Tequila, Whisky, Springfield, Rag Time: the card discarded along with the one being played.
    if (selected && selectedExtra === -1 && needsExtra(selected.kind) && card.id !== selected.id) {
      if (!fitsWith(selected.kind, card)) return setToast(`${cardName(selected.kind)} goes with a ${cardName(C.SHOT)} card.`);
      setSelectedExtra(card.id);
      if (C.targetingOf(selected.kind) === "none") {
        doSend({ type: "play", card_id: selected.id, extra_card_id: card.id });
      }
      return;
    }
    const drawCard = view.phase === Phase.DRAW && myMove ? view.draw_choices.find((c) => c.type === "dutch_discard" && c.card_id === card.id) : undefined;
    if (drawCard) return doSend(drawCard);
    if (!(card.id in view.options)) {
      // Not playable now: show what it does instead of ignoring the tap.
      setPop({ kind: "card", card, seat: -4 });
      return;
    }
    if (view.phase === Phase.PLAY) {
      if (selected && selected.id === card.id) {
        cancelSelection();
        return;
      }
      if (needsExtra(card.kind)) {
        setSelected(card);
        setSelectedTarget(-1);
        setSelectedExtra(-1);
        return;
      }
      // The engine lists the seats a card can be aimed at; none means it needs no target.
      const targets = view.options[card.id];
      if (targets.length === 0) {
        doSend({ type: "play", card_id: card.id });
      } else {
        // Even with one possible target, wait for a tap on it: the card may be a misclick.
        setSelected(card);
        setSelectedTarget(-1);
        setSelectedExtra(-1);
      }
    } else if (view.phase === Phase.RESPOND) {
      doSend({ type: "respond", card_id: card.id });
    } else if (view.phase === Phase.DISCARD) {
      doSend({ type: "discard", card_id: card.id });
    }
  };

  const ask = view.phase === Phase.FLIP && myMove ? view.flip?.ask : undefined;
  const answer = (index: number) => doSend({ type: "choose_flip", card_id: index });
  const readyToAim = mode ? !modeWantsCard : selected !== null && !(needsExtra(selected.kind) && selectedExtra === -1);
  const sendAt = (seat: number, targetCard = RANDOM_HAND_CARD) => {
    if (mode) doSend({ ...mode.action, ...(modeCard !== -1 ? { card_id: modeCard } : {}), target: seat, target_card: targetCard });
    else if (selected) doSend(playAction(selected.id, seat, targetCard));
  };

  // Panico!, Cat Balou and the like, straight on the table: a card in front of a player is
  // that card, anywhere else on the player is a random card from their hand.
  /** Brawl: whose card I take now. */
  const brawlVictim = view.phase === Phase.RESPOND && myMove && view.pending.reason === REASON_BRAWL ? Number(view.pending.victim) : -1;

  // Drawing from a player, or a card in front of one: they are tapped on the table, not picked from a list.
  const drawAtSeats = view.phase === Phase.DRAW && myMove
    ? view.draw_choices.filter((c) => ["draw_hand", "legend_jesse_look", "vera_copy", "draw_play"].includes(c.type) && !players[Number(c.target)]?.gone)
    : [];
  const drawsCards = drawAtSeats.some((c) => c.type === "draw_play");
  const drawKinds = new Set(view.phase === Phase.DRAW ? view.draw_choices.map((c) => c.type) : []);
  const drawHint = drawKinds.has("draw_hand") ? "Tap a glowing player to draw from their hand, or tap the deck."
    : drawKinds.has("legend_jesse_look") ? "Tap a glowing player to look at their hand."
    : drawKinds.has("vera_copy") ? "Tap a glowing player to take their ability."
    : drawKinds.has("draw_play") ? "Tap a card in front of a player to take it, or tap the deck."
    : drawKinds.has("draw_discard") ? "Tap the deck or the discard pile."
    : drawKinds.has("kit_take") ? "Tap a card to take it."
    : drawKinds.has("dutch_discard") ? "Tap one of the glowing cards in your hand to discard it."
    : drawKinds.has("draw_deck") ? "Tap the deck."
    : "Pick how you draw.";
  const drawFrom = (seat: number, cardId?: number) => {
    const mine = drawAtSeats.filter((c) => c.target === seat && (cardId === undefined || c.card_id === cardId));
    if (mine.length === 1) doSend(mine[0]);
    else if (mine.length > 1) setToast("Tap the card you want to take.");
  };

  /** Choices made with a pile, a card in my hand, or the cards Kit Carlson looks at. */
  const tappedElsewhere = (c: Action) =>
    ["draw_deck", "draw_discard", "kit_take"].includes(c.type) || (c.type === "dutch_discard" && view.hand.some((h) => h.id === c.card_id));
  const drawing = view.phase === Phase.DRAW && myMove ? view.draw_choices : [];
  const deckChoice: Action | undefined = view.phase === Phase.FLIP && myMove && view.flip?.kind === JAIL_HEART
    ? { type: "choose_flip", card_id: -1 }
    : drawing.find((c) => c.type === "draw_deck");
  const discardChoice = drawing.find((c) => c.type === "draw_discard");

  // My own cards in play that can be used now, by card: to answer with, or on my turn.
  const inFront = [...me.equipment, ...(me.weapon ? [me.weapon] : [])];
  const free = view.phase === Phase.PLAY && myMove && !aiming && !sidMode && !docMode;
  const modeOfCard = (id: number) => view.modes.filter((m) => m.cards.length === 1 && m.cards[0] === id);
  const usable = inFront
    .filter((c) => (view.phase === Phase.RESPOND && myMove ? c.id in view.options : free ? modeOfCard(c.id).length === 1 : modeWantsCard && !!mode?.cards.includes(c.id)))
    .map((c) => c.id);
  const useOwnCard = (card: Card) => {
    if (view.phase === Phase.RESPOND) doSend({ type: "respond", card_id: card.id });
    else if (free) startMode(modeOfCard(card.id)[0]);
    else setModeCard(card.id);
  };

  /** Something that has to be done before anything else. */
  const mustFirst = view.actions.some((a) => a.type === "gr_josh_use" || a.type === "feat_boast_place");
  // Everything else I can do now: listed when I tap myself.
  const abilities: { label: string; run: () => void; market?: number }[] = [];
  if (view.sid_heal_ok && !sidMode && !covered) abilities.push({ label: "Discard 2 cards: +1 health", run: () => {
    cancelSelection();
    setSidMode(true);
    setSidPicks([]);
  } });
  if (view.phase === Phase.PLAY && myMove && !mustFirst) {
    for (const m of view.modes) if (!inFront.some((c) => usable.includes(c.id) && modeOfCard(c.id)[0] === m)) abilities.push({ label: cleanText(m.label), run: () => startMode(m) });
    for (const action of view.actions) abilities.push({
      label: cleanText(action.label ?? action.type),
      market: action.type === "gr_buy" ? Number(action.index) : undefined,
      run: action.type === "doc_start" ? () => {
        cancelSelection();
        setDocMode(true);
        setDocPicks([]);
      } : () => doSend(action),
    });
  }
  const cancelAll = () => {
    cancelSelection();
    setSidMode(false);
    setSidPicks([]);
    setDocMode(false);
    setDocPicks([]);
  };
  /** Which cards in play can be picked: the only way when that player has no hand. */
  const askForCard = () => setToast(onlyInPlay || !aimsAtCards ? "Tap one of the cards in front of them." : "Their hand is empty: tap one of the cards in front of them.");

  const onSeatTapped = (seat: number) => {
    if (docMode) {
      send({ type: "holyday_bang", card_ids: docPicks, target: seat });
      cancelAll();
      return;
    }
    if (brawlVictim !== -1) {
      if (players[seat].hand_count > 0) doSend({ type: "brawl_take", card_id: RANDOM_HAND_CARD });
      else setToast("Their hand is empty: tap one of the cards in front of them.");
      return;
    }
    if (drawAtSeats.length > 0) return drawFrom(seat);
    if (ask) return answer(ask.options.findIndex((o) => o.seat === seat));
    if (readyToAim && aimsAtCards && (onlyInPlay || players[seat].hand_count === 0)) askForCard();
    else if (readyToAim) sendAt(seat);
  };
  const onSeatCardTapped = (seat: number, card: Card) => {
    if (drawsCards) return drawFrom(seat, card.id);
    if (brawlVictim !== -1 && !C.isGold(card.kind)) return doSend({ type: "brawl_take", card_id: card.id });
    if (!readyToAim) return;
    if (C.isGold(card.kind)) setToast(`The ${cardName(card.kind)} can't be taken: it is a Gold Rush card.`);
    else sendAt(seat, card.id);
  };

  const playAction = (cardId: number, target = -1, targetCard = -1): Action => {
    const action: Action = { type: "play", card_id: cardId, target, target_card: targetCard };
    if (selectedExtra !== -1) action.extra_card_id = selectedExtra;
    return action;
  };

  // Seats you can aim the selected card at.
  const targets = useMemo<number[]>(() => {
    if (docMode) return docPicks.length === 2 ? players.filter((p) => p.seat !== mySeat && p.alive && p.distance <= view.my_range).map((p) => p.seat) : [];
    if (brawlVictim !== -1) return [brawlVictim];
    if (drawAtSeats.length > 0) return [...new Set(drawAtSeats.map((c) => Number(c.target)))];
    if (ask) return ask.options.flatMap((o) => (o.seat === undefined ? [] : [o.seat]));
    if (mode && selectedTarget === -1 && myMove && view.phase === Phase.PLAY) return modeWantsCard ? [] : mode.targets;
    if (!selected || selectedTarget !== -1 || !myMove || view.phase !== Phase.PLAY) return [];
    if (needsExtra(selected.kind) && selectedExtra === -1) return [];
    return view.options[selected.id] ?? [];
  }, [selected, selectedTarget, selectedExtra, view, myMove, mode, modeWantsCard, docMode, docPicks]);

  // ===========================================================================
  // Status (the banner in the middle of the table)
  // ===========================================================================

  const status = useMemo<Status>(() => {
    const make = (head: string, body: string, mood: Mood): Status => ({ head, body, mood });
    switch (view.phase) {
      case Phase.GAME_OVER: {
        const won = R.isWinner(me.role, view.winners, mySeat);
        return make(shared ? "Game over" : won ? "Victory!" : "Defeat", `${view.winners.startsWith("seat:") ? `${players[Number(view.winners.slice(5))] ? name(Number(view.winners.slice(5))) : "Nobody"} is the last one in play` : R.winText(view.winners)}.`, won || shared ? "win" : "lose");
      }
      case Phase.CHOOSE_CHARACTER: {
        if (view.offers.length > 0) return make("Choose your character", shared ? "Pick one of your two characters to start." : "Pick one of your two characters to start. Everyone picks at the same time.", "you");
        const waiting = view.choosing.map(name);
        if (waiting.length === 0) return make("Choosing characters", "Waiting for everyone to pick.", "neutral");
        return make("Waiting for the others", `Still choosing: ${waiting.join(", ")}.`, "neutral");
      }
      case Phase.DRAW:
        if (myMove && drawKinds.has("kit_take")) return { head: "Draw your cards", body: drawHint, mood: "you", cards: view.kit_look, playable: true, take: "kit_take" };
        if (myMove) return make("Draw your cards", drawHint, "you");
        return make(`${name(view.current_seat)} is drawing`, "", "neutral");
      case Phase.FLIP: {
        const { seat, kind, cards, ask: question } = view.flip!;
        if (kind === CHOICE) {
          if (seat !== mySeat) return make(`${name(seat)} is choosing`, question?.title ?? "", "neutral");
          const shown = question!.options.filter((o) => o.card);
          return { head: cleanText(question!.title), body: cleanText(question!.body), mood: question!.title === "You're shot at!" ? "danger" : "you", cards: shown.map((o) => o.card!), playable: true, take: CHOICE, labels: shown.map((o) => (o.label === cardName(o.card!.kind) ? "" : o.label)) };
        }
        if (kind === JAIL_HEART) {
          return seat === mySeat
            ? { head: "You are in Jail", body: "Discard a Heart to get out, or tap the deck to draw!", mood: "you", cards, playable: true, take: "choose_flip" }
            : { head: `${name(seat)} is in Jail`, body: "Discarding a Heart, or drawing?", mood: "neutral" };
        }
        const why = DRAW_GOALS[kind] ?? "a Heart makes the BANG! miss";
        return seat === mySeat
          ? { head: `Draw! for ${drawFor(kind)}`, body: `Choose a card: ${why}.`, mood: "you", cards, playable: true, take: "choose_flip" }
          : { head: `Draw! for ${drawFor(kind)}`, body: `${name(seat)} is choosing a card.`, mood: "neutral", cards };
      }
      case Phase.RESPOND:
        return respondStatus();
      case Phase.DISCARD:
        if (myMove) {
          const n = view.to_discard;
          return make(`Discard ${n} card${n === 1 ? "" : "s"}`, "You hold more cards than your health.", "you");
        }
        return make(`${name(view.current_seat)} is discarding`, "Down to their health.", "neutral");
    }
    if (!myMove) {
      const current = players[view.current_seat];
      return make(`${name(view.current_seat)}'s turn`, `${isBotName(current.name) ? "Bot" : "Player"} · ${characterName(current.character)}`, "neutral");
    }
    if (!me.alive) return make("You're out", "Watch the rest of the showdown.", "neutral");
    if (sidMode) return make("Sid Ketchum", `Tap two cards to discard for 1 health (${sidPicks.length} of 2). Tap here to cancel.`, "you");
    if (docMode) return make("Doc Holyday", docPicks.length < 2 ? `Tap two cards to discard (${docPicks.length} of 2). Tap here to cancel.` : "Tap a glowing player to shoot, or tap here to cancel.", "you");
    if (mode) {
      if (modeWantsCard) return make(mode.label, "Tap the card to use for it, or tap here to cancel.", "you");
      if (selectedTarget !== -1) return make("Pick a card", `Which of ${name(selectedTarget)}'s cards?`, "you");
      return make(cleanText(mode.label), `${onlyInPlay ? "Tap a card in front of a player." : mode.choice ? "Tap a card in front of a player, or the player for a random card from their hand." : "Tap a glowing player."} Tap here to cancel.`, "you");
    }
    if (selected) {
      const cn = cardName(selected.kind);
      if (selectedExtra === -1 && needsExtra(selected.kind)) return make("Pick a second card", `It goes with the ${cn}: tap a card to discard.`, "you");
      if (selectedTarget === -1 && onlyInPlay) return make(cn, "Tap a card in front of a player.", "you");
      if (selectedTarget === -1 && needsCardChoice(playedAs(selected))) return make(cn, "Tap a card in front of a player, or the player for a random card from their hand.", "you");
      if (selectedTarget === -1) return make("Pick a target", `${cn}: tap a glowing player, or tap the card again to put it back.`, "you");
      return make("Pick a card", `Which of ${name(selectedTarget)}'s cards? Tap ${cn} again to put it back.`, "you");
    }
    return make("Your turn", `${view.can_shoot ? "Play cards, then end your turn." : "Bang! used. Play other cards or end your turn."}${abilities.length > 0 ? " Tap yourself for more." : ""}`, "you");
  }, [view, selected, selectedTarget, selectedExtra, sidMode, sidPicks, docMode, docPicks, mode, modeWantsCard]); // eslint-disable-line react-hooks/exhaustive-deps

  function respondStatus(): Status {
    const p = view.pending;
    const responder = Number(p.responder);
    const mine = responder === mySeat;
    const attacker = name(Number(p.attacker));
    const who = mine ? "You" : name(responder);
    const mood: Mood = mine ? "danger" : "neutral";
    switch (String(p.reason)) {
      case REASON_BRAWL: {
        const victim = name(Number(p.victim));
        return mine ? { head: "Brawl", body: `Tap ${victim} for a card from their hand, or a card in front of them.`, mood: "you" } : { head: "Brawl", body: `${attacker} takes a card from ${victim}.`, mood: "neutral" };
      }
      case REASON_SHOT: {
        const dodges = Number(p.dodges_left);
        const need = dodges <= 1 ? "a Mancato!" : `${dodges} Mancato! cards`;
        if (mine) return { head: "You're shot at!", body: `${attacker} fires at you. Play ${need} or take the hit.`, mood };
        return { head: `${attacker} shoots ${who}`, body: `${who} may play ${need}.`, mood };
      }
      case REASON_VOLLEY:
        return { head: "Gatling!", body: `${who} must play a Mancato! or lose 1 health.`, mood };
      case REASON_STAMPEDE:
        return { head: "Indiani!", body: `${who} must discard a Bang! or lose 1 health.`, mood };
      case REASON_EMPORIO:
        return mine
          ? { head: "General Store", body: "Tap a card to take it.", mood: "you", cards: p.cards, playable: true }
          : { head: "General Store", body: `${who} is choosing a card.`, mood: "neutral", cards: p.cards };
      case REASON_TOLL:
        return mine
          ? { head: "Paul Regret", body: `Discard another card to shoot at ${name(Number(p.target))}.`, mood: "you" }
          : { head: `${who} shoots ${name(Number(p.target))}`, body: `${who} must discard another card.`, mood: "neutral" };
      case REASON_STANDOFF: {
        const opponent = name(Number(p.opponent));
        if (mine) return { head: "Duello!", body: `Discard a Bang! or back down against ${opponent}.`, mood };
        return { head: "Duello!", body: `${who} must answer ${opponent} with a Bang!`, mood };
      }
    }
    return { head: "", body: "", mood: "neutral" };
  }

  // ===========================================================================
  // What has no card, player or pile to tap: it stands in the middle of the table
  // ===========================================================================

  const buttons: React.ReactNode[] = [];
  const btn = (label: string, onClick: () => void, kind: "" | "primary" | "ghost" | "danger" = "", key?: string) =>
    buttons.push(
      <button key={key ?? label + buttons.length} className={`btn small ${kind}`} onClick={onClick}>
        {label}
      </button>,
    );

  (() => {
    if (view.phase === Phase.GAME_OVER) {
      btn("See the results", () => setPop({ kind: "results" }), "ghost");
      btn("Back to the menu", onLeave, onAgain ? "ghost" : "primary");
      if (onAgain) btn("Play again", onAgain, "primary");
      return;
    }
    if (view.phase === Phase.CHOOSE_CHARACTER) {
      if (view.offers.length > 0) btn("Choose", () => setPop({ kind: "pick" }), "primary");
      return;
    }
    if (sidMode) {
      if (sidPicks.length === 2) {
        btn("Discard them: +1 health", () => {
          send({ type: "sid_heal", card_ids: sidPicks });
          setSidMode(false);
          setSidPicks([]);
        }, "primary");
      }
      return;
    }
    if (docMode) return;
    if (!myMove) return;
    switch (view.phase) {
      case Phase.PLAY:
        if (aiming) break;
        // While Josh McCloud holds a card he drew, or a Fame token must be placed, that comes first.
        if (mustFirst) for (const action of view.actions) btn(cleanText(action.label ?? action.type), () => doSend(action));
        else btn("End turn", () => doSend({ type: "end_turn" }), "primary");
        break;
      case Phase.RESPOND:
        if (![REASON_BRAWL, REASON_EMPORIO, REASON_TOLL].includes(String(view.pending.reason))) {
          const giveUp = view.pending.reason === REASON_STANDOFF ? "Back down: −1 health" : view.pending.reason === REASON_STAMPEDE ? "Get trampled: −1 health" : "Take the hit: −1 health";
          btn(giveUp, () => doSend({ type: "respond", card_id: -1 }), "danger");
        }
        break;
      case Phase.FLIP:
        // The cards are in the middle of the table, and a long list opens in a pop-up.
        if (ask && ask.options.length <= 9) ask.options.forEach((o, i) => o.card || (o.seat !== undefined && !players[o.seat]?.gone) || btn(cleanText(o.label), () => answer(i), i === 0 ? "primary" : "", `ask${i}`));
        break;
      case Phase.DRAW:
        for (const choice of view.draw_choices) if (!drawAtSeats.includes(choice) && !tappedElsewhere(choice)) btn(cleanText(choice.label ?? choice.type), () => doSend(choice), "", JSON.stringify(choice));
        break;
    }
  })();

  // ===========================================================================
  // Rendering
  // ===========================================================================

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  // On a phone the seats sit in a horseshoe, in table order: you at the bottom, the next
  // player bottom-left, then up the left side, across the top and down the right side to
  // the player before you (bottom-right). So the rows read as distance: nearest at the bottom.
  const phone = compact && size.w < 700;
  const phoneCell = (i: number, n: number): React.CSSProperties => {
    const others = n - 1;
    const perSide = Math.floor(others / 2);
    const top = others % 2 === 1 ? 1 : 0; // an odd one out sits alone at the top
    const rows = perSide + top;
    if (i === 0) return { gridColumn: "1 / span 2", gridRow: rows + 1 };
    const k = i - 1;
    if (k < perSide) return { gridColumn: 1, gridRow: rows - k };
    if (top && k === perSide) return { gridColumn: "1 / span 2", gridRow: 1, justifySelf: "center", width: "min(100%, 260px)" };
    const j = k - perSide - top;
    return { gridColumn: 2, gridRow: top + 1 + j };
  };

  // Seats in turn order, starting with you.
  const place = view.order.indexOf(mySeat);
  const order = players.map((_, i) => players[view.order[(place + i) % players.length]]).filter((p) => !p.gone);
  // The seats fit around a table of their own when there is room for them; otherwise they go in rows.
  const others = order.length - 1;
  const perSide = Math.floor(others / 2);
  const oneOnTop = others % 2 === 1;
  const extras = (view.gold_rush ? 66 : 0) + (view.legends_on ? 34 : 0) + (view.train ? 80 : 0);
  // That goes by the size of the screen, so that a line or a button more below the table never moves
  // everyone about; should it take too much, the table can be scrolled.
  const plate = view.gold_rush || view.legends_on || view.armed ? 116 : 98; // with cards in play
  const ovalMin = Math.max((perSide * plate + 70) / (perSide === 2 ? 0.86 : 1), (oneOnTop ? plate + 12 : 16) + 190);
  const oval = phone && size.w >= 350 && size.h - 240 - extras >= ovalMin;
  wasOval.current = oval;
  /** The next player at the bottom left, up that side, over the top and down the right side. */
  const ovalPlace = (i: number): React.CSSProperties => {
    if (i === 0) return { left: "50%", bottom: 4, transform: "translateX(-50%)" };
    const k = i - 1;
    if (oneOnTop && k === perSide) return { left: "50%", top: 4, transform: "translateX(-50%)" };
    const left = k < perSide;
    const row = left ? perSide - 1 - k : k - perSide - (oneOnTop ? 1 : 0); // 0 is the highest
    const side = { [left ? "left" : "right"]: 0 };
    const inset = perSide === 2 ? "7%" : "0%";
    // The plates at the ends grow towards the middle, so that cards in play never push them off the table.
    if (perSide > 1 && row === 0) return { ...side, top: `calc(8px + ${inset})` };
    if (perSide > 1 && row === perSide - 1) return { ...side, bottom: `calc(58px + ${inset})` };
    return { ...side, top: "calc(50% - 25px)", transform: "translateY(-50%)" };
  };
  const seatEls = order.map((p, i) => {
    const angle = Math.PI / 2 + (2 * Math.PI * i) / order.length;
    // Around the oval, kept inside the table area (a plate is about 236 x 96).
    const x = Math.min(Math.max(area.w / 2 + (area.w / 2 - 60) * Math.cos(angle), 122), area.w - 122);
    const y = Math.min(Math.max(area.h / 2 + (area.h / 2 - 34) * Math.sin(angle), 58), area.h - 52);
    const style = compact ? (oval ? ovalPlace(i) : phone ? phoneCell(i, order.length) : undefined) : ({ left: x, top: y } as React.CSSProperties);
    return (
      <Seat
        key={p.seat}
        player={p}
        view={view}
        targetable={targets.includes(p.seat)}
        compact={compact}
        phone={phone}
        oval={oval}
        onTop={oval && oneOnTop && i === perSide + 1}
        callout={callouts[p.seat]}
        onTarget={onSeatTapped}
        onTargetCard={drawsCards || p.seat === brawlVictim || (readyToAim && aimsAtCards) ? onSeatCardTapped : undefined}
        onInspectCharacter={(seat) => setPop(seat === mySeat && abilities.length > 0 && !aiming ? { kind: "abilities" } : { kind: "character", seat })}
        usable={p.seat === mySeat ? usable : undefined}
        hasAbility={p.seat === mySeat && abilities.length > 0 && !aiming && !sidMode && !docMode}
        onInspectCard={(card, seat) => {
          if (seat === mySeat && usable.includes(card.id)) useOwnCard(card);
          else setPop({ kind: "card", card, seat });
        }}
        style={style}
        hideRole={hideRole}
      />
    );
  });

  const freeForAll = view.events.some((e) => e.id === Ev.SHOW);
  const handWidth = compact ? (size.h < 600 ? 60 : 74) : size.h >= 880 ? 96 : size.h >= 760 ? 84 : 74;
  // The feed of the latest moves shows only when the middle has room left for it
  // (the log on the right has every move anyway).
  const middleTop = order.length % 2 === 0 ? 124 : 6;
  const middleRoom = area.h - middleTop - 106;
  const middleNeeds =
    92 + 76 + (view.pending.reason === REASON_EMPORIO || view.phase === Phase.FLIP ? 112 : 0) + (view.gold_rush ? 62 : 0) + (view.legends_on ? 30 : 0) + (view.train ? 74 : 0) + 3 * 8;
  const showFeed = !compact && middleRoom - middleNeeds >= 88;
  const handCount = view.hand.length;
  const showIdentity = !compact || (size.h >= 600 && size.w >= 640);
  const handRoom = Math.max(200, size.w - 40 - (showIdentity ? (compact ? 150 : 200) : 0));
  const overlap = handCount > 1 ? Math.min(8, (handRoom - handCount * handWidth) / (handCount - 1)) : 8;

  const secondCardWanted = !!selected && selectedExtra === -1 && needsExtra(selected.kind);
  // Wide layout: the middle fills the room between the seats at the top (an even
  // table has one straight above) and your own seat at the bottom.
  const middleStyle = compact ? undefined : ({ top: middleTop, bottom: 106 } as React.CSSProperties);
  const trainEl = (
    <>
      {view.train ? (
        <Train train={view.train} onStation={(id) => setPop({ kind: "station", id })} onCar={(card) => setPop({ kind: "card", card, seat: -5 })} onLoco={() => setPop({ kind: "loco" })} />
      ) : null}
    </>
  );
  const goodsEl = (
    <>
      {view.gold_rush && view.market.length ? (
        <div className="market" title="Gold Rush: equipment for sale">
          <span className="market-label">Market · heap ◆{view.gold_heap}</span>
          {view.market.map((card, i) => (
            <CardFace key={card.id} card={card} width={compact ? 34 : 42} title={`${cardName(card.kind)} (${C.cost(card.kind)} gold)`} playable={abilities.some((a) => a.market === i)} onClick={() => setPop(abilities.some((a) => a.market === i) ? { kind: "abilities", market: i } : { kind: "card", card, seat: -2 })} />
          ))}
        </div>
      ) : null}
      {view.legends_on && view.feats.length ? (
        <div className="feats">
          {view.feats.map((f) => (
            <span key={f.kind} className="feat" title={F.textOf(f.kind)}>
              ★ {F.nameOf(f.kind)}
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
  // On the small table the middle is narrow: cards to pick from come up in front of it, and what
  // the expansions add goes above it.
  const bigChoice = oval && ((!!status.cards?.length && !!status.playable) || buttons.length > 2 || (view.phase === Phase.FLIP && buttons.length > 0));
  const middle = (
    <div className={`middle ${bigChoice ? "choosing" : ""}`} style={middleStyle} ref={middleRef}>
      <div className={`piles ${deckChoice || discardChoice ? "needed" : ""}`}>
        <div className={deckChoice ? "pile-tap" : undefined} role={deckChoice ? "button" : undefined} onClick={deckChoice ? () => doSend(deckChoice) : undefined}>
          <CardBack width={compact ? 46 : 58} count={view.deck_count} label={deckChoice ? "Draw from the deck" : `${view.deck_count} cards in the deck`} />
        </div>
        {view.discard_top ? (
          <CardFace card={view.discard_top} width={compact ? 46 : 58} playable={!!discardChoice} onHold={() => setPop({ kind: "card", card: view.discard_top!, seat: -1 })} title={`Discard pile: ${cardName(view.discard_top.kind)}`} onClick={() => (discardChoice ? doSend(discardChoice) : setPop({ kind: "card", card: view.discard_top!, seat: -1 }))} />
        ) : (
          <div className="card empty-pile" style={{ width: compact ? 46 : 58 }} />
        )}
        {view.events.map((e) => (
          <EventCard key={e.id} id={e.id} width={compact ? 46 : 58} onClick={() => setPop({ kind: "event", id: e.id })} />
        ))}
      </div>
      {oval ? null : trainEl}
      <div className={`banner mood-${status.mood} ${aiming || sidMode || docMode ? "cancels" : ""}`} key={status.head + status.body} onClick={aiming || sidMode || docMode ? cancelAll : undefined}>
        <div className="banner-head">{status.head}</div>
        {status.body ? <div className="banner-body">{status.body}</div> : null}
        {status.cards?.length ? (
          <div className="store">
            {status.cards.map((card, i) => (
              <div className="store-card" key={card.id}>
                <CardFace card={card} width={oval && !bigChoice ? 34 : compact ? 56 : 68} playable={status.playable} onHold={() => setPop({ kind: "card", card, seat: -1 })} onClick={status.playable ? () => (status.take === CHOICE ? answer(ask!.options.findIndex((o) => o.card?.id === card.id)) : doSend({ type: status.take ?? "take_revealed", card_id: card.id })) : () => setPop({ kind: "card", card, seat: -1 })} />
                {status.labels?.[i] ? <span>{cleanText(status.labels[i])}</span> : null}
              </div>
            ))}
          </div>
        ) : null}
        {buttons.length > 0 ? <div className="banner-actions" onClick={(e) => e.stopPropagation()}>{buttons}</div> : null}
      </div>
      {phone && view.phase !== Phase.CHOOSE_CHARACTER ? (
        <div className="last-move">
          {(oval ? view.draws.slice(-1) : view.draws).map((d, i) => (
            <div className="draw-shown" key={`${view.log_total}-${i}`}>
              {d.cards.map((c) => (
                <CardFace key={c.id} card={c} width={40} className={c.id === d.chosen ? (d.good ? "draw-good" : "draw-bad") : "draw-other"} onClick={() => setPop({ kind: "card", card: c, seat: -3 })} />
              ))}
              <span>
                <b>{d.seat === mySeat ? "You" : name(d.seat)}</b> “draw!” for {drawFor(d.kind)}
                <br />
                <b className={d.good ? "good" : "bad"}>{drawResult(d.kind, d.good)}</b>
              </span>
            </div>
          ))}
          {feed[0] && view.draws.length === 0 ? <LogLine key={view.log_total} line={feed[0]} names={players.map((p) => p.name)} myName={me.name} faded={0} /> : null}
        </div>
      ) : null}
      {oval ? null : goodsEl}
      {showFeed ? (
        <div className="feed">
          {feed.map((line, i) => (
            <LogLine key={`${view.log_total}-${i}`} line={line} names={players.map((p) => p.name)} myName={me.name} faded={i} />
          ))}
        </div>
      ) : null}
    </div>
  );

  return (
    <div className={`table-screen ${compact ? "compact" : "wide"} ${oval ? "has-oval" : ""}`}>
      <header className="top-bar">
        <span className="brand">DELTA BANG</span>
        <span className="turn-no">{view.phase === Phase.CHOOSE_CHARACTER ? "Before the deal" : `Turn ${view.turn}`}</span>
        {view.events.map((e) => (
          <button key={e.id} className="event-chip" onClick={() => setPop({ kind: "event", id: e.id })}>{Ev.nameOf(e.id)}</button>
        ))}
        <span className="spacer" />
        {online && tableCode ? <span className="code-chip" title="Table code">{size.w < 640 ? "" : "Table "}{tableCode}</span> : null}
        {compact ? <button className="btn ghost small" onClick={() => setPop({ kind: "log" })}>Log</button> : null}
        <button className="btn ghost small" onClick={() => setPop({ kind: "rules" })}>Rules</button>
        <button className="btn ghost small" disabled={covered} onClick={() => setRoleOff((h) => !h)} title="Hide your role from people looking at your screen">{hideRole ? (size.w < 640 ? "Role" : "Show role") : size.w < 640 ? "Hide" : "Hide role"}</button>
        <button className="btn ghost small" onClick={() => {
          Sound.setMuted(!muted);
          setMutedState(!muted);
        }} title={muted ? "Sound is off" : "Sound is on"}>{size.w < 640 ? (muted ? "🔇" : "🔊") : muted ? "Sound off" : "Sound on"}</button>
        {!compact ? <button className="btn ghost small" onClick={toggleFullscreen}>Full screen</button> : null}
        <button className="btn ghost small" onClick={() => setPop({ kind: "leave" })}>Leave</button>
      </header>

      <div className="table-main">
        <div className="table-area" ref={areaRef}>
          {compact ? (
            <>
              {oval ? (
                <>
                {extras ? <div className="oval-extras">{trainEl}{goodsEl}</div> : null}
                <div className="oval" style={{ minHeight: ovalMin }}>
                  <div className="felt" />
                  {seatEls}
                  {middle}
                </div>
                </>
              ) : (
                <>
                  {middle}
                  <div className={`seat-grid ${phone ? "ring" : ""}`}>{seatEls}</div>
                </>
              )}
            </>
          ) : (
            <>
              <div className="felt" />
              {seatEls}
              {middle}
            </>
          )}
        </div>
        {!compact ? (
          <aside className="gossip">
            <h3>Saloon gossip</h3>
            <LogList lines={history} players={players.map((p) => p.name)} myName={me.name} />
          </aside>
        ) : null}
        {chat}
      </div>

      <footer className="bottom">
        <div className="info-line">
          {me.role ? (
            <span className="badge clickable-badge" onClick={() => setPop({ kind: "identity", which: "role" })} style={{ background: hideRole && view.phase !== Phase.GAME_OVER ? "#5d4532" : ROLE_COLORS[me.role] }}>
              {hideRole && view.phase !== Phase.GAME_OVER ? "ROLE HIDDEN" : R.displayName(me.role).toUpperCase()}
            </span>
          ) : null}
          {!hideRole || view.phase === Phase.GAME_OVER ? <span className="muted">{view.three_player ? `Goal: eliminate the ${R.displayName(R.THREE_PLAYER_GOAL[me.role] ?? "")}.` : freeForAll ? "Be the last one in play." : R.goal(me.role)}</span> : null}
          <span className="sep">·</span>
          <span>{me.character ? characterName(me.character) : "Character: not picked yet"}</span>
          <span className="sep">·</span>
          <span>Range {view.my_range}</span>
          {view.phase === Phase.PLAY ? <><span className="sep">·</span><span>Bang! {view.can_shoot ? "ready" : "used"}</span></> : null}
          {view.gold_rush ? <><span className="sep">·</span><span>◆ {me.gold} gold</span></> : null}
          {view.armed ? <><span className="sep">·</span><span>Loads on you: {me.load}</span></> : null}
        </div>
        <div className="hand-row">
          {showIdentity ? (
            <div className="identity-cards">
              <RoleCard role={me.role} width={compact ? 58 : 80} hidden={hideRole && view.phase !== Phase.GAME_OVER} onClick={() => setPop({ kind: "identity", which: "role" })} />
              {me.character ? <CharacterCard character={me.character} width={compact ? 58 : 80} onClick={() => setPop({ kind: "identity", which: "character" })} /> : null}
            </div>
          ) : null}
          <div className="hand" onClick={(e) => e.target === e.currentTarget && selected && cancelSelection()}>
            {view.hand.length === 0 ? <span className="muted empty-hand">{me.alive ? "No cards in hand." : ""}</span> : null}
            {covered ? view.hand.map((card, i) => <div key={i} style={{ marginLeft: i === 0 ? 0 : overlap }}><CardBack width={handWidth} label="Face down until your next move" /></div>) : view.hand.map((card, i) => {
              const isSelected = selected?.id === card.id || modeCard === card.id || sidPicks.includes(card.id) || docPicks.includes(card.id) || selectedExtra === card.id;
              const playable = mode ? mode.cards.length > 1 && mode.cards.includes(card.id) : card.id in view.options || drawing.some((c) => c.type === "dutch_discard" && c.card_id === card.id) || sidMode || (docMode && docPicks.length < 2) || (secondCardWanted && card.id !== selected?.id && fitsWith(selected!.kind, card));
              return (
                <CardFace
                  key={card.id}
                  card={card}
                  width={handWidth}
                  playable={playable}
                  selected={isSelected}
                  dim={!playable && !isSelected}
                  onClick={() => onCardPressed(card)}
                  onHold={() => setPop({ kind: "card", card, seat: -4 })}
                  className="in-hand"
                  style={{ marginLeft: i === 0 ? 0 : overlap }}
                  title={`${cardName(card.kind)}: ${shortText(card.kind)}`}
                />
              );
            })}
          </div>
        </div>
      </footer>

      {toast ? <div className="toast" role="alert">{toast}</div> : null}

      {pop?.kind === "rules" ? (
        <Overlay title="How to play" onClose={() => setPop(null)} width={860}>
          <Rules />
        </Overlay>
      ) : null}
      {pop?.kind === "log" ? (
        <Overlay title="Saloon gossip" onClose={() => setPop(null)} width={560}>
          <LogList lines={history} players={players.map((p) => p.name)} myName={me.name} />
        </Overlay>
      ) : null}
      {pop?.kind === "leave" ? (
        <Overlay title="Leave the table?" onClose={() => setPop(null)} width={440}>
          <p>
            {online
              ? "A bot takes your seat. Join the same table again with the same name to get it back. If everyone leaves, the game is paused for 5 minutes and then deleted."
              : "The game against the bots ends."}
          </p>
          <div className="row-end">
            <button className="btn ghost" onClick={() => setPop(null)}>Stay</button>
            <button className="btn danger" onClick={onLeave}>Leave</button>
          </div>
        </Overlay>
      ) : null}
      {pop?.kind === "card" ? <CardPopup card={pop.card} seat={pop.seat} view={view} onClose={() => setPop(null)} /> : null}
      {pop?.kind === "abilities" && abilities.length > 0 ? (
        <Overlay title={pop.market === undefined ? "What you can do" : cardName(view.market[pop.market]?.kind ?? "")} onClose={() => setPop(null)} width={460}>
          {pop.market !== undefined && view.market[pop.market] ? <p>{shortText(view.market[pop.market].kind)}</p> : null}
          <div className="ability-list">
            {abilities.filter((a) => pop.market === undefined || a.market === pop.market).map((a) => (
              <button key={a.label} className="btn" onClick={() => {
                setPop(null);
                a.run();
              }}>{a.label}</button>
            ))}
            {pop.market === undefined ? <button className="btn ghost" onClick={() => setPop({ kind: "character", seat: mySeat })}>See your character</button> : null}
          </div>
        </Overlay>
      ) : null}
      {ask && ask.options.length > 9 && ask.options.some((o) => !o.card) && !ask.options.some((o) => o.card) ? (
        <Overlay title={ask.title} onClose={() => answer(view.flip!.suggested ?? 0)} width={560}>
          <p>{cleanText(ask.body)}</p>
          <div className="ask-list">
            {ask.options.map((o, i) => <button key={i} className="btn small" onClick={() => answer(i)}>{cleanText(o.label)}</button>)}
          </div>
        </Overlay>
      ) : null}
      {pop?.kind === "station" ? (
        <Overlay title={C.STATIONS[pop.id].name} onClose={() => setPop(null)} width={560}>
          <div className="popup-row">
            <img className="train-art" src={trainArt(pop.id)} alt="" />
            <div>
              <p className="large">{C.STATIONS[pop.id].cost} to take the Railcar standing here.</p>
              <p className="muted">Once in your turn, with cards from your hand or in front of you.</p>
            </div>
          </div>
        </Overlay>
      ) : null}
      {pop?.kind === "loco" && view.train ? (
        <Overlay title={C.LOCOMOTIVES[view.train.loco].name} onClose={() => setPop(null)} width={560}>
          <div className="popup-row">
            <img className="train-art" src={trainArt(view.train.loco)} alt="" />
            <div>
              <p className="large">{C.LOCOMOTIVES[view.train.loco].text}</p>
              <p className="muted">The train moves on at the start of each of the Sheriff's turns. Then the Locomotive is turned over and a new line is laid out.</p>
            </div>
          </div>
        </Overlay>
      ) : null}
      {pop?.kind === "event" ? <EventPopup id={pop.id} view={view} onClose={() => setPop(null)} /> : null}
      {pop?.kind === "character" ? <CharacterPopup seat={pop.seat} view={view} onClose={() => setPop(null)} /> : null}
      {pop?.kind === "identity" ? (
        pop.which === "character" && me.character ? (
          <CharacterPopup seat={mySeat} view={view} onClose={() => setPop(null)} />
        ) : (
          <Overlay title={hideRole && view.phase !== Phase.GAME_OVER ? "Your role" : R.displayName(me.role)} onClose={() => setPop(null)} width={460}>
            <div className="popup-row">
              <RoleCard role={me.role} width={120} hidden={hideRole && view.phase !== Phase.GAME_OVER} />
              <div>
                <p className="large">{hideRole && view.phase !== Phase.GAME_OVER ? "Your role is hidden. Use Show role in the top bar to see it." : R.goal(me.role)}</p>
              </div>
            </div>
          </Overlay>
        )
      ) : null}
      {pop?.kind === "pick" && view.phase === Phase.CHOOSE_CHARACTER && view.offers.length > 0 ? (
        <Overlay title="Pick your character" onClose={() => setPop(null)} width={720}>
          <p className="pick-intro">Choose one.</p>
          <div className="pick-grid">
            {view.offers.map((c) => (
              <div className="pick-option" key={c}>
                <CharacterCard character={c} width={size.w < 560 ? 110 : 170} />
                <h3>{characterName(c)}</h3>
                <span className="badge hp">{Ch.baseHp(c) + (me.role === R.WARDEN && !hideRole ? 1 : 0)} HEALTH</span>
                <p>{Ch.cardText(c)}</p>
                <button className="btn primary" onClick={() => doSend({ type: "pick_character", character: c })}>Play as {characterName(c)}</button>
              </div>
            ))}
          </div>
        </Overlay>
      ) : null}
      {pop?.kind === "results" ? (
        <Overlay title={status.head} titleColor={status.mood === "win" ? "#8fcf6f" : "#e06a52"} onClose={() => setPop(null)} closeLabel="See the table" width={460}>
          <p className="large"><b>{status.body}</b></p>
          <div className="results">
            {players.map((p) => (
              <div className="result-row" key={p.seat}>
                <b>{name(p.seat)}{p.seat === mySeat ? " (you)" : ""}</b>
                <span className="muted">{characterName(p.character)}</span>
                <span className="muted">{p.gone ? "left the game" : p.alive ? "standing" : "out"}</span>
                <span className="badge" style={{ background: ROLE_COLORS[p.role] }}>{R.displayName(p.role).toUpperCase()}</span>
              </div>
            ))}
          </div>
          {online && !onAgain ? <p className="muted">Stay here if you want to play again: the host can start another game.</p> : null}
          <div className="row-end">
            <button className="btn ghost" onClick={() => setPop(null)}>See the table</button>
            <button className={`btn ${onAgain ? "ghost" : "primary"}`} onClick={onLeave}>Back to the menu</button>
            {onAgain ? <button className="btn primary" onClick={onAgain}>Play again</button> : null}
          </div>
        </Overlay>
      ) : null}
    </div>
  );
}

/** Pop-up for a card: the card big, what kind it is and what it does. */
function CardPopup({ card, seat, view, onClose }: { card: Card; seat: number; view: View; onClose: () => void }) {
  const badge = typeBadge(card.kind);
  let text = shortText(card.kind);
  if (C.isWeapon(card.kind)) {
    const reach = C.weaponRange(card.kind);
    text = `Range ${reach}: its owner can shoot players up to ${reach} seat${reach === 1 ? "" : "s"} away. A new weapon replaces the old one.` + (text !== "Lets you shoot farther." ? `\n${text}` : "");
  }
  const owner =
    seat === -1 ? "On top of the discard pile." :
    seat === -4 ? "In your hand." :
    seat === -5 ? `On the train${trainStop(view, card)}` :
    seat === -3 ? "Flipped for a “draw!”." :
    seat === -2 ? `For sale in the market: ${C.cost(card.kind)} gold nuggets.` :
    seat === view.my_seat ? "You have it in play." : `${playerName(view.players[seat]?.name ?? "")} has it in play.`;
  const live = [...(view.players[seat]?.equipment ?? []), view.players[seat]?.weapon].find((c) => c?.id === card.id) ?? card;
  return (
    <Overlay title={cardName(card.kind)} onClose={onClose} width={560}>
      <div className="popup-row">
        <CardFace card={card} width={window.innerWidth < 560 ? 100 : 150} />
        <div>
          <span className="badge" style={{ background: badge.color }}>{badge.text}</span>
          <p className="large pre">{text}</p>
          {seat === -4 && view.blocked[card.id] ? <p className="why-not">You can't play it now: {view.blocked[card.id]}</p> : null}
          {live.load !== undefined ? <p>Loads on it: {live.load}.</p> : null}
          <p className="muted">{owner}</p>
        </div>
      </div>
    </Overlay>
  );
}

/** Where a Railcar of the train stands, and what it costs there. */
function trainStop(view: View, card: Card): string {
  const at = view.train ? view.train.pos - 1 - view.train.cars.findIndex((c) => c.id === card.id) : -1;
  const station = C.STATIONS[view.train?.stations[at] ?? ""];
  return station ? `, at ${station.name}. ${station.cost} to take it.` : ", not at a Station yet.";
}

/** Pop-up for an event: the card big and what it does. */
function EventPopup({ id, view, onClose }: { id: string; view: View; onClose: () => void }) {
  const left = view.events.find((e) => e.id === id)?.left ?? 0;
  return (
    <Overlay title={Ev.nameOf(id)} onClose={onClose} width={560}>
      <div className="popup-row">
        <EventCard id={id} width={window.innerWidth < 560 ? 100 : 150} />
        <div>
          <span className="badge" style={{ background: "#8a3a86" }}>EVENT · {C.SET_NAMES[Ev.EVENTS[id].set].toUpperCase()}</span>
          <p className="large">{Ev.textOf(id)}</p>
          <p className="muted">
            {left === 0 ? "This is the last event." : Ev.EVENTS[id].set === C.SET_WILD_WEST ? `Until the next Diligenza or Wells Fargo is played (${left} events left).` : `Until the turn comes back to the Sheriff (${left} events left).`}
          </p>
        </div>
      </div>
    </Overlay>
  );
}

/** Pop-up for a seat's character: the card big, its ability and health. */
function CharacterPopup({ seat, view, onClose }: { seat: number; view: View; onClose: () => void }) {
  const player = view.players[seat];
  if (!player?.character) return null;
  return (
    <Overlay title={characterName(player.character)} onClose={onClose} width={560}>
      <div className="popup-row">
        <CharacterCard character={player.character} width={window.innerWidth < 560 ? 100 : 150} />
        <div>
          <p className="large">{Ch.cardText(player.character)}</p>
          {player.deck_chars.map((c) => <p key={c}><b>{characterName(c)}</b> {Ch.cardText(c)}</p>)}
          <p>{player.ghost ? "A ghost: no life points to gain or lose." : player.alive ? `Health: ${player.hp} of ${player.max_hp}.` : "Out of the game."}</p>
          <p className="muted">{seat === view.my_seat ? "You play this character." : `${playerName(player.name)} plays this character.`}</p>
        </div>
      </div>
      {player.shown_hand && seat !== view.my_seat ? (
        <>
          <p className="muted">Their hand (Sacagaway):</p>
          <div className="store">{player.shown_hand.map((c) => <CardFace key={c.id} card={c} width={62} />)}</div>
        </>
      ) : null}
    </Overlay>
  );
}

/** The game log, grouped by turn. */
function LogList({ lines, players, myName }: { lines: string[]; players: string[]; myName: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [lines.length]);
  const groups: { head: string; lines: string[] }[] = [];
  for (const line of lines) {
    const turn = line.match(/^Turn (\d+): (.+)'s turn\.$/);
    if (turn) groups.push({ head: `TURN ${turn[1]} · ${cleanText(turn[2])}`, lines: [] });
    else {
      if (groups.length === 0) groups.push({ head: "", lines: [] });
      groups[groups.length - 1].lines.push(line);
    }
  }
  return (
    <div className="log">
      {groups.map((g, i) => (
        <div className="log-group" key={i}>
          {g.head ? <div className="log-head">{g.head}</div> : null}
          {g.lines.map((line, j) => (
            <LogLine key={j} line={line} names={players} myName={myName} />
          ))}
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}

/** One log line with its tag, player names in bold (you in gold) and card names marked. */
/** What a "draw!" needs, for the player who picks the card (a Barrel: a Heart). */
const DRAW_GOALS: Record<string, string> = {
  [C.CACTUS]: "Hearts or Diamonds regain 1 life point",
  [C.MOST_WANTED]: "Spades cost 1 life point",
  [C.KNIFE_REVOLVER]: "J, Q, K or A gives the card back",
  [C.RC_DINING]: "a Heart regains 1 life point",
  [C.JAIL]: "a Heart escapes from Jail",
  [C.DYNAMITE]: "Spades 2 to 9 explode",
  [C.RATTLESNAKE]: "Spades cost 1 life point",
  [C.BOMB]: "Hearts or Diamonds pass the Bomb on",
  [DRAW_DON_BELL]: "Hearts or Diamonds give an extra turn",
  [DRAW_JOURDONNAIS]: "J, Q, K or A ignores the card",
  [DRAW_VENDETTA]: "a Heart gives another turn",
  [DRAW_HELENA]: "Hearts or Diamonds deal the roles again",
  [DRAW_COLORADO]: "Spades can't be avoided",
  [DRAW_JULIE]: "Hearts or Diamonds shoot back",
  [DRAW_TEREN]: "anything but Spades keeps you in the game",
};

const DRAW_RESULTS: Record<string, [string, string]> = {
  [C.CACTUS]: ["Regains 1 life point", "No life point"],
  [C.MOST_WANTED]: ["Nothing happens", "Loses 1 life point"],
  [C.KNIFE_REVOLVER]: ["Back in hand!", "Stays discarded"],
  [C.RC_DINING]: ["Regains 1 life point", "No life point"],
  [C.RATTLESNAKE]: ["No bite", "Bitten!"],
  [C.BOMB]: ["Passes the Bomb", "Tick tock…"],
  [DRAW_VENDETTA]: ["Another turn!", "No extra turn"],
  [DRAW_HELENA]: ["New roles!", "Nothing changes"],
  [DRAW_COLORADO]: ["Can't be avoided!", "An ordinary shot"],
  [DRAW_JULIE]: ["Shoots back!", "Doesn't shoot back"],
  [DRAW_TEREN]: ["Stays in the game!", "Eliminated"],
};

function drawResult(kind: string, good: boolean): string {
  if (DRAW_RESULTS[kind]) return DRAW_RESULTS[kind][good ? 0 : 1];
  if (kind === C.JAIL) return good ? "Escapes!" : "Stays in Jail";
  if (kind === DRAW_DON_BELL) return good ? "An extra turn!" : "No extra turn";
  if (kind === DRAW_JOURDONNAIS) return good ? "Ignores the card!" : "Can't ignore it";
  if (kind === C.DYNAMITE) return good ? "No explosion" : "BOOM!";
  return good ? "The BANG! misses" : "No Heart: the Barrel fails";
}

function LogLine({ line, names, myName, faded = 0 }: { line: string; names: string[]; myName: string; faded?: number }) {
  const [label, color] = logKind(line);
  const parts = useMemo(() => highlight(line, names, myName), [line, names, myName]);
  return (
    <div className="log-line" style={{ opacity: [1, 0.62, 0.4][faded] ?? 1 }}>
      <span className="log-tag" style={{ background: color }}>{label}</span>
      <span className="log-text">{parts}</span>
    </div>
  );
}

function highlight(line: string, names: string[], myName: string): React.ReactNode[] {
  const tokens = [...names.map((n) => ({ text: n, kind: n === myName ? "me" : "name" })), ...CARD_NAMES.map((n) => ({ text: n, kind: "card" }))]
    .filter((t) => t.text)
    .sort((a, b) => b.text.length - a.text.length);
  const out: React.ReactNode[] = [];
  let rest = line;
  let key = 0;
  while (rest.length > 0) {
    let best = -1;
    let found: { text: string; kind: string } | null = null;
    for (const t of tokens) {
      const i = rest.indexOf(t.text);
      if (i !== -1 && (best === -1 || i < best)) {
        best = i;
        found = t;
      }
    }
    if (!found) {
      out.push(rest);
      break;
    }
    if (best > 0) out.push(rest.slice(0, best));
    const shown = found.kind === "card" ? found.text : playerName(found.text);
    out.push(<b key={key++} className={found.kind === "me" ? "me-name" : found.kind === "card" ? "card-name" : ""}>{shown}</b>);
    rest = rest.slice(best + found.text.length);
  }
  return out;
}
