import ExcelJS from "exceljs";
import { z } from "zod";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { ensureDbSynced } from "../../lib/db";
import { xlsxResponse } from "../../lib/exports/xlsx";
import { listImports, previewImport } from "../../lib/loans/recovery/import-service";
import { FIELDS, MAX_FILE_BYTES, type Field } from "../../lib/loans/recovery/spreadsheet";
import { loadLoanSettings, monthLabel, todayIst } from "../../lib/loans/recovery/common";
import { loadPortfolio } from "../../lib/loans/recovery/queries";
import { loanPosition, periodKey } from "../../lib/loans/recovery/engine";
import type { SessionUser } from "../../lib/auth";
import { PERM, intParam, ip } from "./_shared";

export const GET = handler(async (req) => {
  const user = await requireApiUser(PERM.view);
  await ensureDbSynced().catch(() => undefined);
  if (req.nextUrl.searchParams.get("template") === "1") {
    const today = todayIst();
    const year = intParam(req, "year", { min: 2000, max: 2100 }) ?? Number(today.slice(0, 4));
    const month = intParam(req, "month", { min: 1, max: 12 }) ?? Number(today.slice(5, 7));
    const buffer = await monthlyTemplate(user, year, month);
    return xlsxResponse(buffer, `Loan-Recovery-${periodKey(year, month)}.xlsx`);
  }
  return json(await listImports(intParam(req, "page", { min: 1 }) ?? 1, intParam(req, "pageSize", { min: 1, max: 100 }) ?? 20));
});

const mappingSchema = z.record(z.string(), z.string().max(120)).optional();

export const POST = handler(async (req) => {
  const user = await requireApiUser(PERM.import);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new HttpError(422, "Choose an Excel file (.xlsx or .xls) to upload");
  if (file.size > MAX_FILE_BYTES) throw new HttpError(422, "The file is larger than 15 MB");
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new HttpError(422, "Only .xlsx, .xls and .csv files are accepted");
  const year = Number(form.get("year"));
  const month = Number(form.get("month"));
  let manual: Partial<Record<Field, string>> | undefined;
  const rawMapping = form.get("mapping");
  if (typeof rawMapping === "string" && rawMapping.trim()) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawMapping);
    } catch {
      throw new HttpError(422, "Invalid column mapping");
    }
    const parsed = mappingSchema.parse(parsedJson) ?? {};
    manual = Object.fromEntries(Object.entries(parsed).filter(([k, v]) => FIELDS.includes(k as Field) && v)) as Partial<Record<Field, string>>;
  }
  const sheetName = typeof form.get("sheet") === "string" && String(form.get("sheet")).trim() ? String(form.get("sheet")).slice(0, 120) : null;
  const buffer = Buffer.from(await file.arrayBuffer());
  const detail = await previewImport({ buffer, fileName: file.name, year, month, manualMapping: manual, sheetName, user, ip: ip(req) });
  return json(detail, { status: 201 });
});

/** The standard monthly sheet, pre-filled with every active loan the user can see. */
async function monthlyTemplate(user: SessionUser, year: number, month: number): Promise<Buffer> {
  const settings = await loadLoanSettings();
  const today = todayIst();
  const { loans, states } = await loadPortfolio(user, { statuses: ["ACTIVE"] }, settings, today);
  const key = periodKey(year, month);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(`Recovery ${key}`, { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  const columns = [
    ["EMP ID", 16], ["EMPLOYEE NAME", 24], ["MOBILE", 14], ["LOAN REF", 16], ["MONTH", 10], ["LOAN AMOUNT", 13], ["EMI", 11],
    ["AMOUNT DUE", 12], ["PRINCIPAL RECOVERED", 14], ["INTEREST RECOVERED", 14], ["TOTAL RECOVERED", 14], ["RECOVERY DATE", 14], ["REMARKS", 24],
  ] as const;
  sheet.columns = columns.map(([header, width]) => ({ header, key: header, width }));
  const head = sheet.getRow(1);
  head.height = 30;
  head.eachCell((cell, col) => {
    const input = col >= 9 && col <= 13;
    cell.font = { bold: true, color: { argb: input ? "FF000000" : "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: input ? "FFFFE699" : "FF1E3A8A" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  const rows = loans
    .map((l) => {
      const s = states.get(l.loanId)!;
      const pos = loanPosition({ principal: s.principal, emi: s.emi, schedule: s.schedule, allocations: s.allocations, today, graceDays: settings.overdueGraceDays });
      const due = pos.installments.filter((i) => i.dueDate.slice(0, 7) <= key && i.remaining > 0).reduce((sum, i) => sum + i.remaining, 0);
      return { l, due };
    })
    .sort((a, b) => a.l.employee.employeeCode.localeCompare(b.l.employee.employeeCode));
  for (const { l, due } of rows) {
    const row = sheet.addRow({
      "EMP ID": l.employee.employeeCode,
      "EMPLOYEE NAME": l.employee.fullName,
      MOBILE: l.employee.mobile,
      "LOAN REF": l.reference,
      MONTH: monthLabel(year, month),
      "LOAN AMOUNT": l.position.principal / 100,
      EMI: l.position.emi / 100,
      "AMOUNT DUE": due / 100,
    });
    for (const c of [6, 7, 8, 9, 10, 11]) row.getCell(c).numFmt = "#,##0.00";
    row.getCell(12).numFmt = "dd-mm-yyyy";
  }
  const help = workbook.addWorksheet("Instructions");
  help.getColumn(1).width = 120;
  [
    `Monthly loan recovery sheet — ${monthLabel(year, month)}`,
    "",
    "1. Fill the yellow columns for every employee. Do not change EMP ID: it is how the system finds the employee.",
    "2. Enter TOTAL RECOVERED for the amount deducted this month. Enter 0 when nothing was deducted (missed payment).",
    "3. If the deduction has separate principal and interest, fill PRINCIPAL RECOVERED and INTEREST RECOVERED; TOTAL RECOVERED must then equal their sum (or be left blank).",
    "4. With only TOTAL RECOVERED, the amount is split by the loan schedule (interest first). Interest-free loans take it all as principal.",
    "5. RECOVERY DATE is optional (default: last day of the month). Use DD-MM-YYYY.",
    "6. To add a new loan, add a row with EMP ID, LOAN AMOUNT, EMI (or TENURE) and optionally DISBURSEMENT DATE and BALANCE.",
    "7. Upload in Loan Management → Monthly Excel Import, review the preview and confirm. Rows with errors are not imported.",
    "8. Uploading the same file twice is blocked, and a month already recorded for a loan is never deducted again.",
    "",
    "AMOUNT DUE, LOAN AMOUNT and EMI are filled from the system for reference.",
  ].forEach((text, i) => {
    const cell = help.getCell(i + 1, 1);
    cell.value = text;
    if (i === 0) cell.font = { bold: true, size: 13 };
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
