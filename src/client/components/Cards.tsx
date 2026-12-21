// Card faces: playing cards (with the printed rank and suit), role and character cards.

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import type { Card } from "../../shared/cards";
import * as R from "../../shared/roles";
import * as Ch from "../../shared/characters";
import { cardArt, cardBack, cardName, characterArt, characterBack, rankArt, roleArt, roleBack, ROLE_COLORS, suitArt } from "../ui";

interface CardFaceProps {
  card: Card;
  width?: number;
  playable?: boolean;
  selected?: boolean;
  dim?: boolean;
  onClick?: (e: MouseEvent) => void;
  title?: string;
  className?: string;
  style?: CSSProperties;
}

/** A playing card: the BANG! art, with the rank and suit in the top corner. */
export function CardFace({ card, width = 92, playable, selected, dim, onClick, title, className = "", style }: CardFaceProps) {
  const classes = ["card", playable ? "playable" : "", selected ? "selected" : "", dim ? "dim" : "", onClick ? "clickable" : "", className].join(" ");
  return (
    <div
      className={classes}
      style={{ width, ...style }}
      onClick={onClick}
      title={title ?? cardName(card.kind)}
      role={onClick ? "button" : undefined}
      aria-label={cardName(card.kind)}
    >
      <img src={cardArt(card.kind)} alt={cardName(card.kind)} draggable={false} />
      {card.rank && card.suit ? (
        <div className="card-index">
          <img src={rankArt(card.rank)} alt="" draggable={false} />
          <img src={suitArt(card.suit)} alt="" draggable={false} />
        </div>
      ) : null}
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
    <div className={`card identity role-card ${onClick ? "clickable" : ""}`} style={{ width, ["--band" as string]: ROLE_COLORS[role] }} onClick={onClick} title={R.displayName(role)}>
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
    <div className={`card identity ${onClick ? "clickable" : ""}`} style={{ width }} onClick={onClick} title={character ? Ch.displayName(character) : "Character"}>
      <img src={art} alt={character ? Ch.displayName(character) : "Character card back"} draggable={false} />
      {children}
    </div>
  );
}
