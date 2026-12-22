// Browsers keep a saved copy of the page for a while after an update. When a newer version is
// online, reload once to get it, but never at a table or in a lobby.

const TRIED_KEY = "db.updateTried";

async function check(): Promise<void> {
  if (!import.meta.env.PROD || document.querySelector(".table-screen, .lobby")) return;
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const { build } = (await res.json()) as { build?: string };
    if (!build || build === __BUILD_ID__ || sessionStorage.getItem(TRIED_KEY) === build) return;
    if (document.querySelector(".table-screen, .lobby")) return; // a table was joined meanwhile
    sessionStorage.setItem(TRIED_KEY, build); // at most one try per version
    location.reload();
  } catch {
    // Offline or storage blocked: keep playing the saved copy.
  }
}

/** Checks when the app opens, when it comes back to the front, and every 5 minutes. */
export function startUpdateCheck(): void {
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {
      // Not allowed here (e.g. a preview): the game still works, just not offline.
    });
  }
  void check();
  setInterval(() => void check(), 5 * 60_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void check();
  });
}
