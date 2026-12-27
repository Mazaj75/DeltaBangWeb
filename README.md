# DELTA BANG (web)

DELTA BANG in the browser: a Wild West card shootout with hidden roles, after BANG!.
Play against bots right in the page, or with friends online at a table with a four-letter code.

It is a TypeScript rewrite of the Godot game in [mathew1521/delta-bang](https://github.com/mathew1521/delta-bang):
the same rules (base game, Dodge City, Gold Rush and Legends, plus High Noon, A Fistful of Cards, Wild West Show, The Valley of Shadows, Armed & Dangerous and The Great Train Robbery, which only the web version has), the same bots and the same art.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm run build
npm start          # http://localhost:8080
```

On Windows, double-click `start-web.bat`: it does all three and opens the page.

For development, `npm run dev` starts the server and Vite with hot reload (http://localhost:5173).

## GitHub Pages

Every push to `main` builds the site and puts it on GitHub Pages (`.github/workflows/pages.yml`).
Pages serves files only: playing against bots works there. The online tables run on Cloudflare's free
plan (`src/worker`, settings in `wrangler.jsonc`): in the Cloudflare dashboard, import this repository as a
Worker with the deploy command `npx wrangler deploy`; each push then updates it. Its address is
in `.github/workflows/pages.yml`; the repository variable `SERVER_URL` overrides it.

## Playing

- **Play against bots** runs the whole game in your browser. Nothing goes over the network.
- **Play online**: *Create a table* gives you a four-letter code and an invite link. Friends open the link
  (or type the code) and the host starts the game; empty seats are filled with bots.
- Everyone picks one of two characters at the same time.
- Dropped out, or reloaded the page? Join the same table with the same name and you get your seat back.
  A bot plays your seat in the meantime, and plays for anyone who is away for 60 seconds.

For friends outside your home network, the server must run somewhere they can reach: a free Node host
(Render, Fly.io, Railway: build `npm install && npm run build`, start `npm start`, it reads `PORT`), or your
own PC with port 8080 forwarded on the router.

## How it is built

| Folder | What |
|---|---|
| `src/shared/` | The rules engine (`game.ts`), cards, characters, roles, Feats, the bots (`bot.ts`) and a table (`room.ts`): lobby, seats, bot pacing, idle players, rejoining. Runs on the server and in the browser. |
| `src/worker/` | The same tables on Cloudflare: one Durable Object per table, saved as it goes, so games survive a restart. `npm run dev:worker` runs it locally. |
| `src/server/` | Node server: serves the site and runs online tables over WebSocket (`/ws`). |
| `src/client/` | React interface: menu, lobby, table, rules. |
| `public/game/` | Art, sounds and the title font from the Godot project (`npm run assets` refreshes it from `../game`). |
| `tests/` | The Godot rules tests, ported (64 cases and 400 simulated bot games), and an end-to-end test of online play. |

```
npm test           # rules tests, bot simulation and the online server test
npm run typecheck
```

The server only ever sends each player what they may see: other hands and secret roles never leave it.

Settings: `PORT` (default 8080), `HOST` (default 0.0.0.0), `BOT_DELAY_MS` (default 1000).

## Credits

Game design and the Godot version: mathew1521. Card and character art: BANG! by dV Giochi.
Title font: Alfa Slab One (SIL Open Font License, `public/game/ALFA-SLAB-ONE-OFL.txt`). Body font: Special Elite (Apache 2.0, via Fontsource).

## Install as an app

The site is an installable web app. On Android, open it in Chrome and tap **Install app** at the
bottom of the menu (or ⋮ → Add to Home screen → Install). On an iPhone, open it in Safari and
use Share → Add to Home Screen. After the first visit it plays offline against bots (the menu says when
everything is saved), and it looks for a new version when it opens, when it comes back to the front and every 5 minutes; it
updates itself in the menu, never during a game. The icon and manifest are in `public/`, the
service worker is `src/client/sw-template.js`.
