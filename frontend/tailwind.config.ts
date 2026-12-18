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
      /*
       * Design system: elevation, motion and type.
       * Elevation is a hairline border plus a soft shadow; shadows grow only
       * for layers that float (menus, dialogs). Motion is short and eased
       * out; every animation here is switched off for reduced motion in
       * globals.css.
       */
      boxShadow: {
        xs: "0 1px 1px 0 rgba(15, 23, 42, 0.04)",
        card: "0 1px 2px 0 rgba(15, 23, 42, 0.04), 0 1px 3px -1px rgba(15, 23, 42, 0.06)",
        raised: "0 2px 4px -1px rgba(15, 23, 42, 0.06), 0 6px 16px -4px rgba(15, 23, 42, 0.10)",
        overlay: "0 4px 8px -2px rgba(15, 23, 42, 0.08), 0 18px 40px -8px rgba(15, 23, 42, 0.22)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.22, 1, 0.36, 1)",
        "in-out": "cubic-bezier(0.65, 0, 0.35, 1)",
      },
      transitionDuration: {
        fast: "120ms",
        base: "180ms",
        slow: "260ms",
      },
      keyframes: {
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "fade-out": { from: { opacity: "1" }, to: { opacity: "0" } },
        "rise-in": { from: { opacity: "0", transform: "translate3d(0, 6px, 0)" }, to: { opacity: "1", transform: "translate3d(0, 0, 0)" } },
        "pop-in": { from: { opacity: "0", transform: "translate(-50%, -48%) scale(0.97)" }, to: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" } },
        "pop-out": { from: { opacity: "1", transform: "translate(-50%, -50%) scale(1)" }, to: { opacity: "0", transform: "translate(-50%, -48%) scale(0.97)" } },
        "menu-in": { from: { opacity: "0", transform: "translateY(-4px) scale(0.98)" }, to: { opacity: "1", transform: "translateY(0) scale(1)" } },
        "drawer-in": { from: { transform: "translate3d(-100%, 0, 0)" }, to: { transform: "translate3d(0, 0, 0)" } },
        "drawer-in-right": { from: { transform: "translate3d(100%, 0, 0)" }, to: { transform: "translate3d(0, 0, 0)" } },
        shimmer: { from: { backgroundPosition: "200% 0" }, to: { backgroundPosition: "-200% 0" } },
      },
      animation: {
        "fade-in": "fade-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "fade-out": "fade-out 140ms ease-in both",
        "rise-in": "rise-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "pop-in": "pop-in 200ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "pop-out": "pop-out 140ms ease-in both",
        "menu-in": "menu-in 160ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "drawer-in": "drawer-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "drawer-in-right": "drawer-in-right 260ms cubic-bezier(0.22, 1, 0.36, 1) both",
        shimmer: "shimmer 1.6s linear infinite",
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
