// Service worker: makes DELTA BANG installable and playable offline. vite.config.ts fills in
// the lists at build time, so this file changes with every build and the browser picks it up.
// The page itself always comes from the network when there is one, so updates show at once.
const APP_CACHE = "db-app-__BUILD__";
const ART_CACHE = "db-art-__ART_HASH__"; // kept between updates while the art stays the same
const APP_FILES = __APP_FILES__;
const ART_FILES = __ART_FILES__;

async function fill(name, files) {
  const cache = await caches.open(name);
  const have = new Set((await cache.keys()).map((r) => r.url));
  const missing = files.map((f) => new URL(f, self.registration.scope).href).filter((u) => !have.has(u));
  for (let i = 0; i < missing.length; i += 12) {
    await cache.addAll(missing.slice(i, i + 12).map((u) => new Request(u, { cache: "no-cache" })));
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(Promise.all([fill(APP_CACHE, APP_FILES), fill(ART_CACHE, ART_FILES)]).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("db-") && key !== APP_CACHE && key !== ART_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || !url.href.startsWith(self.registration.scope) || url.pathname.endsWith("/version.json")) return;
  if (req.mode === "navigate") {
    event.respondWith(page(req));
    return;
  }
  event.respondWith(caches.match(url.origin + url.pathname).then((hit) => hit || fetch(req)));
});

/** The newest page if the network answers soon, else the saved one. */
async function page(req) {
  const saved = () => caches.match(new URL("./", self.registration.scope).href);
  const net = fetch(req.url, { cache: "no-store" }).then((res) => (res.ok ? res : Promise.reject(new Error(String(res.status)))));
  const slow = new Promise((resolve) => setTimeout(resolve, 4000)).then(saved);
  try {
    return (await Promise.race([net, slow])) || (await net);
  } catch {
    return (await saved()) || Response.error();
  }
}
