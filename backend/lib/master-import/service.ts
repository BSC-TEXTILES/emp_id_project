import crypto from "node:crypto";
import type { PoolConnection } from "mysql2/promise";
import { execute, query, queryOne, withTransaction } from "../../database/connection";
import type { SessionUser } from "../auth";
import { HttpError } from "../http";
import { decryptSecret, encryptSecret, randomReference } from "../crypto";
import { employeeInScope } from "../data-scope";
import { recordAuditEvent } from "../audit-trail/ledger";
import { broadcast } from "../realtime";
import {
  APPROVAL_FIELDS,
  FIELDS,
  FIELD_MAP,
  NEW_EMPLOYEE_REQUIRED,
  categorize,
  mapColumns,
  maskValue,
  normalizeRow,
  type Category,
  type FieldKey,
  type Issue,
  type NormalizedRow,
} from "./fields";

const MAX_ROWS = Number(process.env.MASTER_IMPORT_MAX_ROWS ?? 5000);
const MAX_BYTES = 15 * 1024 * 1024;

type Change = { field: FieldKey; label: string; current: string; next: string; requiresApproval: boolean };

type EmployeeState = {
  id: number;
  employeeCode: string;
  locationId: number | null;
  departmentId: number | null;
  current: Partial<Record<FieldKey, string>>;
  hasBankRow: boolean;
  hasPfRow: boolean;
  hasEsiRow: boolean;
  salaryId: number | null;
  salary: { basicPay: number; grossSalary: number; netSalary: number; pfDeduction: number; esiDeduction: number; employerPf: number | null } | null;
  pfRates: { employee: number; employer: number } | null;
  esiRate: number | null;
};

type Masters = {
  departments: Map<string, { id: number; name: string }>;
  designations: Map<string, { id: number; name: string }>;
  locations: Map<string, { id: number; name: string }>;
};

const SENSITIVE_STORE: FieldKey[] = ["bankAccountNumber"];

const uid = () => crypto.randomBytes(16).toString("hex");
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");
const num = (v: unknown) => (v == null ? 0 : Number(v));

/** Encrypts sensitive values before they are stored in the import tables. */
function sealValues(values: NormalizedRow): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v == null) continue;
    out[k] = SENSITIVE_STORE.includes(k as FieldKey) ? `enc:${encryptSecret(v)}` : v;
  }
  return out;
}

function openValues(stored: Record<string, string> | null): NormalizedRow {
  const out: NormalizedRow = {};
  for (const [k, v] of Object.entries(stored ?? {})) {
    out[k as FieldKey] = typeof v === "string" && v.startsWith("enc:") ? (decryptSecret(v.slice(4)) ?? "") : v;
  }
  return out;
}

function parseJsonCol<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

/**
 * Upload → compare → correct → approve → commit → (optional) rollback.
 * Nothing touches employee data until `commit`; every committed change keeps
 * its previous value so the batch can be rolled back.
 */
