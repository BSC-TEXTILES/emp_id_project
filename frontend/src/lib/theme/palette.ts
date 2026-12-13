/**
 * Central colour tokens for the light ("paper") and dark themes.
 *
 * Every Tailwind colour utility the app uses (bg-white, text-slate-700,
 * bg-emerald-50, border-rose-200 …) is routed through a role-specific CSS
 * variable generated here, so existing markup follows the active theme
 * without per-component `dark:` overrides. Roles are kept separate because a
 * shade means different things as a background, as text and as a border:
 *
 *   - backgrounds: pale tints (50–400) become deep tinted panels in dark mode;
 *     solid fills (500–950) keep their colour so `bg-brand-700 text-white`
 *     buttons look the same in both themes.
 *   - text: dark shades (400–950) become light shades in dark mode; light
 *     shades used on dark banners stay unchanged. In light mode the few shades
 *     that fail WCAG AA on white (amber-600, emerald-600, slate-400 …) are
 *     darkened just enough to pass.
 *   - borders / rings / dividers: pale tints become low-contrast tinted lines.
 *
 * Colours that must never change with the theme (QR plates, printed register
 * replicas, translucent white on dark banners) use the `raw-*` namespace,
 * e.g. `bg-raw-white/15`. Gradients, fills and strokes use the raw palette.
 *
 * `.theme-light` / `.theme-dark` re-scope the tokens for a subtree, and print
 * output always uses the light tokens.
 *
 * This file is plain data + math so tailwind.config.ts can import it.
 */
import defaultColors from "tailwindcss/colors";

type Scale = Record<string, string>;
/** Nested colour object, as Tailwind's theme expects. */
export type ColorTree = { [key: string]: string | ColorTree };
type CssRules = { [selector: string]: Record<string, string> | CssRules };
type Rgb = [number, number, number];

export const BRAND: Scale = {
  50: "#eff7ff",
  100: "#dbedfe",
  200: "#bfe0fe",
  300: "#93cdfd",
  400: "#60b1fa",
  500: "#3b93f6",
  600: "#2474eb",
  700: "#1c5ed8",
  800: "#1e4daf",
  900: "#1e438a",
  950: "#172a54",
};

const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"] as const;

/** Neutral scales all share the slate tokens so the UI has one grey family. */
const NEUTRALS = ["slate", "gray", "zinc", "neutral", "stone"] as const;

const ACCENT_NAMES = [
  "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan",
  "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose",
] as const;

const palette = defaultColors as unknown as Record<string, Scale>;

export const ACCENTS: Record<string, Scale> = {
  ...Object.fromEntries(ACCENT_NAMES.map((name) => [name, palette[name]])),
  brand: BRAND,
};

const SLATE = palette.slate;

/* ------------------------------------------------------------------ math -- */

function hexToRgb(hex: string): Rgb {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: Rgb): string {
  return "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

/** Mix `a` over `b` with weight `t` (0 = b, 1 = a). */
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => x[i] * t + y[i] * (1 - t)) as Rgb);
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Darkest-needed step from `from` toward `to` that reaches `ratio` on `bg`. */
function reach(from: string, to: string, bg: string, ratio: number): string {
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = mix(to, from, t);
    if (contrast(c, bg) >= ratio) return c;
  }
  return to;
}

const rgbTriplet = (hex: string) => hexToRgb(hex).join(" ");

/* ---------------------------------------------------------- base surfaces -- */

export const LIGHT = {
  canvas: "#f4f6f9", // page background — soft paper off-white
  surface: "#ffffff", // cards, panels, inputs
  overlay: "#0f172a", // modal scrim (used at ~45% alpha)
};

export const DARK = {
  canvas: "#0f1624", // deep blue-grey, never pure black
  surface: "#161f30", // charcoal slate cards
  overlay: "#020617",
};

/* ------------------------------------------------------- neutral mapping -- */

type RoleMap = { bg: Scale; fg: Scale; bd: Scale };

