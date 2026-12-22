// One seat at the table: a paper nameplate with the player's portrait, name,
// character, role (or "?" while hidden), health, hand size and cards in play.
// Port of player_panel.gd. Click it to target the seat (when it is a valid
// target) or to see the character; click a card in play to see what it does.

import type { Card } from "../../shared/cards";
import { Phase, type PublicPlayer, type View } from "../../shared/game";
import * as R from "../../shared/roles";
import { LoadCount } from "./Cards";
import { zoomOf } from "./CardZoom";
import { bulletArt, cardArt, cardName, characterName, faceArt, hasPortrait, isBotName, playerName, ROLE_COLORS, ROLE_ICONS } from "../ui";

export interface Callout {
  text: string;
  color: string;
  key: number;
}

export function Seat({ player, view, targetable, compact, phone = false, oval = false, onTop = false, callout, onTarget, onTargetCard, onInspectCharacter, onInspectCard, usable, hasAbility = false, style, hideRole = false }: {
  player: PublicPlayer;
  view: View;
  targetable: boolean;
  compact: boolean;
  /** Narrow phone layout: no "Bot ·" prefix, the distance as a badge. */
  phone?: boolean;
  /** Phone, seats around a table: a small plate, the role on its corner. */
  oval?: boolean;
  /** The plate at the head of that table. */
  onTop?: boolean;
  callout?: Callout;
  onTarget: (seat: number) => void;
  /** Set while a card like Cat Balou is being aimed: a tap on a card in play picks that card. */
  onTargetCard?: (seat: number, card: Card) => void;
  onInspectCharacter: (seat: number) => void;
  onInspectCard: (card: Card, seat: number) => void;
  /** Cards in front of them that can be used now, with a tap. */
  usable?: number[];
  /** There is something to do with a tap on the plate. */
  hasAbility?: boolean;
  style?: React.CSSProperties;
  /** "Hide role": your own role shows as unknown, like everyone else's. */
  hideRole?: boolean;
}) {
  const me = player.seat === view.my_seat;
  const status = statusText(player, view);
  const isActor = player.seat === view.actor_seat && view.phase !== Phase.GAME_OVER && view.phase !== Phase.CHOOSE_CHARACTER;
  const inPlay: Card[] = [...(player.weapon ? [player.weapon] : []), ...player.equipment];
  const role = me && hideRole && view.phase !== Phase.GAME_OVER ? "" : player.role;
  const bot = isBotName(player.name);
  const classes = [
    "seat",
    me ? "me" : "",
    !player.alive ? "out" : "",
    isActor ? "actor" : "",
    targetable ? "targetable" : "",
    compact ? "compact" : "",
    oval ? "plate" : "",
    onTop ? "on-top" : "",
  ].join(" ");

  const click = () => {
    if (targetable) onTarget(player.seat);
    else if (player.character) onInspectCharacter(player.seat);
  };

  return (
    <div
      className={classes}
      style={style}
      onClick={click}
      title={player.character ? `${characterName(player.character)}: click to see the card` : undefined}
      role="button"
      aria-label={`${playerName(player.name)}${targetable ? ", tap to target" : ""}`}
    >
      {callout ? (
        <div className="callout" key={callout.key} style={{ background: callout.color }}>
          {callout.text}
        </div>
      ) : null}
      {hasAbility ? <div className="ability-tag">Tap for more</div> : null}
      <div className="seat-head">
        <div className="avatar" data-zoom={player.character ? zoomOf("character", player.character) : undefined}>{player.character ? <img src={faceArt(player.character)} className={hasPortrait(player.character) ? "" : "from-card"} alt="" draggable={false} /> : <span>?</span>}</div>
        <div className="seat-names">
          <div className="seat-name">
            {playerName(player.name)}
            {me && !oval ? <span className="you"> (you)</span> : null}
          </div>
          <div className="seat-sub">
            {status && (!oval || status === "ANSWERING") ? <span className={`status-tag ${status.toLowerCase()}`}>{status}</span> : null}
            <span className="seat-character">
              {bot && !phone ? "Bot · " : ""}
              {player.character ? characterName(player.character) : view.phase === Phase.CHOOSE_CHARACTER ? "picking…" : "?"}
            </span>
          </div>
        </div>
        <div className="seat-role" title={role ? R.displayName(role) : "Role unknown"} style={{ background: role ? ROLE_COLORS[role] : "#7a6a55" }}>
          {role ? <img src={ROLE_ICONS[role]} alt={R.displayName(role)} /> : <span>?</span>}
        </div>
      </div>
      <div className="seat-row">
        {player.ghost ? <span className="health ghost-label" title="A ghost can't gain or lose life points">GHOST</span> : <Health hp={player.hp} max={player.max_hp} alive={player.alive} />}
        <span className="seat-stats">
          {view.gold_rush ? <span className="gold-count" title="Gold nuggets">◆{player.gold}</span> : null}
          {view.legends_on ? <span className="fame" title={player.legend ? "A Legend" : "Fame tokens"}>{player.legend ? "★ Legend" : `☆${player.fame}`}</span> : null}
          {view.armed && player.load > 0 ? <LoadCount load={player.load} /> : null}
          {oval ? <span className="hand-n" title="Cards in hand">{player.hand_count}</span> : <span title="Cards in hand">{player.hand_count} card{player.hand_count === 1 ? "" : "s"}</span>}
          {!me && player.alive && view.players[view.my_seat]?.alive ? (
            phone ? <span className="dist-badge" title="Distance from you">↔ {player.distance}</span> : <span title="Distance from you">dist {player.distance}</span>
          ) : null}
        </span>
      </div>
      {inPlay.length > 0 ? (
        <div className={`in-play ${targetable && onTargetCard ? "pickable" : ""}`} onClick={(e) => !targetable && e.stopPropagation()}>
          {inPlay.map((card) => (
            <button
              key={card.id}
              data-zoom={zoomOf("card", card)}
              className={`mini ${isGreen(card, view) ? "green-wait" : ""} ${usable?.includes(card.id) ? "usable" : ""}`}
              title={targetable && onTargetCard ? `Take the ${cardName(card.kind)}` : `${cardName(card.kind)}: click to see what it does`}
              onClick={(e) => {
                e.stopPropagation();
                if (targetable && onTargetCard) onTargetCard(player.seat, card);
                else if (targetable) onTarget(player.seat);
                else onInspectCard(card, player.seat);
              }}
            >
              <img src={cardArt(card.kind)} alt={cardName(card.kind)} draggable={false} />
              {card.load !== undefined ? <LoadCount load={card.load} /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function isGreen(card: Card, view: View): boolean {
  return card.turn !== undefined && card.turn >= view.turn && ["sombrero", "derringer", "canteen", "ten_gallon_hat", "bible", "conestoga", "knife", "buffalo_rifle", "iron_plate"].includes(card.kind);
}

function Health({ hp, max, alive }: { hp: number; max: number; alive: boolean }) {
  if (!alive) return <span className="health out-label">OUT</span>;
  if (max === 0) return <span className="health" />;
  return (
    <span className="health" title={`${hp} of ${max} health`}>
      {Array.from({ length: max }, (_, i) => (
        <img key={i} src={bulletArt} className={i < hp ? "full" : "empty"} alt="" draggable={false} />
      ))}
    </span>
  );
}

function statusText(player: PublicPlayer, view: View): string {
  if (!player.alive) return "OUT";
  if (view.phase === Phase.CHOOSE_CHARACTER) return view.choosing.includes(player.seat) ? "PICKING" : "";
  if (view.phase === Phase.GAME_OVER) return "";
  if (view.phase === Phase.RESPOND && player.seat === view.actor_seat) return "ANSWERING";
  if (player.seat === view.current_seat) return "TURN";
  return "";
}
