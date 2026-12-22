// The page: menu, lobby or table, and the connection behind them.

import { useCallback, useEffect, useRef, useState } from "react";
import { CardZoom } from "./components/CardZoom";
import type { View } from "../shared/game";
import type { LobbyInfo, ServerMessage } from "../shared/room";
import { OfflineConn, OnlineConn, type Conn } from "./conn";
import { Lobby } from "./screens/Lobby";
import { Menu, type OfflineSettings } from "./screens/Menu";
import { Table } from "./screens/Table";

type Screen = "menu" | "lobby" | "table";

/** The online table this tab is sitting at, so a reload goes straight back to it. */
const ACTIVE_KEY = "db.active";
function loadActive(): { code: string; name: string } | null {
  try {
    const active = JSON.parse(sessionStorage.getItem(ACTIVE_KEY) ?? "null");
    return active && typeof active.code === "string" && typeof active.name === "string" ? active : null;
  } catch {
    return null;
  }
}
function saveActive(active: { code: string; name: string } | null): void {
  try {
    if (active) sessionStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
    else sessionStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* private mode */
  }
}

function loadName(): string {
  try {
    return localStorage.getItem("db.name") ?? "";
  } catch {
    return "";
  }
}

export function App() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [name, setNameState] = useState(loadName);
  const [lobby, setLobby] = useState<LobbyInfo | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<{ message: string; key: number } | null>(null);
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const conn = useRef<Conn | null>(null);
  const lastTable = useRef<{ code: string; name: string } | null>(null);
  const joinCode = new URLSearchParams(location.search).get("table")?.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4) ?? "";

  const setName = (n: string) => {
    setNameState(n);
    try {
      localStorage.setItem("db.name", n);
    } catch {
      /* private mode */
    }
  };

  const reset = useCallback(() => {
    conn.current = null;
    setLobby(null);
    setView(null);
    setScreen("menu");
  }, []);

  const onMessage = useCallback(
    (msg: ServerMessage) => {
      switch (msg.t) {
        case "lobby":
          setLobby(msg.lobby);
          setLobbyError(null);
          if (msg.lobby.code !== "LOCAL") {
            const me = msg.lobby.members.find((m) => m.id === msg.lobby.you);
            lastTable.current = { code: msg.lobby.code, name: me?.name ?? name };
            saveActive(lastTable.current);
          }
          setScreen((s) => (s === "menu" ? (msg.lobby.in_game ? "table" : "lobby") : s));
          break;
        case "started":
          setScreen("table");
          break;
        case "view":
          setView(msg.view);
          setScreen("table");
          break;
        case "error":
          setError({ message: msg.message, key: Date.now() });
          setLobbyError(msg.message);
          break;
        case "closed":
          saveActive(null);
          conn.current = null;
          setLobby(null);
          setView(null);
          setScreen("menu");
          setStatus({ text: msg.reason, error: true });
          break;
      }
    },
    [name],
  );

  // Keep the page's title and the address in step with the table.
  useEffect(() => {
    document.title = screen === "menu" ? "DELTA BANG" : lobby && lobby.code !== "LOCAL" ? `DELTA BANG · ${lobby.code}` : "DELTA BANG";
    if (lobby && lobby.code !== "LOCAL" && screen !== "menu") history.replaceState(null, "", `${location.pathname}?table=${lobby.code}`);
    else if (screen === "menu" && !joinCode) history.replaceState(null, "", location.pathname);
  }, [screen, lobby, joinCode]);

  // Leaving the page by accident in the middle of a game.
  useEffect(() => {
    if (screen !== "table" || !view || view.phase === "game_over") return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [screen, view]);

  const playerName = () => (name.trim() || "Stranger").slice(0, 16);

  const startOffline = (s: OfflineSettings) => {
    setStatus(null);
    const c = new OfflineConn(onMessage, s.character);
    conn.current = c;
    c.send({ t: "create", name: playerName() });
    c.send({ t: "settings", seats: s.seats, sets: s.sets });
    c.send({ t: "start" });
  };

  const createOnline = () => {
    setStatus({ text: "Opening a table…", error: false });
    const c = new OnlineConn(onMessage);
    conn.current = c;
    c.send({ t: "create", name: playerName() });
  };

  const joinOnline = (code: string) => {
    setStatus({ text: `Joining table ${code}…`, error: false });
    const c = new OnlineConn(onMessage);
    conn.current = c;
    c.send({ t: "join", code, name: playerName() });
  };

  // A reload in the middle of an online game: go straight back to the same seat.
  useEffect(() => {
    const active = loadActive();
    if (!active || conn.current) return;
    setStatus({ text: `Rejoining table ${active.code}…`, error: false });
    const c = new OnlineConn(onMessage);
    conn.current = c;
    c.send({ t: "join", code: active.code, name: active.name });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => {
    saveActive(null);
    lastTable.current = null;
    conn.current?.close();
    reset();
    setStatus(null);
  };

  const reconnect = lastTable.current && status?.error && screen === "menu" ? lastTable.current : null;

  return (
    <>
      <CardZoom />
      {screen === "menu" ? (
        <Menu
          name={name}
          setName={setName}
          onOffline={startOffline}
          onCreate={createOnline}
          onJoin={joinOnline}
          status={status}
          joinCode={joinCode || reconnect?.code || ""}
        />
      ) : null}
      {screen === "menu" && reconnect ? (
        <div className="rejoin-bar">
          <span>Back to table {reconnect.code} as {reconnect.name}?</span>
          <button
            className="btn primary"
            onClick={() => {
              setName(reconnect.name);
              setStatus({ text: `Joining table ${reconnect.code}…`, error: false });
              const c = new OnlineConn(onMessage);
              conn.current = c;
              c.send({ t: "join", code: reconnect.code, name: reconnect.name });
            }}
          >
            Rejoin
          </button>
        </div>
      ) : null}
      {screen === "lobby" && lobby ? (
        <Lobby
          lobby={lobby}
          error={lobbyError}
          onSettings={(seats, sets) => conn.current?.send({ t: "settings", seats, sets })}
          onStart={() => conn.current?.send({ t: "start" })}
          onLeave={leave}
        />
      ) : null}
      {screen === "table" && view ? (
        <Table
          view={view}
          send={(action) => conn.current?.send({ t: "action", action })}
          onLeave={leave}
          error={error}
          tableCode={lobby?.code ?? ""}
          online={conn.current?.online ?? false}
        />
      ) : null}
      {screen === "table" && !view ? <div className="loading">Dealing the cards…</div> : null}
    </>
  );
}
