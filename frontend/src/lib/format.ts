/**
 * Dates and times are shown in India Standard Time everywhere. A fixed zone keeps
 * server-rendered and browser-rendered text identical (no hydration mismatch when
 * the server runs in UTC) and shows the business's local date to every user.
 */
const DISPLAY_TIME_ZONE = "Asia/Kolkata";

export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: DISPLAY_TIME_ZONE }).format(d);
}

export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: DISPLAY_TIME_ZONE,
  }).format(d);
}

/**
 * Current calendar year and month (1-12) in India time. Loan periods are IST on
 * the server too, and this gives the same answer during server render and
 * hydration whatever zone either side runs in.
 */
export function currentIstPeriod(now: Date = new Date()): { year: number; month: number } {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: DISPLAY_TIME_ZONE, year: "numeric", month: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  return { year, month };
}

export function toInputDate(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

export function statusTone(status: string): "green" | "yellow" | "orange" | "amber" | "red" | "blue" | "slate" {
  switch ((status ?? "").toUpperCase()) {
    case "ACTIVE":
    case "WORKING":
    case "APPROVED":
    case "VERIFIED":
      return "green";
    case "ON_LEAVE":
      return "yellow";
    case "PENDING":
    case "PENDING_VERIFICATION":
    case "CORRECTION_REQUESTED":
      return "orange";
    case "TRANSFERRED":
      return "amber";
    case "REJECTED":
    case "SUSPENDED":
    case "TERMINATED":
    case "DISABLED":
      return "red";
    case "RESIGNED":
    case "INACTIVE":
      return "slate";
    default:
      return "blue";
  }
}
