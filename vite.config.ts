import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The client lives in src/client; the server (src/server) serves dist/client.
export default defineConfig({
  root: "src/client",
  // Relative paths: the site works from any folder or address.
  base: "./",
  publicDir: "../../public",
  plugins: [react()],
  build: { outDir: "../../dist/client", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { "/ws": { target: "ws://localhost:8080", ws: true } } },
});
