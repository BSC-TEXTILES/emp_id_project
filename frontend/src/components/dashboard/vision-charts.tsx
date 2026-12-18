"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "@/components/ui/animated-metrics";

export type TrendPoint = {
  label: string;
  primary: number;
  secondary?: number;
};

const PRIMARY = "var(--chart-1)";
const SECONDARY = "var(--chart-2)";

function linePath(points: { x: number; y: number }[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
}

function niceMax(value: number): number {
  if (value <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * pow >= value) return step * pow;
  }
  return 10 * pow;
}

/** Monthly two-series line chart with crosshair, tooltip and an accessible table. */
export function TrendAreaChart({
  title,
  subtitle,
  badge,
  series,
  primaryLabel = "Employees",
  secondaryLabel = "Registrations",
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  series: TrendPoint[];
  primaryLabel?: string;
  secondaryLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState(680);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setMeasured(Math.max(260, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const width = measured;
  const height = 230;
  const compact = width < 480;
  const padL = 34;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const hasSecondary = series.some((s) => s.secondary !== undefined);
  const maxVal = niceMax(Math.max(0, ...series.map((s) => Math.max(s.primary, s.secondary ?? 0))));
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxVal * t * 10) / 10);

  const xAt = (i: number) => padL + (series.length > 1 ? (i / (series.length - 1)) * plotW : plotW / 2);
  const yAt = (v: number) => padT + plotH - (v / maxVal) * plotH;
  const primaryPts = series.map((s, i) => ({ x: xAt(i), y: yAt(s.primary) }));
  const secondaryPts = hasSecondary ? series.map((s, i) => ({ x: xAt(i), y: yAt(s.secondary ?? 0) })) : [];
  const baseline = padT + plotH;
  const primaryLine = linePath(primaryPts);
  const primaryArea = primaryPts.length
    ? `${primaryLine} L ${primaryPts[primaryPts.length - 1].x} ${baseline} L ${primaryPts[0].x} ${baseline} Z`
    : "";

  const active = hoverIdx !== null ? series[hoverIdx] : null;
  const activeX = hoverIdx !== null ? xAt(hoverIdx) : null;
  const empty = series.every((s) => s.primary === 0 && (s.secondary ?? 0) === 0);

  return (
    <div className="card h-full p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="section-title">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          {badge ? (
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium tabular-nums text-slate-700">{badge}</span>
          ) : null}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 rounded-full" style={{ background: PRIMARY }} />
            {primaryLabel}
          </span>
          {hasSecondary ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded-full" style={{ background: SECONDARY }} />
              {secondaryLabel}
            </span>
          ) : null}
        </div>
      </div>

      {series.length === 0 || empty ? (
        <div className="mt-4 flex h-56 items-center justify-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-500">
          No records in the last 12 months.
        </div>
      ) : (
        <div ref={boxRef} className="relative mt-4" onMouseLeave={() => setHoverIdx(null)}>
          <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="block max-w-full overflow-visible" aria-hidden>
            {yTicks.map((val) => {
              const y = yAt(val);
              return (
                <g key={val}>
                  <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
                  <text x={padL - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="var(--chart-ink)" className="tabular-nums">
                    {val}
                  </text>
                </g>
              );
            })}

            {primaryArea ? <path d={primaryArea} fill={PRIMARY} fillOpacity="0.08" /> : null}
            {hasSecondary ? (
              <path d={linePath(secondaryPts)} fill="none" stroke={SECONDARY} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            ) : null}
            <path d={primaryLine} fill="none" stroke={PRIMARY} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

            {activeX !== null ? (
              <line x1={activeX} x2={activeX} y1={padT} y2={baseline} stroke="var(--chart-axis)" strokeWidth="1" />
            ) : null}

            {series.map((s, i) => (compact && i % 2 === 1 ? null :
              <text key={`x-${s.label}-${i}`} x={xAt(i)} y={height - 6} textAnchor="middle" fontSize="10" fill="var(--chart-ink)">
                {s.label}
              </text>
            ))}

            {hoverIdx !== null ? (
              <>
                {hasSecondary ? (
                  <circle cx={secondaryPts[hoverIdx].x} cy={secondaryPts[hoverIdx].y} r="4" fill={SECONDARY} stroke="rgb(var(--bg-slate-white))" strokeWidth="2" />
                ) : null}
                <circle cx={primaryPts[hoverIdx].x} cy={primaryPts[hoverIdx].y} r="4" fill={PRIMARY} stroke="rgb(var(--bg-slate-white))" strokeWidth="2" />
              </>
            ) : null}

            {series.map((s, i) => {
              const sliceW = plotW / Math.max(1, series.length - 1);
              return (
                <rect
                  key={`hit-${s.label}-${i}`}
                  x={xAt(i) - sliceW / 2}
                  y={padT}
                  width={sliceW}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(i)}
                />
              );
            })}
          </svg>

          {active && activeX !== null ? (
            <div
              className="pointer-events-none absolute top-0 z-10 min-w-[9rem] -translate-x-1/2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-overlay"
              style={{ left: `${Math.min(80, Math.max(20, (activeX / width) * 100))}%` }}
            >
              <p className="font-semibold text-slate-900">{active.label}</p>
              <p className="mt-1 flex items-center justify-between gap-4 text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: PRIMARY }} />
                  {primaryLabel}
                </span>
                <span className="font-semibold tabular-nums text-slate-900">{active.primary}</span>
              </p>
              {active.secondary !== undefined ? (
                <p className="mt-0.5 flex items-center justify-between gap-4 text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: SECONDARY }} />
                    {secondaryLabel}
                  </span>
                  <span className="font-semibold tabular-nums text-slate-900">{active.secondary}</span>
                </p>
              ) : null}
            </div>
          ) : null}

          <table className="sr-only">
            <caption>{title}</caption>
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">{primaryLabel}</th>
                {hasSecondary ? <th scope="col">{secondaryLabel}</th> : null}
              </tr>
            </thead>
            <tbody>
              {series.map((s, i) => (
                <tr key={`row-${s.label}-${i}`}>
                  <th scope="row">{s.label}</th>
                  <td>{s.primary}</td>
                  {hasSecondary ? <td>{s.secondary ?? 0}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export type LocationBarItem = {
  id: number | null;
  name: string;
  count: number;
};

/** Ranked horizontal bars of headcount per location; each row opens the filtered directory. */
export function LocationBarChart({
  title,
  subtitle,
  items,
  total,
}: {
  title: string;
  subtitle?: string;
  items: LocationBarItem[];
  total: number;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));

  return (
    <div className="card flex h-full flex-col p-5">
      <div>
        <h3 className="section-title">{title}</h3>
        {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
      </div>

      {items.length === 0 ? (
        <div className="mt-4 flex flex-1 items-center justify-center rounded-lg border border-dashed border-slate-200 py-10 text-sm text-slate-500">
          No location records available.
        </div>
      ) : (
        <ul className="mt-4 flex-1 space-y-1">
          {items.map((item, idx) => {
            const share = total > 0 ? Math.round((item.count / total) * 100) : 0;
            return (
              <li key={item.id ?? `none-${idx}`}>
                <Link
                  href={item.id ? `/dashboard/employees?locationId=${item.id}` : "/dashboard/employees"}
                  className="group -mx-2 block rounded-lg px-2 py-2 transition-colors duration-fast hover:bg-slate-50"
                >
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className={cn("truncate font-medium", item.id ? "text-slate-800" : "text-slate-500")}>{item.name}</span>
                    <span className="flex shrink-0 items-center gap-2 tabular-nums">
                      <span className="font-semibold text-slate-900">
                        <AnimatedNumber value={item.count} />
                      </span>
                      <span className="w-9 text-right text-xs text-slate-500">{share}%</span>
                      <ChevronRight className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-slate-500" aria-hidden />
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-[width] duration-slow ease-out"
                      style={{ width: `${Math.max(2, (item.count / max) * 100)}%`, background: PRIMARY }}
                    />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
