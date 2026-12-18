/**
 * Centralized business timezone & date utilities (client-safe & server-safe).
 *
 * Default business timezone: Asia/Kolkata (IST).
 * Display formats: DD-MM-YYYY and DD-MM-YYYY HH:MM:SS.
 * Storage format: YYYY-MM-DD for calendar DATE columns.
 */

export const BUSINESS_TIMEZONE = "Asia/Kolkata";

export type DateMode = "AUTO" | "MANUAL";

export const DATE_PRESETS = [
  "today",
  "yesterday",
  "dayBeforeYesterday",
  "last7",
  "last30",
  "last60",
  "currentMonth",
  "previousMonth",
  "thisYear",
  "previousYear",
  "custom",
] as const;

export type DatePreset = (typeof DATE_PRESETS)[number];

export const DATE_PRESET_LABELS: Record<DatePreset, string> = {
  today: "Today",
  yesterday: "Yesterday",
  dayBeforeYesterday: "Day Before Yesterday",
  last7: "Last 7 Days",
  last30: "Last 30 Days",
  last60: "Last 60 Days",
  currentMonth: "This Month",
  previousMonth: "Previous Month",
  thisYear: "This Year",
  previousYear: "Previous Year",
  custom: "Custom Date Range",
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Returns YYYY-MM-DD in Asia/Kolkata for `now`. */
export function todayIst(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Returns HH:MM:SS in Asia/Kolkata (24-hour) for `now`. */
export function timeIst(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: BUSINESS_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const h = get("hour") === "24" ? "00" : get("hour");
  return `${h}:${get("minute")}:${get("second")}`;
}

/** Authoritative IST date & time snapshot. */
export function nowIstSnapshot(now = new Date()) {
  const isoDate = todayIst(now);
  const isoTime = timeIst(now);
  const [y, m, d] = isoDate.split("-");
  return {
    timezone: BUSINESS_TIMEZONE,
    isoDate,
    isoTime,
    displayDate: `${d}-${m}-${y}`,
    displayDateTime: `${d}-${m}-${y} ${isoTime}`,
    year: Number(y),
    month: Number(m),
  };
}

/** Validates YYYY-MM-DD strictly (rejects impossible calendar dates like 2026-02-30). */
export function isValidIsoDate(iso: string | null | undefined): iso is string {
  if (!iso || !ISO_DATE_RE.test(iso)) return false;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    !Number.isNaN(dt.getTime()) &&
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** Formats Date or ISO string as DD-MM-YYYY in Asia/Kolkata. */
export function formatDisplayDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  if (typeof value === "string" && ISO_DATE_RE.test(value.trim())) {
    const [y, m, d] = value.trim().split("-");
    return `${d}-${m}-${y}`;
  }
  const dt = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(dt.getTime())) return "—";
  const iso = todayIst(dt);
  const [y, m, d] = iso.split("-");
  return `${d}-${m}-${y}`;
}

/** Formats Date or ISO string as DD-MM-YYYY HH:MM:SS in Asia/Kolkata. */
export function formatDisplayDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const dt = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(dt.getTime())) return "—";
  return nowIstSnapshot(dt).displayDateTime;
}

export function shiftIsoDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Resolves any DatePreset into inclusive [from, to] YYYY-MM-DD bounds in Asia/Kolkata. */
export function resolveDatePresetRange(
  preset: DatePreset | "" | null | undefined,
  from?: string | null,
  to?: string | null,
  today = todayIst(),
): { from: string; to: string } {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));

  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = shiftIsoDays(today, -1);
      return { from: y, to: y };
    }
    case "dayBeforeYesterday": {
      const dby = shiftIsoDays(today, -2);
      return { from: dby, to: dby };
    }
    case "last7":
      return { from: shiftIsoDays(today, -6), to: today };
    case "last30":
      return { from: shiftIsoDays(today, -29), to: today };
    case "last60":
      return { from: shiftIsoDays(today, -59), to: today };
    case "currentMonth": {
      const mm = String(month).padStart(2, "0");
      return { from: `${year}-${mm}-01`, to: today };
    }
    case "previousMonth": {
      const py = month === 1 ? year - 1 : year;
      const pm = month === 1 ? 12 : month - 1;
      const lastDay = new Date(Date.UTC(py, pm, 0)).getUTCDate();
      const mm = String(pm).padStart(2, "0");
      return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(lastDay).padStart(2, "0")}` };
    }
    case "thisYear":
      return { from: `${year}-01-01`, to: today };
    case "previousYear":
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    case "custom":
      return { from: from ?? "", to: to ?? "" };
    default:
      return { from: from ?? "", to: to ?? "" };
  }
}
