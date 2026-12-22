// Card faces: playing cards (with the printed rank and suit), role and character cards.

import { useRef, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import type { Card } from "../../shared/cards";
import * as R from "../../shared/roles";
import * as Ch from "../../shared/characters";
import { CARD_TEXTS, CARD_TEXTS_ABOVE, CHARACTER_TEXTS, EVENT_TEXTS, type PrintedText } from "../card_text";
import * as Ev from "../../shared/events";
import { cardArt, cardBack, cardName, characterArt, characterBack, eventArt, rankArt, roleArt, roleBack, ROLE_COLORS, suitArt } from "../ui";

/** What CardZoom shows for this card (see there). */
const zoom = (kind: string, what: unknown) => JSON.stringify([kind, what]);

interface CardFaceProps {
  card: Card;
  width?: number;
  playable?: boolean;
  selected?: boolean;
  dim?: boolean;
  onClick?: (e: MouseEvent) => void;
  /** Press and hold (a finger or the mouse button). */
  onHold?: () => void;
  title?: string;
  className?: string;
  style?: CSSProperties;
}

/** Below this width the text could not be read anyway. */
const MIN_TEXT_WIDTH = 50;
/** card_text.ts holds sizes for a card this wide; the text is laid out so and scaled, so lines
 *  break the same at every size. */
const TEXT_CARD_WIDTH = 250;

/** The text in the empty space of a card, as printed on the real ones. */
function Printed({ text, width }: { text: PrintedText | undefined; width: number }) {
  if (!text || width < MIN_TEXT_WIDTH) return null;
  const [left, top, w, h] = text.box;
  return (
    <div className="printed" style={{ transform: `scale(${width / TEXT_CARD_WIDTH})` }} aria-hidden="true">
      <div style={{ left: `${left}%`, top: `${top}%`, width: `${w}%`, height: `${h}%`, fontSize: text.size }}>
        <span>{text.text}</span>
      </div>
    </div>
  );
}

const HOLD_MS = 450;

/** Handlers for press-and-hold; a hold does not also count as a click. */
function useHold(onHold: (() => void) | undefined, onClick: ((e: MouseEvent) => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  if (!onHold) return { onClick };
  const cancel = () => clearTimeout(timer.current);
  return {
    onPointerDown: (e: PointerEvent) => {
      held.current = false;
      if (e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY };
      cancel();
      timer.current = setTimeout(() => {
        held.current = true;
        onHold();
      }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (e: MouseEvent) => {
      if (held.current || (e.nativeEvent as unknown as { pointerType?: string }).pointerType === "touch") e.preventDefault();
    },
    onClick: (e: MouseEvent) => {
      if (held.current) held.current = false;
      else onClick?.(e);
    },
  };
}

/** A playing card: the BANG! art, with the rank and suit in the top corner. */
export function CardFace({ card, width = 92, playable, selected, dim, onClick, onHold, title, className = "", style }: CardFaceProps) {
  const classes = ["card", playable ? "playable" : "", selected ? "selected" : "", dim ? "dim" : "", onClick ? "clickable" : "", className].join(" ");
  const press = useHold(onHold, onClick);
  return (
    <div
      className={classes}
      style={{ width, ...style }}
      {...press}
      title={title ?? cardName(card.kind)}
      data-zoom={zoom("card", card)}
      role={onClick ? "button" : undefined}
      aria-label={cardName(card.kind)}
    >
      <img src={cardArt(card.kind)} alt={cardName(card.kind)} draggable={false} />
      <Printed text={CARD_TEXTS[card.kind]} width={width} />
      <Printed text={CARD_TEXTS_ABOVE[card.kind]} width={width} />
      {card.load !== undefined ? <LoadCount load={card.load} /> : null}
      {card.rank && card.suit ? (
        <div className="card-index">
          <img src={rankArt(card.rank)} alt="" draggable={false} />
          <img src={suitArt(card.suit)} alt="" draggable={false} />
        </div>
      ) : null}
    </div>
  );
}

/** Armed & Dangerous: the Load tokens on a card. */
export function LoadCount({ load }: { load: number }) {
  return <span className="load-count" title={`${load} Load${load === 1 ? "" : "s"}`}>{load}</span>;
}

/** An event card of High Noon, A Fistful of Cards or Wild West Show. */
export function EventCard({ id, width = 58, onClick }: { id: string; width?: number; onClick?: () => void }) {
  return (
    <div data-zoom={zoom("event", id)} className={`card event-card ${onClick ? "clickable" : ""}`} style={{ width }} onClick={onClick} role={onClick ? "button" : undefined} title={`${Ev.nameOf(id)}: ${Ev.textOf(id)}`} aria-label={`Event: ${Ev.nameOf(id)}`}>
      <img src={eventArt(id)} alt={Ev.nameOf(id)} draggable={false} />
      <Printed text={EVENT_TEXTS[id]} width={width} />
    </div>
  );
}

export function CardBack({ width = 60, count, label }: { width?: number; count?: number; label?: string }) {
  return (
    <div className="card back" style={{ width }} title={label}>
      <img src={cardBack} alt="Deck" draggable={false} />
      {count !== undefined ? <span className="pile-count">{count}</span> : null}
    </div>
  );
}

/** A role card: the emblem on paper, with the role's name in a coloured band. */
export function RoleCard({ role, width = 92, hidden, onClick }: { role: string; width?: number; hidden?: boolean; onClick?: () => void }) {
  if (hidden || !role) {
    return (
      <div className={`card identity ${onClick ? "clickable" : ""}`} style={{ width }} onClick={onClick} title="Your role (hidden)">
        <img src={roleBack} alt="Role, face down" draggable={false} />
      </div>
    );
  }
  return (
    <div data-zoom={zoom("role", role)} className={`card identity role-card ${onClick ? "clickable" : ""}`} style={{ width, ["--band" as string]: ROLE_COLORS[role] }} onClick={onClick} title={R.displayName(role)}>
      <div className="role-band">{R.displayName(role).toUpperCase()}</div>
      <img className="role-emblem" src={roleArt(role)} alt="" draggable={false} />
      <div className="role-foot">ROLE</div>
    </div>
  );
}

/** A character card: the BANG! character art, or the back before the pick. */
export function CharacterCard({ character, width = 92, onClick, children }: { character: string; width?: number; onClick?: () => void; children?: ReactNode }) {
  const art = character ? characterArt(character) : characterBack;
  return (
    <div data-zoom={character ? zoom("character", character) : undefined} className={`card identity ${onClick ? "clickable" : ""}`} style={{ width }} onClick={onClick} title={character ? Ch.displayName(character) : "Character"}>
      <img src={art} alt={character ? Ch.displayName(character) : "Character card back"} draggable={false} />
      <Printed text={CHARACTER_TEXTS[character]} width={width} />
      {children}
    </div>
  );
}
