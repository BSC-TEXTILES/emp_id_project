import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { importCellText, employeeMatches } from "../../lib/loans/import-validation";
import ExcelJS from "exceljs";
import type { DbTypes } from "../../database/types";
import { db } from "../../lib/db";
import { can } from "../../lib/auth";
import { handler, requireApiUser, json, HttpError, clientIp } from "../../lib/http";
import { employeeWhereFor, assertEmployeeIdInScope } from "../../lib/scope";
import { createWorkbook, xlsxResponse } from "../../lib/exports/xlsx";
import { createCsv, csvResponse } from "../../lib/exports/csv";
import { parseMoney, calendarDate, loanSummary } from "../../lib/loans/accounting";
import { recordRepayment } from "../../lib/loans/service";
import { formatEmployeeDisplay } from "../../lib/employee-code";
import { composeAddress, readAddress } from "../../lib/address";
import { STORAGE_ROOT, tryReadLocal } from "../../lib/storage";
import { writeAudit } from "../../lib/audit";
import { broadcast } from "../../lib/realtime";
import {
  addRegisterSheet,
  currentCycleStartYear,
  cycleMonths,
  findRegisterHeader,
  parseRegisterSheetName,
  REGISTER_HEADERS,
  REGISTER_MONTHS,
  registerRows,
} from "../../lib/loans/emi-register";
import { importRegisterSheetDetailed, type RegisterImportResult } from "../../lib/loans/register-import";

/** Reads ?cycle=2025 (November year of the Nov→Oct cycle); defaults to the current cycle. */
function cycleParam(value: string | null): number {
  if (!value) return currentCycleStartYear();
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new HttpError(422, "Invalid cycle year");
  return year;
}

const NOT_AVAILABLE = "Not Available";
const INR = '"₹"#,##,##0.00';

function employeeAddress(employee: Record<string, unknown>): string {
  const structured = composeAddress(readAddress(employee, "present")) || composeAddress(readAddress(employee, "permanent"));
  const legacy = typeof employee.currentAddress === "string" ? employee.currentAddress.trim() : "";
  return structured || legacy || NOT_AVAILABLE;
}

/** Reads each distinct employee's stored profile photo once (sequentially, to bound memory spikes). */
async function loadPhotosByEmployee(employees: { id: number; photoPath: string | null }[]): Promise<Map<number, Uint8Array>> {
  const out = new Map<number, Uint8Array>();
  for (const emp of employees) {
    if (out.has(emp.id) || !emp.photoPath) continue;
    try {
      const buf = await tryReadLocal(emp.photoPath);
      if (buf && buf.length > 0) out.set(emp.id, new Uint8Array(buf));
    } catch {
      // Missing photo: the cell stays blank and the Photo Status column says so.
    }
  }
  return out;
}

/** Maps 1-based sheet row numbers to the photo of the employee in that row, so photos can never shift between employees. */
function photosForRows(rows: { _employeeId: number }[], photos: Map<number, Uint8Array>): Map<number, Uint8Array> {
  const out = new Map<number, Uint8Array>();
  rows.forEach((row, idx) => {
    const buf = photos.get(row._employeeId);
    if (buf) out.set(idx + 1, buf);
  });
  return out;
}

const employeeColumns = [
  { header: "Employee Photo", key: "Photo", width: 11 },
  { header: "Employee ID", key: "Employee ID", width: 18 },
  { header: "Employee Name", key: "Employee Name", width: 22 },
  { header: "Mobile Number", key: "Mobile Number", width: 16, numFmt: "@" },
  { header: "Complete Address", key: "Address", width: 40 },
  { header: "Branch / Location", key: "Location", width: 20 },
  { header: "Photo Status", key: "Photo Status", width: 14 },
];

const headers = [
  "Loan ID",
  "Employee ID",
  "Employee Name",
  "Mobile Number",
  "Department",
  "Designation",
  "Location",
  "Loan Category",
  "Loan Purpose",
  "Application Date",
  "Approval Date",
  "Disbursement Date",
  "Loan Amount",
  "Tenure in Months",
  "Monthly Installment",
  "First Repayment Date",
  "Total Repaid",
  "Outstanding Amount",
  "Pending Installments",
  "Overdue Installments",
  "Loan Status",
  "Remarks",
  "Payment Reference",
];
const columns = headers.map((header) => ({ header, key: header, width: 24 }));
const iso = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "");
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

type TemplateColumn = { header: string; width?: number; numFmt?: string; example: string | number };
type TemplateSpec = { file: string; sheet: string; columns: TemplateColumn[]; instructions: string[] };