const lightNeutral: RoleMap = {
  bg: { ...SLATE, white: LIGHT.surface },
  fg: {
    ...SLATE,
    // Muted text must stay AA even on the off-white canvas and slate-100 panels.
    500: reach(SLATE[500], SLATE[700], SLATE[100], 4.6),
    // slate-400 (#94a3b8) is only 2.6:1 on white: darken to AA for text and placeholders.
    400: reach(SLATE[400], SLATE[600], SLATE[100], 4.5),
    // slate-300 is used for decorative icons and "n/a" marks: reach 3:1 (non-text AA).
    300: reach(SLATE[300], SLATE[600], SLATE[100], 3.0),
  },
  bd: { ...SLATE, white: LIGHT.surface },
};

const darkNeutral: RoleMap = {
  bg: {
    white: DARK.surface,
    50: "#1b2537",
    100: "#222d41",
    200: "#2b374d",
    300: "#3a475e",
    400: "#4f5d76",
    500: "#64748b",
    600: "#475569",
    700: "#334155",
    800: "#1e293b",
    900: "#0f172a",
    950: "#020617",
  },
  fg: {
    950: "#f8fafc",
    900: "#f1f5f9",
    800: "#e2e8f0",
    700: "#cbd5e1",
    600: "#b4c0d0",
    500: "#9eabbe",
    400: "#8d9bb0",
    300: "#6e7e95",
    200: "#475569",
    100: "#334155",
    50: "#1e293b",
  },
  bd: {
    white: DARK.surface,
    50: "#1f293c",
    100: "#263148",
    200: "#2e3a51",
    300: "#3d4a63",
    400: "#55637d",
    500: "#64748b",
    600: "#94a3b8",
    700: "#cbd5e1",
    800: "#e2e8f0",
    900: "#f1f5f9",
    950: "#f8fafc",
  },
};

/* -------------------------------------------------------- accent mapping -- */

/** Shades that change between themes, per role. Others map straight to the raw colour. */
const THEMED = {
  bg: ["50", "100", "200", "300", "400"],
  fg: ["400", "500", "600", "700", "800", "900", "950"],
  bd: ["50", "100", "200", "300", "400"],
} as const;

const DARK_BG_MIX: Record<string, number> = { 50: 0.14, 100: 0.2, 200: 0.3, 300: 0.45, 400: 0.65 };
const DARK_BD_MIX: Record<string, number> = { 50: 0.18, 100: 0.25, 200: 0.36, 300: 0.5, 400: 0.68 };
const DARK_FG_SHADE: Record<string, string> = { 950: "100", 900: "100", 800: "200", 700: "300", 600: "400", 500: "400", 400: "400" };

function accentRoles(scale: Scale, mode: "light" | "dark"): RoleMap {
  const bg: Scale = {};
  const fg: Scale = {};
  const bd: Scale = {};
  for (const s of THEMED.bg) bg[s] = mode === "light" ? scale[s] : mix(scale[500], DARK.surface, DARK_BG_MIX[s]);
  for (const s of THEMED.bd) bd[s] = mode === "light" ? scale[s] : mix(scale[500], DARK.surface, DARK_BD_MIX[s]);
  for (const s of THEMED.fg) {
    if (mode === "dark") {
      // Light shade, lifted further if needed so it stays AA on its own -100 tint.
      fg[s] = reach(scale[DARK_FG_SHADE[s]], scale[50], bg[100], 4.6);
    } else if (s === "500" || s === "600") {
      // Lift mid shades that fail AA on white or their -100 tint (amber-600, emerald-600 …).
      fg[s] = reach(scale[s], scale[900], scale[100], 4.6);
    } else {
      fg[s] = scale[s];
    }
  }
  return { bg, fg, bd };
}

/* ------------------------------------------------------------ CSS output -- */

type Role = keyof RoleMap;
const varName = (role: Role, name: string, shade: string) => `--${role}-${name}-${shade}`;

