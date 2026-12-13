/**
 * Theme preference: "light" (paper), "dark", or "system" (follow the device).
 *
 * Stored in a long-lived first-party cookie so the server can render the right
 * <html class> on the first byte, and survives logout/login and browser
 * restarts (logout only destroys the session). localStorage mirrors it so
 * other open tabs switch instantly via the `storage` event.
 */
export const THEMES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEMES)[number];
export type ResolvedTheme = "light" | "dark";

export const THEME_COOKIE = "bsc_theme";
export const THEME_STORAGE_KEY = "bsc_theme";
export const THEME_MAX_AGE = 60 * 60 * 24 * 365;

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

/**
 * Runs synchronously in <head> before first paint: resolves "system" (or a
 * legacy localStorage-only preference) and sets the class, data attributes and
 * color-scheme on <html>, so there is never a flash of the wrong theme.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement,m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/),p=m?m[1]:null;if(!p){try{p=localStorage.getItem("${THEME_STORAGE_KEY}")}catch(e){}}if(p!=="light"&&p!=="dark")p="system";var r=p==="system"?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p;d.classList.toggle("dark",r==="dark");d.setAttribute("data-theme",r);d.setAttribute("data-theme-preference",p);d.style.colorScheme=r}catch(e){}})()`;
