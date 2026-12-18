"use client";

import { useEffect, useRef, useState } from "react";
import { money, moneyCompact } from "./shared";

/*
 * Colours come from the validated theme tokens (src/lib/theme/palette.ts).
 * Series 1 is always the lunch amount (or the selected year); series 2 is the
 * paid amount (or the previous year). Text uses ink tokens only.
 */
const S1 = "var(--chart-1)";
const S2 = "var(--chart-2)";
const INK = "var(--chart-ink)";
const GRID = "var(--chart-grid)";
const AXIS = "var(--chart-axis)";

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
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
}

/** Vertical column with a 4px rounded data end and a square base. */
function columnPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0 || w <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Horizontal bar with a 4px rounded data end on the right. */
function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0 || w <= 0) return "";
  const r = Math.min(4, h / 2, w);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

function Legend({ items }: { items: { colour: string; label: string; line?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          {i.line ? (
            <svg width="16" height="4" aria-hidden>
              <line x1="0" y1="2" x2="16" y2="2" style={{ stroke: i.colour }} strokeWidth="2" />
            </svg>
          ) : (
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.colour }} aria-hidden />
          )}
          {i.label}
        </span>
      ))}
    </div>
  );
}

function ChartFrame({ legend, table, children, empty }: { legend?: React.ReactNode; table: React.ReactNode; children: React.ReactNode; empty: boolean }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {legend}
        <button type="button" onClick={() => setShowTable((v) => !v)} className="ml-auto text-xs font-medium text-brand-700 hover:underline">
          {showTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {showTable ? <div className="max-h-72 overflow-auto">{table}</div> : empty ? <p className="py-16 text-center text-sm text-slate-500">No lunch records for these filters yet.</p> : children}
    </div>
  );
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: React.ReactNode }) {
  const left = Math.min(Math.max(8, x - 80), Math.max(8, width - 176));
  return (
    <div className="pointer-events-none absolute z-10 w-44 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-overlay" style={{ left, top: Math.max(0, y - 8) }}>
      {children}
    </div>
  );
}

