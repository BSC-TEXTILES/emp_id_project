import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Load root .env (tests run from the repository root).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const envFile = path.join(root, ".env");
if (fs.existsSync(envFile)) {
  for (const rawLine of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

process.env.APP_SECRET = process.env.APP_SECRET ?? "test-secret-value-that-is-long-enough-for-aes";
process.env.BSC_TEST_BASE_URL = process.env.BSC_TEST_BASE_URL ?? "http://127.0.0.1:3000";

if (process.env.STORAGE_ROOT && !path.isAbsolute(process.env.STORAGE_ROOT)) {
  process.env.STORAGE_ROOT = path.resolve(root, process.env.STORAGE_ROOT);
}