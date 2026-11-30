import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "backend/lib"),
      "@bsc/backend": path.resolve(__dirname, "backend"),
    },
  },
  test: {
    environment: "node",
    include: ["backend/tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 45_000,
    hookTimeout: 45_000,
    setupFiles: ["backend/tests/setup.ts"],
  },
});