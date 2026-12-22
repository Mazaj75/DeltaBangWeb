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

const installed = () => window.matchMedia("(display-mode: standalone)").matches;

/** "ready": the browser can install now. "manual": Android, but only through its menu. "none": hide it. */
export function useInstall(): { state: "ready" | "manual" | "none"; install: () => Promise<void> } {
  const [, refresh] = useState(0);
  useEffect(() => {
    const l = () => refresh((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const state = installed() ? "none" : saved ? "ready" : /Android/i.test(navigator.userAgent) ? "manual" : "none";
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
