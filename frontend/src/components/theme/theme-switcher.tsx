"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";
import { THEMES, type ThemePreference } from "@/lib/theme/config";
import { useI18n } from "@/components/i18n/i18n-provider";
import { useTheme } from "./theme-provider";

const ICONS: Record<ThemePreference, React.ElementType> = { light: Sun, dark: Moon, system: Monitor };
const LABEL_KEYS: Record<ThemePreference, string> = {
  light: "theme.light",
  dark: "theme.dark",
  system: "theme.system",
};

/**
 * Light / Dark / System selector. Switching is instant (no reload) and the
 * choice is remembered across sessions, logouts and browser restarts.
 */
export function ThemeSwitcher({ align = "right", className }: { align?: "left" | "right"; className?: string }) {
  const { preference, resolved, setPreference } = useTheme();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    const selected = THEMES.indexOf(preference);
    optionRefs.current[selected]?.focus();
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, preference]);

  function onListKeyDown(event: React.KeyboardEvent) {
    const index = optionRefs.current.findIndex((el) => el === document.activeElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      optionRefs.current[(index + step + THEMES.length) % THEMES.length]?.focus();
    }
  }

  const label = t("theme.label");
  const CurrentIcon = preference === "system" ? Monitor : resolved === "dark" ? Moon : Sun;

  return (
    <div className={cn("relative", className)} ref={container}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${t(LABEL_KEYS[preference])}`}
        title={`${label}: ${t(LABEL_KEYS[preference])}`}
        className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      >
        <CurrentIcon className="h-4 w-4 text-slate-500" aria-hidden />
        <span className="hidden md:inline">{t(LABEL_KEYS[preference])}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden />
      </button>

      {open ? (
        <ul
          role="listbox"
          aria-label={label}
          onKeyDown={onListKeyDown}
          className={cn(
            "absolute z-40 mt-2 w-44 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-overlay",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {THEMES.map((theme, index) => {
            const Icon = ICONS[theme];
            const selected = preference === theme;
            return (
              <li key={theme}>
                <button
                  ref={(el) => {
                    optionRefs.current[index] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    setPreference(theme);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 px-3 py-2 text-left text-sm focus:outline-none focus-visible:bg-slate-100",
                    selected ? "bg-brand-50 font-medium text-brand-800" : "text-slate-700 hover:bg-slate-50",
                  )}
                >
                  <Icon className={cn("h-4 w-4", selected ? "text-brand-700" : "text-slate-500")} aria-hidden />
                  <span className="flex-1">{t(LABEL_KEYS[theme])}</span>
                  {selected ? <Check className="h-4 w-4 text-brand-700" aria-hidden /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
