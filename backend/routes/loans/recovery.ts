import { z } from "zod";
import type { DbTypes } from "../../database/types";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import { loanSummary } from "../../lib/loans/accounting";
import { createWorkbook, xlsxResponse } from "../../lib/exports/xlsx";
import { createTablePdf } from "../../lib/exports/pdf";

const COMPANY = "BSC Textiles Private Limited";

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM");

const MODE_LABEL: Record<string, string> = {
  CASH: "Cash",
  BANK_TRANSFER: "Bank Transfer",
  SALARY_DEDUCTION: "Salary Deduction",
  UPI: "UPI",
  CHEQUE: "Cheque",
  OTHER: "Other",
};

function indiaToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function monthLabel(month: string) {
  const [year, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, m - 1, 1)),
  );
}

const rupees = (paise: number) =>
  new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);

export type RecoveryRow = {
  loanId: number;
  loanReference: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  photoPath: string | null;
  department: string | null;
  designation: string | null;
  location: string | null;
  monthlyEmi: number;
  previousOutstanding: number;
  amountDue: number;
  amountRecovered: number;
  remainingOutstanding: number;
  remainingInstallments: number;
  paymentMode: string | null;
  paymentReference: string | null;
  recoveryDate: string | null;
  status: "PAID" | "PARTIAL" | "PENDING" | "OVERDUE" | "NOT_DUE";
  remarks: string | null;
};

async function buildRegister(user: Awaited<ReturnType<typeof requireApiUser>>, month: string, locationId?: number, q?: string) {
  const employeeWhere: DbTypes.EmployeeWhereInput = employeeWhereFor(user);

  if (locationId) {
    if (user.locationScoped && !user.scopeLocationIds.includes(locationId)) {
      throw new HttpError(403, "Location is outside your access");
    }
    employeeWhere.locationId = locationId;
  }

  if (q) {
    employeeWhere.OR = [{ employeeCode: { contains: q } }, { fullName: { contains: q } }, { mobile: { contains: q } }];
  }

  const loans = await db.loan.findMany({
    where: { status: "ACTIVE", employee: employeeWhere } as DbTypes.LoanWhereInput,
    orderBy: { firstRepaymentDate: "asc" },
    include: {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          photoPath: true,
          department: { select: { name: true } },
          designation: { select: { name: true } },
          location: { select: { name: true } },
        },
      },
      installments: { orderBy: { number: "asc" }, include: { allocations: { where: { repayment: { reversedAt: null } } } } },
      repayments: { where: { reversedAt: null }, orderBy: { paymentDate: "asc" } },
    },
  });

  const today = indiaToday();
  const currentMonth = today.slice(0, 7);

  const rows: RecoveryRow[] = loans.map((loan: any) => {
    const schedule = loan.installments.map((row: any) => ({
      number: row.number,
      dueDate: row.dueDate.toISOString().slice(0, 10),
      principal: Number(row.principal),
      interest: Number(row.interest),
      due: Number(row.principal) + Number(row.interest),
    }));
    const allocations = loan.installments.flatMap((row: any) =>
      row.allocations.map((a: any) => ({
        installment: row.number,
        principal: Number(a.principal),
        interest: Number(a.interest),
        amount: Number(a.principal) + Number(a.interest),
      })),
    );

    const summary = loanSummary(schedule, allocations, today);
    const amountDue = summary.installments
      .filter((i) => i.dueDate.startsWith(month))
      .reduce((sum, i) => sum + i.remaining, 0);

    const payments = loan.repayments
      .filter((r: any) => r.paymentDate.toISOString().slice(0, 7) === month)
      .map((r: any) => ({
        amount: Number(r.amount),
        date: r.paymentDate.toISOString().slice(0, 10),
        reference: r.reference,
        paymentMode: r.paymentMode ?? null,
        remarks: r.remarks ?? null,
      }));

    const amountRecovered = payments.reduce((sum: number, p: any) => sum + p.amount, 0);
    const last = payments.at(-1);

    const status: RecoveryRow["status"] =
      amountDue === 0
        ? "NOT_DUE"
        : amountRecovered >= amountDue
          ? "PAID"
          : amountRecovered > 0
            ? "PARTIAL"
            : month < currentMonth
              ? "OVERDUE"
              : "PENDING";

    return {
      loanId: loan.id,
      loanReference: loan.reference,
      employeeId: loan.employee.id,
      employeeCode: loan.employee.employeeCode,
      employeeName: loan.employee.fullName,
      photoPath: loan.employee.photoPath ?? null,
      department: loan.employee.department?.name ?? null,
      designation: loan.employee.designation?.name ?? null,
      location: loan.employee.location?.name ?? null,
      monthlyEmi: Number(loan.monthlyInstallment ?? 0),
      previousOutstanding: summary.outstanding + amountRecovered,
      amountDue,
      amountRecovered,
      remainingOutstanding: summary.outstanding,
      remainingInstallments: summary.pendingInstallments,
      paymentMode: last?.paymentMode ?? null,
      paymentReference: last?.reference ?? null,
      recoveryDate: last?.date ?? null,
      status,
      remarks: last?.remarks ?? null,
    };
  });

  const summary = {
    employees: new Set(rows.map((r) => r.employeeId)).size,
    loans: rows.length,
    totalDue: rows.reduce((n, r) => n + r.amountDue, 0),
    totalRecovered: rows.reduce((n, r) => n + r.amountRecovered, 0),
    totalOutstanding: rows.reduce((n, r) => n + r.remainingOutstanding, 0),
    paid: rows.filter((r) => r.status === "PAID").length,
    partial: rows.filter((r) => r.status === "PARTIAL").length,
    pending: rows.filter((r) => r.status === "PENDING").length,
    overdue: rows.filter((r) => r.status === "OVERDUE").length,
  };

  return { month, label: monthLabel(month), rows, summary, locationId: locationId ?? null, q: q ?? null };
}

