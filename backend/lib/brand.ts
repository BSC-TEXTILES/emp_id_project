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
