// The waiting room: who has joined, the table code to share, and (for the host)
// how many seats there are and which expansions are in. Port of lobby_screen.gd.

import { useMemo, useState } from "react";
import qrcode from "qrcode-generator";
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
  // Phones have a share sheet (WhatsApp, Messenger...); on a PC copying the link is quicker.
  const canShare = !!navigator.share && matchMedia("(pointer: coarse)").matches;
  const share = () => {
    navigator.share({ title: "DELTA BANG", text: `Play DELTA BANG with me! Table ${lobby.code}:`, url: link }).catch(() => {
      /* closed without sharing */
    });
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
            {canShare ? <button className="btn primary" onClick={share}>Invite friends</button> : null}
            <button className={canShare ? "btn" : "btn primary"} onClick={() => copy(link, "link")}>{copied === "link" ? "Link copied" : "Copy invite link"}</button>
          </div>
          <span className="muted small invite-note">Send the link to your friends. They open it, type a name and they're in.</span>
          <QrCode text={link} />
          <span className="muted small">In the same room? Scan it with a phone camera.</span>
        </div>

        <h3>Players ({lobby.members.length})</h3>
        <ul className="members">
          {lobby.members.map((m) => (
            <li key={m.id}>
              <b>{m.name}</b>
              {m.id === lobby.host ? <span className="badge small">HOST</span> : null}
              {m.id === lobby.you ? <span className="muted"> (you)</span> : null}
              {m.away ? <span className="muted"> away</span> : null}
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

function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { size: n, path: d };
  }, [text]);
  return (
    <svg className="qr" viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label="QR code with the invite link" shapeRendering="crispEdges">
      <rect x={-3} y={-3} width={size + 6} height={size + 6} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
