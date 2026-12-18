/**
 * Lunch amount Excel import: upload → preview (nothing written to lunch_records)
 * → optional corrections / column re-mapping → confirm (one transaction).
 *
 * Safety rules:
 *  - Employee ID is the matching key; employees are never created or changed.
 *  - Rows matching an existing record are never overwritten unless the person
 *    confirming chose "update matching records"; blank cells keep stored values.
 *  - The commit re-validates every row against the live database inside the
 *    transaction. If anything changed since the preview, nothing is written and
 *    the refreshed preview is returned for review.
 *  - Any failure rolls the whole import back: no partial imports.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { query, execute, withTransaction } from "../../database/connection";
import type { SessionUser } from "../auth";
import { HttpError } from "../http";
import { STORAGE_ROOT } from "../storage";
import { broadcast } from "../realtime";
import { inspectActiveContent } from "../security/file-validator";
import { loadWorkbook, compactEmployeeCode, type LoadedSheet, type LoadedWorkbook } from "../loans/recovery/spreadsheet";
import { employeeScopeSql, ledgerEvent, loadLunchSettings, num, numOrNull, parseJsonColumn, todayIst, writeLunchAudit, type Executor } from "./common";
import { IMPORT_FIELD_LABELS, LUNCH_PERM, periodLabel, type LunchSettings, type RecordStatus } from "./constants";
import {
  autoMapHeaders,
  countPlans,
  detectHeaderRow,
  existingKey,
  extractRows,
  firstNonEmptyRow,
  inputFields,
  manualMapping,
  mappingProblems,
  mergeIntoExisting,
  validateRows,
  type ColumnMapping,
  type EmployeeRef,
  type ExistingRecord,
  type MapKey,
  type RowInput,
  type RowPlan,
  type ValidationContext,
} from "./parse";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXT = /\.(xlsx|xls|csv)$/i;

type Row = Record<string, unknown>;
type Period = { year: number; month: number };

type StoredMapping = {
  headerIndex: number;
  sheetName: string;
  mapping: ColumnMapping;
  manual: boolean;
  defaultPeriod: Period | null;
  unmatched: string[];
  informational: string[];
  sheets: string[];
};

type StoredNotices = { notices: string[]; problems: string[] };

// ---------------------------------------------------------------------------
// File handling
// ---------------------------------------------------------------------------

/** Checks name, size, that the content matches the extension and has no active content. */
export function assertSpreadsheetFile(fileName: string, buffer: Buffer) {
  if (!buffer.length) throw new HttpError(422, "The file is empty");
  if (buffer.length > MAX_FILE_BYTES) throw new HttpError(413, `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`);
  if (!ALLOWED_EXT.test(fileName)) throw new HttpError(422, "Only Excel (.xlsx, .xls) and .csv files can be imported");
  const ext = fileName.toLowerCase().split(".").pop();
  const zip = buffer[0] === 0x50 && buffer[1] === 0x4b;
  const ole = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  if (ext === "xlsx" && !zip) throw new HttpError(422, "This .xlsx file is not a valid Excel workbook");
  if (ext === "xls" && !ole && !zip) throw new HttpError(422, "This .xls file is not a valid Excel workbook");
  if (ext === "csv" && (zip || ole || buffer.subarray(0, 8192).includes(0))) throw new HttpError(422, "This .csv file is not plain text");
  const check = inspectActiveContent(buffer, zip ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv");
  if (!check.safe) throw new HttpError(422, `The file was rejected for security reasons: ${check.reason}`);
}

const sha256 = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

async function storeFile(code: string, buffer: Buffer, format: string): Promise<string> {
  const relDir = "lunch/imports";
  await fs.mkdir(path.join(STORAGE_ROOT, relDir), { recursive: true });
  const name = `${code}.${format.toLowerCase()}`;
  await fs.writeFile(path.join(STORAGE_ROOT, relDir, name), buffer, { mode: 0o600 });
  return `${relDir}/${name}`;
}

async function readFile(relative: string | null): Promise<Buffer> {
  if (!relative) throw new HttpError(409, "The uploaded file is no longer available; upload it again");
  const root = path.resolve(STORAGE_ROOT);
  const absolute = path.resolve(root, relative);
  if (!absolute.startsWith(root + path.sep)) throw new HttpError(400, "Invalid stored file path");
  try {
    return await fs.readFile(absolute);
  } catch {
    throw new HttpError(409, "The uploaded file is no longer available; upload it again");
  }
}

function importCode(): string {
  const d = new Date();
  const stamp = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  return `LUNCH-${stamp}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

// ---------------------------------------------------------------------------
// Validation context from the database
// ---------------------------------------------------------------------------

async function loadContext(user: SessionUser, inputs: RowInput[], settings: LunchSettings, defaultPeriod: Period | null, conn?: Executor): Promise<ValidationContext> {
  const codes = [...new Set(inputs.map((i) => i.employeeCode?.trim().toUpperCase()).filter((c): c is string => !!c))];
  const compactCodes = [...new Set(codes.map(compactEmployeeCode))];
  const employees = new Map<string, EmployeeRef>();
  if (codes.length) {
    const scope = employeeScopeSql(user, "e");
    const rows = await query<Row[]>(
      `SELECT e.id, e.employeeCode, e.fullName, e.locationId, e.statusCode, (${scope.sql}) AS inScope FROM employees e
        WHERE UPPER(e.employeeCode) IN (?) OR REGEXP_REPLACE(UPPER(e.employeeCode), '[^A-Z0-9]', '') IN (?)`,
      [...scope.params, codes, compactCodes],
      conn,
    );
    for (const r of rows) {
      const key = compactEmployeeCode(String(r.employeeCode));
      // Exact code wins over a separator-insensitive collision.
      if (employees.has(key) && !codes.includes(String(r.employeeCode).toUpperCase())) continue;
      employees.set(key, {
        id: num(r.id),
        employeeCode: String(r.employeeCode),
        fullName: String(r.fullName),
        locationId: numOrNull(r.locationId),
        statusCode: String(r.statusCode),
        inScope: Boolean(num(r.inScope)),
      });
    }
  }
  const locations = (await query<Row[]>("SELECT id, code, name FROM locations", [], conn)).map((l) => ({ id: num(l.id), code: String(l.code), name: String(l.name) }));
  const existing = new Map<string, ExistingRecord>();
  const ids = [...new Set([...employees.values()].map((e) => e.id))];
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await query<Row[]>(
      `SELECT id, version, employeeId, periodYear, periodMonth, locationId, lunchAmount, eligibleDays, amountPaid, remarks,
              DATE_FORMAT(recordDate, '%Y-%m-%d') AS recordDate, status, extraData
         FROM lunch_records WHERE deletedAt IS NULL AND employeeId IN (?)${conn ? " FOR UPDATE" : ""}`,
      [ids.slice(i, i + 1000)],
      conn,
    );
    for (const r of rows) {
      existing.set(existingKey(num(r.employeeId), num(r.periodYear), num(r.periodMonth)), {
        id: num(r.id),
        version: num(r.version),
        locationId: numOrNull(r.locationId),
        lunchAmount: num(r.lunchAmount),
        eligibleDays: numOrNull(r.eligibleDays),
        amountPaid: numOrNull(r.amountPaid),
        remarks: (r.remarks as string | null) ?? null,
        recordDate: String(r.recordDate),
        status: r.status as RecordStatus,
        extraData: parseJsonColumn(r.extraData, null),
      });
    }
  }
  return { employees, locations, scopeLocationIds: user.scopeLocationIds, settings, today: todayIst(), defaultPeriod, existing };
}

// ---------------------------------------------------------------------------
// Parsing a stored workbook with a mapping
// ---------------------------------------------------------------------------

type ParsedSheet = {
  stored: StoredMapping;
  headers: string[];
  rows: { rowNumber: number; input: RowInput; raw: Record<string, string> }[];
  emptyRows: number;
  problems: string[];
};

function pickSheet(workbook: LoadedWorkbook, sheetName: string | null, settings: LunchSettings): LoadedSheet {
  if (sheetName) {
    const s = workbook.sheets.find((x) => x.name === sheetName);
    if (!s) throw new HttpError(422, `Sheet '${sheetName}' is not in the workbook`);
    return s;
  }
  const withHeader = workbook.sheets.find((s) => detectHeaderRow(s.rows, settings.customFields));
  const first = withHeader ?? workbook.sheets.find((s) => s.rows.some((r) => r.some((c) => c !== null && String(c).trim() !== "")));
  if (!first) throw new HttpError(422, "The workbook has no data");
  return first;
}

function parseWorkbook(
  workbook: LoadedWorkbook,
  settings: LunchSettings,
  opts: { sheetName: string | null; manual: Partial<Record<MapKey, string>> | null; defaultPeriod: Period | null },
): ParsedSheet {
  const sheet = pickSheet(workbook, opts.sheetName, settings);
  const sheets = workbook.sheets.map((s) => s.name);
  const detected = detectHeaderRow(sheet.rows, settings.customFields);
  const header = detected ?? firstNonEmptyRow(sheet.rows);
  if (!header) throw new HttpError(422, "The sheet has no header row");
  const headers = header.headers;
  let mapping: ColumnMapping;
  let unmatched: string[];
  let informational: string[];
  if (opts.manual) {
    try {
      mapping = manualMapping(headers, opts.manual);
    } catch (error) {
      throw new HttpError(422, (error as Error).message);
    }
    const used = new Set(Object.values(mapping));
    const auto = autoMapHeaders(headers, settings.customFields);
    informational = auto.informational.filter((h) => !used.has(headers.indexOf(h)));
    unmatched = headers.filter((h, i) => h && !used.has(i) && !informational.includes(h));
  } else {
    const auto = detected?.auto ?? autoMapHeaders(headers, settings.customFields);
    mapping = auto.mapping;
    unmatched = auto.unmatched;
    informational = auto.informational;
  }
  const problems = mappingProblems(mapping, { hasDefaultPeriod: !!opts.defaultPeriod });
  const stored: StoredMapping = {
    headerIndex: header.index,
    sheetName: sheet.name,
    mapping,
    manual: !!opts.manual,
    defaultPeriod: opts.defaultPeriod,
    unmatched,
    informational,
    sheets,
  };
  if (problems.length) return { stored, headers, rows: [], emptyRows: 0, problems };
  const { rows, emptyRows } = extractRows(sheet, header.index, headers, mapping);
  if (rows.length > settings.importMaxRows) {
    throw new HttpError(422, `The sheet has ${rows.length} rows; the limit is ${settings.importMaxRows} per import. Split the file and import each part.`);
  }
  return { stored, headers, rows, emptyRows, problems };
}

function buildNotices(parsed: ParsedSheet, extra: string[] = []): StoredNotices {
  const notices = [...extra];
  if (parsed.emptyRows) notices.push(`${parsed.emptyRows} empty row(s) in the sheet were ignored.`);
  if (parsed.stored.unmatched.length) {
    notices.push(`These columns are not imported because they match no field: ${parsed.stored.unmatched.join(", ")}. Map them below if they hold lunch data.`);
  }
  if (parsed.stored.informational.length) {
    notices.push(`These columns are taken from the employee master instead of the sheet: ${parsed.stored.informational.join(", ")}.`);
  }
  return { notices, problems: parsed.problems };
}

// ---------------------------------------------------------------------------
// Persisting a preview
// ---------------------------------------------------------------------------

function rowValues(importId: number, row: { rowNumber: number; input: RowInput; raw?: Record<string, string> | null }, p: RowPlan, edited = false) {
  return [
    importId,
    row.rowNumber,
    JSON.stringify(row.input),
    row.raw === undefined ? null : JSON.stringify(row.raw),
    p.employeeCode?.slice(0, 40) ?? null,
    p.employeeName?.slice(0, 160) ?? null,
    p.employeeId,
    p.locationId,
    p.periodYear,
    p.periodMonth,
    p.recordDate,
    p.lunchAmount,
    p.eligibleDays,
    p.amountPaid,
    p.remarks?.slice(0, 500) ?? null,
    p.extraData ? JSON.stringify(p.extraData) : null,
    p.status,
    p.existingRecordId,
    p.unchanged,
    JSON.stringify(p.errors),
    JSON.stringify(p.warnings),
    edited,
  ];
}

const ROW_COLUMNS = `(importId, rowNumber, input, rawData, employeeCode, employeeName, employeeId, locationId, periodYear, periodMonth, recordDate,
  lunchAmount, eligibleDays, amountPaid, remarks, extraData, status, existingRecordId, unchanged, errors, warnings, edited)`;

async function replaceRows(importId: number, rows: { rowNumber: number; input: RowInput; raw: Record<string, string> }[], plans: RowPlan[], conn: Executor) {
  await execute("DELETE FROM lunch_import_rows WHERE importId = ?", [importId], conn);
  for (let i = 0; i < rows.length; i += 500) {
    const values = rows.slice(i, i + 500).map((r, j) => rowValues(importId, r, plans[i + j]));
    await execute(`INSERT INTO lunch_import_rows ${ROW_COLUMNS} VALUES ?`, [values], conn);
  }
}

async function saveCounts(importId: number, plans: RowPlan[], conn: Executor) {
  const c = countPlans(plans);
  await execute(
    "UPDATE lunch_imports SET totalRows = ?, validRows = ?, invalidRows = ?, duplicateRows = ?, newRows = ?, existingRows = ?, totalAmount = ? WHERE id = ?",
    [c.total, c.valid, c.invalid, c.duplicate, c.newRecords, c.existing, c.totalAmount, importId],
    conn,
  );
}

/** Writes refreshed validation results for every row (same row numbers, same inputs). */
async function saveValidation(importId: number, plans: RowPlan[], conn: Executor) {
  for (let i = 0; i < plans.length; i += 500) {
    const values = plans.slice(i, i + 500).map((p) => [
      importId, p.rowNumber, "{}", p.employeeCode?.slice(0, 40) ?? null, p.employeeName?.slice(0, 160) ?? null, p.employeeId, p.locationId,
      p.periodYear, p.periodMonth, p.recordDate, p.lunchAmount, p.eligibleDays, p.amountPaid, p.remarks?.slice(0, 500) ?? null,
      p.extraData ? JSON.stringify(p.extraData) : null, p.status, p.existingRecordId, p.unchanged, JSON.stringify(p.errors), JSON.stringify(p.warnings),
    ]);
    await execute(
      `INSERT INTO lunch_import_rows (importId, rowNumber, input, employeeCode, employeeName, employeeId, locationId, periodYear, periodMonth, recordDate,
          lunchAmount, eligibleDays, amountPaid, remarks, extraData, status, existingRecordId, unchanged, errors, warnings) VALUES ?
       ON DUPLICATE KEY UPDATE employeeCode = VALUES(employeeCode), employeeName = VALUES(employeeName), employeeId = VALUES(employeeId),
          locationId = VALUES(locationId), periodYear = VALUES(periodYear), periodMonth = VALUES(periodMonth), recordDate = VALUES(recordDate),
          lunchAmount = VALUES(lunchAmount), eligibleDays = VALUES(eligibleDays), amountPaid = VALUES(amountPaid), remarks = VALUES(remarks),
          extraData = VALUES(extraData), status = VALUES(status), existingRecordId = VALUES(existingRecordId), unchanged = VALUES(unchanged),
          errors = VALUES(errors), warnings = VALUES(warnings)`,
      [values],
      conn,
    );
  }
  await saveCounts(importId, plans, conn);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function previewImport(input: {
  buffer: Buffer;
  fileName: string;
  sheetName: string | null;
  defaultPeriod: Period | null;
  user: SessionUser;
  ip: string | null;
}) {
  assertSpreadsheetFile(input.fileName, input.buffer);
  const settings = await loadLunchSettings();
  let workbook: LoadedWorkbook;
  try {
    workbook = await loadWorkbook(input.buffer, input.fileName);
  } catch (error) {
    throw new HttpError(422, (error as Error).message);
  }
  const parsed = parseWorkbook(workbook, settings, { sheetName: input.sheetName, manual: null, defaultPeriod: input.defaultPeriod });

  const hash = sha256(input.buffer);
  const extra: string[] = [];
  const [same] = await query<Row[]>(
    "SELECT importCode, DATE_FORMAT(CONVERT_TZ(committedAt, '+00:00', '+05:30'), '%d-%m-%Y %H:%i') AS at FROM lunch_imports WHERE fileHash = ? AND status = 'COMMITTED' ORDER BY id DESC LIMIT 1",
    [hash],
  );
  if (same) extra.push(`This exact file was already imported on ${same.at ?? "an earlier date"} (${same.importCode}). Rows matching saved records are listed as duplicates.`);

  const ctx = await loadContext(input.user, parsed.rows.map((r) => r.input), settings, input.defaultPeriod);
  const plans = validateRows(parsed.rows, ctx);
  const code = importCode();
  const storedPath = await storeFile(code, input.buffer, workbook.format);
  const notices = buildNotices(parsed, extra);

  const importId = await withTransaction(async (conn) => {
    const res = await execute(
      `INSERT INTO lunch_imports (importCode, fileName, fileHash, fileSize, fileFormat, sheetName, storedPath, status, columnMapping, headers, notices, uploadedById)
       VALUES (?,?,?,?,?,?,?, 'PREVIEWED', ?,?,?,?)`,
      [
        code, input.fileName.slice(0, 255), hash, input.buffer.length, workbook.format, parsed.stored.sheetName.slice(0, 120), storedPath,
        JSON.stringify(parsed.stored), JSON.stringify(parsed.headers), JSON.stringify(notices), input.user.id,
      ],
      conn,
    );
    await replaceRows(res.insertId, parsed.rows, plans, conn);
    await saveCounts(res.insertId, plans, conn);
    const c = countPlans(plans);
    await writeLunchAudit(
      { action: "IMPORT_PREVIEWED", actor: input.user, importId: res.insertId, after: { importCode: code, fileName: input.fileName, ...c }, ip: input.ip },
      conn,
    );
    return res.insertId;
  });
  await ledgerEvent("LUNCH_IMPORT_PREVIEWED", `Lunch amount sheet ${code} uploaded for review (${plans.length} rows)`, "lunch_import", importId, LUNCH_PERM.import);
  return getImportDetail(importId, input.user);
}

type ImportRow = {
  id: number;
  importCode: string;
  fileName: string;
  fileFormat: string;
  storedPath: string | null;
  status: string;
  columnMapping: unknown;
  uploadedById: number;
};

/** Imports are visible to the uploader and to users without a location/record restriction. */
async function loadImport(user: SessionUser, id: number, conn?: Executor, forUpdate = false): Promise<ImportRow & Row> {
  const [imp] = await query<Row[]>(`SELECT * FROM lunch_imports WHERE id = ?${forUpdate ? " FOR UPDATE" : ""}`, [id], conn);
  if (!imp || (user.restricted && num(imp.uploadedById) !== user.id && user.roleCode !== "SUPER_ADMIN")) throw new HttpError(404, "Import not found");
  return imp as ImportRow & Row;
}

function assertEditable(imp: Row) {
  if (imp.status !== "PREVIEWED") throw new HttpError(409, `This import is already ${String(imp.status).toLowerCase()}; upload the file again to start over`);
}

async function loadRowInputs(importId: number, conn?: Executor) {
  const rows = await query<Row[]>("SELECT rowNumber, input FROM lunch_import_rows WHERE importId = ? ORDER BY rowNumber", [importId], conn);
  return rows.map((r) => ({ rowNumber: num(r.rowNumber), input: parseJsonColumn<RowInput>(r.input, {}) }));
}

/** Re-applies a corrected column mapping (or sheet / default month) to the stored file. */
export async function remapImport(
  user: SessionUser,
  id: number,
  opts: { mapping: Partial<Record<MapKey, string>> | null; sheetName: string | null; defaultPeriod: Period | null },
  ip: string | null,
) {
  const imp = await loadImport(user, id);
  assertEditable(imp);
  const settings = await loadLunchSettings();
  const buffer = await readFile(imp.storedPath);
  let workbook: LoadedWorkbook;
  try {
    workbook = await loadWorkbook(buffer, imp.fileName);
  } catch (error) {
    throw new HttpError(422, (error as Error).message);
  }
  const previous = parseJsonColumn<StoredMapping | null>(imp.columnMapping, null);
  // A different sheet has different headers, so its mapping starts from auto-detection.
  const sheetChanged = !!opts.sheetName && opts.sheetName !== previous?.sheetName;
  const parsed = parseWorkbook(workbook, settings, {
    sheetName: opts.sheetName ?? previous?.sheetName ?? null,
    manual: sheetChanged ? null : opts.mapping,
    defaultPeriod: opts.defaultPeriod,
  });
  const ctx = await loadContext(user, parsed.rows.map((r) => r.input), settings, opts.defaultPeriod);
  const plans = validateRows(parsed.rows, ctx);
  const oldNotices = parseJsonColumn<StoredNotices>(imp.notices, { notices: [], problems: [] });
  const notices = buildNotices(parsed, oldNotices.notices.filter((n) => n.startsWith("This exact file")));
  await withTransaction(async (conn) => {
    const locked = await loadImport(user, id, conn, true);
    assertEditable(locked);
    await execute("UPDATE lunch_imports SET columnMapping = ?, headers = ?, notices = ?, sheetName = ?, errorMessage = NULL WHERE id = ?", [
      JSON.stringify(parsed.stored), JSON.stringify(parsed.headers), JSON.stringify(notices), parsed.stored.sheetName.slice(0, 120), id,
    ], conn);
    await replaceRows(id, parsed.rows, plans, conn);
    await saveCounts(id, plans, conn);
    await writeLunchAudit({ action: "IMPORT_REMAPPED", actor: user, importId: id, after: { mapping: parsed.stored.mapping, sheet: parsed.stored.sheetName, defaultPeriod: opts.defaultPeriod }, ip }, conn);
  });
  return getImportDetail(id, user);
}

/** Corrects one row's values in the preview and re-validates the whole import (duplicates depend on other rows). */
export async function editImportRow(user: SessionUser, id: number, rowNumber: number, values: Record<string, unknown>, ip: string | null) {
  const imp = await loadImport(user, id);
  assertEditable(imp);
  const settings = await loadLunchSettings();
  const allowed = new Set(inputFields(settings.customFields).map((f) => f.key as string));
  const rows = await loadRowInputs(id);
  const target = rows.find((r) => r.rowNumber === rowNumber);
  if (!target) throw new HttpError(404, "Row not found in this import");
  const before = { ...target.input };
  const next: RowInput = {};
  for (const [key, value] of Object.entries(values)) {
    if (!allowed.has(key)) throw new HttpError(422, `Unknown field: ${key}`);
    const text = value === null || value === undefined ? "" : String(value).trim().slice(0, 500);
    if (text) next[key as MapKey] = text;
  }
  target.input = next;
  const stored = parseJsonColumn<StoredMapping | null>(imp.columnMapping, null);
  const ctx = await loadContext(user, rows.map((r) => r.input), settings, stored?.defaultPeriod ?? null);
  const plans = validateRows(rows, ctx);
  await withTransaction(async (conn) => {
    const locked = await loadImport(user, id, conn, true);
    assertEditable(locked);
    await execute("UPDATE lunch_import_rows SET input = ?, edited = true WHERE importId = ? AND rowNumber = ?", [JSON.stringify(next), id, rowNumber], conn);
    await saveValidation(id, plans, conn);
    await writeLunchAudit({ action: "IMPORT_ROW_CORRECTED", actor: user, importId: id, before: { rowNumber, ...before }, after: { rowNumber, ...next }, ip }, conn);
  });
  const plan = plans.find((p) => p.rowNumber === rowNumber)!;
  return { row: { rowNumber, status: plan.status, errors: plan.errors, warnings: plan.warnings }, detail: await getImportDetail(id, user) };
}

export async function discardImport(user: SessionUser, id: number, ip: string | null) {
  await withTransaction(async (conn) => {
    const imp = await loadImport(user, id, conn, true);
    assertEditable(imp);
    await execute("UPDATE lunch_imports SET status = 'DISCARDED' WHERE id = ?", [id], conn);
    await writeLunchAudit({ action: "IMPORT_DISCARDED", actor: user, importId: id, ip }, conn);
  });
  await ledgerEvent("LUNCH_IMPORT_DISCARDED", `Lunch amount import #${id} discarded`, "lunch_import", id, LUNCH_PERM.import);
  return getImportDetail(id, user);
}

class PreviewOutdated extends Error {
  constructor(public plans: RowPlan[]) {
    super("preview outdated");
  }
}

export async function commitImport(user: SessionUser, id: number, mode: "SKIP" | "UPDATE" | null, ip: string | null) {
  const imp = await loadImport(user, id);
  assertEditable(imp);
  const notices = parseJsonColumn<StoredNotices>(imp.notices, { notices: [], problems: [] });
  if (notices.problems.length) throw new HttpError(422, "Fix the column mapping before importing");
  const stored = parseJsonColumn<StoredMapping | null>(imp.columnMapping, null);
  const settings = await loadLunchSettings();
  const rows = await loadRowInputs(id);
  if (!rows.length) throw new HttpError(422, "This import has no rows");
  const storedStatus = new Map(
    (await query<Row[]>("SELECT rowNumber, status, unchanged FROM lunch_import_rows WHERE importId = ?", [id])).map((r) => [num(r.rowNumber), `${r.status}:${num(r.unchanged)}`]),
  );
  const toUpdateBefore = [...storedStatus.values()].filter((s) => s === "EXISTING:0").length;
  if (toUpdateBefore > 0 && mode !== "SKIP" && mode !== "UPDATE") {
    throw new HttpError(422, "Some rows match records that already exist. Choose whether to skip them or update them.");
  }
  const effectiveMode = mode ?? "SKIP";
  const today = todayIst();

  let result: { inserted: number; updated: number; skipped: number; rejected: number; amount: number };
  try {
    result = await withTransaction(async (conn) => {
      const locked = await loadImport(user, id, conn, true);
      assertEditable(locked);
      // Re-validate against live data, locking the matching records.
      const ctx = await loadContext(user, rows.map((r) => r.input), settings, stored?.defaultPeriod ?? null, conn);
      const plans = validateRows(rows, ctx);
      if (plans.some((p) => storedStatus.get(p.rowNumber) !== `${p.status}:${Number(p.unchanged)}`)) throw new PreviewOutdated(plans);

      const outcomes = new Map<number, { outcome: "INSERTED" | "UPDATED" | "SKIPPED" | "REJECTED"; recordId: number | null }>();
      let amount = 0;
      // New records, in batches; ids are read back through the unique activeKey.
      const fresh = plans.filter((p) => p.status === "VALID");
      for (let i = 0; i < fresh.length; i += 500) {
        const chunk = fresh.slice(i, i + 500);
        const values = chunk.map((p) => [
          p.employeeId, p.periodYear, p.periodMonth, p.recordDate ?? today, p.locationId, p.lunchAmount, p.eligibleDays, p.amountPaid, p.remarks,
          p.recordStatus, p.extraData ? JSON.stringify(p.extraData) : null, "IMPORT", id, `${p.employeeId}:${p.periodYear}-${p.periodMonth}`, user.id, user.id,
        ]);
        await execute(
          `INSERT INTO lunch_records (employeeId, periodYear, periodMonth, recordDate, locationId, lunchAmount, eligibleDays, amountPaid, remarks,
              status, extraData, source, importId, activeKey, createdById, updatedById) VALUES ?`,
          [values],
          conn,
        );
        const keys = chunk.map((p) => `${p.employeeId}:${p.periodYear}-${p.periodMonth}`);
        const ids = await query<Row[]>("SELECT id, activeKey FROM lunch_records WHERE activeKey IN (?)", [keys], conn);
        const byKey = new Map(ids.map((r) => [String(r.activeKey), num(r.id)]));
        const audits = chunk.map((p) => {
          const recordId = byKey.get(`${p.employeeId}:${p.periodYear}-${p.periodMonth}`)!;
          outcomes.set(p.rowNumber, { outcome: "INSERTED", recordId });
          amount += p.lunchAmount ?? 0;
          return [
            recordId, id, p.employeeId, "CREATED", user.id, user.name.slice(0, 120), user.roleCode.slice(0, 40), null,
            JSON.stringify({ employeeId: p.employeeId, periodYear: p.periodYear, periodMonth: p.periodMonth, recordDate: p.recordDate ?? today, locationId: p.locationId, lunchAmount: p.lunchAmount, eligibleDays: p.eligibleDays, amountPaid: p.amountPaid, remarks: p.remarks, status: p.recordStatus, extraData: p.extraData }),
            null, `Excel row ${p.rowNumber}`, ip,
          ];
        });
        await execute(
          "INSERT INTO lunch_audit_logs (recordId, importId, employeeId, action, actorId, actorName, actorRole, beforeData, afterData, changedFields, reason, ip) VALUES ?",
          [audits],
          conn,
        );
      }

      for (const p of plans) {
        if (p.status === "INVALID") outcomes.set(p.rowNumber, { outcome: "REJECTED", recordId: null });
        else if (p.status === "DUPLICATE") outcomes.set(p.rowNumber, { outcome: "SKIPPED", recordId: null });
        else if (p.status === "EXISTING") {
          if (effectiveMode !== "UPDATE" || p.unchanged) {
            outcomes.set(p.rowNumber, { outcome: "SKIPPED", recordId: p.existingRecordId });
            continue;
          }
          const existing = ctx.existing.get(existingKey(p.employeeId!, p.periodYear!, p.periodMonth!))!;
          const merged = mergeIntoExisting(p, existing);
          const res = await execute(
            `UPDATE lunch_records SET locationId = ?, lunchAmount = ?, eligibleDays = ?, amountPaid = ?, remarks = ?, recordDate = ?, extraData = ?, status = ?,
                importId = ?, updatedById = ?, version = version + 1 WHERE id = ? AND version = ? AND deletedAt IS NULL`,
            [
              merged.locationId, merged.lunchAmount, merged.eligibleDays, merged.amountPaid, merged.remarks, merged.recordDate,
              merged.extraData ? JSON.stringify(merged.extraData) : null, merged.status, id, user.id, existing.id, existing.version,
            ],
            conn,
          );
          if (res.affectedRows !== 1) throw new PreviewOutdated(plans);
          const before = { locationId: existing.locationId, lunchAmount: existing.lunchAmount, eligibleDays: existing.eligibleDays, amountPaid: existing.amountPaid, remarks: existing.remarks, recordDate: existing.recordDate, extraData: existing.extraData, status: existing.status };
          const after = { locationId: merged.locationId, lunchAmount: merged.lunchAmount, eligibleDays: merged.eligibleDays, amountPaid: merged.amountPaid, remarks: merged.remarks, recordDate: merged.recordDate, extraData: merged.extraData, status: merged.status };
          const fields = (Object.keys(after) as (keyof typeof after)[]).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
          await writeLunchAudit(
            { action: "UPDATED", actor: user, recordId: existing.id, importId: id, employeeId: p.employeeId, before, after, changedFields: fields, reason: `Excel row ${p.rowNumber}`, ip },
            conn,
          );
          outcomes.set(p.rowNumber, { outcome: "UPDATED", recordId: existing.id });
          amount += merged.lunchAmount;
        }
      }

      const outcomeValues = [...outcomes.entries()].map(([rowNumber, o]) => [id, rowNumber, "{}", "VALID", o.outcome, o.recordId]);
      for (let i = 0; i < outcomeValues.length; i += 500) {
        await execute(
          `INSERT INTO lunch_import_rows (importId, rowNumber, input, status, outcome, recordId) VALUES ?
           ON DUPLICATE KEY UPDATE outcome = VALUES(outcome), recordId = VALUES(recordId)`,
          [outcomeValues.slice(i, i + 500)],
          conn,
        );
      }
      const count = (o: string) => [...outcomes.values()].filter((x) => x.outcome === o).length;
      const summary = { inserted: count("INSERTED"), updated: count("UPDATED"), skipped: count("SKIPPED"), rejected: count("REJECTED"), amount };
      await execute(
        `UPDATE lunch_imports SET status = 'COMMITTED', duplicateMode = ?, insertedRows = ?, updatedRows = ?, skippedRows = ?, rejectedRows = ?,
            committedById = ?, committedAt = CURRENT_TIMESTAMP(3), errorMessage = NULL WHERE id = ?`,
        [effectiveMode, summary.inserted, summary.updated, summary.skipped, summary.rejected, user.id, id],
        conn,
      );
      await writeLunchAudit({ action: "IMPORT_COMMITTED", actor: user, importId: id, after: { importCode: imp.importCode, mode: effectiveMode, ...summary }, ip }, conn);
      return summary;
    });
  } catch (error) {
    if (error instanceof PreviewOutdated) {
      await withTransaction((conn) => saveValidation(id, error.plans, conn));
      throw new HttpError(409, "Lunch records changed since this preview was made. Nothing was imported; review the refreshed preview and confirm again.", {
        refreshed: true,
      });
    }
    if (!(error instanceof HttpError)) {
      console.error("[lunch] import commit failed", error);
      await execute("UPDATE lunch_imports SET errorMessage = ? WHERE id = ?", [`Import attempt failed at ${new Date().toISOString()}; nothing was saved. Try again.`, id]).catch(() => undefined);
      await ledgerEvent("LUNCH_IMPORT_FAILED", `Lunch amount import #${id} failed and was rolled back`, "lunch_import", id, LUNCH_PERM.import);
      throw new HttpError(500, "The import failed and was rolled back; no records were changed. Please try again.");
    }
    throw error;
  }
  await ledgerEvent(
    "LUNCH_IMPORT_COMMITTED",
    `Lunch amount import ${imp.importCode}: ${result.inserted} added, ${result.updated} updated, ${result.skipped} skipped, ${result.rejected} rejected`,
    "lunch_import",
    id,
    LUNCH_PERM.import,
  );
  broadcast("LUNCH_UPDATED", { importId: id }, null, { permission: [LUNCH_PERM.view] });
  return getImportDetail(id, user);
}

// ---------------------------------------------------------------------------
// Reading imports
// ---------------------------------------------------------------------------

function serializeImport(r: Row) {
  const mapping = parseJsonColumn<StoredMapping | null>(r.columnMapping, null);
  return {
    id: num(r.id),
    importCode: String(r.importCode),
    fileName: String(r.fileName),
    fileSize: num(r.fileSize),
    fileFormat: String(r.fileFormat),
    sheetName: (r.sheetName as string | null) ?? null,
    status: String(r.status),
    duplicateMode: (r.duplicateMode as string | null) ?? null,
    totalRows: num(r.totalRows),
    validRows: num(r.validRows),
    invalidRows: num(r.invalidRows),
    duplicateRows: num(r.duplicateRows),
    newRows: num(r.newRows),
    existingRows: num(r.existingRows),
    insertedRows: num(r.insertedRows),
    updatedRows: num(r.updatedRows),
    skippedRows: num(r.skippedRows),
    rejectedRows: num(r.rejectedRows),
    totalAmount: num(r.totalAmount),
    defaultPeriod: mapping?.defaultPeriod ?? null,
    errorMessage: (r.errorMessage as string | null) ?? null,
    uploadedByName: (r.uploadedByName as string | null) ?? null,
    committedByName: (r.committedByName as string | null) ?? null,
    uploadedAt: r.uploadedAt instanceof Date ? r.uploadedAt.toISOString() : String(r.uploadedAt ?? ""),
    committedAt: r.committedAt instanceof Date ? r.committedAt.toISOString() : r.committedAt ? String(r.committedAt) : null,
    hasFile: !!r.storedPath,
  };
}

export async function listImports(user: SessionUser, opts: { page: number; pageSize: number; status: string | null; q: string | null }) {
  const parts: string[] = ["1=1"];
  const params: unknown[] = [];
  if (user.restricted && user.roleCode !== "SUPER_ADMIN") {
    parts.push("i.uploadedById = ?");
    params.push(user.id);
  }
  if (opts.status && ["PREVIEWED", "COMMITTED", "DISCARDED", "FAILED"].includes(opts.status)) {
    parts.push("i.status = ?");
    params.push(opts.status);
  }
  if (opts.q) {
    parts.push("(i.fileName LIKE ? OR i.importCode LIKE ?)");
    const like = `%${opts.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    params.push(like, like);
  }
  const where = parts.join(" AND ");
  const [count] = await query<Row[]>(`SELECT COUNT(*) AS n FROM lunch_imports i WHERE ${where}`, params);
  const rows = await query<Row[]>(
    `SELECT i.*, u.name AS uploadedByName, c.name AS committedByName FROM lunch_imports i
       LEFT JOIN users u ON u.id = i.uploadedById LEFT JOIN users c ON c.id = i.committedById
      WHERE ${where} ORDER BY i.id DESC LIMIT ? OFFSET ?`,
    [...params, opts.pageSize, (opts.page - 1) * opts.pageSize],
  );
  return { total: num(count?.n), page: opts.page, pageSize: opts.pageSize, imports: rows.map(serializeImport) };
}

const CATEGORY_SQL: Record<string, string> = {
  all: "1=1",
  valid: "r.status = 'VALID'",
  invalid: "r.status = 'INVALID'",
  duplicate: "r.status IN ('DUPLICATE', 'EXISTING')",
  update: "r.status = 'EXISTING' AND r.unchanged = false",
  warnings: "JSON_LENGTH(r.warnings) > 0",
};

export async function getImportDetail(id: number, user: SessionUser, opts: { category?: string | null; page?: number; pageSize?: number } = {}) {
  const [row] = await query<Row[]>(
    `SELECT i.*, u.name AS uploadedByName, c.name AS committedByName FROM lunch_imports i
       LEFT JOIN users u ON u.id = i.uploadedById LEFT JOIN users c ON c.id = i.committedById WHERE i.id = ?`,
    [id],
  );
  if (!row || (user.restricted && num(row.uploadedById) !== user.id && user.roleCode !== "SUPER_ADMIN")) throw new HttpError(404, "Import not found");
  const settings = await loadLunchSettings();
  const category = CATEGORY_SQL[opts.category ?? "all"] ? (opts.category ?? "all") : "all";
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? 50;
  const [count] = await query<Row[]>(`SELECT COUNT(*) AS n FROM lunch_import_rows r WHERE r.importId = ? AND ${CATEGORY_SQL[category]}`, [id]);
  const rows = await query<Row[]>(
    `SELECT r.rowNumber, r.input, r.employeeCode, r.employeeName, r.employeeId, r.locationId, loc.name AS locationName, r.periodYear, r.periodMonth,
            DATE_FORMAT(r.recordDate, '%Y-%m-%d') AS recordDate, r.lunchAmount, r.eligibleDays, r.amountPaid, r.remarks, r.extraData, r.status,
            r.existingRecordId, r.unchanged, r.errors, r.warnings, r.edited, r.outcome, r.recordId,
            ex.lunchAmount AS existingAmount, ex.amountPaid AS existingPaid, ex.eligibleDays AS existingDays
       FROM lunch_import_rows r
       LEFT JOIN locations loc ON loc.id = r.locationId
       LEFT JOIN lunch_records ex ON ex.id = r.existingRecordId
      WHERE r.importId = ? AND ${CATEGORY_SQL[category]} ORDER BY r.rowNumber LIMIT ? OFFSET ?`,
    [id, pageSize, (page - 1) * pageSize],
  );
  const stored = parseJsonColumn<StoredMapping | null>(row.columnMapping, null);
  const headers = parseJsonColumn<string[]>(row.headers, []);
  const notices = parseJsonColumn<StoredNotices>(row.notices, { notices: [], problems: [] });
  const mapping: Partial<Record<MapKey, string>> = {};
  for (const [key, col] of Object.entries(stored?.mapping ?? {})) mapping[key as MapKey] = headers[col as number] ?? "";
  const [warningCount] = await query<Row[]>("SELECT COUNT(*) AS n FROM lunch_import_rows WHERE importId = ? AND JSON_LENGTH(warnings) > 0", [id]);
  const [updateCount] = await query<Row[]>("SELECT COUNT(*) AS n FROM lunch_import_rows WHERE importId = ? AND status = 'EXISTING' AND unchanged = false", [id]);
  return {
    import: serializeImport(row),
    counts: {
      total: num(row.totalRows),
      valid: num(row.validRows),
      invalid: num(row.invalidRows),
      duplicate: num(row.duplicateRows),
      newRecords: num(row.newRows),
      existing: num(row.existingRows),
      toUpdate: num(updateCount?.n),
      unchanged: num(row.existingRows) - num(updateCount?.n),
      warnings: num(warningCount?.n),
      totalAmount: num(row.totalAmount),
    },
    mapping: {
      headers,
      sheets: stored?.sheets ?? [],
      sheetName: stored?.sheetName ?? null,
      current: mapping,
      manual: stored?.manual ?? false,
      unmatched: stored?.unmatched ?? [],
      informational: stored?.informational ?? [],
      fields: inputFields(settings.customFields).map((f) => ({ ...f, required: f.key === "employeeCode" || f.key === "lunchAmount" })),
      defaultPeriod: stored?.defaultPeriod ?? null,
    },
    notices: notices.notices,
    problems: notices.problems,
    category,
    page,
    pageSize,
    rowTotal: num(count?.n),
    rows: rows.map((r) => ({
      rowNumber: num(r.rowNumber),
      input: parseJsonColumn<RowInput>(r.input, {}),
      employeeCode: (r.employeeCode as string | null) ?? null,
      employeeName: (r.employeeName as string | null) ?? null,
      employeeId: numOrNull(r.employeeId),
      locationName: (r.locationName as string | null) ?? null,
      periodYear: numOrNull(r.periodYear),
      periodMonth: numOrNull(r.periodMonth),
      recordDate: (r.recordDate as string | null) ?? null,
      lunchAmount: numOrNull(r.lunchAmount),
      eligibleDays: numOrNull(r.eligibleDays),
      amountPaid: numOrNull(r.amountPaid),
      remarks: (r.remarks as string | null) ?? null,
      extraData: parseJsonColumn<Record<string, string | number> | null>(r.extraData, null),
      status: String(r.status),
      existingRecordId: numOrNull(r.existingRecordId),
      existing: r.existingRecordId ? { lunchAmount: numOrNull(r.existingAmount), amountPaid: numOrNull(r.existingPaid), eligibleDays: numOrNull(r.existingDays) } : null,
      unchanged: Boolean(num(r.unchanged)),
      errors: parseJsonColumn<string[]>(r.errors, []),
      warnings: parseJsonColumn<string[]>(r.warnings, []),
      edited: Boolean(num(r.edited)),
      outcome: (r.outcome as string | null) ?? null,
      recordId: numOrNull(r.recordId),
    })),
  };
}

export async function importSourceFile(user: SessionUser, id: number) {
  const imp = await loadImport(user, id);
  const buffer = await readFile(imp.storedPath);
  return { buffer, fileName: imp.fileName, format: imp.fileFormat };
}

// ---------------------------------------------------------------------------
// Workbooks: error report and template
// ---------------------------------------------------------------------------

function styleHeader(row: ExcelJS.Row, fill = "FF1E3A8A") {
  row.height = 28;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
}

/** Escapes values Excel would evaluate as formulas. */
const safe = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
};

export async function importErrorReport(user: SessionUser, id: number): Promise<{ buffer: Buffer; fileName: string }> {
  const imp = await loadImport(user, id);
  const headers = parseJsonColumn<string[]>(imp.headers, []).filter(Boolean);
  const rows = await query<Row[]>(
    `SELECT rowNumber, status, employeeCode, employeeName, errors, warnings, rawData, unchanged FROM lunch_import_rows
      WHERE importId = ? AND (status <> 'VALID' OR JSON_LENGTH(warnings) > 0) ORDER BY rowNumber`,
    [id],
  );
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Errors", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "Excel Row", key: "row", width: 10 },
    { header: "Result", key: "status", width: 24 },
    { header: "Employee ID", key: "code", width: 16 },
    { header: "Employee Name", key: "name", width: 24 },
    { header: "Errors", key: "errors", width: 60 },
    { header: "Warnings", key: "warnings", width: 40 },
    ...headers.map((h, i) => ({ header: `Sheet: ${h}`, key: `c${i}`, width: 16 })),
  ];
  styleHeader(sheet.getRow(1));
  const label: Record<string, string> = { INVALID: "Invalid — not imported", DUPLICATE: "Duplicate in file — skipped", EXISTING: "Matches existing record", VALID: "Valid (with warnings)" };
  for (const r of rows) {
    const raw = parseJsonColumn<Record<string, string>>(r.rawData, {});
    const values: Record<string, unknown> = {
      row: num(r.rowNumber),
      status: r.status === "EXISTING" && num(r.unchanged) ? "Matches existing record (no change)" : label[String(r.status)] ?? r.status,
      code: safe(r.employeeCode),
      name: safe(r.employeeName),
      errors: parseJsonColumn<string[]>(r.errors, []).join("; "),
      warnings: parseJsonColumn<string[]>(r.warnings, []).join("; "),
    };
    headers.forEach((h, i) => (values[`c${i}`] = safe(raw[h.slice(0, 80)])));
    const row = sheet.addRow(values);
    row.getCell("errors").alignment = { wrapText: true, vertical: "top" };
    if (r.status === "INVALID") row.getCell("status").font = { color: { argb: "FFB91C1C" }, bold: true };
  }
  if (!rows.length) sheet.addRow({ row: "", status: "No errors: every row is valid" });
  return { buffer: Buffer.from(await workbook.xlsx.writeBuffer()), fileName: `${imp.importCode}-errors.xlsx` };
}

export async function importTemplate(user: SessionUser, opts: { prefill: boolean; period: Period }): Promise<Buffer> {
  const settings = await loadLunchSettings();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Lunch Amounts", { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  const fields = [
    ["employeeCode", 16], ["employeeName", 26], ["location", 18], ["month", 12], ["year", 8], ["lunchAmount", 14],
    ["eligibleDays", 12], ["amountPaid", 14], ["recordDate", 14], ["remarks", 30],
  ] as const;
  sheet.columns = [
    ...fields.map(([key, width]) => ({ header: IMPORT_FIELD_LABELS[key], key, width })),
    ...settings.customFields.map((c) => ({ header: c.label, key: `custom:${c.key}`, width: 18 })),
  ];
  styleHeader(sheet.getRow(1));
  ["lunchAmount", "employeeCode"].forEach((k) => (sheet.getRow(1).getCell(k).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFB45309" } }));
  if (opts.prefill) {
    const scope = employeeScopeSql(user, "e");
    const employees = await query<Row[]>(
      `SELECT e.employeeCode, e.fullName, loc.code AS locationCode FROM employees e LEFT JOIN locations loc ON loc.id = e.locationId
        WHERE e.statusCode = 'ACTIVE' AND ${scope.sql} ORDER BY loc.code, e.employeeCode LIMIT 5000`,
      scope.params,
    );
    for (const e of employees) {
      sheet.addRow({ employeeCode: e.employeeCode, employeeName: safe(e.fullName), location: e.locationCode ?? "", month: periodLabel(opts.period.year, opts.period.month).slice(0, 3), year: opts.period.year });
    }
  }
  for (const key of ["lunchAmount", "amountPaid"]) sheet.getColumn(key).numFmt = "#,##0.00";
  const help = workbook.addWorksheet("Instructions");
  help.getColumn(1).width = 110;
  [
    "Lunch amount import — instructions",
    "",
    "1. Employee ID and Lunch Amount are required (orange headers). Employee ID must exist in the employee master.",
    "2. Month accepts Jan, January or 1 with a Year column, or Jan-2026 / 2026-01 without one. You can also pick the month when uploading.",
    "3. Employee Name and Location are optional; when given they must match the employee master and a valid location (code or name).",
    "4. Amounts are in rupees with at most two decimals. Amount Paid cannot exceed the Lunch Amount.",
    "5. One record per employee per month. Rows for a month that already has a record are shown as duplicates;",
    "   you choose to skip them or update the saved records. Blank cells never erase saved values.",
    "6. Column names can differ slightly; you can map columns manually in the upload screen.",
    "7. Nothing is saved until you review the preview and confirm the import.",
  ].forEach((text, i) => {
    const cell = help.getCell(i + 1, 1);
    cell.value = text;
    if (i === 0) cell.font = { bold: true, size: 13 };
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
