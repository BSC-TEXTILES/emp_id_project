import * as React from "react";
import { cn } from "@bsc/backend/lib/utils";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "success";
type Size = "sm" | "md" | "lg" | "icon";

/*
 * One button family for the whole app. Solid fills carry a faint inner
 * highlight and a hairline shadow so they read as pressable without
 * gradients; every variant presses down 1px on click.
 */
const variants: Record<Variant, string> = {
  primary:
    "bg-brand-700 text-white shadow-[0_1px_1px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-brand-800 focus-visible:outline-brand-600",
  secondary: "bg-brand-50 text-brand-800 hover:bg-brand-100 focus-visible:outline-brand-500",
  outline: "border border-slate-300 bg-white text-slate-700 shadow-xs hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
  danger: "bg-red-600 text-white shadow-[0_1px_1px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-red-700 focus-visible:outline-red-500",
  success: "bg-emerald-700 text-white shadow-[0_1px_1px_rgba(15,23,42,0.06),inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-emerald-800 focus-visible:outline-emerald-500",
};

const sizes: Record<Size, string> = {
  sm: "h-8 gap-1.5 px-3 text-xs",
  md: "h-10 gap-2 px-4 text-sm",
  lg: "h-11 gap-2 px-5 text-sm",
  icon: "h-9 w-9",
};

const BASE =
  "inline-flex select-none items-center justify-center rounded-lg font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-fast ease-out active:translate-y-px disabled:pointer-events-none disabled:opacity-55";

/** Button styling for non-button elements, e.g. a Next `<Link>` that should look like a button. */
export function buttonClass({ variant = "primary", size = "md", className }: { variant?: Variant; size?: Size; className?: string } = {}) {
  return cn(BASE, "whitespace-nowrap", variants[variant], sizes[size], className);
}

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "primary", size = "md", loading, disabled, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        BASE,
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {loading && (
        <svg className="h-4 w-4 shrink-0 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
        </svg>
      )}
      {children}
    </button>
  );
});
