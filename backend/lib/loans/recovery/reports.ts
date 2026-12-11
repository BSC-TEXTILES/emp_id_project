/**
 * Loan reports. Each report is a list of tables; the same structure is
 * returned as JSON for the screen and rendered to Excel or PDF for export.
 * Amounts are paise in the data and rupees in the exports.
 */
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage } from "pdf-lib";
import { query } from "../../../database/connection";
import type { SessionUser } from "../../auth";
import { HttpError } from "../../http";
import { getSettings } from "../../settings";
import { createWorkbook, loadEmployeePhotos } from "../../exports/xlsx";
import { exportPhoto } from "../../exports/photo";
import { loanPosition, periodKey } from "./engine";
import { loadLoanSettings, monthLabel, num, todayIst } from "./common";
import { loadPortfolio, recoveriesForPeriod, summariseByEmployee, type PortfolioFilters, type PortfolioLoan } from "./queries";
import type { EmployeeInfo } from "./notifications";

export const REPORT_TYPES = {
  EMPLOYEE: "Employee-wise Loan Report",
  LOCATION: "Location-wise Loan Report",
  MONTHLY_RECOVERY: "Monthly Recovery Report",
  OUTSTANDING: "Total Loan Outstanding Report",
  DUE: "Due Payment Report",
  OVERDUE: "Overdue Payment Report",
  COMPLETED: "Completed Loan Report",
  EMI_COLLECTION: "Monthly EMI Collection Report",
  PRINCIPAL_INTEREST: "Principal & Interest Recovery Report",
} as const;
export type ReportType = keyof typeof REPORT_TYPES;

export type ColumnKind = "text" | "money" | "date" | "number" | "percent" | "photo";
export type ReportColumn = { key: string; header: string; kind: ColumnKind; width?: number };
export type ReportTable = { title: string; columns: ReportColumn[]; rows: Record<string, unknown>[]; totals?: Record<string, number> };
export type Report = { type: ReportType; title: string; subtitle: string; generatedAt: string; tables: ReportTable[] };

export type ReportFilters = PortfolioFilters & { year?: number | null; month?: number | null; status?: string | null };

const EMPLOYEE_COLUMNS: ReportColumn[] = [
  { key: "photo", header: "Photo", kind: "photo", width: 9 },
  { key: "employeeCode", header: "Employee ID", kind: "text", width: 16 },
  { key: "employeeName", header: "Employee Name", kind: "text", width: 22 },
  { key: "mobile", header: "Mobile", kind: "text", width: 14 },
  { key: "location", header: "Location", kind: "text", width: 10 },
  { key: "department", header: "Department", kind: "text", width: 16 },
];
const LOAN_COLUMNS: ReportColumn[] = [
  { key: "loanAmount", header: "Loan Amount", kind: "money" },
  { key: "recovered", header: "Recovered", kind: "money" },
  { key: "balance", header: "Balance", kind: "money" },
  { key: "dueDate", header: "Due Date", kind: "date" },
];

function employeeCells(e: EmployeeInfo) {
  return {
    _employeeId: e.id,
    _hasPhoto: e.hasPhoto,
    employeeCode: e.employeeCode,
    employeeName: e.fullName,
    mobile: e.mobile,
    location: e.locationCode ?? e.locationName ?? "",
    department: e.departmentName ?? "",
  };
}

function loanCells(l: PortfolioLoan) {
  return {
    ...employeeCells(l.employee),
    reference: l.reference,
    loanAmount: l.position.principal,
    recovered: l.position.totalRecovered,
    balance: Math.max(0, l.position.balance),
    dueDate: l.status === "CLOSED" ? null : (l.position.oldestOverdueDate ?? l.position.nextDueDate),
  };
}

function totalsFor(table: ReportTable): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of table.columns) if (c.kind === "money") out[c.key] = table.rows.reduce((s, r) => s + num(r[c.key]), 0);
  return out;
}

function matchesStatus(l: PortfolioLoan, status: string | null | undefined) {
  if (!status) return true;
  if (status === "ACTIVE" || status === "CLOSED") return l.status === status;
  return l.position.dueState === status;
}

