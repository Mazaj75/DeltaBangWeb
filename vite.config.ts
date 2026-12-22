import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Every build gets an id, baked into the page and written to version.json, so an open or
// cached copy can tell that a newer one is online (see src/client/update.ts). The service
// worker (offline play, installing as an app) gets the list of files to save.
const BUILD_ID = String(Date.now());
const PUBLIC = "public";

function listFiles(dir: string): string[] {
  return readdirSync(join(PUBLIC, dir), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? listFiles(`${dir}/${e.name}`) : [`${dir}/${e.name}`]))
    .filter((f) => !f.endsWith(".txt"))
    .sort();
}

const appFiles = (): Plugin => ({
  name: "app-files",
  apply: "build",
  enforce: "post",
  generateBundle(_options, bundle) {
    const art = [...listFiles("game"), ...listFiles("app")];
    const hash = createHash("sha256");
    for (const f of art) hash.update(f).update(readFileSync(join(PUBLIC, f)));
    const built = Object.keys(bundle).filter((f) => /\.(js|css|woff2)$/.test(f));
    const sw = readFileSync("src/client/sw-template.js", "utf8")
      .replace("__BUILD__", BUILD_ID)
      .replace("__ART_HASH__", hash.digest("hex").slice(0, 12))
      .replace("__APP_FILES__", JSON.stringify(["./", "manifest.webmanifest", ...built]))
      .replace("__ART_FILES__", JSON.stringify(art));
    this.emitFile({ type: "asset", fileName: "sw.js", source: sw });
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD_ID }) });
  },
});

// The client lives in src/client; the server (src/server) serves dist/client.
export default defineConfig({
  root: "src/client",
  // Relative paths: the site works from any folder or address.
  base: "./",
  publicDir: "../../public",
  plugins: [react(), appFiles()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  build: { outDir: "../../dist/client", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { "/ws": { target: "ws://localhost:8080", ws: true }, "/table": "http://localhost:8080" } },
});
