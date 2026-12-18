/**
 * Lunch amount dashboard, grouped reports and Excel / PDF exports. Every
 * number comes from lunch_records through the same filter + scope SQL as the
 * records list, so the dashboard, reports and exports always agree.
 */
import { query } from "../../database/connection";
import type { SessionUser } from "../auth";
import { createWorkbook, type SheetColumn } from "../exports/xlsx";
import { createTablePdf, type PdfColumn } from "../exports/pdf";
import { getSettings } from "../settings";
import { RECORD_FROM, describeFilters, employeeScopeSql, filterSql, loadLunchSettings, num, numOrNull, previousPeriod, todayIst, type LunchFilters } from "./common";
import { MONTH_NAMES, RECORD_STATUS_LABEL, REPORT_LABEL, periodLabel, type RecordStatus, type ReportType } from "./constants";
import { RECORD_JOINS, RECORD_SELECT, orderBy, serializeRecord } from "./records";

type Row = Record<string, unknown>;

const SUMS = `COUNT(*) AS records, COUNT(DISTINCT r.employeeId) AS employees,
  COALESCE(SUM(r.lunchAmount), 0) AS lunchAmount, COALESCE(SUM(r.amountPaid), 0) AS amountPaid,
  COALESCE(SUM(CASE WHEN r.amountPaid IS NULL THEN 0 ELSE r.lunchAmount - r.amountPaid END), 0) AS remainingAmount,
  COALESCE(SUM(r.eligibleDays), 0) AS eligibleDays`;

function sums(r: Row | undefined) {
  return {
    records: num(r?.records),
    employees: num(r?.employees),
    lunchAmount: num(r?.lunchAmount),
    amountPaid: num(r?.amountPaid),
    remainingAmount: num(r?.remainingAmount),
    eligibleDays: num(r?.eligibleDays),
  };
}

export type Totals = ReturnType<typeof sums>;

