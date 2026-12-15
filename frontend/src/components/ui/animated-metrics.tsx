"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Formats numbers using Indian comma grouping (`en-IN`), supporting currency (₹),
 * percentages, decimals, and negative values cleanly.
 */
export function formatAnimatedValue(
  val: number,
  options: {
    currency?: boolean;
    decimals?: number;
    prefix?: string;
    suffix?: string;
  } = {},
): string {
  const { currency = false, decimals = 0, prefix = "", suffix = "" } = options;
  const safe = Number.isFinite(val) ? val : 0;
  const neg = safe < 0;
  const abs = Math.abs(safe);
  const formatted = abs.toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const sign = neg ? "-" : "";
  const lead = currency ? `${sign}₹${prefix}` : `${sign}${prefix}`;
  return `${lead}${formatted}${suffix}`;
}

/**
 * Smoothly counts from the previous numeric value to the latest value using
 * requestAnimationFrame. Never restarts on unrelated parent re-renders.
 */
export function AnimatedNumber({
  value,
  currency = false,
  decimals = 0,
  prefix = "",
  suffix = "",
  duration = 700,
  className,
}: {
  value: number;
  currency?: boolean;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
}) {
  const target = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(target);
  const currentRef = useRef<number>(target);
  const firstMountRef = useRef(true);

  useEffect(() => {
    if (prefersReducedMotion()) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const from = firstMountRef.current ? 0 : currentRef.current;
    firstMountRef.current = false;

    if (from === target) {
      setDisplay(target);
      return;
    }

    let raf = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (target - from) * eased;
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return (
    <span className={cn("tabular-nums", className)}>
      {formatAnimatedValue(display, { currency, decimals, prefix, suffix })}
    </span>
  );
}

export type LiquidTone = "brand" | "emerald" | "amber" | "rose" | "indigo";

const LIQUID_TONES: Record<
  LiquidTone,
  {
    border: string;
    waveFront: string;
    waveBack: string;
    fillBg: string;
    badge: string;
    bubble: string;
  }
> = {
  brand: {
    border: "border-brand-200",
    waveFront: "rgba(36, 116, 235, 0.16)",
    waveBack: "rgba(59, 147, 246, 0.10)",
    fillBg: "rgba(36, 116, 235, 0.14)",
    badge: "bg-brand-50 text-brand-700 border-brand-200",
    bubble: "bg-brand-400/40",
  },
  emerald: {
    border: "border-emerald-200",
    waveFront: "rgba(16, 185, 129, 0.18)",
    waveBack: "rgba(52, 211, 153, 0.11)",
    fillBg: "rgba(16, 185, 129, 0.16)",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    bubble: "bg-emerald-400/40",
  },
  amber: {
    border: "border-amber-200",
    waveFront: "rgba(245, 158, 11, 0.18)",
    waveBack: "rgba(251, 191, 36, 0.11)",
    fillBg: "rgba(245, 158, 11, 0.15)",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    bubble: "bg-amber-400/40",
  },
  rose: {
    border: "border-rose-200",
    waveFront: "rgba(244, 63, 94, 0.18)",
    waveBack: "rgba(251, 113, 133, 0.11)",
    fillBg: "rgba(244, 63, 94, 0.15)",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    bubble: "bg-rose-400/40",
  },
  indigo: {
    border: "border-indigo-200",
    waveFront: "rgba(99, 102, 241, 0.18)",
    waveBack: "rgba(129, 140, 248, 0.11)",
    fillBg: "rgba(99, 102, 241, 0.15)",
    badge: "bg-indigo-50 text-indigo-700 border-indigo-200",
    bubble: "bg-indigo-400/40",
  },
};

/**
 * Financial KPI card with a layered SVG liquid-wave level representing the
 * real percentage (e.g., recovered/total), animated numeric counter, and subtle bubbles.
 */
export function LiquidWaveCard({
  label,
  amount,
  currency = true,
  decimals = 0,
  percent,
  hint,
  tone = "brand",
  icon,
  onClick,
  active,
  className,
}: {
  label: string;
  amount: number;
  currency?: boolean;
  decimals?: number;
  /** Fill percentage 0–100 representing the ratio/level. */
  percent: number;
  hint?: string;
  tone?: LiquidTone;
  icon?: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const palette = LIQUID_TONES[tone];
  const Tag = onClick ? "button" : "div";

  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={cn(
        "animate-card-in group relative flex w-full flex-col justify-between overflow-hidden rounded-xl border bg-white p-4 text-left shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md",
        palette.border,
        active && "ring-2 ring-brand-500/40",
        onClick && "cursor-pointer",
        className,
      )}
    >
      {/* Liquid fill container anchored to bottom */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 transition-[height] duration-700 ease-out"
        style={{ height: `${clamped}%` }}
      >
        {/* Back drifting wave */}
        <svg
          viewBox="0 0 240 24"
          preserveAspectRatio="none"
          className="animate-wave-slow absolute -top-3 left-0 h-3.5 w-[200%]"
        >
          <path
            d="M0 12 Q 30 2, 60 12 T 120 12 T 180 12 T 240 12 V 24 H 0 Z"
            fill={palette.waveBack}
          />
        </svg>
        {/* Front drifting wave */}
        <svg
          viewBox="0 0 240 24"
          preserveAspectRatio="none"
          className="animate-wave absolute -top-2.5 left-0 h-3 w-[200%]"
        >
          <path
            d="M0 10 Q 30 20, 60 10 T 120 10 T 180 10 T 240 10 V 24 H 0 Z"
            fill={palette.waveFront}
          />
        </svg>
        {/* Liquid body */}
        <div className="h-full w-full" style={{ backgroundColor: palette.fillBg }} />
        {/* Subtle rising bubbles when level > 10% */}
        {clamped > 10 ? (
          <>
            <span className={cn("animate-bubble absolute bottom-2 left-[18%] h-1.5 w-1.5 rounded-full", palette.bubble)} />
            <span
              className={cn("animate-bubble absolute bottom-3 left-[62%] h-1 w-1 rounded-full", palette.bubble)}
              style={{ animationDelay: "1.6s" }}
            />
            <span
              className={cn("animate-bubble absolute bottom-1.5 left-[82%] h-1.5 w-1.5 rounded-full", palette.bubble)}
              style={{ animationDelay: "2.8s" }}
            />
          </>
        ) : null}
      </div>

      {/* Foreground content */}
      <div className="relative z-10 flex items-start justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</span>
        <div className="flex items-center gap-1.5">
          <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums", palette.badge)}>
            {Math.round(clamped)}%
          </span>
          {icon}
        </div>
      </div>

      <div className="relative z-10 mt-2.5">
        <p className="text-2xl font-bold tracking-tight text-slate-900">
          <AnimatedNumber value={amount} currency={currency} decimals={decimals} />
        </p>
        {hint ? <p className="mt-1 text-xs text-slate-600">{hint}</p> : null}
      </div>
    </Tag>
  );
}

/**
 * Animated SVG circular progress ring with centered numeric counter.
 */
export function ProgressRing({
  percent,
  size = 56,
  strokeWidth = 5,
  color = "var(--chart-1)",
  label,
  className,
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
  className?: string;
}) {
  const id = useId();
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <div className={cn("inline-flex flex-col items-center gap-1", className)}>
      <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-labelledby={label ? id : undefined}>
          {label ? <title id={id}>{label}</title> : null}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="rgb(var(--bd-slate-200))"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        </svg>
        <span className="absolute text-[11px] font-bold tabular-nums text-slate-900">
          <AnimatedNumber value={Math.round(clamped)} suffix="%" />
        </span>
      </div>
      {label ? <span className="text-[11px] font-medium text-slate-500">{label}</span> : null}
    </div>
  );
}

/**
 * Smoothly transitioning horizontal progress / distribution bar.
 */
export function AnimatedBar({
  percent,
  colorClass = "bg-brand-500",
  heightClass = "h-1.5",
  className,
}: {
  percent: number;
  colorClass?: string;
  heightClass?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <div className={cn("w-full overflow-hidden rounded-full bg-slate-100", heightClass, className)}>
      <div
        className={cn("h-full rounded-full transition-[width] duration-700 ease-out", colorClass)}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