function declarations(mode: "light" | "dark"): Record<string, string> {
  const out: Record<string, string> = {};
  const neutral = mode === "light" ? lightNeutral : darkNeutral;
  for (const role of ["bg", "fg", "bd"] as Role[]) {
    for (const [shade, hex] of Object.entries(neutral[role])) out[varName(role, "slate", shade)] = rgbTriplet(hex);
  }
  for (const [name, scale] of Object.entries(ACCENTS)) {
    const roles = accentRoles(scale, mode);
    for (const role of ["bg", "fg", "bd"] as Role[]) {
      for (const [shade, hex] of Object.entries(roles[role])) out[varName(role, name, shade)] = rgbTriplet(hex);
    }
  }
  const base = mode === "light" ? LIGHT : DARK;
  out["--canvas"] = rgbTriplet(base.canvas);
  out["--overlay"] = rgbTriplet(base.overlay);
  out["--background"] = base.canvas;
  out["--foreground"] = mode === "light" ? SLATE[900] : darkNeutral.fg[900];
  // Charts: series colours validated on both surfaces; ink/grid follow the theme.
  Object.assign(out, mode === "light" ? CHART_LIGHT : CHART_DARK);
  out["--scrollbar-thumb"] = mode === "light" ? "#c3cbd6" : "#3a475e";
  out["--scrollbar-track"] = "transparent";
  out["--focus-ring"] = rgbTriplet(mode === "light" ? BRAND[500] : BRAND[400]);
  out["color-scheme"] = mode;
  return out;
}

const CHART_LIGHT = {
  "--chart-1": "#257de0",
  "--chart-2": "#e0601c",
  "--chart-ink": "#5b6472",
  "--chart-grid": "#e7e9ee",
  "--chart-axis": "#b9c0cb",
  "--chart-good": "#0a9a20",
  "--chart-warning": "#e5a00d",
  "--chart-serious": "#ef7a42",
  "--chart-critical": "#dc3c3d",
  "--chart-neutral": "#9aa3af",
};

const CHART_DARK = {
  "--chart-1": "#4f9cf0",
  "--chart-2": "#f6884d",
  "--chart-ink": "#a3b0c2",
  "--chart-grid": "#26324a",
  "--chart-axis": "#3d4a63",
  "--chart-good": "#2fc246",
  "--chart-warning": "#f7bd33",
  "--chart-serious": "#f39566",
  "--chart-critical": "#f06363",
  "--chart-neutral": "#7f8a9c",
};

/** CSS rules for the Tailwind plugin's addBase(). */
export function themeBaseStyles(): CssRules {
  const light = declarations("light");
  const dark = declarations("dark");
  return {
    ":root, .theme-light": light,
    ".dark, .theme-dark": dark,
    // A light island inside the dark theme must win over the inherited .dark scope.
    ".dark .theme-light": light,
    "@media print": { ":root, .dark, .theme-dark": light },
  };
}

/* ------------------------------------------------ Tailwind colour objects -- */

const ref = (role: Role, name: string, shade: string) => `rgb(var(${varName(role, name, shade)}) / <alpha-value>)`;

function roleScale(role: Role, name: string, scale: Scale): Scale {
  const out: Scale = {};
  const themed = THEMED[role] as readonly string[];
  for (const shade of SHADES) out[shade] = themed.includes(shade) ? ref(role, name, shade) : scale[shade];
  return out;
}

function neutralScale(role: Role): Scale {
  const out: Scale = {};
  for (const shade of SHADES) out[shade] = ref(role, "slate", shade);
  return out;
}

const RAW = {
  white: "#ffffff",
  black: "#000000",
  slate: SLATE,
  ...ACCENTS,
};

const FIXED = {
  inherit: "inherit",
  current: "currentColor",
  transparent: "transparent",
  black: "#000000",
  "bsc-red": "#cc0404",
  "bsc-blue": "#0454cc",
  ink: { 500: "#64748b", 700: "#334155", 900: "#0f172a" },
  raw: RAW,
};

