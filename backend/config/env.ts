import fs from "node:fs";
import path from "node:path";

let envLoaded = false;

/**
 * Loads the root `.env` file into `process.env` (without overwriting existing variables).
 * Needed for Next.js `output: "standalone"` (`node .next/standalone/server.js`),
 * where `next.config.mjs` is not executed at runtime.
 */
export function ensureEnvLoaded(): void {
  if (envLoaded) return;
  envLoaded = true;

  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "..", ".env"),
    path.resolve(process.cwd(), "..", "..", ".env"),
  ];

  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      const content = fs.readFileSync(file, "utf8");
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eq = line.indexOf("=");
        if (eq === -1) continue;
        const key = line.slice(0, eq).trim();
        if (!key) continue;
        let value = line.slice(eq + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        if (!(key in process.env)) {
          process.env[key] = value;
        }
      }
      if (process.env.STORAGE_ROOT && !path.isAbsolute(process.env.STORAGE_ROOT)) {
        process.env.STORAGE_ROOT = path.resolve(path.dirname(file), process.env.STORAGE_ROOT);
      }
    } catch {
      // Ignore unreadable .env file; rely on existing process.env
    }
    break;
  }
}

ensureEnvLoaded();
