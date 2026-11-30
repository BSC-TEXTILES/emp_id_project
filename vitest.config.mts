import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(root, "backend/lib"),
      "@bsc/backend": path.resolve(root, "backend"),
    },
  },
  test: {
    environment: "node",
    include: ["backend/tests/**/*.test.ts"],
    // On Windows, editors such as VS Code can start the process with a
    // lowercase drive letter (e:\...). The default pools then load Vitest twice
    // ("e:" and "E:") and every suite fails with "failed to find the runner".
    // The vmThreads pool is not affected.
    ...(process.platform === "win32" ? { pool: "vmThreads" as const } : {}),
    fileParallelism: false,
    testTimeout: 45_000,
    hookTimeout: 45_000,
    setupFiles: ["backend/tests/setup.ts"],
  },
});