export async function buildReport(user: SessionUser, type: ReportType, filters: ReportFilters): Promise<Report> {
  if (!(type in REPORT_TYPES)) throw new HttpError(422, "Unknown report type");
  const settings = await loadLoanSettings();
  const today = todayIst();
  const year = filters.year ?? Number(today.slice(0, 4));
  const month = filters.month ?? null;
  const needsClosed = type === "COMPLETED" || type === "EMPLOYEE" || type === "LOCATION" || type === "MONTHLY_RECOVERY" || type === "PRINCIPAL_INTEREST" || type === "EMI_COLLECTION";
  const { loans: all, states } = await loadPortfolio(user, { ...filters, statuses: needsClosed ? ["ACTIVE", "CLOSED"] : ["ACTIVE"] }, settings, today);
  const loans = all.filter((l) => matchesStatus(l, filters.status));
  const byLoan = new Map(all.map((l) => [l.loanId, l]));
  const tables: ReportTable[] = [];
  const periodText = month ? monthLabel(year, month) : String(year);
  let subtitle = `As on ${today}`;

  const employeeTable = (title: string): ReportTable => ({
    title,
    columns: [
      ...EMPLOYEE_COLUMNS,
      { key: "loanCount", header: "Loans", kind: "number" },
      ...LOAN_COLUMNS,
      { key: "emi", header: "Monthly EMI", kind: "money" },
      { key: "dueThisMonth", header: "Due This Month", kind: "money" },
      { key: "pending", header: "Total Pending", kind: "money" },
      { key: "overdue", header: "Overdue", kind: "money" },
      { key: "startDate", header: "Loan Start", kind: "date" },
      { key: "closingDate", header: "Expected Closing", kind: "date" },
      { key: "status", header: "Status", kind: "text" },
    ],
    rows: summariseByEmployee(loans)
      .sort((a, b) => a.employee.fullName.localeCompare(b.employee.fullName))
      .map((e) => ({
        ...employeeCells(e.employee),
        loanCount: e.loanCount,
        loanAmount: e.totalLoanAmount,
        recovered: e.totalRecovered,
        balance: e.balance,
        dueDate: e.status === "CLOSED" ? null : e.nextDueDate,
        emi: e.monthlyEmi,
        dueThisMonth: e.amountDueThisMonth,
        pending: e.totalPending,
        overdue: e.overdueAmount,
        startDate: e.loanStartDate,
        closingDate: e.expectedClosingDate,
        status: e.status === "CLOSED" ? "CLOSED" : e.dueState.replace("_", " "),
      })),
  });

  switch (type) {
    case "EMPLOYEE":
      tables.push(employeeTable("Employees with loans"));
      break;
    case "LOCATION": {
      const map = new Map<string, Record<string, unknown> & { employees: Set<number> }>();
      for (const l of loans) {
        const key = l.employee.locationCode ?? l.employee.locationName ?? "Unassigned";
        const row = map.get(key) ?? { location: key, locationName: l.employee.locationName ?? key, employees: new Set<number>(), activeLoans: 0, closedLoans: 0, loanAmount: 0, recovered: 0, balance: 0, overdue: 0, overdueLoans: 0 };
        row.employees.add(l.employee.id);
        if (l.status === "ACTIVE") row.activeLoans = num(row.activeLoans) + 1;
        else row.closedLoans = num(row.closedLoans) + 1;
        row.loanAmount = num(row.loanAmount) + l.position.principal;
        row.recovered = num(row.recovered) + l.position.totalRecovered;
        row.balance = num(row.balance) + Math.max(0, l.position.balance);
        row.overdue = num(row.overdue) + l.position.overdueAmount;
        if (l.position.overdueInstallments > 0) row.overdueLoans = num(row.overdueLoans) + 1;
        map.set(key, row);
      }
      tables.push({
        title: "Summary by location",
        columns: [
          { key: "location", header: "Location", kind: "text" },
          { key: "locationName", header: "Location Name", kind: "text", width: 20 },
          { key: "employeeCount", header: "Employees", kind: "number" },
          { key: "activeLoans", header: "Active Loans", kind: "number" },
          { key: "closedLoans", header: "Closed Loans", kind: "number" },
          { key: "loanAmount", header: "Loan Amount", kind: "money" },
          { key: "recovered", header: "Recovered", kind: "money" },
          { key: "balance", header: "Balance", kind: "money" },
          { key: "overdue", header: "Overdue", kind: "money" },
          { key: "overdueLoans", header: "Overdue Loans", kind: "number" },
        ],
        rows: [...map.values()].sort((a, b) => String(a.location).localeCompare(String(b.location))).map(({ employees, ...r }) => ({ ...r, employeeCount: employees.size })),
      });
      tables.push(employeeTable("Employee details"));
      break;
    }
    case "MONTHLY_RECOVERY": {
      const m = month ?? Number(today.slice(5, 7));
      subtitle = `Recovery month ${monthLabel(year, m)}`;
      const data = await recoveriesForPeriod(user, { ...filters, year, month: m, status: filters.status && !["ACTIVE", "CLOSED"].includes(filters.status) ? filters.status : null });
      tables.push({
        title: `Recoveries for ${data.label}`,
        columns: [
          ...EMPLOYEE_COLUMNS,
          ...LOAN_COLUMNS,
          { key: "scheduled", header: "Scheduled EMI", kind: "money" },
          { key: "principal", header: "Principal Recovered", kind: "money" },
          { key: "interest", header: "Interest Recovered", kind: "money" },
          { key: "total", header: "Total Recovered", kind: "money" },
          { key: "shortfall", header: "Shortfall", kind: "money" },
          { key: "advance", header: "Advance", kind: "money" },
          { key: "recoveryStatus", header: "Status", kind: "text" },
          { key: "recoveryDate", header: "Recovery Date", kind: "date" },
          { key: "source", header: "Source", kind: "text" },
        ],
        rows: data.items
          .filter((r) => r.employee)
          .map((r) => {
            const item = r as Record<string, unknown> & { employee: EmployeeInfo };
            const loan = byLoan.get(num(item.loanId));
            return {
              ...employeeCells(item.employee),
              loanAmount: num(item.loanAmount),
              recovered: loan?.position.totalRecovered ?? 0,
              balance: num(item.outstandingAfter),
              dueDate: loan ? (loan.status === "CLOSED" ? null : (loan.position.oldestOverdueDate ?? loan.position.nextDueDate)) : null,
              scheduled: num(item.scheduledAmount),
              principal: num(item.principalRecovered),
              interest: num(item.interestRecovered),
              total: num(item.totalRecovered),
              shortfall: num(item.shortfall),
              advance: num(item.advanceAmount),
              recoveryStatus: item.status,
              recoveryDate: item.recoveryDate,
              source: item.importCode ? `Import ${item.importCode}` : item.source,
            };
          }),
      });
      break;
    }
    case "OUTSTANDING":
      tables.push({
        title: "Active loans with outstanding balance",
        columns: [
          ...EMPLOYEE_COLUMNS,
          { key: "reference", header: "Loan Ref", kind: "text", width: 14 },
          ...LOAN_COLUMNS,
          { key: "emi", header: "Monthly EMI", kind: "money" },
          { key: "principalOutstanding", header: "Principal Outstanding", kind: "money" },
          { key: "interestOutstanding", header: "Interest Outstanding", kind: "money" },
          { key: "installmentsPending", header: "Installments Pending", kind: "number" },
          { key: "closingDate", header: "Expected Closing", kind: "date" },
        ],
        rows: loans
          .filter((l) => l.status === "ACTIVE" && l.position.balance > 0)
          .sort((a, b) => b.position.balance - a.position.balance)
          .map((l) => ({
            ...loanCells(l),
            emi: l.position.emi,
            principalOutstanding: l.position.principalOutstanding,
            interestOutstanding: l.position.interestOutstanding,
            installmentsPending: l.position.installmentsPending,
            closingDate: l.position.expectedClosingDate,
          })),
      });
      break;
    case "DUE": {
      const m = month ?? Number(today.slice(5, 7));
      const key = periodKey(year, m);
      subtitle = `Installments due in ${monthLabel(year, m)}`;
      const rows: Record<string, unknown>[] = [];
      for (const l of loans) {
        if (l.status !== "ACTIVE") continue;
        const s = states.get(l.loanId)!;
        const pos = loanPosition({ principal: s.principal, emi: s.emi, schedule: s.schedule, allocations: s.allocations, today, graceDays: settings.overdueGraceDays });
        for (const i of pos.installments.filter((x) => x.dueDate.slice(0, 7) === key && x.remaining > 0)) {
          rows.push({ ...loanCells(l), dueDate: i.dueDate, installment: i.number, scheduled: i.due, paid: i.paid, amountDue: i.remaining, state: i.overdue ? `OVERDUE ${i.overdueDays} DAYS` : i.status });
        }
      }
      tables.push({
        title: `Due payments — ${monthLabel(year, m)}`,
        columns: [
          ...EMPLOYEE_COLUMNS,
          ...LOAN_COLUMNS,
          { key: "installment", header: "Installment No.", kind: "number" },
          { key: "scheduled", header: "Installment", kind: "money" },
          { key: "paid", header: "Paid", kind: "money" },
          { key: "amountDue", header: "Amount Due", kind: "money" },
          { key: "state", header: "Status", kind: "text" },
        ],
        rows: rows.sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))),
      });
      break;
    }
    case "OVERDUE":
      tables.push({
        title: "Overdue payments",
        columns: [
          ...EMPLOYEE_COLUMNS,
          ...LOAN_COLUMNS,
          { key: "overdueInstallments", header: "Overdue Installments", kind: "number" },
          { key: "overdueDays", header: "Days Overdue", kind: "number" },
          { key: "overdueAmount", header: "Overdue Amount", kind: "money" },
          { key: "lastRecoveryDate", header: "Last Recovery", kind: "date" },
        ],
        rows: loans
          .filter((l) => l.status === "ACTIVE" && l.position.overdueInstallments > 0)
          .sort((a, b) => b.position.overdueDays - a.position.overdueDays)
          .map((l) => ({
            ...loanCells(l),
            dueDate: l.position.oldestOverdueDate,
            overdueInstallments: l.position.overdueInstallments,
            overdueDays: l.position.overdueDays,
            overdueAmount: l.position.overdueAmount,
            lastRecoveryDate: l.lastRecoveryDate,
          })),
      });
      break;
    case "COMPLETED": {
      const done = loans.filter((l) => l.status === "CLOSED").filter((l) => {
        const date = l.actualCompletionDate ?? l.lastRecoveryDate ?? "";
        if (filters.year && !date.startsWith(String(year))) return false;
        if (month && date.slice(0, 7) !== periodKey(year, month)) return false;
        return true;
      });
      if (filters.year || month) subtitle = `Completed in ${periodText}`;
      tables.push({
        title: "Completed loans",
        columns: [
          ...EMPLOYEE_COLUMNS,
          { key: "reference", header: "Loan Ref", kind: "text", width: 14 },
          ...LOAN_COLUMNS.filter((c) => c.key !== "dueDate"),
          { key: "principalRecovered", header: "Principal Recovered", kind: "money" },
          { key: "interestRecovered", header: "Interest Recovered", kind: "money" },
          { key: "startDate", header: "Disbursed", kind: "date" },
          { key: "completedOn", header: "Completed On", kind: "date" },
        ],
        rows: done.map((l) => ({
          ...loanCells(l),
          principalRecovered: l.position.principalRecovered,
          interestRecovered: l.position.interestRecovered,
          startDate: l.disbursementDate,
          completedOn: l.actualCompletionDate ?? l.lastRecoveryDate,
        })),
      });
      break;
    }
    case "EMI_COLLECTION":
    case "PRINCIPAL_INTEREST": {
      subtitle = `Year ${year}${month ? `, ${monthLabel(year, month)}` : ""}`;
      const ids = loans.map((l) => l.loanId);
      const collected = ids.length
        ? await query<{ loanId: number; ym: string; amount: number | string; principal: number | string; interest: number | string }[]>(
            `SELECT r.loanId, DATE_FORMAT(r.paymentDate, '%Y-%m') AS ym, SUM(a.principal + a.interest) AS amount, SUM(a.principal) AS principal, SUM(a.interest) AS interest
               FROM loan_repayments r JOIN loan_allocations a ON a.repaymentId = r.id
              WHERE r.loanId IN (?) AND r.reversedAt IS NULL AND YEAR(r.paymentDate) = ?
              GROUP BY r.loanId, ym`,
            [ids, year],
          )
        : [];
      const months = Array.from({ length: 12 }, (_, i) => periodKey(year, i + 1)).filter((k) => !month || k === periodKey(year, month));
      const monthRows = months.map((k) => {
        let scheduled = 0;
        let loansDue = 0;
        for (const l of loans) {
          const due = states.get(l.loanId)!.schedule.filter((i) => i.dueDate.slice(0, 7) === k).reduce((s, i) => s + i.due, 0);
          scheduled += due;
          if (due > 0) loansDue++;
        }
        const inMonth = collected.filter((c) => c.ym === k);
        const amount = inMonth.reduce((s, c) => s + num(c.amount), 0);
        return {
          month: monthLabel(Number(k.slice(0, 4)), Number(k.slice(5, 7))),
          loansDue,
          loansPaid: new Set(inMonth.map((c) => c.loanId)).size,
          scheduled,
          collected: amount,
          principal: inMonth.reduce((s, c) => s + num(c.principal), 0),
          interest: inMonth.reduce((s, c) => s + num(c.interest), 0),
          shortfall: Math.max(0, scheduled - amount),
          collectionRate: scheduled > 0 ? Math.round((amount / scheduled) * 1000) / 10 : null,
        };
      });
      tables.push({
        title: type === "EMI_COLLECTION" ? "EMI collection by month" : "Principal and interest by month",
        columns:
          type === "EMI_COLLECTION"
            ? [
                { key: "month", header: "Month", kind: "text" },
                { key: "loansDue", header: "Loans Due", kind: "number" },
                { key: "loansPaid", header: "Loans Paid", kind: "number" },
                { key: "scheduled", header: "Scheduled EMI", kind: "money" },
                { key: "collected", header: "Collected", kind: "money" },
                { key: "shortfall", header: "Shortfall", kind: "money" },
                { key: "collectionRate", header: "Collection %", kind: "percent" },
              ]
            : [
                { key: "month", header: "Month", kind: "text" },
                { key: "principal", header: "Principal Recovered", kind: "money" },
                { key: "interest", header: "Interest Recovered", kind: "money" },
                { key: "collected", header: "Total Recovered", kind: "money" },
              ],
        rows: monthRows,
      });
      const inPeriod = (ym: string) => months.includes(ym);
      tables.push({
        title: "Employee details",
        columns: [
          ...EMPLOYEE_COLUMNS,
          ...LOAN_COLUMNS,
          ...(type === "EMI_COLLECTION"
            ? [
                { key: "scheduled", header: "Scheduled (period)", kind: "money" as const },
                { key: "collected", header: "Collected (period)", kind: "money" as const },
                { key: "shortfall", header: "Shortfall", kind: "money" as const },
              ]
            : [
                { key: "principal", header: "Principal (period)", kind: "money" as const },
                { key: "interest", header: "Interest (period)", kind: "money" as const },
                { key: "collected", header: "Total (period)", kind: "money" as const },
              ]),
        ],
        rows: loans
          .map((l) => {
            const s = states.get(l.loanId)!;
            const scheduled = s.schedule.filter((i) => inPeriod(i.dueDate.slice(0, 7))).reduce((x, i) => x + i.due, 0);
            const mine = collected.filter((c) => c.loanId === l.loanId && inPeriod(c.ym));
            const amount = mine.reduce((x, c) => x + num(c.amount), 0);
            return {
              ...loanCells(l),
              scheduled,
              collected: amount,
              shortfall: Math.max(0, scheduled - amount),
              principal: mine.reduce((x, c) => x + num(c.principal), 0),
              interest: mine.reduce((x, c) => x + num(c.interest), 0),
            };
          })
          .filter((r) => r.scheduled > 0 || r.collected > 0)
          .sort((a, b) => a.employeeName.localeCompare(b.employeeName)),
      });
      break;
    }
  }
  for (const t of tables) t.totals = totalsFor(t);
  return { type, title: REPORT_TYPES[type], subtitle, generatedAt: new Date().toISOString(), tables };
}

