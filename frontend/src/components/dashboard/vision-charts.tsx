"use client";

import { useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "@/components/ui/animated-metrics";

export type TrendPoint = {
  label: string;
  primary: number;
  secondary?: number;
};

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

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

  const width = 680;
  const height = 220;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(
    4,
    ...series.map((s) => Math.max(s.primary, s.secondary ?? 0)),
  );
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxVal * t));

  const coords = (pick: (s: TrendPoint) => number) =>
    series.map((s, i) => {
      const x = padL + (series.length > 1 ? (i / (series.length - 1)) * plotW : plotW / 2);
      const y = padT + plotH - (pick(s) / maxVal) * plotH;
      return { x, y };
    });

  const primaryPts = coords((s) => s.primary);
  const secondaryPts = series.some((s) => s.secondary !== undefined) ? coords((s) => s.secondary ?? 0) : [];

  const primaryLine = buildSmoothPath(primaryPts);
  const primaryArea = primaryPts.length
    ? `${primaryLine} L ${primaryPts[primaryPts.length - 1].x} ${padT + plotH} L ${primaryPts[0].x} ${padT + plotH} Z`
    : "";

  const secondaryLine = buildSmoothPath(secondaryPts);
  const secondaryArea = secondaryPts.length
    ? `${secondaryLine} L ${secondaryPts[secondaryPts.length - 1].x} ${padT + plotH} L ${secondaryPts[0].x} ${padT + plotH} Z`
    : "";

  const active = hoverIdx !== null ? series[hoverIdx] : null;
  const activePt = hoverIdx !== null ? primaryPts[hoverIdx] : null;

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
        </div>
        <div className="flex items-center gap-3 text-xs">
          {badge ? (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-500">
              {badge}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <span className="h-2 w-2 rounded-full bg-brand-500" />
            {primaryLabel}
          </span>
          {secondaryPts.length ? (
            <span className="inline-flex items-center gap-1.5 text-slate-500">
              <span className="h-2 w-2 rounded-full bg-cyan-400" />
              {secondaryLabel}
            </span>
          ) : null}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="flex h-52 items-center justify-center text-sm text-slate-500">
          No monthly records available yet.
        </div>
      ) : (
        <div className="relative mt-4">
          <svg viewBox={`0 0 ${width} ${height}`} className="h-56 w-full overflow-visible" role="img" aria-label={title}>
            <defs>
              <linearGradient id="visionAreaPrimary" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#087DFF" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#087DFF" stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id="visionAreaSecondary" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#16B9FF" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#16B9FF" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {yTicks.map((val, idx) => {
              const y = padT + plotH - (val / maxVal) * plotH;
              return (
                <g key={idx}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity="0.1"
                    strokeDasharray="3 3"
                  />
                  <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px]">
                    {val}
                  </text>
                </g>
              );
            })}

            {secondaryArea ? <path d={secondaryArea} fill="url(#visionAreaSecondary)" /> : null}
            {secondaryLine ? (
              <path d={secondaryLine} fill="none" stroke="#16B9FF" strokeWidth="2" strokeLinecap="round" />
            ) : null}

            {primaryArea ? <path d={primaryArea} fill="url(#visionAreaPrimary)" /> : null}
            {primaryLine ? (
              <path d={primaryLine} fill="none" stroke="#087DFF" strokeWidth="2.75" strokeLinecap="round" />
            ) : null}

            {activePt ? (
              <line
                x1={activePt.x}
                x2={activePt.x}
                y1={padT}
                y2={padT + plotH}
                stroke="#4DA9FF"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            ) : null}

            {series.map((s, i) => {
              const pt = primaryPts[i];
              const spt = secondaryPts[i];
              const sliceW = plotW / Math.max(1, series.length);
              return (
                <g key={s.label}>
                  <text x={pt.x} y={height - 6} textAnchor="middle" className="fill-slate-400 text-[10px]">
                    {s.label}
                  </text>
                  {hoverIdx === i ? (
                    <>
                      <circle cx={pt.x} cy={pt.y} r="4.5" fill="#087DFF" stroke="#ffffff" strokeWidth="2" />
                      {spt ? <circle cx={spt.x} cy={spt.y} r="4" fill="#16B9FF" stroke="#ffffff" strokeWidth="1.5" /> : null}
                    </>
                  ) : null}
                  <rect
                    x={pt.x - sliceW / 2}
                    y={padT}
                    width={sliceW}
                    height={plotH}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoverIdx(i)}
                    onMouseLeave={() => setHoverIdx(null)}
                  />
                </g>
              );
            })}
          </svg>

          {active && activePt ? (
            <div
              className="pointer-events-none absolute top-2 z-10 rounded-lg border border-brand-400/40 bg-slate-900/95 px-3 py-2 text-xs text-raw-white shadow-lg"
              style={{
                left: `${Math.min(78, Math.max(8, (activePt.x / width) * 100))}%`,
              }}
            >
              <p className="font-semibold text-brand-300">{active.label}</p>
              <p className="mt-0.5 tabular-nums">
                {primaryLabel}: <span className="font-bold">{active.primary}</span>
              </p>
              {active.secondary !== undefined ? (
                <p className="tabular-nums text-cyan-300">
                  {secondaryLabel}: <span className="font-bold">{active.secondary}</span>
                </p>
              ) : null}
            </div>
          ) : null}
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
  const [hovered, setHovered] = useState<number | null>(null);
  const max = Math.max(1, ...items.map((i) => i.count));

  return (
    <div className="card flex flex-col justify-between p-5">
      <div>
        <div className="rounded-xl bg-gradient-to-br from-[#06132D] via-[#0A1D40] to-[#0E2654] p-4 border border-brand-500/20">
          {items.length === 0 ? (
            <div className="flex h-36 items-center justify-center text-xs text-slate-300">
              No location records available.
            </div>
          ) : (
            <div className="flex h-36 items-end justify-around gap-3 pt-4">
              {items.map((item, idx) => {
                const pct = Math.max(8, Math.round((item.count / max) * 100));
                const active = hovered === idx;
                return (
                  <Link
                    key={item.id ?? idx}
                    href={item.id ? `/dashboard/employees?locationId=${item.id}` : "/dashboard/employees"}
                    onMouseEnter={() => setHovered(idx)}
                    onMouseLeave={() => setHovered(null)}
                    title={`${item.name}: ${item.count} employees`}
                    className="group relative flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                  >
                    <span
                      className={cn(
                        "text-[11px] font-semibold tabular-nums transition-opacity",
                        active ? "text-cyan-300 opacity-100" : "text-slate-300 opacity-80",
                      )}
                    >
                      {item.count}
                    </span>
                    <div className="relative flex h-24 w-full max-w-[14px] items-end rounded-full bg-raw-white/10">
                      <div
                        className="w-full rounded-full bg-gradient-to-t from-brand-500 via-cyan-400 to-raw-white transition-all duration-500 group-hover:brightness-110"
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span className="max-w-[72px] truncate text-[10px] font-medium text-slate-300">
                      {item.name}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-4">
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {items.slice(0, 4).map((item, idx) => {
          const share = total > 0 ? Math.round((item.count / total) * 100) : 0;
          return (
            <Link
              key={item.id ?? idx}
              href={item.id ? `/dashboard/employees?locationId=${item.id}` : "/dashboard/employees"}
              className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 transition hover:border-brand-300"
            >
              <p className="truncate text-[11px] font-medium text-slate-500">{item.name}</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                <AnimatedNumber value={item.count} />
              </p>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${share}%` }} />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
