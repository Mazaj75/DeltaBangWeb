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

export function startUpdateCheck(): void {
  void check();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void check();
  });
}