// ---------------------------------------------------------------------------
// Export renderers
// ---------------------------------------------------------------------------

const rupeesValue = (paise: unknown) => Math.round(num(paise)) / 100;

function displayValue(column: ReportColumn, value: unknown): string {
  if (value === null || value === undefined || value === "") return column.kind === "money" ? "0.00" : "";
  switch (column.kind) {
    case "money":
      return rupeesValue(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case "percent":
      return `${num(value).toFixed(1)}%`;
    case "date": {
      const s = String(value);
      return /^\d{4}-\d{2}-\d{2}/.test(s) ? `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}` : s;
    }
    default:
      return String(value);
  }
}

export async function reportToXlsx(report: Report): Promise<Buffer> {
  const settings = await getSettings();
  const employeeIds = report.tables.flatMap((t) => t.rows.map((r) => num(r._employeeId))).filter((id) => id > 0);
  const photos = employeeIds.length ? await loadEmployeePhotos(employeeIds) : new Map<number, Uint8Array>();
  return createWorkbook(
    report.tables.map((table, index) => {
      const hasPhoto = table.columns.some((c) => c.kind === "photo");
      const photoData = new Map<number, Uint8Array>();
      if (hasPhoto) {
        table.rows.forEach((row, i) => {
          const photo = photos.get(num(row._employeeId));
          if (photo) photoData.set(i + 1, photo);
        });
      }
      const rows = table.rows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const c of table.columns) {
          if (c.kind === "photo") continue;
          const v = row[c.key];
          out[c.key] = c.kind === "money" ? rupeesValue(v) : c.kind === "date" ? (v ?? "") : (v ?? "");
        }
        return out;
      });
      if (table.rows.length && table.totals && Object.keys(table.totals).length) {
        const total: Record<string, unknown> = {};
        const firstText = table.columns.find((c) => c.kind === "text");
        if (firstText) total[firstText.key] = "TOTAL";
        for (const [k, v] of Object.entries(table.totals)) total[k] = rupeesValue(v);
        rows.push(total);
      }
      return {
        name: `${index + 1}. ${table.title}`.replace(/[\\/?*[\]:]/g, " ").slice(0, 31),
        columns: table.columns.map((c) => ({ header: c.kind === "money" ? `${c.header} (Rs.)` : c.header, key: c.key, width: c.width ?? (c.kind === "money" ? 14 : 12) })),
        rows,
        photoColumnKey: hasPhoto ? "photo" : undefined,
        photoData: hasPhoto ? photoData : undefined,
        rowHeight: hasPhoto ? 48 : undefined,
      };
    }),
    { title: `${report.title} — ${report.subtitle}`, company: settings.companyName },
  );
}