const LOAN_TEMPLATES: Record<string, TemplateSpec> = {
  applications: {
    file: "BSC-Loan-Applications-Template.xlsx",
    sheet: "Loan Applications",
    columns: [
      { header: "Employee ID", width: 16, example: "BSC-BLG-0010" },
      { header: "Employee Name", width: 26, example: "Demonstration Employee" },
      { header: "Loan Category", width: 18, example: "PERSONAL" },
      { header: "Purpose of Loan", width: 34, example: "Family medical treatment (sample row)" },
      { header: "Requested Amount (INR)", width: 20, numFmt: INR, example: 50000 },
      { header: "Tenure (Months)", width: 14, example: 12 },
      { header: "Interest Rate (%)", width: 16, numFmt: "0.00", example: 0 },
      { header: "Interest Method", width: 18, example: "ZERO_INTEREST" },
      { header: "Application Date", width: 16, example: "2026-04-01" },
      { header: "First Repayment Date", width: 20, example: "2026-05-01" },
      { header: "Guarantor Employee ID", width: 20, example: "" },
      { header: "Guarantor Name", width: 24, example: "" },
      { header: "Relationship", width: 16, example: "" },
      { header: "Remarks", width: 30, example: "" },
    ],
    instructions: [
      "Employee ID and Employee Name must match the same employee record; a mismatch is rejected, never reassigned.",
      "Loan Category: PERSONAL, MEDICAL, EMERGENCY, EDUCATION, HOUSE_REPAIR, FESTIVAL_ADVANCE, SALARY_ADVANCE, VEHICLE or OTHER.",
      "Interest Method: ZERO_INTEREST, FLAT or REDUCING. Enter the annual rate as a percentage (12 = 12%).",
      "Dates use YYYY-MM-DD. The first repayment date cannot precede the application date.",
      "The row shown above is demonstration data. Delete it before importing real applications.",
    ],
  },
  recovery: {
    file: "BSC-Monthly-Recovery-Template.xlsx",
    sheet: "Monthly Recovery",
    columns: [
      { header: "Month", width: 12, example: "2026-04" },
      { header: "Employee ID", width: 16, example: "BSC-BLG-0010" },
      { header: "Employee Name", width: 26, example: "Demonstration Employee" },
      { header: "Loan Number", width: 24, example: "LN-00000000-0000-0000-0000-000000000000" },
      { header: "Amount Recovered (INR)", width: 22, numFmt: INR, example: 4166.67 },
      { header: "Recovery Date", width: 16, example: "2026-04-05" },
      { header: "Payment Mode", width: 20, example: "SALARY_DEDUCTION" },
      { header: "Transaction Reference", width: 26, example: "REC-202604-BSC-BLG-0010" },
      { header: "Remarks", width: 30, example: "" },
    ],
    instructions: [
      "Month is the recovery month in YYYY-MM format.",
      "Payment Mode: CASH, BANK_TRANSFER, SALARY_DEDUCTION, UPI, CHEQUE or OTHER.",
      "Transaction Reference must be unique per loan. Re-importing the same reference is rejected, so a sheet can be re-uploaded safely.",
      "An amount greater than the remaining outstanding balance is rejected.",
      "The row shown above is demonstration data.",
    ],
  },
  disbursement: {
    file: "BSC-Bulk-Disbursement-Template.xlsx",
    sheet: "Disbursement",
    columns: [
      { header: "Employee ID", width: 16, example: "BSC-BLG-0010" },
      { header: "Employee Name", width: 26, example: "Demonstration Employee" },
      { header: "Loan Number", width: 24, example: "LN-00000000-0000-0000-0000-000000000000" },
      { header: "Approved Amount (INR)", width: 20, numFmt: INR, example: 50000 },
      { header: "Disbursement Date", width: 18, example: "2026-04-02" },
      { header: "Payment Mode", width: 20, example: "BANK_TRANSFER" },
      { header: "Bank Reference", width: 22, example: "" },
      { header: "Remarks", width: 30, example: "" },
    ],
    instructions: [
      "Only APPROVED loans can be disbursed. The employee and loan number must belong together.",
      "Disbursement date cannot precede the application date or follow the first scheduled repayment.",
      "The row shown above is demonstration data.",
    ],
  },
  update: {
    file: "BSC-Loan-Data-Update-Template.xlsx",
    sheet: "Loan Update",
    columns: [
      { header: "Employee ID", width: 16, example: "BSC-BLG-0010" },
      { header: "Employee Name", width: 26, example: "Demonstration Employee" },
      { header: "Loan Number", width: 24, example: "LN-00000000-0000-0000-0000-000000000000" },
      { header: "Loan Category", width: 18, example: "PERSONAL" },
      { header: "Approved Amount (INR)", width: 20, numFmt: INR, example: 50000 },
      { header: "Tenure (Months)", width: 14, example: 12 },
      { header: "Interest Rate (%)", width: 16, numFmt: "0.00", example: 0 },
      { header: "Interest Method", width: 18, example: "ZERO_INTEREST" },
      { header: "First Repayment Date", width: 20, example: "2026-05-01" },
      { header: "Remarks", width: 30, example: "" },
    ],
    instructions: [
      "Used to correct loan terms before disbursement; every change is written to the loan audit history.",
      "Only PENDING or APPROVED loans can have their core terms updated.",
      "The row shown above is demonstration data.",
    ],
  },
  register: {
    file: "BSC-Employee-Loan-Register-Template.xlsx",
    sheet: "Loan Register",
    columns: [
      { header: "Employee ID", width: 16, example: "BSC-BLG-0010" },
      { header: "Employee Name", width: 26, example: "Demonstration Employee" },
      { header: "Loan Number", width: 24, example: "LN-00000000-0000-0000-0000-000000000000" },
      { header: "Loan Category", width: 18, example: "PERSONAL" },
      { header: "Application Date", width: 16, example: "2026-04-01" },
      { header: "Approved Amount (INR)", width: 20, numFmt: INR, example: 50000 },
      { header: "Disbursed Amount (INR)", width: 20, numFmt: INR, example: 50000 },
      { header: "Interest Rate (%)", width: 16, numFmt: "0.00", example: 0 },
      { header: "Tenure (Months)", width: 14, example: 12 },
      { header: "Monthly EMI (INR)", width: 18, numFmt: INR, example: 4166.67 },
      { header: "Amount Repaid (INR)", width: 18, numFmt: INR, example: 0 },
      { header: "Outstanding (INR)", width: 18, numFmt: INR, example: 50000 },
      { header: "Paid Installments", width: 16, example: 0 },
      { header: "Remaining Installments", width: 18, example: 12 },
      { header: "Next Due Date", width: 16, example: "2026-05-01" },
      { header: "Status", width: 14, example: "APPROVED" },
      { header: "Guarantor Name", width: 24, example: "" },
      { header: "Location", width: 16, example: "BEL" },
    ],
    instructions: [
      "Reference layout for the employee loan register export. Values are calculated by the application.",
      "The row shown above is demonstration data and is never imported.",
    ],
  },
};