function TipRow({ colour, label, value }: { colour?: string; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 tabular-nums">
      <span className="inline-flex items-center gap-1.5 text-slate-500">
        {colour ? <span className="h-2 w-2 rounded-sm" style={{ background: colour }} aria-hidden /> : null}
        {label}
      </span>
      <span className="font-medium text-slate-900">{value}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Grouped columns: monthly summary (amount vs paid) and year comparison
// ---------------------------------------------------------------------------

export type ColumnPoint = { label: string; a: number; b: number; meta?: string };

export function GroupedColumns({ data, labels, ariaLabel, height = 240 }: { data: ColumnPoint[]; labels: [string, string]; ariaLabel: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { top: 12, right: 8, bottom: 28, left: 64 };
  const innerW = Math.max(0, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(0, ...data.map((d) => Math.max(d.a, d.b))));
  const band = data.length ? innerW / data.length : 0;
  const barW = Math.max(2, Math.min(16, (band * 0.7 - 2) / 2));
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const labelEvery = band < 40 ? 2 : 1;
  const empty = data.every((d) => d.a + d.b === 0);

  const table = (
    <table className="w-full text-sm">
      <thead className="table-head">
        <tr>
          <th className="px-3 py-2">Period</th>
          <th className="px-3 py-2 text-right">{labels[0]}</th>
          <th className="px-3 py-2 text-right">{labels[1]}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 tabular-nums">
        {data.map((d) => (
          <tr key={d.label}>
            <td className="px-3 py-1.5">{d.label}</td>
            <td className="px-3 py-1.5 text-right">{money(d.a)}</td>
            <td className="px-3 py-1.5 text-right">{money(d.b)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <ChartFrame legend={<Legend items={[{ colour: S1, label: labels[0] }, { colour: S2, label: labels[1] }]} />} table={table} empty={empty}>
      <div ref={ref} className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
        {width > 0 ? (
          <svg width={width} height={height} role="img" aria-label={ariaLabel}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} style={{ stroke: t === 0 ? AXIS : GRID }} />
                <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" style={{ fill: INK }}>
                  {moneyCompact(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = pad.left + band * i + band / 2;
              return (
                <g key={d.label}>
                  {hover === i ? <rect x={pad.left + band * i} y={pad.top} width={band} height={innerH} style={{ fill: GRID }} opacity={0.5} /> : null}
                  <path d={columnPath(cx - barW - 1, y(d.a), barW, y(0) - y(d.a))} style={{ fill: S1 }} />
                  <path d={columnPath(cx + 1, y(d.b), barW, y(0) - y(d.b))} style={{ fill: S2 }} />
                  {i % labelEvery === 0 ? (
                    <text x={cx} y={height - 10} textAnchor="middle" fontSize="11" style={{ fill: INK }}>
                      {d.label.split(" ")[0]}
                    </text>
                  ) : null}
                  <rect
                    x={pad.left + band * i}
                    y={pad.top}
                    width={band}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    tabIndex={0}
                    aria-label={`${d.label}: ${labels[0]} ${money(d.a)}, ${labels[1]} ${money(d.b)}`}
                  />
                </g>
              );
            })}
          </svg>
        ) : null}
        {hover !== null && data[hover] ? (
          <Tooltip x={pad.left + band * hover + band / 2} y={pad.top} width={width}>
            <p className="mb-1 font-semibold text-slate-900">{data[hover].label}</p>
            <TipRow colour={S1} label={labels[0]} value={money(data[hover].a)} />
            <TipRow colour={S2} label={labels[1]} value={money(data[hover].b)} />
            {data[hover].meta ? <p className="mt-1 text-slate-500">{data[hover].meta}</p> : null}
          </Tooltip>
        ) : null}
      </div>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------
// Horizontal bars: location-wise and employee-wise amounts (one series)
// ---------------------------------------------------------------------------

export type BarPoint = { key: string; label: string; sublabel?: string | null; value: number; detail?: string };

export function HorizontalBars({ data, ariaLabel, valueLabel = "Lunch amount" }: { data: BarPoint[]; ariaLabel: string; valueLabel?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const rowH = 30;
  const labelW = Math.min(160, Math.max(90, width * 0.32));
  const valueW = 84;
  const innerW = Math.max(0, width - labelW - valueW - 8);
  const max = Math.max(1, ...data.map((d) => d.value));
  const height = data.length * rowH;
  const empty = data.every((d) => d.value === 0);

  const table = (
    <table className="w-full text-sm">
      <thead className="table-head">
        <tr>
          <th className="px-3 py-2">Name</th>
          <th className="px-3 py-2 text-right">{valueLabel}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 tabular-nums">
        {data.map((d) => (
          <tr key={d.key}>
            <td className="px-3 py-1.5">
              {d.label}
              {d.sublabel ? <span className="ml-1 text-xs text-slate-500">{d.sublabel}</span> : null}
            </td>
            <td className="px-3 py-1.5 text-right">{money(d.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <ChartFrame table={table} empty={empty || !data.length}>
      <div ref={ref} className="relative" style={{ height: Math.max(height, 40) }} onMouseLeave={() => setHover(null)}>
        {width > 0 ? (
          <svg width={width} height={height} role="img" aria-label={ariaLabel}>
            {data.map((d, i) => {
              const y = i * rowH;
              const w = (d.value / max) * innerW;
              const name = d.label.length > 22 ? `${d.label.slice(0, 21)}…` : d.label;
              return (
                <g key={d.key}>
                  {hover === i ? <rect x={0} y={y} width={width} height={rowH} style={{ fill: GRID }} opacity={0.5} /> : null}
                  <text x={labelW - 8} y={y + rowH / 2} dy="0.32em" textAnchor="end" fontSize="12" style={{ fill: INK }}>
                    {name}
                  </text>
                  <path d={barPath(labelW, y + 7, Math.max(w, d.value > 0 ? 2 : 0), rowH - 14)} style={{ fill: S1 }} />
                  <text x={labelW + w + 6} y={y + rowH / 2} dy="0.32em" fontSize="11" style={{ fill: INK }} className="tabular-nums">
                    {moneyCompact(d.value)}
                  </text>
                  <rect x={0} y={y} width={width} height={rowH} fill="transparent" onMouseEnter={() => setHover(i)} tabIndex={0} onFocus={() => setHover(i)} aria-label={`${d.label}: ${money(d.value)}`} />
                </g>
              );
            })}
          </svg>
        ) : null}
        {hover !== null && data[hover] ? (
          <Tooltip x={labelW + 40} y={hover * rowH + rowH} width={width}>
            <p className="font-semibold text-slate-900">{data[hover].label}</p>
            {data[hover].sublabel ? <p className="text-slate-500">{data[hover].sublabel}</p> : null}
            <TipRow colour={S1} label={valueLabel} value={money(data[hover].value)} />
            {data[hover].detail ? <p className="mt-1 text-slate-500">{data[hover].detail}</p> : null}
          </Tooltip>
        ) : null}
      </div>
    </ChartFrame>
  );
}

// ---------------------------------------------------------------------------
// Trend line: monthly lunch amount over 24 months (one series, crosshair tooltip)
// ---------------------------------------------------------------------------

export type TrendPoint = { key: string; label: string; value: number; employees: number; average: number };

export function TrendLine({ data, ariaLabel, height = 220 }: { data: TrendPoint[]; ariaLabel: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { top: 12, right: 12, bottom: 28, left: 64 };
  const innerW = Math.max(0, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const step = data.length > 1 ? innerW / (data.length - 1) : 0;
  const x = (i: number) => pad.left + i * step;
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const path = data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d.value)}`).join("");
  const area = data.length ? `${path}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : "";
  const empty = data.every((d) => d.value === 0);

  const table = (
    <table className="w-full text-sm">
      <thead className="table-head">
        <tr>
          <th className="px-3 py-2">Month</th>
          <th className="px-3 py-2 text-right">Lunch amount</th>
          <th className="px-3 py-2 text-right">Employees</th>
          <th className="px-3 py-2 text-right">Average / employee</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 tabular-nums">
        {data.map((d) => (
          <tr key={d.key}>
            <td className="px-3 py-1.5">{d.label}</td>
            <td className="px-3 py-1.5 text-right">{money(d.value)}</td>
            <td className="px-3 py-1.5 text-right">{d.employees}</td>
            <td className="px-3 py-1.5 text-right">{money(d.average)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  function onMove(e: React.MouseEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const i = Math.round((e.clientX - rect.left) / (step || 1));
    setHover(Math.max(0, Math.min(data.length - 1, i)));
  }

  return (
    <ChartFrame table={table} empty={empty}>
      <div ref={ref} className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
        {width > 0 && data.length ? (
          <svg width={width} height={height} role="img" aria-label={ariaLabel}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} style={{ stroke: t === 0 ? AXIS : GRID }} />
                <text x={pad.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" style={{ fill: INK }}>
                  {moneyCompact(t)}
                </text>
              </g>
            ))}
            <path d={area} style={{ fill: S1 }} opacity={0.08} />
            <path d={path} fill="none" style={{ stroke: S1 }} strokeWidth={2} strokeLinejoin="round" />
            {data.map((d, i) =>
              i % 3 === 0 || i === data.length - 1 ? (
                <text key={d.key} x={x(i)} y={height - 10} textAnchor="middle" fontSize="11" style={{ fill: INK }}>
                  {d.label.replace(/ (\d{2})(\d{2})$/, " '$2")}
                </text>
              ) : null,
            )}
            {hover !== null ? (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + innerH} style={{ stroke: AXIS }} strokeDasharray="3 3" />
                <circle cx={x(hover)} cy={y(data[hover].value)} r={4.5} style={{ fill: S1, stroke: "var(--bg-white, #fff)" }} strokeWidth={2} />
              </g>
            ) : null}
            <rect x={pad.left} y={pad.top} width={innerW} height={innerH} fill="transparent" onMouseMove={onMove} />
          </svg>
        ) : null}
        {hover !== null && data[hover] ? (
          <Tooltip x={x(hover)} y={pad.top} width={width}>
            <p className="mb-1 font-semibold text-slate-900">{data[hover].label}</p>
            <TipRow colour={S1} label="Lunch amount" value={money(data[hover].value)} />
            <TipRow label="Employees" value={String(data[hover].employees)} />
            <TipRow label="Average" value={money(data[hover].average)} />
          </Tooltip>
        ) : null}
      </div>
    </ChartFrame>
  );
}
