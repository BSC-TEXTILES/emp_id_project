/**
 * Official BSC brand assets. Every logo in the app (website, ID cards, PDFs)
 * comes from here. The files are generated from frontend/brand/bsc-logo-source.png
 * (white margin trimmed, white background made transparent; artwork unchanged).
 */
export const BRAND = {
  /** Transparent logo, 1210×667 (print and PDF). */
  logo: "/brand/bsc-logo.png",
  /** Transparent logo, 600×331 PNG and WebP (web pages). */
  logoWeb: "/brand/bsc-logo-600.webp",
  logoWebPng: "/brand/bsc-logo-600.png",
  /** Width ÷ height of the logo artwork. */
  aspect: 1210 / 667,
  name: "BSC",
  /** Colours sampled from the logo artwork. */
  red: "#cc0404",
  blue: "#0454cc",
} as const;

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
