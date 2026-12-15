import { defineConfig } from "vitest/config";
import path from "node:path";

// Allow tests to resolve import alias @/* like in the app
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "node",
  },
});
