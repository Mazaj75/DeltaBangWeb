// Installing DELTA BANG as an app (Chrome on Android, also desktop Chrome and Edge).

import { useEffect, useState } from "react";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let saved: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

// Listen from the start: the browser offers this once, often before the menu is up.
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  saved = e as InstallPrompt;
  changed();
});
window.addEventListener("appinstalled", () => {
  saved = null;
  changed();
});

// An iPad says it is a Mac, but a Mac has no touch screen.
const apple = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => window.matchMedia("(display-mode: standalone)").matches;

/** "ready": the browser can install now. "manual": Android, but only through its menu. "ios": iPhone and iPad, through Share. "none": hide it. */
export function useInstall(): { state: "ready" | "manual" | "ios" | "none"; install: () => Promise<void> } {
  const [, refresh] = useState(0);
  useEffect(() => {
    const l = () => refresh((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const state = installed() ? "none" : saved ? "ready" : /Android/i.test(navigator.userAgent) ? "manual" : apple ? "ios" : "none";
  return {
    state,
    install: async () => {
      const p = saved;
      if (!p) return;
      await p.prompt();
      await p.userChoice;
      saved = null; // a prompt works only once
      changed();
    },
  };
}

/** Whether there is a network, and whether the whole game is saved here to play without one. */
export function useOffline(): { offline: boolean; saved: boolean } {
  const [offline, setOffline] = useState(!navigator.onLine);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let over = false;
    const now = () => setOffline(!navigator.onLine);
    window.addEventListener("online", now);
    window.addEventListener("offline", now);
    // The service worker is ready only once every file has been saved.
    if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.ready.then(() => over || setSaved(true));
    return () => {
      over = true;
      window.removeEventListener("online", now);
      window.removeEventListener("offline", now);
    };
  }, []);
  return { offline, saved };
}