/** Builds a downloadable workbook: a styled header row, one demonstration row and an instructions sheet. */
async function buildTemplateWorkbook(spec: TemplateSpec): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "BSC Textiles";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(spec.sheet);
  sheet.columns = spec.columns.map((c) => ({ header: c.header, key: c.header, width: c.width ?? 18, style: c.numFmt ? { numFmt: c.numFmt } : undefined }));
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } };
  sheet.getRow(1).height = 22;
  sheet.views = [{ state: "frozen", ySplit: 1 }];

  const exampleRow = sheet.addRow(spec.columns.map((c) => c.example));
  exampleRow.font = { italic: true, color: { argb: "FF64748B" } };
  exampleRow.eachCell((cell) => {
    cell.note = "Demonstration row — delete before importing real data.";
  });

  const info = workbook.addWorksheet("Instructions");
  info.getColumn(1).width = 110;
  const lines = [`${spec.sheet} — BSC Textiles Loan Management`, "", ...spec.instructions, "", "All dates use YYYY-MM-DD. Amounts are in Indian Rupees with up to two decimal places."];
  lines.forEach((text, index) => {
    const cell = info.getCell(index + 1, 1);
    cell.value = text;
    if (index === 0) cell.font = { bold: true, size: 14 };
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export const GET = handler(async (req) => {
  const sp = req.nextUrl.searchParams;
  // Import history and per-batch error reports describe imports, so the people who
  // run imports (loans.repay) may read them; every export below needs loans.export.
  const importScoped = sp.get("history") === "1" || (sp.get("batchId") !== null && sp.get("errorReport") === "1" && sp.get("downloadSource") !== "1");
  const user = await requireApiUser();
  const needed = importScoped && !can(user, "loans.export") ? "loans.repay" : "loans.export";
  if (!can(user, needed)) throw new HttpError(403, "You do not have permission to perform this action");

  // Import history list
  if (sp.get("history") === "1") {
    const batches = await db.loanImportBatch.findMany({
      where: user.restricted ? { uploadedById: user.id } : undefined,
      orderBy: { id: "desc" },
      take: 50,
      include: {
        uploadedBy: { select: { id: true, name: true, email: true } },
      },
    });
    return json({
      batches: batches.map((b) => ({
        id: b.id,
        batchCode: b.batchCode,
        fileName: b.fileName,
        fileSize: b.fileSize,
        sheetName: b.sheetName,
        cycleStartYear: b.cycleStartYear,
        totalRows: b.totalRows,
        validRows: b.validRows,
        importedRows: b.importedRows,
        updatedRows: b.updatedRows,
        rejectedRows: b.rejectedRows,
        status: b.status,
        errorSummary: b.errorSummary,
        uploadedBy: b.uploadedBy?.name ?? "Unknown",
        createdAt: b.createdAt,
        hasSourceFile: Boolean(b.storedPath),
      })),
    });
  }

  // Download stored source workbook for a batch
  if (sp.get("batchId") && sp.get("downloadSource") === "1") {
    const batchId = Number(sp.get("batchId"));
    if (!Number.isInteger(batchId) || batchId < 1) throw new HttpError(422, "Invalid batch ID");
    const batch = await db.loanImportBatch.findUnique({ where: { id: batchId } });
    if (!batch || !batch.storedPath) throw new HttpError(404, "Source file not found");
    if (user.restricted && batch.uploadedById !== user.id) throw new HttpError(403, "Forbidden");
    const buf = await tryReadLocal(batch.storedPath);
    if (!buf) throw new HttpError(404, "Source file is no longer available on disk");
    const safeName = batch.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": batch.mimeType || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Download CSV error report for a batch
  if (sp.get("batchId") && sp.get("errorReport") === "1") {
    const batchId = Number(sp.get("batchId"));
    if (!Number.isInteger(batchId) || batchId < 1) throw new HttpError(422, "Invalid batch ID");
    const batch = await db.loanImportBatch.findUnique({ where: { id: batchId } });
    if (!batch) throw new HttpError(404, "Import batch not found");
    if (user.restricted && batch.uploadedById !== user.id) throw new HttpError(403, "Forbidden");
    const errors = await db.loanImportError.findMany({
      where: { batchId },
      orderBy: { rowNumber: "asc" },
    });
    const csv = createCsv(
      ["Row", "Employee ID", "Employee Name", "Error Details"],
      errors.map((e) => [String(e.rowNumber), e.employeeCode ?? "", e.employeeName ?? "", e.errorMessage]),
    );
    return csvResponse(csv, `loan-import-errors-${batch.batchCode}.csv`);
  }

  const templateKey = sp.get("template");
  if (templateKey && templateKey !== "1" && LOAN_TEMPLATES[templateKey]) {
    const spec = LOAN_TEMPLATES[templateKey];
    return xlsxResponse(await buildTemplateWorkbook(spec), spec.file);
  }

  // Template download: the monthly EMI register layout.
  if (req.nextUrl.searchParams.get("template") === "1") {
    const startYear = cycleParam(req.nextUrl.searchParams.get("cycle"));
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "BSC Textiles";
    workbook.created = new Date();
    addRegisterSheet(workbook, startYear, [], 50);
    addInstructionsSheet(workbook, startYear);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    return xlsxResponse(buffer, `BSC-Loan-EMI-Register-Template-${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}.xlsx`);
  }

  // Live 29-column master register JSON for screen tables, reports & statements
  if (sp.get("format") === "register-json") {
    const startYear = cycleParam(sp.get("cycle"));
    const employeeWhere = employeeWhereFor(user);
    if (sp.get("q")) {
      employeeWhere.OR = [
        { employeeCode: { contains: sp.get("q")! } },
        { fullName: { contains: sp.get("q")! } },
        { mobile: { contains: sp.get("q")! } },
      ];
    }
    const where: DbTypes.LoanWhereInput = { employee: employeeWhere };
    if (sp.get("status")) where.status = sp.get("status")!;
    if (sp.get("employeeId")) {
      const empId = Number(sp.get("employeeId"));
      if (Number.isInteger(empId) && empId > 0) where.employeeId = empId;
    }
    const loans = await db.loan.findMany({
      where,
      include: {
        employee: true,
        repayments: { orderBy: { paymentDate: "asc" } },
      },
      orderBy: [{ disbursementDate: "asc" }, { id: "asc" }],
    });
    const rows = registerRows(loans, startYear);
    const months = cycleMonths(startYear);
    const totalLoanAmt = rows.reduce((s, r) => s + r.loanAmt, 0);
    const totalEmiAmt = rows.reduce((s, r) => s + r.emiAmt, 0);
    const totalDeduction = rows.reduce(
      (s, r) => s + r.deductions.reduce<number>((a, v) => a + (typeof v === "number" ? v : 0), 0) + (r.priorRecovered ?? 0),
      0,
    );
    return json({
      startYear,
      headers: REGISTER_HEADERS,
      months,
      monthNames: REGISTER_MONTHS,
      rows,
      totals: {
        count: rows.length,
        loanAmt: totalLoanAmt,
        emiAmt: totalEmiAmt,
        deduction: totalDeduction,
        balance: totalDeduction - totalLoanAmt,
      },
    });
  }

  const p = req.nextUrl.searchParams;
  const employeeWhere = employeeWhereFor(user);
  if (p.get("q")) {
    employeeWhere.OR = [
      { employeeCode: { contains: p.get("q")! } },
      { fullName: { contains: p.get("q")! } },
      { mobile: { contains: p.get("q")! } },
    ];
  }

  const where: DbTypes.LoanWhereInput = { employee: employeeWhere };
  if (p.get("status")) where.status = p.get("status")!;
  if (p.get("loanId")) {
    const id = Number(p.get("loanId"));
    if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(422, "Invalid loan ID");
    where.id = id;
  }

  const loans = await db.loan.findMany({
    where,
    orderBy: { id: "asc" },
    include: {
      employee: { include: { department: true, designation: true, location: true } },
      installments: {
        orderBy: { number: "asc" },
        include: { allocations: { where: { repayment: { reversedAt: null } } } },
      },
      repayments: { orderBy: [{ paymentDate: "asc" }, { id: "asc" }] },
    },
  });

  const photos = await loadPhotosByEmployee(loans.map((l) => l.employee));
  const employeeFields = (l: (typeof loans)[number]) => ({
    _employeeId: l.employee.id,
    Photo: "",
    "Employee ID": l.employee.employeeCode,
    "Employee Name": l.employee.fullName,
    "Mobile Number": l.employee.mobile || NOT_AVAILABLE,
    Address: employeeAddress(l.employee as unknown as Record<string, unknown>),
    Location: l.employee.location?.name || NOT_AVAILABLE,
    "Photo Status": photos.has(l.employee.id) ? "Embedded" : "Not Available",
  });

  // Sheet 1: Loan Summary
  const summaryRows = loans.map((l) => {
    const schedule = l.installments.map((i: any) => ({
      number: i.number,
      dueDate: iso(i.dueDate),
      principal: Number(i.principal ?? 0),
      interest: Number(i.interest ?? 0),
      due: Number(i.principal ?? 0) + Number(i.interest ?? 0),
    }));
    const allocations = l.installments.flatMap((i: any) =>
      i.allocations.map((a: any) => ({
        installment: i.number,
        principal: Number(a.principal ?? 0),
        interest: Number(a.interest ?? 0),
        amount: Number(a.principal ?? 0) + Number(a.interest ?? 0),
      })),
    );
    const summary = loanSummary(schedule, allocations, today());
    const empDisplay = formatEmployeeDisplay(l.employee.fullName, l.employee.employeeCode);

    return {
      ...employeeFields(l),
      "Loan ID": l.reference,
      "Employee Display": empDisplay,
      Department: l.employee.department?.name ?? "",
      Designation: l.employee.designation?.name ?? "",
      "Loan Category": l.category,
      "Loan Purpose": l.purpose,
      "Application Date": iso(l.applicationDate),
      "Approval Date": iso(l.approvedAt),
      "Disbursement Date": iso(l.disbursementDate),
      "Loan Amount": Number(l.principal) / 100,
      "Tenure in Months": l.tenure,
      "Monthly Installment": Number(l.monthlyInstallment) / 100,
      "First Repayment Date": iso(l.firstRepaymentDate),
      "Total Repaid": summary.totalRepaid / 100,
      "Outstanding Amount": summary.outstanding / 100,
      "Pending Installments": summary.pendingInstallments,
      "Overdue Installments": summary.overdueInstallments,
      "Loan Status": l.status,
      Remarks: l.remarks ?? "",
    };
  });

  // Sheet 2: Repayment History
  const historyRows = loans.flatMap((l) => {
    const empDisplay = formatEmployeeDisplay(l.employee.fullName, l.employee.employeeCode);
    return l.repayments.map((r: any) => ({
      ...employeeFields(l),
      "Loan ID": l.reference,
      "Employee Display": empDisplay,
      "Recovery Date": iso(r.paymentDate),
      Amount: Number(r.amount ?? 0) / 100,
      "Payment Reference": r.reference,
      Status: r.reversedAt ? "REVERSED" : "POSTED",
      "Reversal Reason": r.reversalReason ?? "",
      Remarks: r.remarks ?? "",
      "Recorded At": r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt ?? ""),
    }));
  });

  // Sheet 3: Installment Schedule
  const scheduleRows = loans.flatMap((l) => {
    const empDisplay = formatEmployeeDisplay(l.employee.fullName, l.employee.employeeCode);
    return l.installments.map((inst: any) => {
      const paidPaise = inst.allocations.reduce((sum: number, a: any) => sum + Number(a.principal ?? 0) + Number(a.interest ?? 0), 0);
      return {
        ...employeeFields(l),
        "Loan ID": l.reference,
        "Employee Display": empDisplay,
        "Installment Number": inst.number,
        "Due Date": iso(inst.dueDate),
        "Principal Amount": Number(inst.principal ?? 0) / 100,
        "Paid Amount": paidPaise / 100,
        "Remaining Balance": (Number(inst.principal ?? 0) - paidPaise) / 100,
        "Installment Status": paidPaise >= Number(inst.principal ?? 0) ? "PAID" : paidPaise > 0 ? "PARTIAL" : "PENDING",
      };
    });
  });

  // Sheet 4: Rejected Applications
  const rejectedLoans = loans.filter((l) => l.status === "REJECTED");
  const rejectedRows = rejectedLoans.map((l) => {
    const empDisplay = formatEmployeeDisplay(l.employee.fullName, l.employee.employeeCode);
    return {
      ...employeeFields(l),
      "Loan ID": l.reference,
      "Employee Display": empDisplay,
      "Loan Category": l.category,
      "Loan Purpose": l.purpose,
      "Application Date": iso(l.applicationDate),
      "Requested Amount": Number(l.principal) / 100,
      "Tenure in Months": l.tenure,
      "Rejection Remarks": l.remarks ?? "Application criteria not met",
    };
  });

  const money = (header: string, width = 18) => ({ header, key: header, width, numFmt: INR });
  const loanRef = { header: "Loan Reference", key: "Loan ID", width: 22 };
  const imageSheet = { photoColumnKey: "Photo", rowHeight: 62, freezeCols: 3 };
  const sheets = [
    {
      name: "Loan Summary",
      ...imageSheet,
      columns: [
        ...employeeColumns,
        loanRef,
        { header: "Department", key: "Department", width: 18 },
        { header: "Designation", key: "Designation", width: 18 },
        { header: "Loan Category", key: "Loan Category", width: 18 },
        { header: "Loan Purpose", key: "Loan Purpose", width: 24 },
        { header: "Application Date", key: "Application Date", width: 16, numFmt: "@" },
        { header: "Disbursement Date", key: "Disbursement Date", width: 16, numFmt: "@" },
        money("Loan Amount"),
        { header: "Tenure in Months", key: "Tenure in Months", width: 14 },
        money("Monthly Installment"),
        money("Total Repaid"),
        money("Outstanding Amount", 20),
        { header: "Loan Status", key: "Loan Status", width: 16 },
      ],
      rows: summaryRows,
      photoData: photosForRows(summaryRows, photos),
    },
    {
      name: "Repayment History",
      ...imageSheet,
      columns: [
        ...employeeColumns,
        loanRef,
        { header: "Recovery Date", key: "Recovery Date", width: 16, numFmt: "@" },
        money("Amount", 16),
        { header: "Payment Reference", key: "Payment Reference", width: 22 },
        { header: "Status", key: "Status", width: 14 },
        { header: "Remarks", key: "Remarks", width: 24 },
      ],
      rows: historyRows,
      photoData: photosForRows(historyRows, photos),
    },
    {
      name: "Installment Schedule",
      ...imageSheet,
      columns: [
        ...employeeColumns,
        loanRef,
        { header: "Installment Number", key: "Installment Number", width: 14 },
        { header: "Due Date", key: "Due Date", width: 16, numFmt: "@" },
        money("Principal Amount"),
        money("Paid Amount"),
        money("Remaining Balance"),
        { header: "Installment Status", key: "Installment Status", width: 18 },
      ],
      rows: scheduleRows,
      photoData: photosForRows(scheduleRows, photos),
    },
    {
      name: "Rejected Applications",
      ...imageSheet,
      columns: [
        ...employeeColumns,
        loanRef,
        { header: "Loan Category", key: "Loan Category", width: 18 },
        money("Requested Amount"),
        { header: "Tenure in Months", key: "Tenure in Months", width: 14 },
        { header: "Rejection Remarks", key: "Rejection Remarks", width: 30 },
      ],
      rows: rejectedRows,
      photoData: photosForRows(rejectedRows, photos),
    },
  ];

  const startYear = cycleParam(p.get("cycle"));
  const register = registerRows(loans, startYear);

  return xlsxResponse(
    await createWorkbook(sheets, {
      title: "BSC Textiles HRMS — Complete Loan Register & Financial Repayment History",
      company: "BSC Textiles",
      before: (workbook) => addRegisterSheet(workbook, startYear, register),
    }),
    `BSC-Loan-Register-${today()}.xlsx`,
  );
});

async function loadWorkbookFromFile(file: File, buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".csv") || file.type === "text/csv") {
    await workbook.csv.read(Readable.from(buffer));
    return workbook;
  }
  await workbook.xlsx.load(buffer as never);
  return workbook;
}

