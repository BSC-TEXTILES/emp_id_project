"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  THEME_COOKIE,
  THEME_MAX_AGE,
  THEME_STORAGE_KEY,
  isThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme/config";

type ThemeContextValue = {
  /** What the user chose. */
  preference: ThemePreference;
  /** What is actually on screen. */
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

const DARK_QUERY = "(prefers-color-scheme: dark)";

function systemTheme(): ResolvedTheme {
  return typeof window !== "undefined" && window.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
}

/** Applies a theme to <html> without animating every colour transition. */
function applyTheme(resolved: ResolvedTheme, preference: ThemePreference) {
  const root = document.documentElement;
  const current = root.getAttribute("data-theme");
  const changing = current !== resolved;
  if (changing) root.classList.add("theme-switching");
  root.classList.toggle("dark", resolved === "dark");
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-preference", preference);
  root.style.colorScheme = resolved;
  if (changing) {
    // Re-enable transitions after the new colours have been painted.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => root.classList.remove("theme-switching")));
  }
}

function persist(preference: ThemePreference) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${THEME_COOKIE}=${preference}; path=/; max-age=${THEME_MAX_AGE}; samesite=lax${secure}`;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // storage unavailable (private mode); the cookie still persists the choice
  }
}

/**
 * Holds the theme preference. The server passes the cookie value; the inline
 * head script has already painted the right theme, so the first client render
 * reads the resolved theme from <html> instead of guessing.
 */
export function ThemeProvider({
  initialPreference,
  children,
}: {
  initialPreference: ThemePreference;
  children: React.ReactNode;
}) {
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);
  const [resolved, setResolved] = useState<ResolvedTheme>(() => {
    if (typeof document !== "undefined") {
      return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    }
    return initialPreference === "dark" ? "dark" : "light";
  });

  // Adopt a legacy localStorage-only preference picked up by the head script.
  useEffect(() => {
    const fromDom = document.documentElement.getAttribute("data-theme-preference");
    if (isThemePreference(fromDom) && fromDom !== preference) {
      setPreferenceState(fromDom);
      persist(fromDom);
    }
    // run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resolve and apply whenever the preference changes; follow the OS while on "system".
  useEffect(() => {
    const next = preference === "system" ? systemTheme() : preference;
    setResolved(next);
    applyTheme(next, preference);
    if (preference !== "system" || !window.matchMedia) return;
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => {
      const value: ResolvedTheme = media.matches ? "dark" : "light";
      setResolved(value);
      applyTheme(value, "system");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [preference]);

  // Keep other open tabs in sync.
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === THEME_STORAGE_KEY && isThemePreference(event.newValue)) {
        setPreferenceState(event.newValue);
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    persist(next);
    setPreferenceState(next);
  }, []);

  const value = useMemo(() => ({ preference, resolved, setPreference }), [preference, resolved, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside <ThemeProvider>");
  return context;
}