export const GET = handler(async (req) => {
  const p = req.nextUrl.searchParams;
  const month = monthSchema.parse(p.get("month") ?? indiaToday().slice(0, 7));
  const locationId = p.get("locationId") ? z.coerce.number().int().positive().parse(p.get("locationId")) : undefined;
  const q = p.get("q")?.trim() || undefined;
  const format = p.get("format");

  const user = await requireApiUser(format === "xlsx" || format === "pdf" ? "loans.export" : "loans.view");
  const register = await buildRegister(user, month, locationId, q);

  if (format === "xlsx") {
    const buffer = await createWorkbook(
      [
        {
          name: `Recovery ${register.month}`,
          columns: [
            { header: "Employee Code", key: "employeeCode", width: 16 },
            { header: "Employee Name", key: "employeeName", width: 26 },
            { header: "Department", key: "department", width: 18 },
            { header: "Location", key: "location", width: 14 },
            { header: "Loan Number", key: "loanReference", width: 22 },
            { header: "Monthly EMI (INR)", key: "emi", width: 16, numFmt: "#,##0.00" },
            { header: "Previous Outstanding (INR)", key: "previousOutstanding", width: 20, numFmt: "#,##0.00" },
            { header: "Amount Due (INR)", key: "amountDue", width: 16, numFmt: "#,##0.00" },
            { header: "Amount Recovered (INR)", key: "amountRecovered", width: 20, numFmt: "#,##0.00" },
            { header: "Recovery Date", key: "recoveryDate", width: 14 },
            { header: "Remaining Outstanding (INR)", key: "remainingOutstanding", width: 22, numFmt: "#,##0.00" },
            { header: "Remaining Installments", key: "remainingInstallments", width: 14 },
            { header: "Payment Mode", key: "paymentMode", width: 16 },
            { header: "Transaction Reference", key: "paymentReference", width: 20 },
            { header: "Recovery Status", key: "status", width: 14 },
            { header: "Remarks", key: "remarks", width: 24 },
          ],
          rows: register.rows.map((r) => ({
            ...r,
            department: r.department ?? "—",
            location: r.location ?? "—",
            emi: r.monthlyEmi / 100,
            previousOutstanding: r.previousOutstanding / 100,
            amountDue: r.amountDue / 100,
            amountRecovered: r.amountRecovered / 100,
            remainingOutstanding: r.remainingOutstanding / 100,
            recoveryDate: r.recoveryDate ?? "",
            paymentMode: r.paymentMode ? (MODE_LABEL[r.paymentMode] ?? r.paymentMode) : "",
            paymentReference: r.paymentReference ?? "",
            status: r.status.replace("_", " "),
            remarks: r.remarks ?? "",
          })),
        },
      ],
      { title: `Monthly Loan Recovery — ${register.label}`, company: COMPANY },
    );
    return xlsxResponse(buffer, `BSC-Monthly-Recovery-${register.month}.xlsx`);
  }

  if (format === "pdf") {
    const pdf = await createTablePdf({
      title: `Monthly Loan Recovery Register — ${register.label}`,
      subtitle: `Loans: ${register.summary.loans} · Due: INR ${rupees(register.summary.totalDue)} · Recovered: INR ${rupees(register.summary.totalRecovered)} · Outstanding: INR ${rupees(register.summary.totalOutstanding)}`,
      company: COMPANY,
      columns: [
        { header: "Code", width: 62 },
        { header: "Employee", width: 120 },
        { header: "Loan No", width: 96 },
        { header: "EMI", width: 58 },
        { header: "Prev Out.", width: 66 },
        { header: "Due", width: 58 },
        { header: "Recovered", width: 66 },
        { header: "Remaining", width: 66 },
        { header: "Mode", width: 58 },
        { header: "Reference", width: 66 },
        { header: "Date", width: 56 },
        { header: "Status", width: 52 },
      ],
      rows: register.rows.map((r) => [
        r.employeeCode,
        r.employeeName,
        r.loanReference,
        rupees(r.monthlyEmi),
        rupees(r.previousOutstanding),
        rupees(r.amountDue),
        rupees(r.amountRecovered),
        rupees(r.remainingOutstanding),
        r.paymentMode ? (MODE_LABEL[r.paymentMode] ?? r.paymentMode) : "—",
        r.paymentReference ?? "—",
        r.recoveryDate ?? "—",
        r.status.replace("_", " "),
      ]),
    });
    return new Response(pdf as any, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="BSC-Monthly-Recovery-${register.month}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return json(register);
});
