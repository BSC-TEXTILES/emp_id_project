import { importCellText, employeeMatches } from "../../lib/loans/import-validation";
import ExcelJS from "exceljs";
import type { DbTypes } from "../../database/types";
import { db } from "../../lib/db";
import { handler, requireApiUser, json, HttpError } from "../../lib/http";
import { employeeWhereFor, assertEmployeeIdInScope } from "../../lib/scope";
import { createWorkbook, xlsxResponse } from "../../lib/exports/xlsx";
import { parseMoney, calendarDate, loanSummary } from "../../lib/loans/accounting";
import { recordRepayment } from "../../lib/loans/service";
import { formatEmployeeDisplay } from "../../lib/employee-code";
import { composeAddress, readAddress } from "../../lib/address";
import { tryReadLocal } from "../../lib/storage";
import {
  addRegisterSheet,
  currentCycleStartYear,
  findRegisterHeader,
  parseRegisterSheetName,
  registerRows,
} from "../../lib/loans/emi-register";
import { importRegisterSheet } from "../../lib/loans/register-import";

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

export const GET = handler(async (req) => {
  const user = await requireApiUser("loans.export");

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
      principal: Number(i.principal),
      interest: Number(i.interest),
      due: Number(i.principal + i.interest),
    }));
    const allocations = l.installments.flatMap((i: any) =>
      i.allocations.map((a: any) => ({
        installment: i.number,
        principal: Number(a.principal),
        interest: Number(a.interest),
        amount: Number(a.principal + a.interest),
      })),
    );
    const summary = loanSummary(schedule, allocations, today());
    const empDisplay = formatEmployeeDisplay(l.employee.fullName, l.employee.employeeCode);

    return {
      ...employeeFields(l),
      "Loan ID": l.reference,
      "Employee Display": empDisplay,
      "Employee ID": l.employee.employeeCode,
      "Employee Name": l.employee.fullName,
      "Mobile Number": l.employee.mobile || NOT_AVAILABLE,
      Department: l.employee.department?.name ?? "",
      Designation: l.employee.designation?.name ?? "",
      Location: l.employee.location?.name || NOT_AVAILABLE,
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
      "Employee ID": l.employee.employeeCode,
      "Employee Name": l.employee.fullName,
      "Recovery Date": iso(r.paymentDate),
      Amount: Number(r.amount) / 100,
      "Payment Reference": r.reference,
      Status: r.reversedAt ? "REVERSED" : "POSTED",
      "Reversal Reason": r.reversalReason ?? "",
      Remarks: r.remarks ?? "",
      "Recorded At": r.createdAt.toISOString(),
    }));
  });

  // Sheet 3: Installment Schedule
  const scheduleRows = loans.flatMap((l) => {
    const empDisplay = formatEmployeeDisplay(l.employee.fullName, l.employee.employeeCode);
    return l.installments.map((inst: any) => {
      const paidPaise = inst.allocations.reduce((sum: any, a: any) => sum + Number(a.principal + a.interest), 0);
      return {
        ...employeeFields(l),
      "Loan ID": l.reference,
        "Employee Display": empDisplay,
        "Employee ID": l.employee.employeeCode,
        "Employee Name": l.employee.fullName,
        "Installment Number": inst.number,
        "Due Date": iso(inst.dueDate),
        "Principal Amount": Number(inst.principal) / 100,
        "Paid Amount": paidPaise / 100,
        "Remaining Balance": (Number(inst.principal) - paidPaise) / 100,
        "Installment Status": paidPaise >= Number(inst.principal) ? "PAID" : paidPaise > 0 ? "PARTIAL" : "PENDING",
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
      "Employee ID": l.employee.employeeCode,
      "Employee Name": l.employee.fullName,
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

export const POST = handler(async (req) => {
  const user = await requireApiUser("loans.repay");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > 15 * 1024 * 1024) {
    throw new HttpError(422, "Select an XLSX workbook up to 15 MB");
  }

  const commit = form.get("commit") === "true";
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()) as never);
  } catch {
    throw new HttpError(422, "Invalid XLSX workbook");
  }

  // Monthly EMI register (MONTH | EMP NO | NAME | LOAN AMT | EMI AMT | NOV … OCT | …).
  const registerSheet = workbook.worksheets.find((ws) => findRegisterHeader(ws));
  if (registerSheet) {
    if (registerSheet.rowCount > 2005) throw new HttpError(422, "Import supports up to 2,000 rows");
    const cycleField = String(form.get("cycle") ?? "").trim();
    const startYear = parseRegisterSheetName(registerSheet.name) ?? cycleParam(cycleField || null);
    const results = await importRegisterSheet({ sheet: registerSheet, startYear, user, commit, today: today() });
    return json({
      mode: commit ? "commit" : "preview",
      format: "emi-register",
      cycle: startYear,
      totalRows: results.length,
      validRows: results.filter((r) => r.valid).length,
      invalidRows: results.filter((r) => !r.valid).length,
      results,
    });
  }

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
});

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
