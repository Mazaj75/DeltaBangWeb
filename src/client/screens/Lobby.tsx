// The waiting room: who has joined, the table code to share, and (for the host)
// how many seats there are and which expansions are in. Port of lobby_screen.gd.

import { useState } from "react";
import type { LobbyInfo } from "../../shared/room";
import { GameState } from "../../shared/game";
import { SeatPicker, SetPicker } from "./Menu";

const HOW_TO_PLAY = [
  "Draw 2 cards, play what you like, then end your turn.",
  "One Bang! per turn, at someone within your range.",
  "Keep no more cards than you have health.",
  "Roles are secret, except the Sheriff's.",
];

export function Lobby({ lobby, onSettings, onStart, onLeave, error }: {
  lobby: LobbyInfo;
  onSettings: (seats: number, sets: string[]) => void;
  onStart: () => void;
  onLeave: () => void;
  error: string | null;
}) {
  const [copied, setCopied] = useState("");
  const host = lobby.you === lobby.host;
  const [lo, hi] = GameState.playerLimits(lobby.settings.sets);
  const link = `${location.origin}${location.pathname}?table=${lobby.code}`;
  const bots = Math.max(0, lobby.settings.seats - lobby.members.length);

  const copy = (text: string, what: string) => {
    navigator.clipboard?.writeText(text).then(
      () => setCopied(what),
      () => setCopied(""),
    );
  };

  return (
    <div className="lobby">
      <div className="menu-backdrop" />
      <h1 className="title small">DELTA BANG</h1>
      <div className="menu-card lobby-card">
        <div className="code-block">
          <span className="muted">Table code</span>
          <span className="big-code">{lobby.code}</span>
          <div className="row">
            <button className="btn small" onClick={() => copy(lobby.code, "code")}>{copied === "code" ? "Copied" : "Copy code"}</button>
            <button className="btn small" onClick={() => copy(link, "link")}>{copied === "link" ? "Copied" : "Copy invite link"}</button>
          </div>
        </div>

        <h3>Players ({lobby.members.length})</h3>
        <ul className="members">
          {lobby.members.map((m) => (
            <li key={m.id}>
              <b>{m.name}</b>
              {m.id === lobby.host ? <span className="badge small">HOST</span> : null}
              {m.id === lobby.you ? <span className="muted"> (you)</span> : null}
            </li>
          ))}
          {bots > 0 ? <li className="muted">+ {bots} bot{bots === 1 ? "" : "s"}</li> : null}
        </ul>

        <SetPicker sets={lobby.settings.sets} onChange={(sets) => onSettings(lobby.settings.seats, sets)} disabled={!host} />
        <SeatPicker
          seats={lobby.settings.seats}
          lo={Math.max(lo, lobby.members.length)}
          hi={hi}
          onChange={(s) => onSettings(s, lobby.settings.sets)}
          disabled={!host}
          note={host ? "Empty seats are filled with bots." : "The host sets up the table."}
        />

        <ul className="how-to">
          {HOW_TO_PLAY.map((line) => <li key={line}>{line}</li>)}
        </ul>

        {error ? <p className="status error">{error}</p> : null}
        <div className="row-end">
          <button className="btn ghost" onClick={onLeave}>Leave</button>
          {host ? (
            <button className="btn primary big" onClick={onStart} disabled={lobby.members.length > hi}>Start the game</button>
          ) : (
            <span className="muted">Waiting for the host to start…</span>
          )}
        </div>
      </div>
    </div>
  );
}
