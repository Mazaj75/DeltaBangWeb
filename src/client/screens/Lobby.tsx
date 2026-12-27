// The waiting room: the table itself. People sit down around the felt as they join, the invite
// lies in the middle, and beside it the host picks the expansions and how many play.

import { useMemo, useState, type ReactNode } from "react";
import qrcode from "qrcode-generator";
import type { LobbyInfo } from "../../shared/room";
import { GameState } from "../../shared/game";
import { Overlay } from "../components/Overlay";
import { Rules } from "../components/Rules";
import { SeatPicker, SetPicker } from "./Menu";

export function Lobby({ lobby, chat, onSettings, onRename, onStart, onLeave, error }: {
  chat: ReactNode;
  lobby: LobbyInfo;
  onSettings: (seats: number, sets: string[]) => void;
  onRename: (name: string) => void;
  onStart: () => void;
  onLeave: () => void;
  error: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [rules, setRules] = useState(false);
  /** The name being typed in my profile; null while that is closed. */
  const [newName, setNewName] = useState<string | null>(null);
  const myName = lobby.members.find((m) => m.id === lobby.you)?.name ?? "";
  const typed = newName?.trim() ?? "";
  const taken = lobby.members.some((m) => m.id !== lobby.you && m.name.toLowerCase() === typed.toLowerCase());
  const host = lobby.you === lobby.host;
  const [lo, hi] = GameState.playerLimits(lobby.settings.sets);
  const link = `${location.origin}${location.pathname}?table=${lobby.code}`;
  const people = lobby.members.length;
  const seats = Math.max(lobby.settings.seats, people);
  // You sit at the bottom, as in the game; the bots fill the seats that are left.
  const me = Math.max(0, lobby.members.findIndex((m) => m.id === lobby.you));
  const seated = [...lobby.members.slice(me), ...lobby.members.slice(0, me)];

  const copy = () => {
    navigator.clipboard?.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }, () => {});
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
      <header className="lobby-bar">
        <h1 className="title small">DELTA BANG</h1>
        <button className="btn ghost" onClick={() => setRules(true)}>How to play</button>
        <button className="btn ghost" onClick={onLeave}>Leave</button>
      </header>

      <main className="lobby-room">
        <div className="lobby-table">
          <div className="lobby-felt" />
          <section className="invite-note" aria-label="Invite">
            <div className="invite-words">
              <p>Table</p>
              <strong className="big-code">{lobby.code}</strong>
              <p className="invite-how">Friends open the link, type a name and sit down.</p>
            </div>
            <QrCode text={link} />
            <div className="invite-buttons">
              {canShare ? <button className="btn primary" onClick={share}>Invite friends</button> : null}
              <button className={canShare ? "btn" : "btn primary"} onClick={copy}>{copied ? "Link copied" : "Copy invite link"}</button>
            </div>
          </section>
          <ul className="lobby-seats members" aria-label="Who is at the table">
            {Array.from({ length: seats }, (_, i) => {
              const m = seated[i];
              // Clockwise from the bottom of the oval.
              const a = Math.PI / 2 + (2 * Math.PI * i) / seats;
              const at = { ["--x" as string]: `${50 + 50 * Math.cos(a)}%`, ["--y" as string]: `${50 + 50 * Math.sin(a)}%` };
              if (!m) return <li key={`bot${i}`} className="lobby-seat bot" style={at}>Bot</li>;
              const notes = [m.id === lobby.you ? "you" : "", m.id === lobby.host ? "host" : "", m.away ? "away" : ""].filter(Boolean);
              return (
                <li key={m.id} className={`lobby-seat ${m.away ? "away" : ""} ${m.id === lobby.you ? "me" : ""}`} style={at}>
                  <b>{m.name}</b>
                  {notes.length > 0 ? <span>{notes.join(", ")}</span> : null}
                  {m.id === lobby.you ? <button className="seat-edit" aria-label="Your profile" title="Change your name" onClick={() => setNewName(m.name)}>Change name</button> : null}
                </li>
              );
            })}
          </ul>
        </div>

        <section className="lobby-setup">
          <SeatPicker
            seats={lobby.settings.seats}
            lo={Math.max(lo, people)}
            hi={hi}
            onChange={(s) => onSettings(s, lobby.settings.sets)}
            disabled={!host}
            note={people < seats ? "Bots fill the empty seats." : undefined}
          />
          <SetPicker sets={lobby.settings.sets} onChange={(sets) => onSettings(lobby.settings.seats, sets)} disabled={!host} />
          <div className="lobby-start">
            {error ? <p className="status error">{error}</p> : null}
            {host ? (
              <button className="btn primary big" onClick={onStart} disabled={people > hi}>Start the game</button>
            ) : (
              <p>Waiting for {lobby.members.find((m) => m.id === lobby.host)?.name ?? "the host"} to start the game.</p>
            )}
            {chat}
          </div>
        </section>
      </main>

      {newName !== null ? (
        <Overlay title="Profile" onClose={() => setNewName(null)} width={420}>
          <form
            className="tab-page profile"
            onSubmit={(e) => {
              e.preventDefault();
              if (!typed || taken) return;
              if (typed !== myName) onRename(typed);
              setNewName(null);
            }}
          >
            <label className="field">
              <span>Your name</span>
              <input value={newName} maxLength={16} onChange={(e) => setNewName(e.target.value)} autoComplete="nickname" enterKeyHint="done" autoFocus />
            </label>
            {taken ? <p className="status error">Someone at this table already has that name.</p> : null}
            <button className="btn primary" type="submit" disabled={!typed || taken}>Save</button>
          </form>
        </Overlay>
      ) : null}
      {rules ? (
        <Overlay title="How to play" onClose={() => setRules(false)} width={860}>
          <Rules />
        </Overlay>
      ) : null}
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
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code with the invite link: scan it with a phone camera" shapeRendering="crispEdges">
      <path d={path} />
    </svg>
  );
}
