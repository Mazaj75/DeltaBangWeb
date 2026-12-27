// Title screen. Port of main_menu.gd: the title alone, big and centred; hovering
// it (or a click or a key) shrinks it into its place at the top and brings in the
// rest. Then: your name, and how to play: against bots, or online with friends.

import { useEffect, useRef, useState, type ReactNode } from "react";
import * as C from "../../shared/cards";
import * as Ch from "../../shared/characters";
import { GameState } from "../../shared/game";
import { Overlay } from "../components/Overlay";
import { Rules } from "../components/Rules";
import { ONLINE_AVAILABLE } from "../conn";
import { useInstall, useOffline } from "../install";

export interface OfflineSettings {
  seats: number;
  sets: string[];
  /** Testing: play this character instead of picking from two. */
  character?: string;
}

/** Several people on this device; bots fill the other seats. */
export interface HotSeatSettings {
  people: string[];
  seats: number;
  sets: string[];
}

let introSeen = false;

export function Menu({ name, setName, onOffline, onHotSeat, onCreate, onJoin, status, joinCode, online, lastCode, rejoin }: {
  name: string;
  setName: (n: string) => void;
  onOffline: (s: OfflineSettings) => void;
  onHotSeat: (s: HotSeatSettings) => void;
  onCreate: () => void;
  onJoin: (code: string) => void;
  status: { text: string; error: boolean } | null;
  /** Opened with an invite to this table. */
  joinCode: string;
  /** Start on the online tab, with the code of the table they were at. */
  online: boolean;
  lastCode: string;
  /** The way back to a table they have just left. */
  rejoin: ReactNode;
}) {
  // Someone who opened an invite goes straight to it.
  const [invited, setInvited] = useState(!!joinCode);
  const [opened, setOpened] = useState(introSeen || !!joinCode || online);
  const [tab, setTab] = useState<"bots" | "hot" | "online" | "profile">(joinCode || online ? "online" : "bots");
  const [code, setCode] = useState(joinCode || lastCode);
  // The code of the table they were at is filled in for as long as the table is there.
  const filled = useRef(lastCode);
  useEffect(() => {
    const before = filled.current;
    filled.current = lastCode;
    if (before !== lastCode) setCode((c) => (c === before ? lastCode : c));
  }, [lastCode]);
  const [rules, setRules] = useState(false);
  const app = useInstall();
  const net = useOffline();
  const [installHelp, setInstallHelp] = useState(false);
  const [offline, setOffline] = useState<OfflineSettings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("db.offline") ?? "null");
      if (saved && Array.isArray(saved.sets)) return saved;
    } catch {
      /* nothing saved */
    }
    return { seats: 5, sets: [C.SET_BASE] };
  });
  const [testing, setTesting] = useState(!!offline.character);

  useEffect(() => {
    if (opened) return;
    const open = () => {
      introSeen = true;
      setOpened(true);
    };
    // On "click", the end of the tap: opened any earlier, the rest of the same tap would land on
    // the name field that has just appeared, and a phone would bring up its keyboard.
    window.addEventListener("keydown", open, { once: true });
    window.addEventListener("click", open, { once: true });
    const t = setTimeout(open, 3500);
    return () => {
      window.removeEventListener("keydown", open);
      window.removeEventListener("click", open);
      clearTimeout(t);
    };
  }, [opened]);

  useEffect(() => {
    try {
      localStorage.setItem("db.offline", JSON.stringify(offline));
    } catch {
      /* private mode */
    }
  }, [offline]);

  const [hot, setHot] = useState<HotSeatSettings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("db.hotseat") ?? "null");
      if (saved && Array.isArray(saved.sets) && Array.isArray(saved.people) && saved.people.length > 1) return saved;
    } catch {
      /* nothing saved */
    }
    return { people: [name, ""], seats: 5, sets: [C.SET_BASE] };
  });
  useEffect(() => {
    try {
      localStorage.setItem("db.hotseat", JSON.stringify(hot));
    } catch {
      /* private mode */
    }
  }, [hot]);
  const [hotLo, hotHi] = GameState.playerLimits(hot.sets);
  const people = hot.people.slice(0, hotHi);
  const hotSeats = Math.max(hotLo, people.length, Math.min(hotHi, hot.seats));

  const [lo, hi] = GameState.playerLimits(offline.sets);
  const seats = Math.max(lo, Math.min(hi, offline.seats));

  const characters = Ch.pool(offline.sets).sort((a, b) => Ch.displayName(a).localeCompare(Ch.displayName(b)));
  // A character from an expansion that has been switched off can't be played.
  const character = offline.character && characters.includes(offline.character) ? offline.character : "";

  const nameField = (
    <label className="field">
      <span>Your name</span>
      <input value={name} maxLength={16} onChange={(e) => setName(e.target.value)} placeholder="Stranger" autoComplete="nickname" enterKeyHint="done" />
    </label>
  );

  return (
    <div className={`menu ${opened ? "opened" : "intro"}`}>
      <div className="menu-backdrop" />
      <h1
        className="title"
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse") return; // A finger "enters" at the start of a tap.
          introSeen = true;
          setOpened(true);
        }}
      >
        DELTA BANG
      </h1>
      <p className="subtitle">A Wild West card shootout with hidden roles</p>
      {net.offline ? null : rejoin}

      <div className="menu-card">
        {invited && !net.offline ? (
          <form
            className="tab-page invite"
            onSubmit={(e) => {
              e.preventDefault();
              onJoin(joinCode);
            }}
          >
            {nameField}
            <p>You're invited to table <b className="invite-code">{joinCode}</b></p>
            <button className="btn primary big" type="submit">Join the game</button>
            <button className="btn ghost" type="button" onClick={() => setInvited(false)}>Something else</button>
          </form>
        ) : (
        <>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "bots"} className={tab === "bots" ? "active" : ""} onClick={() => setTab("bots")}>
            <span className="full">Play against bots</span><span className="short">Bots</span>
          </button>
          <button role="tab" aria-selected={tab === "hot"} className={tab === "hot" ? "active" : ""} onClick={() => setTab("hot")}>
            Hot seat
          </button>
          <button role="tab" aria-selected={tab === "online"} className={tab === "online" ? "active" : ""} onClick={() => setTab("online")}>
            <span className="full">Play online</span><span className="short">Online</span>
          </button>
          <button role="tab" aria-selected={tab === "profile"} className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")}>
            Profile
          </button>
        </div>

        {tab === "bots" ? (
          <div className="tab-page">
            <SetPicker sets={offline.sets} onChange={(sets) => setOffline({ ...offline, seats, sets })} />
            <SeatPicker seats={seats} lo={lo} hi={hi} onChange={(s) => setOffline({ ...offline, seats: s })} note="You and the rest are bots." />
            <div className="deal-row">
              <button className="btn primary big" onClick={() => onOffline({ seats, sets: offline.sets, character })}>
                Deal the cards
              </button>
              <button className="btn ghost" onClick={() => setRules(true)}>How to play</button>
              <button
                className="btn ghost"
                aria-expanded={testing}
                onClick={() => {
                  if (testing) setOffline({ ...offline, character: "" });
                  setTesting(!testing);
                }}
              >
                {testing ? "Turn off testing" : "Testing"}
              </button>
            </div>
            {testing ? (
              <label className="field test-field">
                <span>Play as</span>
                <select value={character} onChange={(e) => setOffline({ ...offline, character: e.target.value })}>
                  <option value="">Pick from two, as usual</option>
                  {characters.map((c) => (
                    <option key={c} value={c}>{Ch.displayName(c)}</option>
                  ))}
                </select>
                {character ? <span className="muted small">{Ch.cardText(character)}</span> : null}
              </label>
            ) : null}
          </div>
        ) : tab === "hot" ? (
          <form
            className="tab-page hot-seat"
            onSubmit={(e) => {
              e.preventDefault();
              onHotSeat({ people: people.map((p) => p.trim()), seats: hotSeats, sets: hot.sets });
            }}
          >
            <p className="muted">Everyone plays on this device and passes it around.</p>
            <SetPicker sets={hot.sets} onChange={(sets) => setHot({ ...hot, sets })} />
            <div className="people">
              {people.map((p, i) => (
                <div className="person" key={i}>
                  <input
                    value={p}
                    maxLength={16}
                    placeholder={`Player ${i + 1}`}
                    aria-label={`Name of player ${i + 1}`}
                    autoComplete="off"
                    enterKeyHint="done"
                    onChange={(e) => setHot({ ...hot, people: people.map((q, j) => (j === i ? e.target.value : q)) })}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault(); // Done with the name, not with everything.
                      e.currentTarget.blur();
                    }}
                  />
                  {people.length > 2 ? <button type="button" className="btn ghost small" aria-label={`Remove player ${i + 1}`} onClick={() => setHot({ ...hot, people: people.filter((_, j) => j !== i) })}>×</button> : null}
                </div>
              ))}
              {people.length < hotHi ? <button type="button" className="btn small" onClick={() => setHot({ ...hot, people: [...people, ""] })}>Add a person</button> : null}
            </div>
            <SeatPicker seats={hotSeats} lo={Math.max(hotLo, people.length)} hi={hotHi} onChange={(n) => setHot({ ...hot, seats: n })} note={hotSeats > people.length ? `${people.length} people, ${hotSeats - people.length} bot${hotSeats - people.length === 1 ? "" : "s"}.` : "No bots."} />
            <div className="deal-row two">
              <button className="btn primary big" type="submit">Deal the cards</button>
              <button className="btn ghost" type="button" onClick={() => setRules(true)}>How to play</button>
            </div>
          </form>
        ) : tab === "profile" ? (
          <form
            className="tab-page profile"
            onSubmit={(e) => {
              e.preventDefault();
              (document.activeElement as HTMLElement | null)?.blur(); // Enter: done, the keyboard goes away
            }}
          >
            {nameField}
            <p className="muted small">Other players see this name. It's saved on this device.</p>
          </form>
        ) : !ONLINE_AVAILABLE ? (
          <div className="tab-page">
            <div className="box">
              <h3>Online play isn't switched on yet</h3>
              <p className="muted">You can play against bots in the meantime.</p>
              <button className="btn primary" onClick={() => setTab("bots")}>Play against bots</button>
            </div>
          </div>
        ) : net.offline ? (
          <div className="tab-page">
            <div className="box">
              <h3>You're offline</h3>
              <p className="muted">Online tables need the internet. Bots and hot seat work without it.</p>
              <button className="btn primary" onClick={() => setTab("bots")}>Play against bots</button>
            </div>
          </div>
        ) : (
          <div className="tab-page online">
            <p className="playing-as">
              <span>You play as <b>{name.trim() || "Stranger"}</b></span>
              <button className="btn ghost small" onClick={() => setTab("profile")}>Change name</button>
            </p>
            <div className="box">
              <h3>Host a table</h3>
              <p className="muted">You get a link to send to your friends. Empty seats are filled with bots.</p>
              <button className="btn primary" onClick={onCreate}>Create a table</button>
            </div>
            <div className="box">
              <h3>Join a table</h3>
              <form
                className="join-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  onJoin(code);
                }}
              >
                <input
                  className="code-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
                  placeholder="CODE"
                  aria-label="Table code"
                  autoCapitalize="characters"
                />
                <button className="btn primary" type="submit" disabled={code.length !== 4}>Join</button>
              </form>
              <p className="muted small">Dropped out of a game? Join again with the same name to get your seat back.</p>
            </div>
          </div>
        )}

        </>
        )}

        {status ? <p className={status.error ? "status error" : "status"}>{status.text}</p> : null}
      </div>

      <footer className="menu-foot">
        {(invited && !net.offline) || (tab !== "bots" && tab !== "hot") ? <button className="btn ghost" onClick={() => setRules(true)}>How to play</button> : null}
        {app.state !== "none" ? (
          <button className="btn ghost" onClick={() => (app.state === "ready" ? void app.install() : setInstallHelp(true))}>Install app</button>
        ) : null}
      </footer>
      {net.offline || net.saved ? <p className="offline-note">{net.offline ? "You're offline. Bots and hot seat still work." : "Saved on this device: bots and hot seat work offline."}</p> : null}

      {installHelp ? (
        <Overlay title="Install app" onClose={() => setInstallHelp(false)} width={460}>
          {app.state === "ios" ? (
            <ol className="install-steps">
              <li>Open this page in Safari.</li>
              <li>Tap the Share button.</li>
              <li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
              <li>Open it from the Home Screen once while online: that saves it for offline.</li>
            </ol>
          ) : (
          <ol className="install-steps">
            <li>Open this page in Chrome itself, not inside another app.</li>
            <li>Tap the ⋮ menu in Chrome.</li>
            <li>Tap <b>Add to Home screen</b>, then <b>Install</b>.</li>
          </ol>
          )}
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

export function SetPicker({ sets, onChange, disabled }: { sets: string[]; onChange: (sets: string[]) => void; disabled?: boolean }) {
  const toggle = (id: string) => onChange(sets.includes(id) ? sets.filter((s) => s !== id) : [...sets, id]);
  const options = [
    { id: C.SET_DODGE_CITY, label: "Dodge City", note: "40 more cards, 15 characters, 3 or 8 players" },
    { id: C.SET_GOLD_RUSH, label: "Gold Rush", note: "gold nuggets and an equipment market" },
    { id: C.SET_LEGENDS, label: "Legends", note: "Feats and Fame: become a Legend" },
    { id: C.SET_HIGH_NOON, label: "High Noon", note: "a new event every round" },
    { id: C.SET_FISTFUL, label: "A Fistful of Cards", note: "15 more events, tougher ones" },
    { id: C.SET_WILD_WEST, label: "Wild West Show", note: "8 characters, events with every Diligenza and Wells Fargo" },
    { id: C.SET_VALLEY, label: "The Valley of Shadows", note: "16 more cards, 8 characters" },
    { id: C.SET_ARMED, label: "Armed & Dangerous", note: "28 more cards with Loads, 8 characters" },
    { id: C.SET_TRAIN, label: "The Great Train Robbery", note: "a train to rob, 16 more cards, 8 characters" },
    { id: C.SET_SHADOW, label: "Shadow-Gunslingers", note: "a variant: eliminated players still play their turns" },
  ];
  return (
    <fieldset className="sets" disabled={disabled}>
      <legend>Expansions</legend>
      {options.map((o) => (
        <label key={o.id} className="check">
          <input type="checkbox" checked={sets.includes(o.id)} onChange={() => toggle(o.id)} />
          <span>
            <b>{o.label}</b> <span className="muted">{o.note}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function SeatPicker({ seats, lo, hi, onChange, note, disabled }: { seats: number; lo: number; hi: number; onChange: (s: number) => void; note?: string; disabled?: boolean }) {
  return (
    <div className="seats">
      <span>Players</span>
      <button type="button" className="btn small" disabled={disabled || seats <= lo} onClick={() => onChange(seats - 1)} aria-label="Fewer players">−</button>
      <b className="seat-count">{seats}</b>
      <button type="button" className="btn small" disabled={disabled || seats >= hi} onClick={() => onChange(seats + 1)} aria-label="More players">+</button>
      {note ? <span className="muted small">{note}</span> : null}
    </div>
  );
}