function addMonths(year: number, month: number, delta: number) {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export async function dashboard(user: SessionUser, f: LunchFilters) {
  const today = todayIst();
  const cy = Number(today.slice(0, 4));
  const cm = Number(today.slice(5, 7));
  const prev = previousPeriod(cy, cm);
  const all = filterSql(user, f);
  // Month cards always show the calendar month, with every non-date filter applied.
  const noDates = filterSql(user, f, { dates: true });

  const [[total], [current], [previous], [pending]] = await Promise.all([
    query<Row[]>(`SELECT ${SUMS} FROM ${RECORD_FROM} WHERE ${all.sql}`, all.params),
    query<Row[]>(`SELECT ${SUMS} FROM ${RECORD_FROM} WHERE ${noDates.sql} AND r.periodYear = ? AND r.periodMonth = ?`, [...noDates.params, cy, cm]),
    query<Row[]>(`SELECT ${SUMS} FROM ${RECORD_FROM} WHERE ${noDates.sql} AND r.periodYear = ? AND r.periodMonth = ?`, [...noDates.params, prev.year, prev.month]),
    query<Row[]>(
      `SELECT COUNT(*) AS records, COALESCE(SUM(r.lunchAmount - COALESCE(r.amountPaid, 0)), 0) AS amount
         FROM ${RECORD_FROM} WHERE ${all.sql} AND r.status IN ('PENDING', 'PARTIAL', 'ON_HOLD')`,
      all.params,
    ),
  ]);

  // Monthly series: the selected year, or the 12 months ending with the latest month in range.
  const endYear = f.year ?? cy;
  const endMonth = f.year ? 12 : cm;
  const start = addMonths(endYear, endMonth, -11);
  const monthlyRows = await query<Row[]>(
    `SELECT r.periodYear AS y, r.periodMonth AS m, ${SUMS} FROM ${RECORD_FROM}
      WHERE ${noDates.sql} AND (r.periodYear * 12 + r.periodMonth) BETWEEN ? AND ?
      GROUP BY r.periodYear, r.periodMonth`,
    [...noDates.params, start.year * 12 + start.month, endYear * 12 + endMonth],
  );
  const monthlyMap = new Map(monthlyRows.map((r) => [`${num(r.y)}-${num(r.m)}`, sums(r)]));
  const monthly = Array.from({ length: 12 }, (_, i) => {
    const p = addMonths(start.year, start.month, i);
    const s = monthlyMap.get(`${p.year}-${p.month}`) ?? sums(undefined);
    return { key: `${p.year}-${String(p.month).padStart(2, "0")}`, label: periodLabel(p.year, p.month), ...s };
  });

  // Comparison: selected (or current) year vs the year before, month by month.
  const compareYear = f.year ?? cy;
  const compareRows = await query<Row[]>(
    `SELECT r.periodYear AS y, r.periodMonth AS m, COALESCE(SUM(r.lunchAmount), 0) AS amount FROM ${RECORD_FROM}
      WHERE ${noDates.sql} AND r.periodYear IN (?, ?) GROUP BY r.periodYear, r.periodMonth`,
    [...noDates.params, compareYear, compareYear - 1],
  );
  const cmpMap = new Map(compareRows.map((r) => [`${num(r.y)}-${num(r.m)}`, num(r.amount)]));
  const comparison = {
    year: compareYear,
    previousYear: compareYear - 1,
    months: MONTH_NAMES.map((label, i) => ({
      label,
      current: cmpMap.get(`${compareYear}-${i + 1}`) ?? 0,
      previous: cmpMap.get(`${compareYear - 1}-${i + 1}`) ?? 0,
    })),
  };

  // Trend: 24 months of totals and average per employee.
  const trendStart = addMonths(endYear, endMonth, -23);
  const trendRows = await query<Row[]>(
    `SELECT r.periodYear AS y, r.periodMonth AS m, ${SUMS} FROM ${RECORD_FROM}
      WHERE ${noDates.sql} AND (r.periodYear * 12 + r.periodMonth) BETWEEN ? AND ?
      GROUP BY r.periodYear, r.periodMonth`,
    [...noDates.params, trendStart.year * 12 + trendStart.month, endYear * 12 + endMonth],
  );
  const trendMap = new Map(trendRows.map((r) => [`${num(r.y)}-${num(r.m)}`, sums(r)]));
  const trend = Array.from({ length: 24 }, (_, i) => {
    const p = addMonths(trendStart.year, trendStart.month, i);
    const s = trendMap.get(`${p.year}-${p.month}`) ?? sums(undefined);
    return { key: `${p.year}-${String(p.month).padStart(2, "0")}`, label: periodLabel(p.year, p.month), lunchAmount: s.lunchAmount, employees: s.employees, average: s.employees ? Math.round(s.lunchAmount / s.employees) : 0 };
  });

  const [locations, employees, statuses] = await Promise.all([
    query<Row[]>(
      `SELECT r.locationId, COALESCE(loc.name, 'No location') AS name, loc.code, ${SUMS} FROM ${RECORD_FROM}
        WHERE ${all.sql} GROUP BY r.locationId, loc.name, loc.code ORDER BY lunchAmount DESC LIMIT 20`,
      all.params,
    ),
    query<Row[]>(
      `SELECT r.employeeId, e.employeeCode, e.fullName, ${SUMS} FROM ${RECORD_FROM}
        WHERE ${all.sql} GROUP BY r.employeeId, e.employeeCode, e.fullName ORDER BY lunchAmount DESC LIMIT 10`,
      all.params,
    ),
    query<Row[]>(`SELECT r.status, COUNT(*) AS n, COALESCE(SUM(r.lunchAmount), 0) AS amount FROM ${RECORD_FROM} WHERE ${all.sql} GROUP BY r.status`, all.params),
  ]);

  const lastImportScope = user.restricted && user.roleCode !== "SUPER_ADMIN" ? " AND uploadedById = ?" : "";
  const lastImportParams = lastImportScope ? [user.id] : [];
  const [lastImport] = await query<Row[]>(
    `SELECT importCode, fileName, committedAt, insertedRows, updatedRows FROM lunch_imports WHERE status = 'COMMITTED'${lastImportScope} ORDER BY committedAt DESC LIMIT 1`,
    lastImportParams,
  );

  return {
    today,
    currentPeriod: { year: cy, month: cm, label: periodLabel(cy, cm) },
    previousPeriod: { ...prev, label: periodLabel(prev.year, prev.month) },
    kpis: {
      employees: num(total?.employees),
      totalAmount: num(total?.lunchAmount),
      amountPaid: num(total?.amountPaid),
      remainingAmount: num(total?.remainingAmount),
      records: num(total?.records),
      currentMonthAmount: num(current?.lunchAmount),
      currentMonthRecords: num(current?.records),
      previousMonthAmount: num(previous?.lunchAmount),
      previousMonthRecords: num(previous?.records),
      pendingRecords: num(pending?.records),
      pendingAmount: num(pending?.amount),
    },
    charts: {
      monthly,
      comparison,
      trend,
      locations: locations.map((r) => ({ locationId: numOrNull(r.locationId), name: String(r.name), code: (r.code as string | null) ?? null, ...sums(r) })),
      employees: employees.map((r) => ({ employeeId: num(r.employeeId), employeeCode: String(r.employeeCode), fullName: String(r.fullName), ...sums(r) })),
      statuses: statuses.map((r) => ({ status: r.status as RecordStatus, label: RECORD_STATUS_LABEL[r.status as RecordStatus] ?? String(r.status), records: num(r.n), amount: num(r.amount) })),
    },
    lastImport: lastImport
      ? {
          importCode: String(lastImport.importCode),
          fileName: String(lastImport.fileName),
          committedAt: lastImport.committedAt instanceof Date ? lastImport.committedAt.toISOString() : String(lastImport.committedAt),
          inserted: num(lastImport.insertedRows),
          updated: num(lastImport.updatedRows),
        }
      : null,
  };
}

// ---------------------------------------------------------------------------
// Grouped reports
// ---------------------------------------------------------------------------

export type ReportRow = {
  key: string;
  label: string;
  sublabel?: string | null;
  employeeCode?: string | null;
  fullName?: string | null;
  locationName?: string | null;
  departmentName?: string | null;
  months?: number;
} & Totals;

export async function groupedReport(user: SessionUser, type: Exclude<ReportType, "complete">, f: LunchFilters): Promise<{ rows: ReportRow[]; totals: Totals }> {
  const w = filterSql(user, f);
  const [total] = await query<Row[]>(`SELECT ${SUMS} FROM ${RECORD_FROM} WHERE ${w.sql}`, w.params);
  let rows: ReportRow[];
  if (type === "monthly") {
    const data = await query<Row[]>(
      `SELECT r.periodYear AS y, r.periodMonth AS m, ${SUMS} FROM ${RECORD_FROM} WHERE ${w.sql}
        GROUP BY r.periodYear, r.periodMonth ORDER BY r.periodYear DESC, r.periodMonth DESC LIMIT 600`,
      w.params,
    );
    rows = data.map((r) => ({ key: `${num(r.y)}-${num(r.m)}`, label: periodLabel(num(r.y), num(r.m)), ...sums(r) }));
  } else if (type === "yearly") {
    const data = await query<Row[]>(
      `SELECT r.periodYear AS y, COUNT(DISTINCT r.periodMonth) AS months, ${SUMS} FROM ${RECORD_FROM} WHERE ${w.sql}
        GROUP BY r.periodYear ORDER BY r.periodYear DESC`,
      w.params,
    );
    rows = data.map((r) => ({ key: String(num(r.y)), label: String(num(r.y)), months: num(r.months), ...sums(r) }));
  } else if (type === "location") {
    const data = await query<Row[]>(
      `SELECT r.locationId, COALESCE(loc.name, 'No location') AS name, loc.code, ${SUMS} FROM ${RECORD_FROM} WHERE ${w.sql}
        GROUP BY r.locationId, loc.name, loc.code ORDER BY lunchAmount DESC`,
      w.params,
    );
    rows = data.map((r) => ({ key: String(r.locationId ?? "none"), label: String(r.name), sublabel: (r.code as string | null) ?? null, ...sums(r) }));
  } else {
    const data = await query<Row[]>(
      `SELECT r.employeeId, e.employeeCode, e.fullName, MAX(curloc.name) AS locationName, MAX(d.name) AS departmentName,
              COUNT(DISTINCT r.periodYear * 12 + r.periodMonth) AS months, ${SUMS}
         FROM ${RECORD_FROM} LEFT JOIN locations curloc ON curloc.id = e.locationId LEFT JOIN departments d ON d.id = e.departmentId
        WHERE ${w.sql} GROUP BY r.employeeId, e.employeeCode, e.fullName ORDER BY lunchAmount DESC LIMIT 5000`,
      w.params,
    );
    rows = data.map((r) => ({
      key: String(r.employeeId),
      label: String(r.fullName),
      sublabel: String(r.employeeCode),
      employeeCode: String(r.employeeCode),
      fullName: String(r.fullName),
      locationName: (r.locationName as string | null) ?? null,
      departmentName: (r.departmentName as string | null) ?? null,
      months: num(r.months),
      ...sums(r),
    }));
  }
  return { rows, totals: sums(total) };
}

export const EXPORT_ROW_LIMIT = 50_000;

export async function detailRows(user: SessionUser, f: LunchFilters, opts: { sort: string | null; dir: string | null; limit: number }) {
  const w = filterSql(user, f);
  const rows = await query<Row[]>(
    `SELECT ${RECORD_SELECT} FROM ${RECORD_FROM} ${RECORD_JOINS} WHERE ${w.sql} ORDER BY ${orderBy(opts.sort, opts.dir)} LIMIT ?`,
    [...w.params, opts.limit],
  );
  return rows.map(serializeRecord);
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

const rupees = (paise: number | null) => (paise === null ? null : paise / 100);
const inr = (paise: number | null) => (paise === null ? "—" : `Rs ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const MONEY = "#,##0.00";

async function filterNames(f: LunchFilters) {
  const [loc] = f.locationId ? await query<Row[]>("SELECT name FROM locations WHERE id = ?", [f.locationId]) : [];
  const [dep] = f.departmentId ? await query<Row[]>("SELECT name FROM departments WHERE id = ?", [f.departmentId]) : [];
  const [emp] = f.employeeId ? await query<Row[]>("SELECT CONCAT(fullName, ' (', employeeCode, ')') AS name FROM employees WHERE id = ?", [f.employeeId]) : [];
  return { location: (loc?.name as string) ?? null, department: (dep?.name as string) ?? null, employee: (emp?.name as string) ?? null };
}

type GroupColumn = { key: string; header: string; width: number; money?: boolean; value: (r: ReportRow) => string | number | null };

function groupColumns(type: Exclude<ReportType, "complete">): GroupColumn[] {
  const first: GroupColumn[] =
    type === "monthly"
      ? [{ key: "label", header: "Month", width: 14, value: (r) => r.label }]
      : type === "yearly"
        ? [{ key: "label", header: "Year", width: 10, value: (r) => r.label }, { key: "months", header: "Months", width: 9, value: (r) => r.months ?? 0 }]
        : type === "location"
          ? [{ key: "label", header: "Location", width: 22, value: (r) => r.label }, { key: "code", header: "Code", width: 9, value: (r) => r.sublabel ?? "" }]
          : [
              { key: "code", header: "Employee ID", width: 16, value: (r) => r.employeeCode ?? "" },
              { key: "name", header: "Employee Name", width: 26, value: (r) => r.fullName ?? "" },
              { key: "location", header: "Location", width: 16, value: (r) => r.locationName ?? "" },
              { key: "department", header: "Department", width: 18, value: (r) => r.departmentName ?? "" },
              { key: "months", header: "Months", width: 9, value: (r) => r.months ?? 0 },
            ];
  return [
    ...first,
    ...(type === "employee" ? [] : [{ key: "employees", header: "Employees", width: 11, value: (r: ReportRow) => r.employees }]),
    { key: "records", header: "Records", width: 10, value: (r) => r.records },
    { key: "days", header: "Eligible Days", width: 12, value: (r) => r.eligibleDays },
    { key: "amount", header: "Lunch Amount (Rs)", width: 16, money: true, value: (r) => r.lunchAmount },
    { key: "paid", header: "Amount Paid (Rs)", width: 16, money: true, value: (r) => r.amountPaid },
    { key: "remaining", header: "Remaining (Rs)", width: 15, money: true, value: (r) => r.remainingAmount },
  ];
}

type DetailColumn = { key: string; header: string; width: number; money?: boolean; value: (r: ReturnType<typeof serializeRecord>) => string | number | null };

async function detailColumns(): Promise<DetailColumn[]> {
  const settings = await loadLunchSettings();
  return [
    { key: "code", header: "Employee ID", width: 15, value: (r) => r.employeeCode },
    { key: "name", header: "Employee Name", width: 24, value: (r) => r.fullName },
    { key: "location", header: "Location", width: 15, value: (r) => r.locationName ?? "" },
    { key: "department", header: "Department", width: 16, value: (r) => r.departmentName ?? "" },
    { key: "designation", header: "Designation", width: 16, value: (r) => r.designationName ?? "" },
    { key: "month", header: "Month", width: 10, value: (r) => r.periodLabel },
    { key: "days", header: "Eligible Days", width: 9, value: (r) => r.eligibleDays },
    { key: "amount", header: "Lunch Amount (Rs)", width: 14, money: true, value: (r) => r.lunchAmount },
    { key: "paid", header: "Amount Paid (Rs)", width: 14, money: true, value: (r) => r.amountPaid },
    { key: "remaining", header: "Remaining (Rs)", width: 13, money: true, value: (r) => r.remainingAmount },
    { key: "status", header: "Status", width: 12, value: (r) => RECORD_STATUS_LABEL[r.status] ?? r.status },
    { key: "recordDate", header: "Record Date", width: 12, value: (r) => r.recordDate },
    { key: "remarks", header: "Remarks", width: 24, value: (r) => r.remarks ?? "" },
    ...settings.customFields.map((c) => ({ key: `x_${c.key}`, header: c.label, width: 14, value: (r: ReturnType<typeof serializeRecord>) => r.extraData?.[c.key] ?? "" })),
    { key: "source", header: "Source", width: 9, value: (r) => (r.source === "IMPORT" ? "Excel" : "Manual") },
    { key: "createdBy", header: "Created By", width: 16, value: (r) => r.createdByName ?? "" },
    { key: "createdAt", header: "Created Date", width: 18, value: (r) => r.createdAt.slice(0, 10) },
    { key: "updatedBy", header: "Updated By", width: 16, value: (r) => r.updatedByName ?? "" },
    { key: "updatedAt", header: "Updated Date", width: 18, value: (r) => r.updatedAt.slice(0, 10) },
  ];
}

export async function exportReport(user: SessionUser, type: ReportType, f: LunchFilters, format: "xlsx" | "pdf", sort: { sort: string | null; dir: string | null }) {
  const app = await getSettings().catch(() => ({ companyName: "BSC Textiles" }) as { companyName: string });
  const company = app.companyName || "BSC Textiles";
  const subtitle = describeFilters(f, await filterNames(f));
  const title = REPORT_LABEL[type];
  const stamp = todayIst();
  const base = `Lunch-${type}-report-${stamp}`;

  let headers: { key: string; header: string; width: number; money?: boolean }[];
  let rows: Record<string, string | number | null>[];
  let totalsRow: Record<string, string | number | null>;
  let count: number;

  if (type === "complete") {
    const cols = await detailColumns();
    const records = await detailRows(user, f, { ...sort, limit: EXPORT_ROW_LIMIT });
    headers = cols;
    rows = records.map((r) => Object.fromEntries(cols.map((c) => [c.key, c.money ? rupees(c.value(r) as number | null) : c.value(r)])));
    const t = (k: "lunchAmount" | "amountPaid" | "remainingAmount") => records.reduce((s, r) => s + (r[k] ?? 0), 0);
    totalsRow = { code: "TOTAL", name: `${records.length} record(s)`, amount: rupees(t("lunchAmount")), paid: rupees(t("amountPaid")), remaining: rupees(t("remainingAmount")), days: records.reduce((s, r) => s + (r.eligibleDays ?? 0), 0) };
    count = records.length;
  } else {
    const cols = groupColumns(type);
    const report = await groupedReport(user, type, f);
    headers = cols;
    rows = report.rows.map((r) => Object.fromEntries(cols.map((c) => [c.key, c.money ? rupees(c.value(r) as number) : c.value(r)])));
    const totalRow: ReportRow = { key: "total", label: "TOTAL", employeeCode: "TOTAL", fullName: "", sublabel: "", months: undefined, ...report.totals };
    totalsRow = Object.fromEntries(cols.map((c) => [c.key, c.money ? rupees(c.value(totalRow) as number) : c.value(totalRow)]));
    totalsRow[cols[0].key] = "TOTAL";
    count = report.rows.length;
  }

  if (format === "xlsx") {
    const columns: SheetColumn[] = headers.map((h) => ({ key: h.key, header: h.header, width: h.width, numFmt: h.money ? MONEY : undefined }));
    const buffer = await createWorkbook([{ name: title.slice(0, 31), columns, rows: [...rows, totalsRow], freezeCols: type === "complete" || type === "employee" ? 2 : 1 }], {
      title: `${title} — ${subtitle}`,
      company,
    });
    return { body: new Uint8Array(buffer), fileName: `${base}.xlsx`, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", count };
  }

  // PDF: the detailed report keeps the columns that fit on a landscape page.
  const pdfKeys = type === "complete" ? ["code", "name", "location", "department", "month", "days", "amount", "paid", "remaining", "status", "remarks"] : headers.map((h) => h.key);
  const pdfCols = headers.filter((h) => pdfKeys.includes(h.key));
  const columns: PdfColumn[] = pdfCols.map((h) => ({ header: h.header.replace(" (Rs)", ""), width: h.width * 6 }));
  const toText = (h: (typeof pdfCols)[number], v: string | number | null) => (v === null || v === undefined || v === "" ? "—" : h.money ? inr(Math.round(Number(v) * 100)) : String(v));
  const pdfRows = [...rows, totalsRow].map((r) => pdfCols.map((h) => toText(h, r[h.key] ?? null)));
  const bytes = await createTablePdf({ title, subtitle: `${subtitle} · ${count} row(s)`, company, columns, rows: pdfRows, landscape: true });
  return { body: bytes, fileName: `${base}.pdf`, contentType: "application/pdf", count };
}

// ---------------------------------------------------------------------------
// Module audit trail (Admin)
// ---------------------------------------------------------------------------

export async function auditTrail(user: SessionUser, opts: { page: number; pageSize: number; action: string | null; q: string | null }) {
  const parts = ["1=1"];
  const params: unknown[] = [];
  if (user.restricted && user.roleCode !== "SUPER_ADMIN") {
    // Entries about employees outside the scope are hidden; import-level entries only for the uploader's own imports.
    const scope = employeeScopeSql(user, "e");
    parts.push(`((a.employeeId IS NOT NULL AND ${scope.sql}) OR (a.employeeId IS NULL AND a.actorId = ?))`);
    params.push(...scope.params, user.id);
  }
  if (opts.action) {
    parts.push("a.action = ?");
    params.push(opts.action.slice(0, 40));
  }
  if (opts.q) {
    const like = `%${opts.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    parts.push("(a.actorName LIKE ? OR e.fullName LIKE ? OR e.employeeCode LIKE ? OR i.importCode LIKE ?)");
    params.push(like, like, like, like);
  }
  const where = parts.join(" AND ");
  const from = `lunch_audit_logs a LEFT JOIN employees e ON e.id = a.employeeId LEFT JOIN lunch_imports i ON i.id = a.importId`;
  const [count] = await query<Row[]>(`SELECT COUNT(*) AS n FROM ${from} WHERE ${where}`, params);
  const rows = await query<Row[]>(
    `SELECT a.id, a.recordId, a.importId, i.importCode, a.employeeId, e.employeeCode, e.fullName, a.action, a.actorName, a.actorRole,
            a.changedFields, a.reason, a.ip, a.createdAt
       FROM ${from} WHERE ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    [...params, opts.pageSize, (opts.page - 1) * opts.pageSize],
  );
  return {
    total: num(count?.n),
    page: opts.page,
    pageSize: opts.pageSize,
    entries: rows.map((r) => ({
      id: num(r.id),
      recordId: numOrNull(r.recordId),
      importId: numOrNull(r.importId),
      importCode: (r.importCode as string | null) ?? null,
      employeeCode: (r.employeeCode as string | null) ?? null,
      fullName: (r.fullName as string | null) ?? null,
      action: String(r.action),
      actorName: (r.actorName as string | null) ?? null,
      actorRole: (r.actorRole as string | null) ?? null,
      changedFields: typeof r.changedFields === "string" ? (JSON.parse(r.changedFields) as string[]) : ((r.changedFields as string[] | null) ?? []),
      reason: (r.reason as string | null) ?? null,
      ip: (r.ip as string | null) ?? null,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    })),
  };
}
