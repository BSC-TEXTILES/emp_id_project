/** Server-only brand helpers (reads files). Client code imports ./brand instead. */
import { BRAND } from "./brand";

let cached: Buffer | null | undefined;

/** Reads the logo PNG on the server (for PDF ID cards). Returns null if it is missing. */
export async function loadLogoPng(): Promise<Buffer | null> {
  if (cached !== undefined) return cached;
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  const rel = BRAND.logoWebPng.replace(/^\//, "");
  // Works from the repo root (dev, tests) and from the standalone server folder.
  for (const base of [path.join(process.cwd(), "public"), path.join(process.cwd(), "frontend", "public"), path.join(process.cwd(), "..", "frontend", "public")]) {
    try {
      cached = await readFile(path.join(base, rel));
      return cached;
    } catch {
      /* try the next location */
    }
  }
  console.warn("[brand] logo file not found; ID card PDFs will use the text fallback");
  cached = null;
  return null;
}
