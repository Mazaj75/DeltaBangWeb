// Hold Ctrl and point at a card: it grows where it lies, and shrinks again when Ctrl is let go or
// the mouse moves off it. The cards carry what they are in data-zoom.

import { useEffect, useState } from "react";
import type { Card } from "../../shared/cards";
import { trainArt } from "../ui";
import { CardFace, CharacterCard, EventCard, RoleCard } from "./Cards";

type Zoomed = ["card", Card] | ["character" | "event" | "role" | "train", string];

/** For the data-zoom attribute of whatever shows a card. */
export function zoomOf(...what: Zoomed): string {
  return JSON.stringify(what);
}

const WIDTH = 270;
const MARGIN = 8;

interface Spot { key: string; x: number; y: number; width: number; from: number }

export function CardZoom() {
  const [spot, setSpot] = useState<Spot | null>(null);

  useEffect(() => {
    let x = -1;
    let y = -1;
    let ctrl = false;
    let over: Element | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let titles: [Element, string][] = [];

    // The browser's own tooltips would cover the card.
    const quiet = (el: Element | null) => {
      for (const [e, title] of titles) if (!e.hasAttribute("title")) e.setAttribute("title", title);
      titles = [];
      for (let e = el; e; e = e.parentElement) {
        const title = e.getAttribute("title");
        if (title === null) continue;
        titles.push([e, title]);
        e.removeAttribute("title");
      }
    };

    const look = () => {
      const el = ctrl && x >= 0 ? document.elementFromPoint(x, y)?.closest("[data-zoom]") ?? null : null;
      if (el === over && (!el || el.isConnected)) return;
      over = el;
      quiet(el);
      clearInterval(timer);
      if (!el) return setSpot(null);
      timer = setInterval(look, 150); // the card may be played or taken meanwhile
      const box = el.getBoundingClientRect();
      const width = Math.min(WIDTH, innerWidth - 2 * MARGIN, ((innerHeight - 2 * MARGIN) * 250) / 389);
      const height = (width * 389) / 250;
      const keep = (at: number, size: number, room: number) => Math.min(Math.max(at - size / 2, MARGIN), room - size - MARGIN);
      setSpot({
        key: el.getAttribute("data-zoom")!,
        x: keep(box.left + box.width / 2, width, innerWidth),
        y: keep(box.top + box.height / 2, height, innerHeight),
        width,
        from: Math.min(1, box.width / width),
      });
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      x = e.clientX;
      y = e.clientY;
      ctrl = e.ctrlKey;
      look();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Control") return;
      ctrl = e.type === "keydown";
      look();
    };
    const off = () => {
      ctrl = false;
      look();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", off);
    document.documentElement.addEventListener("pointerleave", off);
    return () => {
      off();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", off);
      document.documentElement.removeEventListener("pointerleave", off);
    };
  }, []);

  if (!spot) return null;
  const [kind, what] = JSON.parse(spot.key) as Zoomed;
  return (
    <div className="card-zoom" key={spot.key + spot.x + spot.y} style={{ left: spot.x, top: spot.y, width: spot.width, ["--from" as string]: spot.from }} aria-hidden="true">
      {kind === "card" ? <CardFace card={what as Card} width={spot.width} />
        : kind === "character" ? <CharacterCard character={what as string} width={spot.width} />
        : kind === "event" ? <EventCard id={what as string} width={spot.width} />
        : kind === "role" ? <RoleCard role={what as string} width={spot.width} />
        : <img src={trainArt(what as string)} alt="" />}
    </div>
  );
}
