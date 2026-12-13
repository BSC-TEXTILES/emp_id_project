import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import type { CSSRuleObject } from "tailwindcss/types/config";
import { rawPalette, rolePalette, themeBaseStyles } from "./src/lib/theme/palette";

/*
 * Theme architecture: see src/lib/theme/palette.ts.
 * Background, text and border utilities resolve to role-specific CSS variables
 * that switch between the light (paper) and dark themes. `colors` stays the
 * raw palette for gradients, fills, strokes and shadows.
 */
const bg = rolePalette("bg");
const fg = rolePalette("fg");
const bd = rolePalette("bd");

const config: Config = {
  darkMode: "class",
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  theme: {
    colors: rawPalette(),
    backgroundColor: bg,
    textColor: fg,
    placeholderColor: fg,
    borderColor: { ...bd, DEFAULT: "rgb(var(--bd-slate-200) / <alpha-value>)" },
    outlineColor: bd,
    ringColor: { ...bd, DEFAULT: "rgb(var(--focus-ring) / <alpha-value>)", white: "#ffffff" },
    ringOffsetColor: { ...bg, DEFAULT: "rgb(var(--bg-slate-white))" },
    extend: {
      boxShadow: {
        card: "0 1px 2px 0 rgba(15, 23, 42, 0.04), 0 1px 3px 0 rgba(15, 23, 42, 0.06)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      addBase(themeBaseStyles() as CSSRuleObject);
    }),
  ],
};

export default config;
