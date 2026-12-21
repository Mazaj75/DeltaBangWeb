// Refreshes public/game/ (the art, sounds and title font) from the Godot project,
// when a copy of it sits next to this repo as ../game (e.g. a delta-bang checkout).
// The repo already includes public/game/, so the build works without it.
import { cpSync, mkdirSync, rmSync, existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const game = resolve(here, "../../game");
const out = resolve(here, "../public/game");

if (!existsSync(game)) {
  console.log("copy-assets: no ../game folder; using the art already in public/game.");
  process.exit(0);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const keep = (name) => !name.endsWith(".import") && !name.endsWith(".md") && !name.endsWith(".uid");
function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) if (keep(name)) cpSync(join(from, name), join(to, name), { recursive: true });
}
for (const dir of ["cards", "characters", "portraits", "roles", "icons", "brand"]) copyDir(join(game, "art", dir), join(out, dir));
copyDir(join(game, "art/bang-cards/misc"), join(out, "misc"));
copyDir(join(game, "audio"), join(out, "audio"));
for (const file of ["card_back.webp", "character_back.webp", "role_back.webp", "bullet.webp"]) cpSync(join(game, "art", file), join(out, file));
cpSync(join(game, "fonts/alfaslabone.woff2"), join(out, "alfaslabone.woff2"));
cpSync(join(game, "fonts/ALFA-SLAB-ONE-OFL.txt"), join(out, "ALFA-SLAB-ONE-OFL.txt"));
console.log(`copy-assets: copied the game's art and sounds into ${out}`);