const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
function pdfSafe(text: string): string {
  return text.replace(/₹/g, "Rs.").replace(/[^\x20-\x7e\xa0-\xff]/g, (ch) => (WIN_ANSI_EXTRA.has(ch) ? ch : "?"));
}

function fit(text: string, font: PDFFont, size: number, width: number): string {
  let out = pdfSafe(text);
  if (font.widthOfTextAtSize(out, size) <= width) return out;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, size) > width) out = out.slice(0, -1);
  return `${out}...`;
}

export async function reportToPdf(report: Report): Promise<Uint8Array> {
  const settings = await getSettings();
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 842;
  const H = 595;
  const margin = 26;
  const brand = rgb(0.11, 0.27, 0.53);
  const muted = rgb(0.39, 0.45, 0.55);
  const border = rgb(0.85, 0.89, 0.94);

  const employeeIds = report.tables.flatMap((t) => (t.columns.some((c) => c.kind === "photo") ? t.rows.map((r) => num(r._employeeId)) : [])).filter((id) => id > 0);
  const rawPhotos = employeeIds.length && employeeIds.length <= 1500 ? await loadEmployeePhotos(employeeIds) : new Map<number, Uint8Array>();
  const images = new Map<number, PDFImage | null>();
  const photoFor = async (id: number): Promise<PDFImage | null> => {
    if (images.has(id)) return images.get(id)!;
    const raw = rawPhotos.get(id);
    let image: PDFImage | null = null;
    if (raw) {
      try {
        const { buffer, extension } = await exportPhoto(raw);
        image = extension === "png" ? await doc.embedPng(buffer) : await doc.embedJpg(buffer);
      } catch {
        image = null;
      }
    }
    images.set(id, image);
    return image;
  };

  let page = doc.addPage([W, H]);
  let pageNo = 1;
  let y = H;
  const header = () => {
    page.drawRectangle({ x: 0, y: H - 56, width: W, height: 56, color: brand });
    page.drawText(pdfSafe(settings.companyName.toUpperCase()), { x: margin, y: H - 26, size: 13, font: bold, color: rgb(1, 1, 1) });
    page.drawText(pdfSafe(`${report.title} — ${report.subtitle}`), { x: margin, y: H - 43, size: 9, font, color: rgb(0.82, 0.89, 1) });
    const stamp = `Generated ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`;
    page.drawText(stamp, { x: W - margin - font.widthOfTextAtSize(stamp, 7.5), y: H - 26, size: 7.5, font, color: rgb(0.82, 0.89, 1) });
    page.drawText(`Page ${pageNo}`, { x: W - margin - font.widthOfTextAtSize(`Page ${pageNo}`, 7.5), y: 14, size: 7.5, font, color: muted });
    page.drawText(pdfSafe(`${settings.companyName} — Confidential loan information`), { x: margin, y: 14, size: 7.5, font, color: muted });
    y = H - 72;
  };
  const newPage = () => {
    page = doc.addPage([W, H]);
    pageNo++;
    header();
  };
  header();

  for (const table of report.tables) {
    const hasPhoto = table.columns.some((c) => c.kind === "photo");
    const rowH = hasPhoto ? 30 : 15;
    const weights = table.columns.map((c) => (c.kind === "photo" ? 6 : c.width ?? (c.kind === "money" ? 11 : c.kind === "date" ? 10 : 9)));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / totalWeight) * (W - margin * 2));
    const size = table.columns.length > 14 ? 6 : table.columns.length > 10 ? 6.6 : 7.4;

    const drawHead = () => {
      if (y < 90) newPage();
      page.drawText(pdfSafe(table.title), { x: margin, y: y - 2, size: 10, font: bold, color: brand });
      y -= 16;
      page.drawRectangle({ x: margin, y: y - 16, width: W - margin * 2, height: 18, color: rgb(0.94, 0.97, 1) });
      let x = margin;
      table.columns.forEach((c, i) => {
        const label = c.kind === "money" ? `${c.header} (Rs.)` : c.header;
        page.drawText(fit(label.toUpperCase(), bold, size - 0.6, widths[i] - 4), { x: x + 2, y: y - 11, size: size - 0.6, font: bold, color: brand });
        x += widths[i];
      });
      y -= 18;
    };
    drawHead();
    if (!table.rows.length) {
      page.drawText("No records match the selected filters.", { x: margin + 2, y: y - 12, size: 8, font, color: muted });
      y -= 24;
      continue;
    }
    const allRows = [...table.rows];
    if (table.totals && Object.keys(table.totals).length) {
      const total: Record<string, unknown> = { __total: true };
      const firstText = table.columns.find((c) => c.kind === "text");
      if (firstText) total[firstText.key] = "TOTAL";
      Object.assign(total, table.totals);
      allRows.push(total);
    }
    for (const row of allRows) {
      if (y - rowH < 34) {
        newPage();
        drawHead();
      }
      const isTotal = Boolean(row.__total);
      page.drawLine({ start: { x: margin, y }, end: { x: W - margin, y }, thickness: 0.4, color: border });
      let x = margin;
      for (let i = 0; i < table.columns.length; i++) {
        const c = table.columns[i];
        if (c.kind === "photo") {
          const image = isTotal ? null : await photoFor(num(row._employeeId));
          if (image) {
            const scale = Math.min((widths[i] - 4) / image.width, (rowH - 4) / image.height);
            page.drawImage(image, { x: x + 2, y: y - rowH + 2, width: image.width * scale, height: image.height * scale });
          }
        } else {
          const text = displayValue(c, row[c.key]);
          const f = isTotal ? bold : font;
          const fitted = fit(text, f, size, widths[i] - 4);
          const tx = c.kind === "money" || c.kind === "number" || c.kind === "percent" ? x + widths[i] - 2 - f.widthOfTextAtSize(fitted, size) : x + 2;
          page.drawText(fitted, { x: tx, y: y - rowH / 2 - size / 3, size, font: f, color: rgb(0.06, 0.09, 0.16) });
        }
        x += widths[i];
      }
      y -= rowH;
    }
    y -= 14;
  }
  return doc.save();
}

export function reportRowsForScreen(report: Report) {
  return {
    ...report,
    tables: report.tables.map((t) => ({ ...t, rows: t.rows.slice(0, 2000), truncated: t.rows.length > 2000, rowCount: t.rows.length })),
  };
}