async function storeImportSourceFile(file: File, buffer: Buffer): Promise<string> {
  const ext = path.extname(file.name).toLowerCase().replace(/[^a-z0-9.]/g, "") || ".xlsx";
  const relDir = "loans/imports";
  const dir = path.join(STORAGE_ROOT, relDir);
  await fs.mkdir(dir, { recursive: true });
  const filename = `${Date.now()}-${crypto.randomUUID()}${ext}`;
  await fs.writeFile(path.join(dir, filename), buffer, { mode: 0o600 });
  return `${relDir}/${filename}`;
}

export const POST = handler(async (req) => {
  const user = await requireApiUser("loans.repay");
  const form = await req.formData();
  const rawFiles = [...form.getAll("files"), form.get("file")].filter(
    (entry): entry is File => entry instanceof File && entry.size > 0,
  );
  // Deduplicate if both "file" and "files" were not sent, or keep all uploaded files
  if (rawFiles.length === 0) {
    throw new HttpError(422, "Select one or more Excel (.xlsx, .xls) or CSV files up to 15 MB each");
  }
  for (const f of rawFiles) {
    if (f.size > 15 * 1024 * 1024) {
      throw new HttpError(422, `File '${f.name}' exceeds the 15 MB limit`);
    }
  }

  const commit = form.get("commit") === "true";
  const cycleField = String(form.get("cycle") ?? "").trim();
  const columnMappingRaw = form.get("columnMapping");
  let columnMapping: Record<string, string> | null = null;
  if (typeof columnMappingRaw === "string" && columnMappingRaw.trim()) {
    try {
      columnMapping = JSON.parse(columnMappingRaw) as Record<string, string>;
    } catch {
      throw new HttpError(422, "Invalid columnMapping JSON");
    }
  }

  type FileSummary = {
    fileName: string;
    fileSize: number;
    sheetName: string;
    cycle: number;
    notices: string[];
    detectedMonths: { key: string; label: string }[];
    skippedSummaryRows: number;
    totalRows: number;
    validRows: number;
    invalidRows: number;
    importedRows: number;
    updatedRows: number;
    batchId?: number;
    batchCode?: string;
    results: RegisterImportResult[];
  };

  // Helper to extract headers & sample rows when a file has a non-standard format
  const inspectNonStandardSheet = (ws: ExcelJS.Worksheet) => {
    const headerRow = ws.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell((cell, col) => {
      const txt = String(cell.value ?? "").trim();
      headers[col - 1] = txt || `Column ${col}`;
    });
    const sampleRows: string[][] = [];
    for (let r = 2; r <= Math.min(6, ws.rowCount); r++) {
      const row = ws.getRow(r);
      const vals: string[] = [];
      for (let c = 1; c <= headers.length; c++) {
        vals.push(String(row.getCell(c).value ?? "").trim());
      }
      if (vals.some(Boolean)) sampleRows.push(vals);
    }
    return { headers: headers.filter(Boolean), sampleRows };
  };

  // Helper to apply user-supplied column mapping onto a temporary worksheet
  const applyColumnMappingToSheet = (sourceWs: ExcelJS.Worksheet, mapping: Record<string, string>): ExcelJS.Worksheet => {
    const tmpWb = new ExcelJS.Workbook();
    const mappedWs = tmpWb.addWorksheet(sourceWs.name);
    const srcHeaderMap = new Map<number, string>();
    sourceWs.getRow(1).eachCell((cell, c) => {
      const h = String(cell.value ?? "").trim();
      if (h && mapping[h]) srcHeaderMap.set(c, mapping[h]);
    });
    const targetHeaders = [...REGISTER_HEADERS];
    mappedWs.addRow(targetHeaders);
    for (let r = 2; r <= sourceWs.rowCount; r++) {
      const srcRow = sourceWs.getRow(r);
      const outRow: unknown[] = new Array(targetHeaders.length).fill(null);
      let hasVal = false;
      srcRow.eachCell((cell, c) => {
        const targetName = srcHeaderMap.get(c);
        if (!targetName) return;
        const idx = targetHeaders.indexOf(targetName as (typeof REGISTER_HEADERS)[number]);
        if (idx >= 0) {
          outRow[idx] = cell.value;
          if (cell.value !== null && cell.value !== undefined && String(cell.value).trim() !== "") hasVal = true;
        }
      });
      if (hasVal) mappedWs.addRow(outRow);
    }
    return mappedWs;
  };

  // If a single non-register file is uploaded, check for legacy template or return column-mapping prompt
  if (rawFiles.length === 1) {
    const file = rawFiles[0];
    const buffer = Buffer.from(await file.arrayBuffer());
    let workbook: ExcelJS.Workbook;
    try {
      workbook = await loadWorkbookFromFile(file, buffer);
    } catch {
      throw new HttpError(422, `Invalid spreadsheet '${file.name}'. Please upload a valid .xlsx or .csv file.`);
    }
    const hasRegister = workbook.worksheets.some((ws) => findRegisterHeader(ws));
    if (!hasRegister && !columnMapping) {
      const firstWs = workbook.worksheets[0];
      const headerTexts: string[] = [];
      firstWs?.getRow(1).eachCell((cell) => headerTexts.push(String(cell.value ?? "").trim().toLowerCase()));
      const isLegacyRecovery = headerTexts.includes("actual recovered amount") || headerTexts.includes("loan id");
      if (isLegacyRecovery) {
        return handleLegacyTemplateImport(workbook, file, commit, user);
      }
      if (firstWs) {
        const { headers: foundHeaders, sampleRows } = inspectNonStandardSheet(firstWs);
        return json({
          needsColumnMapping: true,
          fileName: file.name,
          sheetName: firstWs.name,
          headers: foundHeaders,
          sampleRows,
          expectedColumns: REGISTER_HEADERS,
        });
      }
    }
  }

  const fileSummaries: FileSummary[] = [];
  const allResults: Array<RegisterImportResult & { fileName: string }> = [];
  const allNotices = new Set<string>();
  const detectedMonthsMap = new Map<string, string>();
  let totalSkippedSummaryRows = 0;
  let lastCycle = cycleParam(cycleField || null);

  for (const file of rawFiles) {
    const buffer = Buffer.from(await file.arrayBuffer());
    let workbook: ExcelJS.Workbook;
    try {
      workbook = await loadWorkbookFromFile(file, buffer);
    } catch {
      throw new HttpError(422, `Invalid spreadsheet '${file.name}'. Please upload a valid .xlsx or .csv file.`);
    }

    let registerSheets = workbook.worksheets.filter((ws) => findRegisterHeader(ws));
    if (registerSheets.length === 0 && columnMapping && workbook.worksheets[0]) {
      registerSheets = [applyColumnMappingToSheet(workbook.worksheets[0], columnMapping)];
    }
    if (registerSheets.length === 0) {
      const firstWs = workbook.worksheets[0];
      if (firstWs) {
        const { headers: foundHeaders, sampleRows } = inspectNonStandardSheet(firstWs);
        return json({
          needsColumnMapping: true,
          fileName: file.name,
          sheetName: firstWs.name,
          headers: foundHeaders,
          sampleRows,
          expectedColumns: REGISTER_HEADERS,
        });
      }
      throw new HttpError(
        422,
        `Workbook '${file.name}' does not contain a recognised Loan / EMI Register header row (MONTHS / MONTH, EMP NO, NAME, LOAN AMT, EMI AMT).`,
      );
    }

    for (const registerSheet of registerSheets) {
      if (registerSheet.rowCount > 2505) {
        throw new HttpError(422, `Sheet '${registerSheet.name}' in '${file.name}' has more than 2,500 rows; split it into smaller batches.`);
      }

      const startYear = parseRegisterSheetName(registerSheet.name) ?? cycleParam(cycleField || null);
      lastCycle = startYear;
      const report = await importRegisterSheetDetailed({
        sheet: registerSheet,
        startYear,
        user,
        commit,
        today: today(),
      });

      report.notices.forEach((n) => allNotices.add(n));
      report.detectedMonths.forEach((m) => detectedMonthsMap.set(m.key, m.label));
      totalSkippedSummaryRows += report.skippedSummaryRows;

      const validCount = report.results.filter((r) => r.valid).length;
      const invalidCount = report.results.filter((r) => !r.valid).length;
      const importedCount = commit ? report.results.filter((r) => r.saved && r.isNewLoan).length : 0;
      const updatedCount = commit ? report.results.filter((r) => r.saved && !r.isNewLoan).length : 0;

      let batchId: number | undefined;
      let batchCode: string | undefined;
      if (commit) {
        const storedPath = await storeImportSourceFile(file, buffer).catch(() => null);
        batchCode = `IMP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
        const status = invalidCount === 0 ? "COMPLETED" : validCount > 0 ? "PARTIAL" : "FAILED";
        const batch = await db.loanImportBatch.create({
          data: {
            batchCode,
            // Required by the loan_import_batches layout from 011_loan_enhancements.
            batchName: `EMI register ${startYear}-${String(startYear + 1).slice(-2)} (${batchCode})`.slice(0, 100),
            importType: "EMI_REGISTER",
            fileName: file.name.slice(0, 255),
            storedPath,
            fileSize: file.size,
            mimeType: file.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            sheetName: report.sheetName.slice(0, 120),
            cycleStartYear: startYear,
            totalRows: report.results.length,
            validRows: validCount,
            importedRows: importedCount,
            updatedRows: updatedCount,
            rejectedRows: invalidCount,
            status,
            errorSummary:
              invalidCount > 0
                ? report.results
                  .filter((r) => !r.valid)
                  .slice(0, 5)
                  .map((r) => `Row ${r.row}: ${r.error}`)
                  .join(" | ")
                : null,
            resultsJson: report.results.slice(0, 500),
            uploadedById: user.id,
          },
        });
        batchId = batch.id;
        const errRows = report.results.filter((r) => !r.valid);
        if (errRows.length > 0) {
          await db.loanImportError.createMany({
            data: errRows.map((r) => ({
              batchId: batch.id,
              rowNumber: r.row,
              employeeCode: r.employeeCode ?? null,
              employeeName: r.employeeName ?? null,
              errorMessage: r.error ?? "Validation error",
              rawRowJson: r,
            })),
          });
        }
      }

      fileSummaries.push({
        fileName: file.name,
        fileSize: file.size,
        sheetName: report.sheetName,
        cycle: startYear,
        notices: report.notices,
        detectedMonths: report.detectedMonths,
        skippedSummaryRows: report.skippedSummaryRows,
        totalRows: report.results.length,
        validRows: validCount,
        invalidRows: invalidCount,
        importedRows: importedCount,
        updatedRows: updatedCount,
        batchId,
        batchCode,
        results: report.results,
      });

      for (const r of report.results) {
        allResults.push({ ...r, fileName: file.name });
      }
    }
  }

  if (commit) {
    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: "LOAN_EXCEL_IMPORT",
      entity: "loan_import_batch",
      details: `Imported ${fileSummaries.length} file(s): ${allResults.filter((r) => r.saved).length} saved, ${allResults.filter((r) => !r.valid).length} rejected`,
      ip: clientIp(req),
    });
    broadcast("LOAN_UPDATED", { files: fileSummaries.length });
    broadcast("METRICS_UPDATED", {});
  }

  const totalLoanAmt = allResults.reduce((s, r) => s + (r.loanAmount ?? 0), 0);
  const totalDeduction = allResults.reduce((s, r) => s + (r.totalDeduction ?? 0), 0);

  return json({
    mode: commit ? "commit" : "preview",
    format: "emi-register",
    cycle: lastCycle,
    notices: [...allNotices],
    detectedMonths: [...detectedMonthsMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, label]) => ({ key, label })),
    skippedSummaryRows: totalSkippedSummaryRows,
    totals: {
      loanAmount: totalLoanAmt,
      deduction: totalDeduction,
      balance: totalDeduction - totalLoanAmt,
    },
    files: fileSummaries,
    batchIds: fileSummaries.map((f) => f.batchId).filter(Boolean),
    totalRows: allResults.length,
    validRows: allResults.filter((r) => r.valid).length,
    invalidRows: allResults.filter((r) => !r.valid).length,
    results: allResults,
  });
});

async function handleLegacyTemplateImport(
  workbook: ExcelJS.Workbook,
  _file: File,
  commit: boolean,
  user: Awaited<ReturnType<typeof requireApiUser>>,
) {
  const sheet =
    workbook.getWorksheet("Loan Recovery Template") ??
    workbook.getWorksheet("Monthly Recovery") ??
    workbook.getWorksheet("Loan Register") ??
    workbook.worksheets[0];

  if (!sheet || sheet.rowCount > 1005) {
    throw new HttpError(422, "Import supports up to 1,000 rows");
  }

  let headerRow = 0;
  for (let row = 1; row <= Math.min(5, sheet.rowCount); row++) {
    if (sheet.getRow(row).values && sheet.getRow(row).getCell(1).text.trim().toLowerCase().includes("loan id")) {
      headerRow = row;
      break;
    }
  }

  if (!headerRow) {
    throw new HttpError(422, "Use the BSC loan EMI register template (MONTH, EMP NO, NAME, LOAN AMT, EMI AMT, NOV … OCT)");
  }

  const keys = new Map<string, number>();
  sheet.getRow(headerRow).eachCell((cell, index) => keys.set(cell.text.trim(), index));

  const required = ["Loan ID", "Employee ID", "Employee Name", "Actual Recovered Amount", "Recovery Date", "Payment Reference"];
  for (const reqKey of required) {
    if (!keys.has(reqKey)) {
      throw new HttpError(422, `Required template column '${reqKey}' is missing`);
    }
  }

  const results = [];
  const seen = new Set<string>();
  const previewTotals = new Map<number, bigint>();

  for (let index = headerRow + 1; index <= sheet.rowCount; index++) {
    const row = sheet.getRow(index);
    if (!row.hasValues) continue;

    try {
      const get = (key: string) => importCellText(row.getCell(keys.get(key)!).value);
      const reference = get("Loan ID");
      const employeeCode = get("Employee ID");
      const name = get("Employee Name");
      const phone = keys.has("Mobile Number") ? get("Mobile Number") : "";
      const paymentRef = get("Payment Reference");

      if (!paymentRef || paymentRef.length > 100) {
        throw new Error("Payment reference is required and must be unique");
      }

      const key = `${reference}|${paymentRef}`;
      if (seen.has(key)) throw new Error("Duplicate transaction reference in this workbook");
      seen.add(key);

      const amount = parseMoney(get("Actual Recovered Amount"));
      if (amount <= 0 || amount > 100000000000) throw new Error("Invalid recovered amount");

      const date = get("Recovery Date");
      calendarDate(date);

      const loan = await db.loan.findUnique({
        where: { reference },
        include: { employee: { select: { id: true, employeeCode: true, fullName: true, mobile: true } } },
      });

      if (!loan) throw new Error(`Loan reference '${reference}' not found`);
      await assertEmployeeIdInScope(user, loan.employee.id);

      if (!employeeMatches(loan.employee, { employeeCode, name, phone })) {
        throw new Error(`Employee ID (${employeeCode}) or name does not match the loan record`);
      }

      if (loan.status !== "ACTIVE") {
        throw new Error(`Loan is in status '${loan.status}', only ACTIVE loans accept repayments`);
      }

      if (!loan.disbursementDate || calendarDate(date) < loan.disbursementDate) {
        throw new Error("Recovery date precedes disbursement date");
      }

      if (
        await db.loanRepayment.findUnique({
          where: { loanId_reference: { loanId: loan.id, reference: paymentRef } },
        })
      ) {
        throw new Error(`Payment reference '${paymentRef}' is already recorded`);
      }

      const paid = await db.loanRepayment.aggregate({
        where: { loanId: loan.id, reversedAt: null },
        _sum: { amount: true },
      });

      const remainingPrincipal = BigInt(loan.principal) - BigInt(paid._sum.amount ?? 0) - (commit ? 0n : previewTotals.get(loan.id) ?? 0n);
      if (BigInt(amount) > remainingPrincipal) {
        throw new Error(`Recovery (₹${amount / 100}) exceeds outstanding balance (₹${Number(remainingPrincipal) / 100})`);
      }

      if (!commit) {
        previewTotals.set(loan.id, (previewTotals.get(loan.id) ?? 0n) + BigInt(amount));
      }

      const payment = commit
        ? await recordRepayment({
          loanId: loan.id,
          actorId: user.id,
          amount,
          date,
          reference: paymentRef,
          remarks: keys.has("Remarks") ? get("Remarks") : undefined,
        })
        : null;

      results.push({
        row: index,
        valid: true,
        saved: commit,
        employeeCode,
        employeeName: name,
        loanReference: reference,
        amount: amount / 100,
        paymentReference: paymentRef,
        repaymentId: payment?.repaymentId,
      });
    } catch (error: any) {
      results.push({
        row: index,
        valid: false,
        saved: false,
        error: error instanceof HttpError ? error.message : error?.message || "Invalid row data",
      });
    }
  }

  return json({
    mode: commit ? "commit" : "preview",
    totalRows: results.length,
    validRows: results.filter((r) => r.valid).length,
    invalidRows: results.filter((r) => !r.valid).length,
    results,
  });
}

function addInstructionsSheet(workbook: ExcelJS.Workbook, startYear: number) {
  const sheet = workbook.addWorksheet("Instructions");
  sheet.getColumn(1).width = 110;
  const yy = (y: number) => String(y % 100).padStart(2, "0");
  const lines = [
    `BSC Textiles — Loan EMI Register (Nov-${yy(startYear)} to Oct-${yy(startYear + 1)})`,
    "",
    "MONTH: the month the loan was given, for example Feb-26.",
    "EMP NO and NAME: must match the employee record exactly (name is not case-sensitive).",
    "LOAN AMT: total loan amount in rupees. EMI AMT: monthly deduction in rupees.",
    `NOV … OCT: amount deducted from salary in that month (NOV/DEC = ${startYear}, JAN–OCT = ${startYear + 1}). Leave blank when nothing was deducted.`,
    "DEDUCTION and BALANCE are calculated automatically; do not type in them.",
    "REMARKS: optional note.",
    "",
    "On import, a row with no matching loan creates a new disbursed loan; existing deductions are recognised and never recorded twice.",
    "Re-importing the same sheet after adding a month records only the new month.",
    "Keep the sheet name unchanged: it tells the system which year the month columns belong to.",
  ];
  lines.forEach((text, i) => {
    const cell = sheet.getCell(i + 1, 1);
    cell.value = text;
    if (i === 0) cell.font = { bold: true, size: 14 };
  });
}
