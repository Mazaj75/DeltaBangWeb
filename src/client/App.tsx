// The page: menu, lobby or table, and the connection behind them.

import { useCallback, useEffect, useRef, useState } from "react";
import { Chat } from "./components/Chat";
import { CardZoom } from "./components/CardZoom";
import type { View } from "../shared/game";
import type { ChatLine, LobbyInfo, ServerMessage } from "../shared/room";
import { HotSeatConn, OfflineConn, ONLINE_AVAILABLE, OnlineConn, seatWaits, type Conn, type Seat } from "./conn";
import { Lobby } from "./screens/Lobby";
import { Menu, type OfflineSettings, type HotSeatSettings } from "./screens/Menu";
import { PassScreen } from "./screens/PassScreen";
import { Table } from "./screens/Table";

type Screen = "menu" | "lobby" | "table";

/** The online table this tab is sitting at, so a reload goes straight back to it. */
const ACTIVE_KEY = "db.active";
/** The same for the whole browser: the tab may have been closed. */
const LAST_KEY = "db.last";
const LAST_FOR = 30 * 60_000;
/** How often the menu asks whether that table is still there. */
const ASK_EVERY = 10_000;

function readSeat(store: Storage, key: string): (Seat & { at?: number }) | null {
  const seat = JSON.parse(store.getItem(key) ?? "null");
  return seat && typeof seat.code === "string" && typeof seat.name === "string" ? { ...seat, key: String(seat.key ?? "") } : null;
}
function loadActive(): Seat | null {
  try {
    return readSeat(sessionStorage, ACTIVE_KEY);
  } catch {
    return null;
  }
}
/** The table this browser was at a moment ago, if it was not left on purpose. */
function loadLast(): Seat | null {
  try {
    const last = readSeat(localStorage, LAST_KEY);
    return last && Date.now() - (last.at ?? 0) < LAST_FOR ? last : null;
  } catch {
    return null;
  }
}
function keepLast(seat: Seat): void {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ ...seat, at: Date.now() }));
  } catch {
    /* private mode */
  }
}
function saveActive(active: Seat | null): void {
  try {
    if (active) {
      sessionStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
      keepLast(active);
    } else {
      sessionStorage.removeItem(ACTIVE_KEY);
      localStorage.removeItem(LAST_KEY);
    }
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
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  /** The newest line they have seen. */
  const [chatSeen, setChatSeen] = useState(0);
  const [last, setLast] = useState<Seat | null>(() => (loadActive() ? null : loadLast()));
  /** Whether that table is still there: null until the server has said so. */
  const [lastOpen, setLastOpen] = useState<boolean | null>(null);
  const [linkUp, setLinkUp] = useState(true);
  /** Everyone on this device: how the game was set up, who holds it, and who gets it next. */
  const [hot, setHot] = useState<HotSeatSettings | null>(null);
  const [holder, setHolder] = useState("");
  const [passTo, setPassTo] = useState<string | null>(null);
  /** The table of the invite link this page was opened with, until they have been there. */
  const [joinCode, setJoinCode] = useState(() => new URLSearchParams(location.search).get("table")?.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4) ?? "");
  /** Back from an online table: the menu opens where they came from. */
  const [wasOnline, setWasOnline] = useState(false);

  const setName = (n: string) => {
    setNameState(n);
    try {
      localStorage.setItem("db.name", n);
    } catch {
      /* private mode */
    }
  };

  const clearChat = () => {
    setChat([]);
    setChatOpen(false);
    setChatSeen(0);
  };

  const reset = useCallback(() => {
    conn.current = null;
    setLobby(null);
    setView(null);
    setScreen("menu");
    setHot(null);
    setPassTo(null);
    clearChat();
  }, []);

  const onMessage = useCallback(
    (msg: ServerMessage) => {
      switch (msg.t) {
        case "lobby":
          setLobby(msg.lobby);
          setLobbyError(null);
          if (msg.lobby.code !== "LOCAL") {
            const me = msg.lobby.members.find((m) => m.id === msg.lobby.you);
            saveActive({ code: msg.lobby.code, name: me?.name ?? name, key: conn.current instanceof OnlineConn ? conn.current.key : "" });
            setLast(null);
            setJoinCode("");
            setWasOnline(true);
          } else setWasOnline(false);
          setStatus(null);
          // Also from the table back to the lobby, when the host sets up another game.
          setScreen(msg.lobby.in_game ? "table" : "lobby");
          if (!msg.lobby.in_game) setView(null);
          break;
        case "started":
          setScreen("table");
          break;
        case "view":
          setView(msg.view);
          setScreen("table");
          break;
        case "chat":
          setChat((c) => (msg.all ? msg.lines : [...c, ...msg.lines]));
          break;
        case "error":
          setError({ message: msg.message, key: Date.now() });
          setLobbyError(msg.message);
          break;
        case "closed":
          saveActive(null);
          conn.current = null;
          setLinkUp(true);
          clearChat();
          setLast(null);
          setLobby(null);
          setView(null);
          setHot(null);
          setPassTo(null);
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

  const startHotSeat = (s: HotSeatSettings) => {
    conn.current?.close();
    setStatus(null);
    setView(null);
    setHot(s);
    const c = new HotSeatConn(onMessage, (to, now) => {
      setPassTo(to);
      setHolder(now);
      if (to !== null) setScreen("table");
    });
    conn.current = c;
    c.start(s.people, s.seats, s.sets);
  };

  /** Goes to a table, or opens a new one when there is no code. */
  const goOnline = (seat: { code: string; name: string; key?: string }, text: string) => {
    if (conn.current) return; // a second tap
    setStatus({ text, error: false });
    conn.current = new OnlineConn(onMessage, seat, setLinkUp);
  };
  const createOnline = () => goOnline({ code: "", name: playerName() }, "Opening a table…");
  const joinOnline = (code: string) => goOnline({ code, name: playerName() }, `Joining table ${code}…`);

  // The screen stays on at an online table: a sleeping phone drops the connection.
  const atTable = screen !== "menu" && !!lobby && lobby.code !== "LOCAL";
  useEffect(() => {
    if ((!atTable && !hot) || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const hold = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (l) => (over ? void l.release() : (lock = l)),
        () => {}, // battery saver
      );
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [atTable, !!hot]);

  // A reload in the middle of an online game: go straight back to the same seat.
  useEffect(() => {
    const active = loadActive();
    if (!active || conn.current) return;
    goOnline(active, `Going back to table ${active.code}…`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The way back disappears with the table: it is deleted a while after everyone has left.
  useEffect(() => {
    if (!last || screen !== "menu" || !ONLINE_AVAILABLE) return;
    let over = false;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      const waits = await seatWaits(last);
      if (over || waits === null) return;
      setLastOpen(waits);
      if (waits) return;
      setLast(null);
      try {
        localStorage.removeItem(LAST_KEY);
      } catch {
        /* private mode */
      }
    };
    void ask();
    const timer = setInterval(ask, ASK_EVERY);
    document.addEventListener("visibilitychange", ask);
    return () => {
      over = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [last, screen]);

  const leave = () => {
    const seat = loadActive();
    saveActive(null);
    // The seat stays free for a while: offer the way back, in case it was a mistake.
    const back = seat && view?.phase !== "game_over" ? seat : null;
    if (back) keepLast(back);
    setLast(back);
    setLastOpen(back ? true : null);
    conn.current?.close();
    setLinkUp(true);
    reset();
    setStatus(null);
  };

  const chatBox = lobby && !hot && (atTable || screen === "table") ? (
    <Chat
      lines={chat}
      me={lobby.members.find((m) => m.id === lobby.you)?.name ?? ""}
      open={chatOpen}
      setOpen={setChatOpen}
      seen={chatSeen}
      onSeen={setChatSeen}
      onSay={(text) => conn.current?.send({ t: "chat", text })}
    />
  ) : null;

  return (
    <>
      <CardZoom />
      {screen === "menu" ? (
        <Menu
          name={name}
          setName={setName}
          onOffline={startOffline}
          onHotSeat={startHotSeat}
          onCreate={createOnline}
          onJoin={joinOnline}
          status={status}
          joinCode={joinCode}
          online={wasOnline}
          lastCode={lastOpen ? last?.code ?? "" : ""}
          rejoin={last && lastOpen && !status ? (
            <div className="rejoin-bar">
              <span>Back to table {last.code} as {last.name}?</span>
              <button className="btn primary" onClick={() => goOnline(last, `Going back to table ${last.code}…`)}>Rejoin</button>
            </div>
          ) : null}
        />
      ) : null}
      {screen === "lobby" && lobby ? (
        <Lobby
          lobby={lobby}
          chat={chatBox}
          error={lobbyError}
          onSettings={(seats, sets) => conn.current?.send({ t: "settings", seats, sets })}
          onRename={(n) => {
            setName(n);
            conn.current?.send({ t: "rename", name: n });
          }}
          onStart={() => conn.current?.send({ t: "start" })}
          onLeave={leave}
        />
      ) : null}
      {screen === "table" && passTo !== null ? <PassScreen key={passTo} to={passTo} onTake={() => conn.current instanceof HotSeatConn && conn.current.take()} onLeave={leave} /> : null}
      {screen === "table" && view && passTo === null ? (
        <Table
          key={hot ? holder : ""}
          shared={!!hot}
          view={view}
          chat={chatBox}
          send={(action) => conn.current?.send({ t: "action", action })}
          onLeave={leave}
          error={error}
          tableCode={lobby?.code ?? ""}
          online={conn.current?.online ?? false}
          onAgain={hot ? () => startHotSeat(hot) : lobby && lobby.code !== "LOCAL" && lobby.you === lobby.host ? () => conn.current?.send({ t: "again" }) : undefined}
        />
      ) : null}
      {!linkUp && screen !== "menu" ? <div className="link-down" role="status">Connection lost. Reconnecting…</div> : null}
      {screen === "table" && !view && passTo === null ? <div className="loading">Dealing the cards…</div> : null}
    </>
  );
}