/** Palette for one role, including semantic aliases. */
export function rolePalette(role: Role): ColorTree {
  const out: ColorTree = { ...FIXED };
  for (const n of NEUTRALS) out[n] = neutralScale(role);
  for (const [name, scale] of Object.entries(ACCENTS)) out[name] = roleScale(role, name, scale);

  if (role === "bg") {
    out.white = ref("bg", "slate", "white");
    out.canvas = "rgb(var(--canvas) / <alpha-value>)";
    out.surface = {
      DEFAULT: ref("bg", "slate", "white"),
      subtle: ref("bg", "slate", "50"),
      muted: ref("bg", "slate", "100"),
      strong: ref("bg", "slate", "200"),
    };
    out.overlay = "rgb(var(--overlay) / <alpha-value>)";
  } else if (role === "fg") {
    out.white = "#ffffff"; // text on solid brand/status fills stays white
    out.fg = {
      DEFAULT: ref("fg", "slate", "900"),
      secondary: ref("fg", "slate", "700"),
      muted: ref("fg", "slate", "500"),
      subtle: ref("fg", "slate", "400"),
    };
  } else {
    out.white = ref("bd", "slate", "white");
    out.line = {
      DEFAULT: ref("bd", "slate", "200"),
      subtle: ref("bd", "slate", "100"),
      strong: ref("bd", "slate", "300"),
    };
  }
  return out;
}

/** Raw (untokenised) palette for gradients, fills and strokes. */
export function rawPalette(): ColorTree {
  return { ...FIXED, white: "#ffffff", slate: SLATE, gray: palette.gray, ...ACCENTS };
}

/* ------------------------------------------------------------ validation -- */

/** Contrast pairs checked by scripts/check-theme-contrast.ts. */
export function contrastReport(): { mode: string; pair: string; ratio: number; min: number }[] {
  const rows: { mode: string; pair: string; ratio: number; min: number }[] = [];
  for (const mode of ["light", "dark"] as const) {
    const n = mode === "light" ? lightNeutral : darkNeutral;
    const base = mode === "light" ? LIGHT : DARK;
    const surfaces: [string, string][] = [
      ["canvas", base.canvas],
      ["surface", n.bg.white],
      ["slate-50", n.bg[50]],
      ["slate-100", n.bg[100]],
    ];
    for (const [sName, sHex] of surfaces) {
      for (const shade of ["900", "800", "700", "600", "500", "400"]) {
        rows.push({ mode, pair: `text-slate-${shade} on ${sName}`, ratio: contrast(n.fg[shade], sHex), min: 4.5 });
      }
      rows.push({ mode, pair: `text-slate-300 (icon) on ${sName}`, ratio: contrast(n.fg[300], sHex), min: 3 });
    }
    for (const [name, scale] of Object.entries(ACCENTS)) {
      const r = accentRoles(scale, mode);
      const bg = (s: string) => r.bg[s] ?? scale[s];
      for (const t of ["600", "700", "800", "900"]) {
        rows.push({ mode, pair: `text-${name}-${t} on surface`, ratio: contrast(r.fg[t], n.bg.white), min: 4.5 });
        rows.push({ mode, pair: `text-${name}-${t} on bg-${name}-50`, ratio: contrast(r.fg[t], bg("50")), min: 4.5 });
        rows.push({ mode, pair: `text-${name}-${t} on bg-${name}-100`, ratio: contrast(r.fg[t], bg("100")), min: 4.5 });
      }
      // Yellow and lime are never used as solid fills behind white text.
      if (name !== "yellow" && name !== "lime") {
        rows.push({ mode, pair: `white on bg-${name}-600`, ratio: contrast("#ffffff", scale[600]), min: 3 });
      }
      rows.push({ mode, pair: `white on bg-${name}-700`, ratio: contrast("#ffffff", scale[700]), min: 4.5 });
    }
    const chart: Record<string, string> = mode === "light" ? CHART_LIGHT : CHART_DARK;
    rows.push({ mode, pair: "chart ink (axis labels) on surface", ratio: contrast(chart["--chart-ink"], n.bg.white), min: 4.5 });
    for (const key of ["--chart-1", "--chart-2", "--chart-good", "--chart-critical"]) {
      rows.push({ mode, pair: `${key} mark on surface`, ratio: contrast(chart[key], n.bg.white), min: 3 });
    }
  }
  return rows;
}
