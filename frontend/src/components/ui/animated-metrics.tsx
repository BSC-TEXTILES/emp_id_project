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

const LIQUID_TONES: Record<LiquidTone, { meter: string; icon: string; text: string }> = {
  brand: { meter: "bg-brand-600", icon: "bg-brand-50 text-brand-700 ring-brand-100", text: "text-brand-700" },
  emerald: { meter: "bg-emerald-600", icon: "bg-emerald-50 text-emerald-700 ring-emerald-100", text: "text-emerald-700" },
  amber: { meter: "bg-amber-500", icon: "bg-amber-50 text-amber-800 ring-amber-100", text: "text-amber-800" },
  rose: { meter: "bg-rose-600", icon: "bg-rose-50 text-rose-700 ring-rose-100", text: "text-rose-700" },
  indigo: { meter: "bg-indigo-600", icon: "bg-indigo-50 text-indigo-700 ring-indigo-100", text: "text-indigo-700" },
};

/**
 * KPI tile for a figure that is also a share of a whole (e.g. recovered /
 * total): the value, a hint, and a thin meter for the real percentage.
 * (The name is historical; it no longer draws a liquid animation.)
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
  /** Share 0–100 shown by the meter. */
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
      {...(onClick ? { type: "button" as const, onClick, "aria-pressed": active } : {})}
      className={cn(
        "animate-card-in group flex w-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left shadow-card transition-[border-color,box-shadow] duration-base ease-out",
        active && "border-brand-300 ring-2 ring-brand-500/25",
        onClick && "cursor-pointer hover:border-slate-300 hover:shadow-raised",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-[13px] font-medium text-slate-600">{label}</span>
        {icon ? (
          <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset [&_svg]:h-4 [&_svg]:w-4", palette.icon)}>
            {icon}
          </span>
        ) : null}
      </div>

      <div className="mt-2">
        <p className="text-2xl font-semibold tracking-tight text-slate-900">
          <AnimatedNumber value={amount} currency={currency} decimals={decimals} />
        </p>
        <div className="mt-3 flex items-center gap-2.5">
          <AnimatedBar percent={clamped} colorClass={palette.meter} heightClass="h-1" className="flex-1" />
          <span className={cn("text-xs font-semibold tabular-nums", palette.text)}>{Math.round(clamped)}%</span>
        </div>
        {hint ? <p className="mt-1.5 text-xs text-slate-500">{hint}</p> : null}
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
        <span className="absolute text-[11px] font-semibold tabular-nums text-slate-900">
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
