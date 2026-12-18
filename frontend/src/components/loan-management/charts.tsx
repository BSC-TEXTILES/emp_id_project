"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@bsc/backend/lib/utils";
import { money, moneyCompact, STATE_LABEL } from "./shared";

/*
 * Chart colours come from the theme tokens (--chart-*, see src/lib/theme/palette.ts),
 * validated separately for the light and dark surfaces. Text always uses ink
 * tokens, never series colours.
 */
const SERIES_1 = "var(--chart-1)"; // principal
const SERIES_2 = "var(--chart-2)"; // interest
const INK_2 = "var(--chart-ink)";
const GRID = "var(--chart-grid)";
const AXIS = "var(--chart-axis)";
const STATUS: Record<string, string> = {
  good: "var(--chart-good)",
  warning: "var(--chart-warning)",
  serious: "var(--chart-serious)",
  critical: "var(--chart-critical)",
  neutral: "var(--chart-neutral)",
  info: SERIES_1,
};

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

/** Column with a 4px rounded data end and a square base. */
function columnPath(x: number, y: number, w: number, h: number, rounded: boolean): string {
  if (h <= 0) return "";
  const r = rounded ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ""}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ""}V${y + h}Z`;
}

function TableToggle({ showTable, onToggle }: { showTable: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} className="text-xs font-medium text-brand-700 hover:underline">
      {showTable ? "Show chart" : "Show table"}
    </button>
  );
}

function LegendKey({ colour, label, dashed }: { colour: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
      {dashed ? (
        <svg width="16" height="4" aria-hidden>
          <line x1="0" y1="2" x2="16" y2="2" style={{ stroke: colour }} strokeWidth="1.5" strokeDasharray="4 3" />
        </svg>
      ) : (
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colour }} aria-hidden />
      )}
      {label}
    </span>
  );
}

export type MonthlyPoint = { month: string; label: string; principal: number; interest: number; scheduled: number };

export function RecoveryChart({ data }: { data: MonthlyPoint[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const height = 240;
  const pad = { top: 12, right: 8, bottom: 28, left: 64 };
  const innerW = Math.max(0, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.principal + d.interest, d.scheduled)), 0));
  const band = data.length ? innerW / data.length : 0;
  const barW = Math.min(24, band * 0.6);
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const empty = data.every((d) => d.principal + d.interest + d.scheduled === 0);
  const labelEvery = band < 44 ? 2 : 1;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4">
        <LegendKey colour={SERIES_1} label="Principal recovered" />
        <LegendKey colour={SERIES_2} label="Interest recovered" />
        <LegendKey colour={INK_2} label="Scheduled EMI" dashed />
        <span className="ml-auto">
          <TableToggle showTable={showTable} onToggle={() => setShowTable((v) => !v)} />
        </span>
      </div>
      {showTable ? (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-3 py-2">Month</th>
                <th className="px-3 py-2 text-right">Principal</th>
                <th className="px-3 py-2 text-right">Interest</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">Scheduled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {data.map((d) => (
                <tr key={d.month}>
                  <td className="px-3 py-1.5">{d.label}</td>
                  <td className="px-3 py-1.5 text-right">{money(d.principal)}</td>
                  <td className="px-3 py-1.5 text-right">{money(d.interest)}</td>
                  <td className="px-3 py-1.5 text-right font-medium">{money(d.principal + d.interest)}</td>
                  <td className="px-3 py-1.5 text-right">{money(d.scheduled)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="relative" style={{ height }}>
          {width > 0 ? (
            <svg width={width} height={height} role="img" aria-label="Monthly loan recovery for the last 12 months">
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} style={{ stroke: t === 0 ? AXIS : GRID }} strokeWidth={1} />
                  {empty ? null : (
                    <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" style={{ fill: INK_2 }} className="tabular-nums">
                      {moneyCompact(t)}
                    </text>
                  )}
                </g>
              ))}
              {data.map((d, i) => {
                const cx = pad.left + band * i + band / 2;
                const x = cx - barW / 2;
                const pH = (d.principal / max) * innerH;
                const iH = (d.interest / max) * innerH;
                const base = pad.top + innerH;
                const gap = pH > 0 && iH > 0 ? 2 : 0;
                return (
                  <g key={d.month} opacity={hover === null || hover === i ? 1 : 0.55}>
                    <path d={columnPath(x, base - pH, barW, pH, iH === 0)} style={{ fill: SERIES_1 }} />
                    <path d={columnPath(x, base - pH - iH, barW, Math.max(0, iH - gap), true)} style={{ fill: SERIES_2 }} />
                    {d.scheduled > 0 ? (
                      <line x1={cx - band * 0.4} x2={cx + band * 0.4} y1={y(d.scheduled)} y2={y(d.scheduled)} style={{ stroke: INK_2 }} strokeWidth={1.5} strokeDasharray="6 4" />
                    ) : null}
                    {i % labelEvery === 0 || i === data.length - 1 ? (
                      <text x={cx} y={height - 8} textAnchor="middle" fontSize="11" style={{ fill: INK_2 }}>
                        {d.label.split(" ")[0]}
                      </text>
                    ) : null}
                    <rect
                      x={pad.left + band * i}
                      y={pad.top}
                      width={band}
                      height={innerH}
                      fill="transparent"
                      tabIndex={0}
                      aria-label={`${d.label}: recovered ${money(d.principal + d.interest)}, scheduled ${money(d.scheduled)}`}
                      onPointerEnter={() => setHover(i)}
                      onPointerLeave={() => setHover(null)}
                      onFocus={() => setHover(i)}
                      onBlur={() => setHover(null)}
                    />
                  </g>
                );
              })}
            </svg>
          ) : null}
          {empty ? (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-500">No recoveries in the last 12 months</p>
          ) : null}
          {hover !== null && data[hover] ? (
            <div
              className="pointer-events-none absolute top-2 z-10 w-52 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-overlay"
              style={{ left: Math.min(Math.max(0, pad.left + band * hover + band / 2 - 104), Math.max(0, width - 208)) }}
            >
              <p className="mb-1 font-medium text-slate-900">{data[hover].label}</p>
              <TooltipRow colour={SERIES_1} label="Principal" value={money(data[hover].principal)} />
              <TooltipRow colour={SERIES_2} label="Interest" value={money(data[hover].interest)} />
              <TooltipRow colour={INK_2} label="Scheduled" value={money(data[hover].scheduled)} dashed />
              <div className="mt-1 flex justify-between border-t border-slate-100 pt-1">
                <span className="text-slate-500">Recovered</span>
                <strong className="tabular-nums text-slate-900">{money(data[hover].principal + data[hover].interest)}</strong>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function TooltipRow({ colour, label, value, dashed }: { colour: string; label: string; value: string; dashed?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 py-0.5">
      <span className="inline-flex items-center gap-1.5 text-slate-500">
        <svg width="12" height="4" aria-hidden>
          <line x1="0" y1="2" x2="12" y2="2" style={{ stroke: colour }} strokeWidth="2" strokeDasharray={dashed ? "3 2" : undefined} />
        </svg>
        {label}
      </span>
      <strong className="tabular-nums text-slate-900">{value}</strong>
    </div>
  );
}

export type LocationPoint = { location: string; employees: number; outstanding: number; overdue: number; recovered: number };

/** Outstanding balance by location — one series, so no legend; value at the bar tip. */
export function LocationBars({ data }: { data: LocationPoint[] }) {
  const [showTable, setShowTable] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const sorted = [...data].sort((a, b) => b.outstanding - a.outstanding);
  const max = Math.max(1, ...sorted.map((d) => d.outstanding));
  if (!sorted.length) return <p className="py-8 text-center text-sm text-slate-500">No loans yet</p>;
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <TableToggle showTable={showTable} onToggle={() => setShowTable((v) => !v)} />
      </div>
      {showTable ? (
        <table className="w-full text-sm">
          <thead className="table-head">
            <tr>
              <th className="px-3 py-2">Location</th>
              <th className="px-3 py-2 text-right">Employees</th>
              <th className="px-3 py-2 text-right">Outstanding</th>
              <th className="px-3 py-2 text-right">Overdue</th>
              <th className="px-3 py-2 text-right">Recovered</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {sorted.map((d) => (
              <tr key={d.location}>
                <td className="px-3 py-1.5">{d.location}</td>
                <td className="px-3 py-1.5 text-right">{d.employees}</td>
                <td className="px-3 py-1.5 text-right">{money(d.outstanding)}</td>
                <td className="px-3 py-1.5 text-right">{money(d.overdue)}</td>
                <td className="px-3 py-1.5 text-right">{money(d.recovered)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ul className="space-y-3">
          {sorted.map((d) => (
            <li
              key={d.location}
              className="relative"
              tabIndex={0}
              onPointerEnter={() => setHover(d.location)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(d.location)}
              onBlur={() => setHover(null)}
            >
              <div className="mb-1 flex items-baseline justify-between text-xs">
                <span className="font-medium text-slate-700">{d.location}</span>
                <span className="text-slate-500">{d.employees} employees</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-3 flex-1">
                  <div className="h-3 rounded-r transition-[width] duration-700 ease-out" style={{ width: `${Math.max(0.5, (d.outstanding / max) * 100)}%`, background: SERIES_1 }} />
                </div>
                <span className="w-24 text-right text-xs font-medium tabular-nums text-slate-900">{moneyCompact(d.outstanding)}</span>
              </div>
              {hover === d.location ? (
                <div className="pointer-events-none absolute right-0 top-full z-10 mt-1 w-56 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-overlay">
                  <p className="mb-1 font-medium text-slate-900">{d.location}</p>
                  <p className="flex justify-between"><span className="text-slate-500">Outstanding</span><strong className="tabular-nums">{money(d.outstanding)}</strong></p>
                  <p className="flex justify-between"><span className="text-slate-500">Overdue</span><strong className="tabular-nums">{money(d.overdue)}</strong></p>
                  <p className="flex justify-between"><span className="text-slate-500">Recovered</span><strong className="tabular-nums">{money(d.recovered)}</strong></p>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const STATE_ORDER: { key: string; status: keyof typeof STATUS }[] = [
  { key: "OVERDUE", status: "critical" },
  { key: "PARTIAL", status: "serious" },
  { key: "DUE_TODAY", status: "warning" },
  { key: "DUE_SOON", status: "warning" },
  { key: "UPCOMING", status: "info" },
  { key: "NOT_STARTED", status: "neutral" },
  { key: "CLOSED", status: "good" },
];

/** Employees by repayment state; status colours always paired with the state name. */
export function StateBars({ counts, active, onSelect }: { counts: Record<string, number>; active?: string | null; onSelect?: (state: string | null) => void }) {
  const max = Math.max(1, ...Object.values(counts));
  return (
    <ul className="space-y-1">
      {STATE_ORDER.map(({ key, status }) => {
        const n = counts[key] ?? 0;
        return (
          <li key={key}>
            <button
              type="button"
              onClick={() => onSelect?.(active === key ? null : key)}
              className={cn("flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-slate-50", active === key && "bg-brand-50")}
              aria-pressed={active === key}
            >
              <span className="w-28 shrink-0 text-xs text-slate-700">{STATE_LABEL[key]}</span>
              <span className="h-2.5 flex-1">
                <span className="block h-2.5 rounded-r transition-[width] duration-700 ease-out" style={{ width: n ? `${Math.max(2, (n / max) * 100)}%` : 0, background: STATUS[status] }} />
              </span>
              <span className="w-8 text-right text-xs font-medium tabular-nums text-slate-900">{n}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
