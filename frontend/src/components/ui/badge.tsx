import { cn } from "@bsc/backend/lib/utils";

const tones = {
  blue: "bg-brand-50 text-brand-700 ring-brand-200/80",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200/80",
  amber: "bg-amber-50 text-amber-800 ring-amber-200/80",
  red: "bg-red-50 text-red-700 ring-red-200/80",
  slate: "bg-slate-100 text-slate-600 ring-slate-200",
} as const;

const dots = { blue: "bg-brand-500", green: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500", slate: "bg-slate-400" } as const;

export type BadgeTone = keyof typeof tones;

export function Badge({
  children,
  tone = "slate",
  dot = true,
  className,
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
  /** A small status dot before the label, so state never relies on colour alone. */
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        tones[tone],
        className,
      )}
    >
      {dot ? <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dots[tone])} aria-hidden /> : null}
      {children}
    </span>
  );
}
