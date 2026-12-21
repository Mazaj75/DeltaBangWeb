import { defineConfig } from "vitest/config";

// Tests run from the project root (the site's own config roots Vite in src/client).
export default defineConfig({
  test: { root: ".", include: ["tests/**/*.test.ts"], testTimeout: 60000 },
});
