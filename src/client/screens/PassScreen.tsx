// Hot seat: between two players the device shows this, and nothing of the game.

import { useEffect, useState } from "react";
import { Overlay } from "../components/Overlay";

/** The button wakes up a moment later: a second tap from the last player must not turn the cards over. */
const WAKE_AFTER = 700;

export function PassScreen({ to, onTake, onLeave }: { to: string; onTake: () => void; onLeave: () => void }) {
  const [ready, setReady] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), WAKE_AFTER);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="pass-screen">
      <div className="pass-card">
        <p>Pass to</p>
        <h1>{to}</h1>
        <p className="muted">Everyone else, look away.</p>
        <button className="btn primary big" disabled={!ready} onClick={onTake}>I'm {to}</button>
        <button className="btn ghost" onClick={() => setLeaving(true)}>Leave</button>
      </div>
      {leaving ? (
        <Overlay title="Leave the game?" onClose={() => setLeaving(false)} width={420}>
          <p>The game ends for everyone on this device.</p>
          <button className="btn danger" onClick={onLeave}>Leave</button>
        </Overlay>
      ) : null}
    </div>
  );
}