export class MasterImportService {
  // ---------------------------------------------------------------- parsing
  async parseFile(file: File): Promise<{ headers: string[]; rows: unknown[][]; buffer: Buffer }> {
    if (!(file instanceof File) || file.size === 0) throw new HttpError(400, "Choose an Excel (.xlsx) or CSV file");
    if (file.size > MAX_BYTES) throw new HttpError(413, "The file is larger than 15 MB");
    const buffer = Buffer.from(await file.arrayBuffer());
    const name = file.name.toLowerCase();
    let table: unknown[][] = [];
    if (name.endsWith(".csv")) {
      if (buffer.subarray(0, 4096).includes(0)) throw new HttpError(415, "This CSV file contains binary data");
      const { parseCsv } = await import("../csv-parser");
      const { headers, rows } = parseCsv(buffer.toString("utf8"));
      table = [headers, ...rows.map((r) => headers.map((h) => r[h] ?? ""))];
    } else if (name.endsWith(".xlsx")) {
      if (!(buffer[0] === 0x50 && buffer[1] === 0x4b)) throw new HttpError(415, "This is not a valid .xlsx file");
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      try {
        await wb.xlsx.load(buffer as unknown as ArrayBuffer);
      } catch {
        throw new HttpError(422, "The workbook could not be read. Save it again as .xlsx and retry");
      }
      const sheet = wb.worksheets.find((s) => s.state !== "hidden" && s.rowCount > 0);
      if (!sheet) throw new HttpError(422, "The workbook has no data");
      sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
        const values: unknown[] = [];
        for (let c = 1; c <= Math.min(sheet.columnCount, 80); c++) values.push(row.getCell(c).value);
        table[rowNumber - 1] = values;
      });
      table = Array.from(table, (r) => r ?? []);
    } else {
      throw new HttpError(415, "Upload an Excel (.xlsx) or CSV file. Old .xls files must be saved as .xlsx first");
    }
    // The header row is the first of the top 10 rows that names at least three known columns.
    let headerIndex = -1;
    for (let i = 0; i < Math.min(10, table.length); i++) {
      const { map } = mapColumns((table[i] ?? []).map((v) => String(v ?? "")));
      if (Object.keys(map).length >= 3 && map.employeeCode !== undefined) {
        headerIndex = i;
        break;
      }
    }
    if (headerIndex < 0) {
      throw new HttpError(422, "No header row with an 'Employee ID' column was found in the first 10 rows");
    }
    const headers = (table[headerIndex] ?? []).map((v) => String(v ?? "").trim());
    const rows = table.slice(headerIndex + 1).filter((r) => r.some((v) => v != null && String(v).trim() !== ""));
    if (!rows.length) throw new HttpError(422, "The file has a header row but no data rows");
    if (rows.length > MAX_ROWS) throw new HttpError(413, `At most ${MAX_ROWS} rows can be imported at once`);
    return { headers, rows, buffer };
  }

  // ---------------------------------------------------------------- context
  private async loadMasters(): Promise<Masters> {
    const [deps, desigs, locs] = await Promise.all([
      query<{ id: number; name: string }[]>("SELECT id, name FROM departments"),
      query<{ id: number; name: string }[]>("SELECT id, name FROM designations"),
      query<{ id: number; name: string; code: string }[]>("SELECT id, name, code FROM locations"),
    ]);
    const locations = new Map<string, { id: number; name: string }>();
    for (const l of locs) {
      locations.set(key(l.name), l);
      if (l.code) locations.set(key(l.code), l);
    }
    return {
      departments: new Map(deps.map((d) => [key(d.name), d])),
      designations: new Map(desigs.map((d) => [key(d.name), d])),
      locations,
    };
  }

  private async loadEmployees(codes: string[]): Promise<Map<string, EmployeeState>> {
    const out = new Map<string, EmployeeState>();
    if (!codes.length) return out;
    for (let i = 0; i < codes.length; i += 500) {
      const chunk = codes.slice(i, i + 500);
      const rows = await query<Record<string, any>[]>(
        `SELECT e.id, e.employeeCode, e.fullName, e.fatherName, e.dateOfBirth, e.joiningDate, e.mobile, e.email, e.permanentAddress,
                e.locationId, e.departmentId, d.name AS department, g.name AS designation, l.name AS location,
                e.bankName AS eBankName, e.ifscCode AS eIfsc, e.accountNumberEnc AS eAcc, e.uanNumber AS eUan, e.pfMemberId AS ePf, e.esicNumber AS eEsi,
                b.id AS bankId, b.bankName, b.ifscCode, b.accountNumberEncrypted,
                p.id AS pfId, p.uanNumber, p.pfMemberId, p.employeeContributionRate AS pfEmpRate, p.employerContributionRate AS pfErRate,
                s.id AS esiId, s.esicNumber, s.employeeContributionRate AS esiRate,
                ss.id AS salaryId, ss.basicPay, ss.grossSalary, ss.netSalary, ss.pfDeduction, ss.esiDeduction, ss.deductionsJson
         FROM employees e
         LEFT JOIN departments d ON d.id = e.departmentId
         LEFT JOIN designations g ON g.id = e.designationId
         LEFT JOIN locations l ON l.id = e.locationId
         LEFT JOIN employee_bank_details b ON b.employeeId = e.id
         LEFT JOIN employee_pf_details p ON p.employeeId = e.id
         LEFT JOIN employee_esi_details s ON s.employeeId = e.id
         LEFT JOIN employee_salary_structures ss ON ss.id = (
           SELECT x.id FROM employee_salary_structures x WHERE x.employeeId = e.id AND x.isCurrent = 1 ORDER BY x.effectiveFrom DESC LIMIT 1)
         WHERE e.employeeCode IN (${chunk.map(() => "?").join(",")})`,
        chunk,
      );
      for (const r of rows) {
        const deductions = parseJsonCol<Record<string, number>>(r.deductionsJson, {});
        const salary = r.salaryId
          ? { basicPay: num(r.basicPay), grossSalary: num(r.grossSalary), netSalary: num(r.netSalary), pfDeduction: num(r.pfDeduction), esiDeduction: num(r.esiDeduction), employerPf: deductions.employerPf != null ? num(deductions.employerPf) : null }
          : null;
        const current: Partial<Record<FieldKey, string>> = {
          employeeCode: r.employeeCode,
          fullName: r.fullName ?? "",
          fatherName: r.fatherName ?? "",
          dateOfBirth: ymd(r.dateOfBirth),
          joiningDate: ymd(r.joiningDate),
          mobile: r.mobile ?? "",
          email: (r.email ?? "").toLowerCase(),
          designation: r.designation ?? "",
          department: r.department ?? "",
          location: r.location ?? "",
          permanentAddress: r.permanentAddress ?? "",
          bankAccountNumber: decryptSecret(r.accountNumberEncrypted) ?? decryptSecret(r.eAcc) ?? "",
          ifscCode: r.ifscCode ?? r.eIfsc ?? "",
          bankName: r.bankName ?? r.eBankName ?? "",
          pfMemberId: r.pfMemberId ?? r.ePf ?? "",
          uanNumber: r.uanNumber ?? r.eUan ?? "",
          esicNumber: r.esicNumber ?? r.eEsi ?? "",
          grossSalary: salary ? String(salary.grossSalary) : "",
          basicPay: salary ? String(salary.basicPay) : "",
          netSalary: salary ? String(salary.netSalary) : "",
        };
        out.set(String(r.employeeCode).toUpperCase(), {
          id: r.id,
          employeeCode: r.employeeCode,
          locationId: r.locationId,
          departmentId: r.departmentId,
          current,
          hasBankRow: Boolean(r.bankId),
          hasPfRow: Boolean(r.pfId),
          hasEsiRow: Boolean(r.esiId),
          salaryId: r.salaryId ?? null,
          salary,
          pfRates: r.pfId ? { employee: num(r.pfEmpRate), employer: num(r.pfErRate) } : null,
          esiRate: r.esiId ? num(r.esiRate) : null,
        });
      }
    }
    return out;
  }

  /** Mobile / UAN / ESI numbers that already belong to an employee (for conflict detection). */
  private async loadIdentifierOwners(values: NormalizedRow[]) {
    const collect = (f: FieldKey) => [...new Set(values.map((v) => v[f]).filter(Boolean) as string[])];
    const owners = { mobile: new Map<string, string>(), uanNumber: new Map<string, string>(), esicNumber: new Map<string, string>() };
    const mobiles = collect("mobile");
    const uans = collect("uanNumber");
    const esics = collect("esicNumber");
    const run = async (sql: string, list: string[], target: Map<string, string>) => {
      for (let i = 0; i < list.length; i += 500) {
        const chunk = list.slice(i, i + 500);
        const rows = await query<{ v: string; code: string }[]>(sql.replace("(?)", `(${chunk.map(() => "?").join(",")})`), chunk);
        for (const r of rows) if (!target.has(r.v)) target.set(r.v, r.code);
      }
    };
    await Promise.all([
      mobiles.length ? run("SELECT mobile AS v, employeeCode AS code FROM employees WHERE mobile IN (?)", mobiles, owners.mobile) : null,
      uans.length
        ? run("SELECT COALESCE(p.uanNumber, e.uanNumber) AS v, e.employeeCode AS code FROM employees e LEFT JOIN employee_pf_details p ON p.employeeId = e.id WHERE COALESCE(p.uanNumber, e.uanNumber) IN (?)", uans, owners.uanNumber)
        : null,
      esics.length
        ? run("SELECT COALESCE(s.esicNumber, e.esicNumber) AS v, e.employeeCode AS code FROM employees e LEFT JOIN employee_esi_details s ON s.employeeId = e.id WHERE COALESCE(s.esicNumber, e.esicNumber) IN (?)", esics, owners.esicNumber)
        : null,
    ]);
    return owners;
  }

  // ---------------------------------------------------------------- evaluation
  /** Compares one row against the database and classifies it. */
  private evaluate(
    user: SessionUser,
    values: NormalizedRow,
    formatIssues: Issue[],
    ctx: { masters: Masters; employees: Map<string, EmployeeState>; owners: Awaited<ReturnType<MasterImportService["loadIdentifierOwners"]>>; duplicates: Set<string> },
  ) {
    const issues: Issue[] = [...formatIssues];
    const code = values.employeeCode;
    const emp = code ? ctx.employees.get(code) : undefined;
    const inScope = emp ? employeeInScope(user, { id: emp.id, locationId: emp.locationId, departmentId: emp.departmentId }) : true;

    // Master data must already exist; unknown names are errors, never silently created.
    if (values.department && !ctx.masters.departments.has(key(values.department))) issues.push({ field: "department", severity: "error", message: `Department "${values.department}" does not exist` });
    if (values.designation && !ctx.masters.designations.has(key(values.designation))) issues.push({ field: "designation", severity: "error", message: `Designation "${values.designation}" does not exist` });
    if (values.location) {
      const loc = ctx.masters.locations.get(key(values.location));
      if (!loc) issues.push({ field: "location", severity: "error", message: `Store "${values.location}" does not exist` });
      else if (user.locationScoped && !user.scopeLocationIds.includes(loc.id)) issues.push({ field: "location", severity: "error", message: `Store "${values.location}" is outside your scope` });
    }
    // Identifiers that already belong to a different employee.
    for (const f of ["mobile", "uanNumber", "esicNumber"] as const) {
      const v = values[f];
      const owner = v ? ctx.owners[f].get(v) : undefined;
      if (v && owner && owner.toUpperCase() !== (code ?? "")) {
        issues.push({ field: f, severity: f === "mobile" ? "warning" : "error", message: `${FIELD_MAP.get(f)!.label} ${f === "mobile" ? v : v} already belongs to employee ${owner}` });
      }
    }
    if (emp && !inScope) issues.push({ field: "row", severity: "error", message: `Employee ${code} is outside your access scope` });
    if (!emp && code) {
      for (const f of NEW_EMPLOYEE_REQUIRED) {
        if (!values[f]) issues.push({ field: f, severity: "error", message: `${FIELD_MAP.get(f)!.label} is required for a new employee` });
      }
    }

    const changes: Change[] = [];
    if (emp && inScope) {
      for (const f of FIELDS) {
        if (f.key === "employeeCode") continue;
        const next = values[f.key];
        if (!next) continue; // Blank cells never replace existing data.
        let current = emp.current[f.key] ?? "";
        if (f.key === "employeePf" || f.key === "employerPf" || f.key === "esiContribution") {
          const isRate = next.endsWith("%");
          if (f.key === "employeePf") current = isRate ? (emp.pfRates ? `${emp.pfRates.employee}%` : "") : emp.salary ? String(emp.salary.pfDeduction) : "";
          if (f.key === "employerPf") current = isRate ? (emp.pfRates ? `${emp.pfRates.employer}%` : "") : emp.salary?.employerPf != null ? String(emp.salary.employerPf) : "";
          if (f.key === "esiContribution") current = isRate ? (emp.esiRate != null ? `${emp.esiRate}%` : "") : emp.salary ? String(emp.salary.esiDeduction) : "";
        }
        const same = ["grossSalary", "basicPay", "netSalary", "employeePf", "employerPf", "esiContribution"].includes(f.key)
          ? current !== "" && Number(current.replace("%", "")) === Number(next.replace("%", "")) && current.endsWith("%") === next.endsWith("%")
          : key(current) === key(next);
        if (same) continue;
        changes.push({
          field: f.key,
          label: f.label,
          current: f.key === "bankAccountNumber" ? maskValue(f.key, current) : current || "—",
          next: f.key === "bankAccountNumber" ? maskValue(f.key, next) : next,
          // Setting bank or pay details for the first time is as sensitive as changing
          // them (salary is paid to that account), so every write to these fields is reviewed.
          requiresApproval: APPROVAL_FIELDS.includes(f.key),
        });
      }
    }

    const errorCount = issues.filter((i) => i.severity === "error").length;
    const category: Category = categorize({
      hasCode: Boolean(code),
      duplicateInFile: Boolean(code && ctx.duplicates.has(code)),
      existsInDb: Boolean(emp),
      inScope,
      errorCount,
      changeCount: changes.length,
    });
    // Completeness after the import (database value or file value).
    const merged = (f: FieldKey) => values[f] || emp?.current[f] || "";
    const missingBank = !merged("bankAccountNumber") || !merged("ifscCode") || !merged("bankName");
    const missingPf = !merged("uanNumber") && !merged("pfMemberId");
    const missingEsi = !merged("esicNumber");
    const needsApproval = category === "NEW" || changes.some((c) => c.requiresApproval);
    return { employeeId: emp?.id ?? null, category, issues, changes, missingBank, missingPf, missingEsi, needsApproval };
  }

  private async buildContext(values: NormalizedRow[], codeCounts: Map<string, number>) {
    const codes = [...new Set(values.map((v) => v.employeeCode).filter(Boolean) as string[])];
    const [masters, employees, owners] = await Promise.all([this.loadMasters(), this.loadEmployees(codes), this.loadIdentifierOwners(values)]);
    const duplicates = new Set([...codeCounts.entries()].filter(([, n]) => n > 1).map(([c]) => c));
    return { masters, employees, owners, duplicates };
  }

  // ---------------------------------------------------------------- preview
  async preview(user: SessionUser, file: File) {
    const { headers, rows, buffer } = await this.parseFile(file);
    const { map, unmapped } = mapColumns(headers);
    const normalized = rows.map((r) => {
      const raw: Partial<Record<FieldKey, unknown>> = {};
      for (const [f, idx] of Object.entries(map)) raw[f as FieldKey] = r[idx as number];
      return normalizeRow(raw);
    });
    const codeCounts = new Map<string, number>();
    for (const n of normalized) if (n.values.employeeCode) codeCounts.set(n.values.employeeCode, (codeCounts.get(n.values.employeeCode) ?? 0) + 1);
    const ctx = await this.buildContext(normalized.map((n) => n.values), codeCounts);
    const evaluated = normalized.map((n) => ({ ...n, result: this.evaluate(user, n.values, n.issues, ctx) }));

    const importUid = uid();
    const fileSha = crypto.createHash("sha256").update(buffer).digest("hex");
    const importId = await withTransaction(async (conn) => {
      const res = await execute(
        "INSERT INTO employee_master_imports (uid, fileName, fileSha256, totalRows, columnMap, uploadedById) VALUES (?, ?, ?, ?, ?, ?)",
        [importUid, file.name.slice(0, 255), fileSha, rows.length, JSON.stringify({ mapped: Object.fromEntries(Object.entries(map).map(([k, i]) => [k, headers[i as number]])), unmapped }), user.id],
        conn,
      );
      const id = res.insertId;
      for (let i = 0; i < evaluated.length; i += 200) {
        const chunk = evaluated.slice(i, i + 200);
        const placeholders = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(",");
        const args: unknown[] = [];
        chunk.forEach((e, j) => {
          const r = e.result;
          const decision = r.category === "MATCHED" && !r.needsApproval ? "APPROVED" : "PENDING";
          args.push(id, i + j + 1, e.values.employeeCode ?? null, r.employeeId, r.category, r.missingBank, r.missingPf, r.missingEsi, r.needsApproval,
            JSON.stringify(sealValues(e.values)), JSON.stringify(r.changes), JSON.stringify(r.issues), decision);
        });
        await execute(
          `INSERT INTO employee_master_import_rows (importId, rowNumber, employeeCode, employeeId, category, missingBank, missingPf, missingEsi, needsApproval, \`values\`, changes, issues, decision)
           VALUES ${placeholders}`,
          args,
          conn,
        );
      }
      await this.refreshCounts(id, conn);
      return id;
    });
    await recordAuditEvent({
      eventType: "MASTER_IMPORT_PREVIEWED",
      description: `${user.name} uploaded ${file.name} for employee master-data review (${rows.length} rows)`,
      permission: "master_import.upload",
      entity: "import",
      entityId: importId,
      import: { importTransactionId: importUid, importType: "EMPLOYEE_MASTER", fileName: file.name, totalRows: rows.length, status: "STARTED" },
    }).catch(() => undefined);
    return this.detail(user, importUid);
  }

  private async refreshCounts(importId: number, conn?: PoolConnection) {
    await execute(
      `UPDATE employee_master_imports i JOIN (
         SELECT importId,
                SUM(category = 'MATCHED') AS matched, SUM(category = 'UNCHANGED') AS unchanged, SUM(category = 'NEW') AS newRows,
                SUM(category = 'MISSING_ID') AS missingId, SUM(category = 'DUPLICATE') AS dup, SUM(category = 'INVALID') AS invalid,
                SUM(missingBank) AS mb, SUM(missingPf) AS mp, SUM(missingEsi) AS me,
                SUM(needsApproval AND decision = 'PENDING' AND category IN ('MATCHED','NEW','DUPLICATE')) AS approval,
                SUM(applied) AS appliedRows, SUM(applyError IS NOT NULL) AS failedRows
         FROM employee_master_import_rows WHERE importId = ? GROUP BY importId) c ON c.importId = i.id
       SET i.matchedRows = c.matched, i.unchangedRows = c.unchanged, i.newRows = c.newRows, i.missingIdRows = c.missingId,
           i.duplicateRows = c.dup, i.invalidRows = c.invalid, i.missingBankRows = c.mb, i.missingPfRows = c.mp, i.missingEsiRows = c.me,
           i.approvalRows = c.approval, i.appliedRows = c.appliedRows, i.failedRows = c.failedRows
       WHERE i.id = ?`,
      [importId, importId],
      conn,
    );
  }

  // ---------------------------------------------------------------- reads
  private async findImport(importUid: string) {
    if (!/^[a-f0-9]{32}$/.test(importUid)) throw new HttpError(404, "Import not found");
    const imp = await queryOne<Record<string, any>>("SELECT * FROM employee_master_imports WHERE uid = ?", [importUid]);
    if (!imp) throw new HttpError(404, "Import not found");
    return imp;
  }

  private assertOwnerOrAdmin(user: SessionUser, imp: Record<string, any>) {
    // Location- or record-scoped users only see imports they uploaded themselves.
    if (user.restricted && imp.uploadedById !== user.id) throw new HttpError(404, "Import not found");
  }

  async detail(user: SessionUser, importUid: string, params: { tab?: string; page?: number; pageSize?: number; search?: string } = {}) {
    const imp = await this.findImport(importUid);
    this.assertOwnerOrAdmin(user, imp);
    const filters: Record<string, string> = {
      all: "1=1",
      matched: "r.category IN ('MATCHED','UNCHANGED')",
      missing: "(r.missingBank OR r.missingPf OR r.missingEsi OR r.category = 'MISSING_ID')",
      duplicate: "r.category = 'DUPLICATE'",
      invalid: "r.category = 'INVALID'",
      new: "r.category = 'NEW'",
      approval: "r.needsApproval AND r.category IN ('MATCHED','NEW','DUPLICATE')",
    };
    const tab = params.tab && filters[params.tab] ? params.tab : "all";
    const where = [`r.importId = ?`, filters[tab]];
    const args: unknown[] = [imp.id];
    if (params.search) {
      where.push("(r.employeeCode LIKE ? OR JSON_UNQUOTE(JSON_EXTRACT(r.`values`, '$.fullName')) LIKE ?)");
      args.push(`%${params.search.slice(0, 60)}%`, `%${params.search.slice(0, 60)}%`);
    }
    const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 50));
    const page = Math.max(1, params.page ?? 1);
    const [rows, total, tabCounts, users] = await Promise.all([
      query<Record<string, any>[]>(
        `SELECT r.id, r.rowNumber, r.employeeCode, r.employeeId, r.category, r.missingBank, r.missingPf, r.missingEsi, r.needsApproval,
                r.\`values\`, r.overrides, r.changes, r.issues, r.decision, r.applied, r.applyError, r.rolledBack, r.createdRegistrationId
         FROM employee_master_import_rows r WHERE ${where.join(" AND ")} ORDER BY r.rowNumber LIMIT ? OFFSET ?`,
        [...args, pageSize, (page - 1) * pageSize],
      ),
      query<{ n: number }[]>(`SELECT COUNT(*) AS n FROM employee_master_import_rows r WHERE ${where.join(" AND ")}`, args),
      Promise.all(Object.entries(filters).map(async ([k, f]) => [k, Number((await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM employee_master_import_rows r WHERE r.importId = ? AND ${f}`, [imp.id]))?.n ?? 0)] as const)),
      query<{ id: number; name: string }[]>("SELECT id, name FROM users WHERE id IN (?, ?, ?)", [imp.uploadedById, imp.committedById ?? 0, imp.rolledBackById ?? 0]),
    ]);
    const names = new Map(users.map((u) => [u.id, u.name]));
    const presentRow = (r: Record<string, any>) => {
      const values = { ...openValues(parseJsonCol(r.values, {})), ...openValues(parseJsonCol(r.overrides, {})) };
      // Account numbers are masked in every response.
      if (values.bankAccountNumber) values.bankAccountNumber = maskValue("bankAccountNumber", values.bankAccountNumber);
      return {
        id: r.id,
        rowNumber: r.rowNumber,
        employeeCode: r.employeeCode,
        employeeId: r.employeeId,
        category: r.category,
        missingBank: Boolean(r.missingBank),
        missingPf: Boolean(r.missingPf),
        missingEsi: Boolean(r.missingEsi),
        needsApproval: Boolean(r.needsApproval),
        values,
        overridden: Object.keys(parseJsonCol(r.overrides, {})),
        changes: parseJsonCol(r.changes, []),
        issues: parseJsonCol(r.issues, []),
        decision: r.decision,
        applied: Boolean(r.applied),
        applyError: r.applyError,
        rolledBack: Boolean(r.rolledBack),
        createdRegistrationId: r.createdRegistrationId,
      };
    };
    return {
      import: {
        uid: imp.uid,
        fileName: imp.fileName,
        status: imp.status,
        createdAt: imp.createdAt,
        committedAt: imp.committedAt,
        rolledBackAt: imp.rolledBackAt,
        rollbackReason: imp.rollbackReason,
        uploadedBy: names.get(imp.uploadedById) ?? null,
        committedBy: imp.committedById ? names.get(imp.committedById) ?? null : null,
        rolledBackBy: imp.rolledBackById ? names.get(imp.rolledBackById) ?? null : null,
        columnMap: parseJsonCol(imp.columnMap, { mapped: {}, unmapped: [] }),
        summary: {
          totalRows: imp.totalRows,
          matchedRows: imp.matchedRows,
          unchangedRows: imp.unchangedRows,
          newRows: imp.newRows,
          missingIdRows: imp.missingIdRows,
          duplicateRows: imp.duplicateRows,
          missingBankRows: imp.missingBankRows,
          missingPfRows: imp.missingPfRows,
          missingEsiRows: imp.missingEsiRows,
          invalidRows: imp.invalidRows,
          approvalRows: imp.approvalRows,
          appliedRows: imp.appliedRows,
          failedRows: imp.failedRows,
        },
      },
      tab,
      tabCounts: Object.fromEntries(tabCounts),
      rows: rows.map(presentRow),
      total: Number(total[0]?.n ?? 0),
      page,
      pageSize,
      fields: FIELDS.map((f) => ({ key: f.key, label: f.label, group: f.group })),
    };
  }

  async history(user: SessionUser, params: { page?: number; pageSize?: number }) {
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
    const page = Math.max(1, params.page ?? 1);
    const scope = user.restricted ? "WHERE i.uploadedById = ?" : "";
    const args = user.restricted ? [user.id] : [];
    const [rows, total] = await Promise.all([
      query<Record<string, any>[]>(
        `SELECT i.uid, i.fileName, i.status, i.totalRows, i.matchedRows, i.newRows, i.invalidRows, i.duplicateRows, i.appliedRows, i.failedRows,
                i.createdAt, i.committedAt, i.rolledBackAt, u.name AS uploadedBy, c.name AS committedBy
         FROM employee_master_imports i LEFT JOIN users u ON u.id = i.uploadedById LEFT JOIN users c ON c.id = i.committedById
         ${scope} ORDER BY i.id DESC LIMIT ? OFFSET ?`,
        [...args, pageSize, (page - 1) * pageSize],
      ),
      query<{ n: number }[]>(`SELECT COUNT(*) AS n FROM employee_master_imports i ${scope}`, args),
    ]);
    return { rows, total: Number(total[0]?.n ?? 0), page, pageSize };
  }

  // ---------------------------------------------------------------- corrections / decisions
  private assertEditable(imp: Record<string, any>) {
    if (imp.status !== "PREVIEW") throw new HttpError(409, "This import has already been committed or discarded");
  }

  /** Applies HR corrections to one row and re-runs the comparison for it. */
  async correctRow(user: SessionUser, importUid: string, rowId: number, overrides: Record<string, unknown>) {
    const imp = await this.findImport(importUid);
    this.assertOwnerOrAdmin(user, imp);
    this.assertEditable(imp);
    const row = await queryOne<Record<string, any>>("SELECT * FROM employee_master_import_rows WHERE id = ? AND importId = ?", [rowId, imp.id]);
    if (!row) throw new HttpError(404, "Row not found");
    const raw: Partial<Record<FieldKey, unknown>> = {};
    for (const [k, v] of Object.entries(overrides)) {
      if (!FIELD_MAP.has(k as FieldKey)) throw new HttpError(422, `Unknown field ${k}`);
      raw[k as FieldKey] = v == null ? "" : String(v);
    }
    const prevOverrides = openValues(parseJsonCol(row.overrides, {}));
    const base = openValues(parseJsonCol(row.values, {}));
    const merged: Partial<Record<FieldKey, unknown>> = { ...base, ...prevOverrides, ...raw };
    // A masked value sent back unchanged keeps the stored account number.
    if (typeof raw.bankAccountNumber === "string" && raw.bankAccountNumber.includes("•")) merged.bankAccountNumber = prevOverrides.bankAccountNumber ?? base.bankAccountNumber;
    const { values, issues } = normalizeRow(merged);
    const nextOverrides: NormalizedRow = {};
    for (const f of FIELDS) {
      if ((values[f.key] ?? "") !== (base[f.key] ?? "")) nextOverrides[f.key] = values[f.key] ?? "";
    }
    // Duplicates are judged on the whole file, using every row's effective Employee ID.
    const all = await query<{ id: number; values: unknown; overrides: unknown }[]>("SELECT id, `values`, overrides FROM employee_master_import_rows WHERE importId = ?", [imp.id]);
    const codeCounts = new Map<string, number>();
    for (const r of all) {
      const effective = r.id === row.id ? values.employeeCode : ({ ...openValues(parseJsonCol(r.values, {})), ...openValues(parseJsonCol(r.overrides, {})) }).employeeCode;
      if (effective) codeCounts.set(effective, (codeCounts.get(effective) ?? 0) + 1);
    }
    const ctx = await this.buildContext([values], codeCounts);
    const r = this.evaluate(user, values, issues, ctx);
    await execute(
      `UPDATE employee_master_import_rows SET employeeCode = ?, employeeId = ?, category = ?, missingBank = ?, missingPf = ?, missingEsi = ?, needsApproval = ?,
         overrides = ?, changes = ?, issues = ?, decision = IF(? = 'MATCHED' AND NOT ?, 'APPROVED', IF(decision = 'SKIPPED', 'SKIPPED', 'PENDING'))
       WHERE id = ?`,
      [values.employeeCode ?? null, r.employeeId, r.category, r.missingBank, r.missingPf, r.missingEsi, r.needsApproval,
        Object.keys(nextOverrides).length ? JSON.stringify(sealValues(nextOverrides)) : null, JSON.stringify(r.changes), JSON.stringify(r.issues), r.category, r.needsApproval, row.id],
    );
    await this.refreshCounts(imp.id);
    return { ok: true, category: r.category, issues: r.issues, changes: r.changes };
  }

  async decide(user: SessionUser, importUid: string, rowIds: number[], decision: "APPROVED" | "SKIPPED" | "PENDING") {
    const imp = await this.findImport(importUid);
    this.assertOwnerOrAdmin(user, imp);
    this.assertEditable(imp);
    const ids = rowIds.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 5000);
    if (!ids.length) throw new HttpError(422, "Select at least one row");
    if (decision === "APPROVED") {
      // Rows that cannot be applied are never approved.
      const blocked = await query<{ rowNumber: number; category: string }[]>(
        `SELECT rowNumber, category FROM employee_master_import_rows WHERE importId = ? AND id IN (${ids.map(() => "?").join(",")}) AND category IN ('INVALID','MISSING_ID','UNCHANGED')`,
        [imp.id, ...ids],
      );
      if (blocked.length) throw new HttpError(422, `Rows ${blocked.slice(0, 5).map((b) => b.rowNumber).join(", ")} cannot be approved (${blocked[0].category.toLowerCase().replace("_", " ")}). Correct them first`);
    }
    await execute(
      `UPDATE employee_master_import_rows SET decision = ? WHERE importId = ? AND id IN (${ids.map(() => "?").join(",")})`,
      [decision, imp.id, ...ids],
    );
    await this.refreshCounts(imp.id);
    return { ok: true };
  }

  async discard(user: SessionUser, importUid: string) {
    const imp = await this.findImport(importUid);
    this.assertOwnerOrAdmin(user, imp);
    this.assertEditable(imp);
    await execute("UPDATE employee_master_imports SET status = 'DISCARDED' WHERE id = ?", [imp.id]);
    return { ok: true };
  }

  // ---------------------------------------------------------------- commit
  async commit(user: SessionUser, importUid: string) {
    const imp = await this.findImport(importUid);
    this.assertOwnerOrAdmin(user, imp);
    this.assertEditable(imp);
    // Claim the batch so two people cannot commit it at the same time.
    const claim = await execute("UPDATE employee_master_imports SET status = 'COMMITTED', committedById = ?, committedAt = NOW(3) WHERE id = ? AND status = 'PREVIEW'", [user.id, imp.id]);
    if (!claim.affectedRows) throw new HttpError(409, "This import is already being committed");

    const rows = await query<Record<string, any>[]>(
      "SELECT * FROM employee_master_import_rows WHERE importId = ? AND decision = 'APPROVED' AND category IN ('MATCHED','NEW','DUPLICATE') ORDER BY rowNumber",
      [imp.id],
    );
    // Only one approved row per Employee ID may be applied.
    const perCode = new Map<string, number>();
    for (const r of rows) perCode.set(r.employeeCode, (perCode.get(r.employeeCode) ?? 0) + 1);

    const masters = await this.loadMasters();
    let applied = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        if (perCode.get(row.employeeCode)! > 1) throw new Error("Several rows with this Employee ID were approved; approve only one");
        const values = { ...openValues(parseJsonCol(row.values, {})), ...openValues(parseJsonCol(row.overrides, {})) };
        if (row.category === "NEW") {
          const regId = await this.createRegistration(user, values, masters);
          await execute("UPDATE employee_master_import_rows SET applied = 1, appliedAt = NOW(3), createdRegistrationId = ?, applyError = NULL WHERE id = ?", [regId, row.id]);
        } else {
          await this.applyToEmployee(user, imp, row, values, masters);
        }
        applied++;
      } catch (error) {
        failed++;
        await execute("UPDATE employee_master_import_rows SET applyError = ? WHERE id = ?", [(error instanceof Error ? error.message : String(error)).slice(0, 500), row.id]);
      }
    }
    const status = failed ? (applied ? "PARTIAL" : "FAILED") : "COMMITTED";
    await execute("UPDATE employee_master_imports SET status = ? WHERE id = ?", [status, imp.id]);
    await this.refreshCounts(imp.id);
    await recordAuditEvent({
      eventType: "MASTER_IMPORT_COMMITTED",
      result: failed ? (applied ? "PARTIAL" : "FAILED") : "SUCCESS",
      description: `${user.name} committed employee master import ${imp.fileName}: ${applied} applied, ${failed} failed`,
      permission: "master_import.commit",
      entity: "import",
      entityId: imp.id,
      import: { importTransactionId: imp.uid, importType: "EMPLOYEE_MASTER", fileName: imp.fileName, totalRows: imp.totalRows, successRows: applied, failedRows: failed, updatedRows: applied, status: failed ? (applied ? "PARTIAL" : "FAILED") : "COMPLETED" },
    }).catch(() => undefined);
    broadcast("employees:changed", { source: "master-import" }, null, { permission: ["employees.view"] });
    return { status, applied, failed };
  }

  private async createRegistration(user: SessionUser, v: NormalizedRow, masters: Masters): Promise<number> {
    const code = v.employeeCode!;
    const clash = await queryOne<{ referenceNo: string }>(
      "SELECT referenceNo FROM employee_registrations WHERE requestedEmployeeCode = ? AND statusCode NOT IN ('REJECTED','APPROVED') LIMIT 1",
      [code],
    );
    if (clash) throw new Error(`A pending registration (${clash.referenceNo}) already requests Employee ID ${code}`);
    if (await queryOne("SELECT 1 FROM employees WHERE employeeCode = ?", [code])) throw new Error(`Employee ID ${code} now exists; upload the file again`);
    const res = await execute(
      `INSERT INTO employee_registrations (referenceNo, fullName, fatherName, dateOfBirth, mobile, email, currentAddress, permanentAddress,
         departmentId, designationId, locationId, joiningDate, requestedEmployeeCode, bankName, accountHolderName, accountNumber, ifscCode, statusCode, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NOW(3))`,
      [
        randomReference("REG"),
        v.fullName,
        v.fatherName,
        v.dateOfBirth ?? null,
        v.mobile,
        v.email ?? null,
        v.permanentAddress,
        v.permanentAddress,
        v.department ? masters.departments.get(key(v.department))?.id ?? null : null,
        v.designation ? masters.designations.get(key(v.designation))?.id ?? null : null,
        v.location ? masters.locations.get(key(v.location))?.id ?? null : null,
        v.joiningDate ?? null,
        code,
        v.bankName ?? null,
        v.bankAccountNumber ? v.fullName : null,
        v.bankAccountNumber ? encryptSecret(v.bankAccountNumber) : null,
        v.ifscCode ?? null,
      ],
    );
    await recordAuditEvent({
      eventType: "REGISTRATION_SUBMITTED",
      description: `Registration for ${v.fullName} (${code}) created from employee master import by ${user.name}; awaiting approval`,
      registrationId: res.insertId,
      employeeCode: code,
      employeeName: v.fullName,
      entity: "registration",
      entityId: res.insertId,
    }).catch(() => undefined);
    return res.insertId;
  }

  /** Applies one approved row inside a transaction and stores what it replaced. */
  private async applyToEmployee(user: SessionUser, imp: Record<string, any>, row: Record<string, any>, v: NormalizedRow, masters: Masters) {
    const audit = await withTransaction(async (conn) => {
      const e = await queryOne<Record<string, any>>("SELECT * FROM employees WHERE id = ? FOR UPDATE", [row.employeeId], conn);
      if (!e) throw new Error("Employee no longer exists");
      if (!employeeInScope(user, { id: e.id, locationId: e.locationId, departmentId: e.departmentId })) throw new Error("Employee is outside your scope");
      const snapshot: Record<string, any> = { employee: {}, bank: null, pf: null, esi: null, salary: null };
      const setEmployee: Record<string, unknown> = {};
      const put = (col: string, value: unknown) => {
        const before = e[col] instanceof Date ? ymd(e[col]) : e[col];
        if (value === undefined || value === null || value === "" || String(before ?? "") === String(value)) return;
        snapshot.employee[col] = e[col] ?? null;
        setEmployee[col] = value;
      };
      put("fullName", v.fullName);
      put("fatherName", v.fatherName);
      put("dateOfBirth", v.dateOfBirth);
      put("joiningDate", v.joiningDate);
      put("mobile", v.mobile);
      put("email", v.email);
      put("permanentAddress", v.permanentAddress);
      if (v.department) put("departmentId", masters.departments.get(key(v.department))?.id);
      if (v.designation) put("designationId", masters.designations.get(key(v.designation))?.id);
      if (v.location) {
        const loc = masters.locations.get(key(v.location));
        if (loc && user.locationScoped && !user.scopeLocationIds.includes(loc.id)) throw new Error("Store is outside your scope");
        put("locationId", loc?.id);
      }
      // Legacy columns on employees are kept in step with the statutory tables (other screens read them).
      put("bankName", v.bankName);
      put("ifscCode", v.ifscCode);
      if (v.bankAccountNumber && decryptSecret(e.accountNumberEnc) !== v.bankAccountNumber) {
        snapshot.employee.accountNumberEnc = e.accountNumberEnc ?? null;
        setEmployee.accountNumberEnc = encryptSecret(v.bankAccountNumber);
      }
      put("uanNumber", v.uanNumber);
      put("pfMemberId", v.pfMemberId);
      put("esicNumber", v.esicNumber);
      if (Object.keys(setEmployee).length) {
        const cols = Object.keys(setEmployee);
        await execute(`UPDATE employees SET ${cols.map((c) => `\`${c}\` = ?`).join(", ")}, updatedAt = NOW(3) WHERE id = ?`, [...cols.map((c) => setEmployee[c]), e.id], conn);
      }

      // Bank details
      if (v.bankAccountNumber || v.ifscCode || v.bankName) {
        const bank = await queryOne<Record<string, any>>("SELECT * FROM employee_bank_details WHERE employeeId = ? FOR UPDATE", [e.id], conn);
        if (bank) {
          const set: Record<string, unknown> = {};
          if (v.bankName && v.bankName !== bank.bankName) set.bankName = v.bankName;
          if (v.ifscCode && v.ifscCode !== bank.ifscCode) set.ifscCode = v.ifscCode;
          if (v.bankAccountNumber && decryptSecret(bank.accountNumberEncrypted) !== v.bankAccountNumber) {
            set.accountNumberEncrypted = encryptSecret(v.bankAccountNumber);
            set.accountNumberMasked = `XXXX${v.bankAccountNumber.slice(-4)}`;
            // A changed account must be verified again.
            set.verificationStatus = "PENDING";
          }
          if (Object.keys(set).length) {
            snapshot.bank = { existed: true, before: Object.fromEntries(Object.keys(set).map((k) => [k, bank[k]])) };
            const cols = Object.keys(set);
            await execute(`UPDATE employee_bank_details SET ${cols.map((c) => `\`${c}\` = ?`).join(", ")}, updatedAt = NOW(3) WHERE id = ?`, [...cols.map((c) => set[c]), bank.id], conn);
          }
        } else {
          const acc = v.bankAccountNumber || decryptSecret(e.accountNumberEnc);
          const ifsc = v.ifscCode || e.ifscCode;
          const bankName = v.bankName || e.bankName;
          if (acc && ifsc && bankName) {
            const res = await execute(
              `INSERT INTO employee_bank_details (employeeId, bankName, accountHolderName, accountNumberEncrypted, accountNumberMasked, ifscCode, updatedAt)
               VALUES (?, ?, ?, ?, ?, ?, NOW(3))`,
              [e.id, bankName, v.fullName || e.fullName, encryptSecret(acc), `XXXX${acc.slice(-4)}`, ifsc],
              conn,
            );
            snapshot.bank = { existed: false, createdId: res.insertId };
          }
        }
      }

      // PF
      const pfRate = (s?: string) => (s && s.endsWith("%") ? Number(s.slice(0, -1)) : undefined);
      if (v.uanNumber || v.pfMemberId || pfRate(v.employeePf) !== undefined || pfRate(v.employerPf) !== undefined) {
        const pf = await queryOne<Record<string, any>>("SELECT * FROM employee_pf_details WHERE employeeId = ? FOR UPDATE", [e.id], conn);
        const set: Record<string, unknown> = {};
        if (v.uanNumber && v.uanNumber !== pf?.uanNumber) set.uanNumber = v.uanNumber;
        if (v.pfMemberId && v.pfMemberId !== pf?.pfMemberId) set.pfMemberId = v.pfMemberId;
        if (pfRate(v.employeePf) !== undefined && pfRate(v.employeePf) !== Number(pf?.employeeContributionRate)) set.employeeContributionRate = pfRate(v.employeePf);
        if (pfRate(v.employerPf) !== undefined && pfRate(v.employerPf) !== Number(pf?.employerContributionRate)) set.employerContributionRate = pfRate(v.employerPf);
        if (Object.keys(set).length) {
          if (pf) {
            snapshot.pf = { existed: true, before: Object.fromEntries(Object.keys(set).map((k) => [k, pf[k]])) };
            const cols = Object.keys(set);
            await execute(`UPDATE employee_pf_details SET ${cols.map((c) => `\`${c}\` = ?`).join(", ")}, updatedAt = NOW(3) WHERE id = ?`, [...cols.map((c) => set[c]), pf.id], conn);
          } else {
            const cols = Object.keys(set);
            const res = await execute(`INSERT INTO employee_pf_details (employeeId, ${cols.map((c) => `\`${c}\``).join(", ")}, updatedAt) VALUES (?, ${cols.map(() => "?").join(", ")}, NOW(3))`, [e.id, ...cols.map((c) => set[c])], conn);
            snapshot.pf = { existed: false, createdId: res.insertId };
          }
        }
      }

      // ESI
      if (v.esicNumber || pfRate(v.esiContribution) !== undefined) {
        const esi = await queryOne<Record<string, any>>("SELECT * FROM employee_esi_details WHERE employeeId = ? FOR UPDATE", [e.id], conn);
        const set: Record<string, unknown> = {};
        if (v.esicNumber && v.esicNumber !== esi?.esicNumber) set.esicNumber = v.esicNumber;
        if (pfRate(v.esiContribution) !== undefined && pfRate(v.esiContribution) !== Number(esi?.employeeContributionRate)) set.employeeContributionRate = pfRate(v.esiContribution);
        if (Object.keys(set).length) {
          if (esi) {
            snapshot.esi = { existed: true, before: Object.fromEntries(Object.keys(set).map((k) => [k, esi[k]])) };
            const cols = Object.keys(set);
            await execute(`UPDATE employee_esi_details SET ${cols.map((c) => `\`${c}\` = ?`).join(", ")}, updatedAt = NOW(3) WHERE id = ?`, [...cols.map((c) => set[c]), esi.id], conn);
          } else {
            const cols = Object.keys(set);
            const res = await execute(`INSERT INTO employee_esi_details (employeeId, ${cols.map((c) => `\`${c}\``).join(", ")}, updatedAt) VALUES (?, ${cols.map(() => "?").join(", ")}, NOW(3))`, [e.id, ...cols.map((c) => set[c])], conn);
            snapshot.esi = { existed: false, createdId: res.insertId };
          }
        }
      }

      // Salary: a new revision, never an overwrite of the current structure.
      const amount = (s?: string) => (s && !s.endsWith("%") ? Number(s) : undefined);
      const salaryInput = { grossSalary: amount(v.grossSalary), basicPay: amount(v.basicPay), netSalary: amount(v.netSalary), pfDeduction: amount(v.employeePf), esiDeduction: amount(v.esiContribution), employerPf: amount(v.employerPf) };
      if (Object.values(salaryInput).some((x) => x !== undefined)) {
        const cur = await queryOne<Record<string, any>>(
          "SELECT * FROM employee_salary_structures WHERE employeeId = ? AND isCurrent = 1 ORDER BY effectiveFrom DESC LIMIT 1 FOR UPDATE",
          [e.id],
          conn,
        );
        const curDeductions = parseJsonCol<Record<string, unknown>>(cur?.deductionsJson, {});
        const next = {
          basicPay: salaryInput.basicPay ?? num(cur?.basicPay),
          grossSalary: salaryInput.grossSalary ?? num(cur?.grossSalary),
          netSalary: salaryInput.netSalary ?? num(cur?.netSalary),
          pfDeduction: salaryInput.pfDeduction ?? num(cur?.pfDeduction),
          esiDeduction: salaryInput.esiDeduction ?? num(cur?.esiDeduction),
          employerPf: salaryInput.employerPf ?? (curDeductions.employerPf != null ? num(curDeductions.employerPf) : undefined),
        };
        const differs = !cur || next.basicPay !== num(cur.basicPay) || next.grossSalary !== num(cur.grossSalary) || next.netSalary !== num(cur.netSalary) || next.pfDeduction !== num(cur.pfDeduction) || next.esiDeduction !== num(cur.esiDeduction) || (next.employerPf ?? null) !== (curDeductions.employerPf != null ? num(curDeductions.employerPf) : null);
        if (differs) {
          const today = new Date().toISOString().slice(0, 10);
          const sameDay = await queryOne<Record<string, any>>("SELECT * FROM employee_salary_structures WHERE employeeId = ? AND effectiveFrom = ? FOR UPDATE", [e.id, today], conn);
          const deductionsJson = JSON.stringify({ ...curDeductions, ...(next.employerPf !== undefined ? { employerPf: next.employerPf } : {}) });
          const totalDeductions = Math.max(0, next.grossSalary - next.netSalary) || next.pfDeduction + next.esiDeduction;
          if (sameDay) {
            snapshot.salary = { updatedId: sameDay.id, before: { basicPay: sameDay.basicPay, grossSalary: sameDay.grossSalary, netSalary: sameDay.netSalary, pfDeduction: sameDay.pfDeduction, esiDeduction: sameDay.esiDeduction, deductionsJson: sameDay.deductionsJson, totalDeductions: sameDay.totalDeductions, isCurrent: sameDay.isCurrent }, previousCurrentId: cur && cur.id !== sameDay.id ? cur.id : null };
            await execute(
              "UPDATE employee_salary_structures SET basicPay = ?, grossSalary = ?, netSalary = ?, pfDeduction = ?, esiDeduction = ?, deductionsJson = ?, totalDeductions = ?, isCurrent = 1, revisionReason = ? WHERE id = ?",
              [next.basicPay, next.grossSalary, next.netSalary, next.pfDeduction, next.esiDeduction, deductionsJson, totalDeductions, `Master import ${imp.fileName}`.slice(0, 255), sameDay.id],
              conn,
            );
            if (cur && cur.id !== sameDay.id) await execute("UPDATE employee_salary_structures SET isCurrent = 0 WHERE id = ?", [cur.id], conn);
          } else {
            if (cur) await execute("UPDATE employee_salary_structures SET isCurrent = 0 WHERE id = ?", [cur.id], conn);
            const res = await execute(
              `INSERT INTO employee_salary_structures (employeeId, effectiveFrom, basicPay, grossSalary, netSalary, pfDeduction, esiDeduction, deductionsJson, totalDeductions, revisionReason, isCurrent, createdById)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
              [e.id, today, next.basicPay, next.grossSalary, next.netSalary, next.pfDeduction, next.esiDeduction, deductionsJson, totalDeductions, `Master import ${imp.fileName}`.slice(0, 255), user.id],
              conn,
            );
            snapshot.salary = { createdId: res.insertId, previousCurrentId: cur?.id ?? null };
          }
        }
      }

      await execute("UPDATE employee_master_import_rows SET applied = 1, appliedAt = NOW(3), snapshot = ?, applyError = NULL WHERE id = ?", [JSON.stringify(snapshot), row.id], conn);
      const changes = parseJsonCol<Change[]>(row.changes, []);
      return {
          eventType: "EMPLOYEE_UPDATED",
          description: `${e.employeeCode} updated by master import ${imp.fileName}: ${changes.map((c) => c.label).join(", ") || "statutory/salary details"}`,
          permission: "master_import.commit",
          employeeId: e.id,
          employeeCode: e.employeeCode,
          employeeName: e.fullName,
          entity: "employee",
          entityId: e.id,
          previousData: Object.fromEntries(changes.map((c) => [c.field, c.current])),
          updatedData: Object.fromEntries(changes.map((c) => [c.field, c.next])),
          metadata: { importUid: imp.uid },
      };
    });
    // Written after commit: the ledger uses its own connection.
    await recordAuditEvent(audit).catch(() => undefined);
  }

  // ---------------------------------------------------------------- rollback
  /**
   * Restores every value the batch changed. A field edited by someone else
   * after the import is left alone and reported as a conflict.
   */
  async rollback(user: SessionUser, importUid: string, reason: string) {
    const imp = await this.findImport(importUid);
    this.assertOwnerOrAdmin(user, imp);
    if (!["COMMITTED", "PARTIAL"].includes(imp.status)) throw new HttpError(409, "Only committed imports can be rolled back");
    if (!reason.trim()) throw new HttpError(422, "Give a reason for the rollback");
    const rows = await query<Record<string, any>[]>(
      "SELECT * FROM employee_master_import_rows WHERE importId = ? AND applied = 1 AND rolledBack = 0 ORDER BY rowNumber DESC",
      [imp.id],
    );
    const conflicts: string[] = [];
    let restored = 0;
    for (const row of rows) {
      const values = { ...openValues(parseJsonCol(row.values, {})), ...openValues(parseJsonCol(row.overrides, {})) };
      await withTransaction(async (conn) => {
        if (row.createdRegistrationId) {
          const reg = await queryOne<{ statusCode: string; referenceNo: string }>("SELECT statusCode, referenceNo FROM employee_registrations WHERE id = ? FOR UPDATE", [row.createdRegistrationId], conn);
          if (reg && reg.statusCode === "PENDING") {
            await execute("UPDATE employee_registrations SET statusCode = 'REJECTED', hrRemarks = ?, updatedAt = NOW(3) WHERE id = ?", [`Withdrawn: master import ${imp.fileName} rolled back`, row.createdRegistrationId], conn);
          } else if (reg) {
            conflicts.push(`Row ${row.rowNumber}: registration ${reg.referenceNo} is already ${reg.statusCode.toLowerCase()} and was left as is`);
          }
        }
        const snap = parseJsonCol<Record<string, any>>(row.snapshot, {});
        if (snap.employee && Object.keys(snap.employee).length) {
          const e = await queryOne<Record<string, any>>("SELECT * FROM employees WHERE id = ? FOR UPDATE", [row.employeeId], conn);
          if (e) {
            const restore: Record<string, unknown> = {};
            for (const [col, before] of Object.entries(snap.employee)) {
              // Restore only if the value is still the one the import wrote.
              const now = e[col] instanceof Date ? ymd(e[col]) : e[col];
              const imported = this.importedValueFor(col, values);
              const unchangedSinceImport = col === "accountNumberEnc" ? decryptSecret(e[col]) === values.bankAccountNumber : imported === undefined || String(now ?? "") === String(imported);
              if (unchangedSinceImport) restore[col] = before;
              else conflicts.push(`Row ${row.rowNumber} (${row.employeeCode}): ${col} was changed after the import and was kept`);
            }
            const cols = Object.keys(restore);
            if (cols.length) await execute(`UPDATE employees SET ${cols.map((c) => `\`${c}\` = ?`).join(", ")}, updatedAt = NOW(3) WHERE id = ?`, [...cols.map((c) => restore[c]), e.id], conn);
          }
        }
        for (const [table, part] of [["employee_bank_details", snap.bank], ["employee_pf_details", snap.pf], ["employee_esi_details", snap.esi]] as const) {
          if (!part) continue;
          if (part.existed) {
            const cols = Object.keys(part.before);
            await execute(`UPDATE ${table} SET ${cols.map((c) => `\`${c}\` = ?`).join(", ")}, updatedAt = NOW(3) WHERE employeeId = ?`, [...cols.map((c) => part.before[c]), row.employeeId], conn);
          } else if (part.createdId) {
            // The row did not exist before this import.
            await execute(`DELETE FROM ${table} WHERE id = ? AND employeeId = ?`, [part.createdId, row.employeeId], conn);
          }
        }
        if (snap.salary) {
          if (snap.salary.createdId) await execute("DELETE FROM employee_salary_structures WHERE id = ? AND employeeId = ?", [snap.salary.createdId, row.employeeId], conn);
          if (snap.salary.updatedId) {
            const b = snap.salary.before;
            await execute(
              "UPDATE employee_salary_structures SET basicPay = ?, grossSalary = ?, netSalary = ?, pfDeduction = ?, esiDeduction = ?, deductionsJson = ?, totalDeductions = ?, isCurrent = ? WHERE id = ?",
              [b.basicPay, b.grossSalary, b.netSalary, b.pfDeduction, b.esiDeduction, typeof b.deductionsJson === "string" || b.deductionsJson == null ? b.deductionsJson : JSON.stringify(b.deductionsJson), b.totalDeductions, b.isCurrent, snap.salary.updatedId],
              conn,
            );
          }
          if (snap.salary.previousCurrentId) await execute("UPDATE employee_salary_structures SET isCurrent = 1 WHERE id = ?", [snap.salary.previousCurrentId], conn);
        }
        await execute("UPDATE employee_master_import_rows SET rolledBack = 1 WHERE id = ?", [row.id], conn);
      });
      restored++;
    }
    await execute("UPDATE employee_master_imports SET status = 'ROLLED_BACK', rolledBackById = ?, rolledBackAt = NOW(3), rollbackReason = ? WHERE id = ?", [user.id, reason.slice(0, 255), imp.id]);
    await recordAuditEvent({
      eventType: "MASTER_IMPORT_ROLLED_BACK",
      description: `${user.name} rolled back master import ${imp.fileName}: ${restored} row(s) restored, ${conflicts.length} conflict(s). Reason: ${reason}`,
      permission: "master_import.rollback",
      entity: "import",
      entityId: imp.id,
      metadata: { conflicts: conflicts.slice(0, 50) },
    }).catch(() => undefined);
    broadcast("employees:changed", { source: "master-import-rollback" }, null, { permission: ["employees.view"] });
    return { restored, conflicts };
  }

  private importedValueFor(col: string, v: NormalizedRow): string | undefined {
    const direct: Record<string, FieldKey> = {
      fullName: "fullName", fatherName: "fatherName", dateOfBirth: "dateOfBirth", joiningDate: "joiningDate", mobile: "mobile", email: "email",
      permanentAddress: "permanentAddress", bankName: "bankName", ifscCode: "ifscCode", uanNumber: "uanNumber", pfMemberId: "pfMemberId", esicNumber: "esicNumber",
    };
    // Master-data ids (department etc.) are restored whenever present; names cannot be compared to ids here.
    return direct[col] ? v[direct[col]] : undefined;
  }

  /** Downloadable template with every recognised column. */
  async template(): Promise<Buffer> {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Employees");
    ws.addRow(FIELDS.map((f) => f.label));
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach((c) => {
      c.width = 22;
    });
    const notes = wb.addWorksheet("Instructions");
    [
      "Employee ID is required on every row and is the only value used to match existing employees.",
      "Blank cells never replace existing data. Fill only the columns you want to add or change.",
      "Dates: DD-MM-YYYY. Mobile: 10 digits. IFSC: 11 characters. UAN: 12 digits.",
      "PF / ESI contribution: a monthly amount (e.g. 1800) or a rate (e.g. 12%).",
      "Department, Designation and Store must match names already set up in the HRMS.",
      "Employees not in the HRMS become pending registrations and go through the normal approval.",
    ].forEach((line) => notes.addRow([line]));
    notes.getColumn(1).width = 110;
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}

export const masterImportService = new MasterImportService();
