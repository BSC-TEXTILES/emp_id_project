// Copies the Next.js build output from frontend/.next to <repo root>/.next.
//
// This is an npm-workspaces monorepo, so `next build` writes to frontend/.next.
// Hostinger's Node.js deployment expects the output directory (".next") at the
// repository root and fails with "No output directory found after build" when
// it is missing. The running server (`npm start` -> `next start` in frontend/)
// still uses frontend/.next; the root copy satisfies the platform check.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const src = path.join(root, "frontend", ".next");
const dest = path.join(root, ".next");

if (!fs.existsSync(path.join(src, "BUILD_ID"))) {
  console.log(`[publish-next-output] No build found at ${src}.`);
} else {
  try {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(src, dest, {
      recursive: true,
      filter: (file) => !file.startsWith(path.join(src, "cache")),
    });
    console.log(`[publish-next-output] Synchronized output: ${path.relative(root, src)} -> ${path.relative(root, dest)}`);
  } catch (err) {
    console.warn(`[publish-next-output] Warning: could not mirror to root .next (${err.message}). Output remains available at frontend/.next`);
  }
}
