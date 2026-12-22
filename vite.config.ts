import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Every build gets an id, baked into the page and written to version.json, so an open or
// cached copy can tell that a newer one is online (see src/client/update.ts).
const BUILD_ID = String(Date.now());
const versionFile = (): Plugin => ({
  name: "version-file",
  apply: "build",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD_ID }) });
  },
});

// The client lives in src/client; the server (src/server) serves dist/client.
export default defineConfig({
  root: "src/client",
  // Relative paths: the site works from any folder or address.
  base: "./",
  publicDir: "../../public",
  plugins: [react(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  build: { outDir: "../../dist/client", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { "/ws": { target: "ws://localhost:8080", ws: true } } },
});
