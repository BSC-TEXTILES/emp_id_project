import ExcelJS from "exceljs";
import { execute, query, withTransaction } from "../database/connection";
import { writeAudit } from "./audit";
import type { SessionUser } from "./auth";
import { todayIst } from "./date";
import { cleanMasterDisplayName, normalizeMasterName } from "./dynamic-masters-shared";
import { EMPLOYEE_POSITIONS_MASTER } from "./employee-positions-data";
import { HttpError } from "./http";
import { readXls } from "./loans/recovery/xls-reader";
import { broadcast } from "./realtime";

export const ORG_IMPORT_CATEGORIES = [
  { key: "all", label: "All Master Data (from Category column)" },
  { key: "departments", label: "Departments" },
  { key: "sections", label: "Sections" },
  { key: "subsections", label: "Subsections" },
  { key: "designations", label: "Employee Positions / Designations" },
  { key: "divisions", label: "Divisions" },
  { key: "locations", label: "Locations" },
  { key: "floors", label: "Floors" },
  { key: "shifts", label: "Shifts" },
  { key: "cost_centers", label: "Cost Centers" },
  { key: "geo_tracking", label: "Geo Tracking Options" },
] as const;

export type OrgImportCategory = (typeof ORG_IMPORT_CATEGORIES)[number]["key"];

export type ColumnMapping = {
  category: string;
  name: string;
  isActive: string;
  code: string;
  location: string;
  floor: string;
  department: string;
  section: string;
};

export type ParsedSheet = {
  name: string;
  headers: string[];
  rows: Record<string, string>[];
};

export type PreviewRow = {
  rowNumber: number;
  category: string;
  name: string;
  code: string;
  isActive: boolean;
  location: string;
  floor: string;
  department: string;
  section: string;
  action: "CREATE" | "UPDATE" | "SKIP" | "ERROR";
  message: string;
};

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cur.trim());
      cur = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cur.trim());
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object" && v !== null && "text" in v) return String((v as { text: unknown }).text ?? "").trim();
  if (typeof v === "object" && v !== null && "result" in v) return String((v as { result: unknown }).result ?? "").trim();
  return String(v).trim();
}

function findHeaderRowIndex(matrix: string[][]): number {
  for (let i = 0; i < Math.min(matrix.length, 6); i++) {
    const lower = matrix[i].map((c) => c.trim().toLowerCase());
    const hasName = lower.some((c) => /^(employee\s*position|position|name|title|department|section)$/.test(c));
    const hasCatOrSl = lower.some((c) => /^(category|sl\s*no\.?|is\s*active)$/.test(c));
    if (hasName && (hasCatOrSl || lower.filter(Boolean).length >= 2)) return i;
  }
  return 0;
}

function matrixToSheet(name: string, matrix: string[][]): ParsedSheet {
  const hdrIdx = findHeaderRowIndex(matrix);
  const headers = (matrix[hdrIdx] ?? []).map((h, i) => h || `Column ${i + 1}`);
  const rows = matrix.slice(hdrIdx + 1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = r[i] ?? "";
    });
    return obj;
  });
  return { name, headers, rows };
}

export async function parseMasterUpload(buffer: Buffer, fileName: string): Promise<ParsedSheet[]> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "csv") {
    const matrix = parseCsvLines(buffer.toString("utf8"));
    if (matrix.length < 2) throw new HttpError(422, "CSV file must contain a header row and at least one data row");
    return [matrixToSheet("Sheet1", matrix)];
  }

  if (ext === "xls") {
    const sheets = readXls(buffer);
    return sheets.map((s) => {
      const matrix = s.rows.map((r) => r.map((c) => cellText(c)));
      return matrixToSheet(s.name, matrix);
    });
  }

  if (ext === "xlsx") {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheets: ParsedSheet[] = [];
    wb.eachSheet((ws) => {
      const matrix: string[][] = [];
      ws.eachRow((row) => {
        const vals: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          vals[col - 1] = cellText(cell.value);
        });
        if (vals.some((v) => v !== "")) matrix.push(vals);
      });
      if (matrix.length >= 2) {
        sheets.push(matrixToSheet(ws.name, matrix));
      }
    });
    if (!sheets.length) throw new HttpError(422, "Excel workbook contains no readable data sheets");
    return sheets;
  }

  throw new HttpError(422, "Unsupported file format. Upload .csv, .xlsx, or .xls");
}

export function autoDetectMapping(headers: string[]): ColumnMapping {
  const find = (patterns: RegExp[]) =>
    headers.find((h) => patterns.some((p) => p.test(h.trim().toLowerCase()))) ?? "";

  return {
    category: find([/^category$/, /^type$/, /^master\s*category$/]),
    name: find([/^employee\s*position$/, /^position$/, /^name$/, /^title$/, /^value$/, /^section\s*name$/, /^department\s*name$/]),
    isActive: find([/^is\s*active$/, /^active$/, /^status$/]),
    code: find([/^code$/, /^short\s*code$/]),
    location: find([/^location$/, /^store$/, /^store\s*location$/]),
    floor: find([/^floor$/]),
    department: find([/^department$/, /^parent\s*department$/]),
    section: find([/^section$/, /^parent\s*section$/]),
  };
}

function normalizeCategoryLabel(raw: string, fallback: OrgImportCategory): string {
  if (fallback !== "all") return fallback;
  const c = raw.trim().toLowerCase();
  if (c.includes("cost")) return "cost_centers";
  if (c.includes("department")) return "departments";
  if (c.includes("designation") || c.includes("position")) return "designations";
  if (c.includes("division")) return "divisions";
  if (c.includes("floor")) return "floors";
  if (c.includes("geo")) return "geo_tracking";
  if (c.includes("location") || c.includes("store")) return "locations";
  if (c.includes("subsection")) return "subsections";
  if (c.includes("section")) return "sections";
  if (c.includes("shift")) return "shifts";
  return "";
}

function parseActive(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  if (!v) return true;
  return !["no", "false", "0", "inactive", "disabled"].includes(v);
}

export async function previewOrgMasterImport(
  rows: Record<string, string>[],
  category: OrgImportCategory,
  mapping: ColumnMapping,
): Promise<{
  rows: PreviewRow[];
  summary: { total: number; create: number; update: number; skip: number; error: number };
}> {
  const [depts, secs, desigs, locs, dyn] = await Promise.all([
    query<{ id: number; name: string }[]>("SELECT id, name FROM departments"),
    query<{ id: number; name: string }[]>("SELECT id, name FROM employee_sections"),
    query<{ id: number; name: string }[]>("SELECT id, name FROM designations"),
    query<{ id: number; name: string; code: string }[]>("SELECT id, name, code FROM locations"),
    query<{ id: number; category: string; normalizedName: string }[]>("SELECT id, category, normalizedName FROM dynamic_masters WHERE scopeKey = 'GLOBAL'"),
  ]);

  const deptSet = new Set(depts.map((d) => normalizeMasterName(d.name)));
  const secSet = new Set(secs.map((s) => normalizeMasterName(s.name)));
  const desigSet = new Set(desigs.map((d) => normalizeMasterName(d.name)));
  const locSet = new Set(locs.map((l) => normalizeMasterName(l.name)));
  const dynSet = new Set(dyn.map((d) => `${d.category}:${d.normalizedName}`));
  const seenInFile = new Set<string>();

  const out: PreviewRow[] = [];
  let carriedRawCategory = "";
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNumber = i + 2;
    const cellCategory = (mapping.category ? r[mapping.category] ?? "" : "").trim();
    if (cellCategory) carriedRawCategory = cellCategory;
    const rawCat = cellCategory || carriedRawCategory;
    const resolvedCat = normalizeCategoryLabel(rawCat, category);
    const name = cleanMasterDisplayName(mapping.name ? r[mapping.name] ?? "" : "");
    const code = (mapping.code ? r[mapping.code] ?? "" : "").trim().toUpperCase();
    const isActive = parseActive(mapping.isActive ? r[mapping.isActive] ?? "" : "");
    const location = (mapping.location ? r[mapping.location] ?? "" : "").trim();
    const floor = (mapping.floor ? r[mapping.floor] ?? "" : "").trim();
    const department = (mapping.department ? r[mapping.department] ?? "" : "").trim();
    const section = (mapping.section ? r[mapping.section] ?? "" : "").trim();

    if (!name) {
      out.push({
        rowNumber,
        category: resolvedCat || rawCat,
        name: "",
        code,
        isActive,
        location,
        floor,
        department,
        section,
        action: cellCategory ? "SKIP" : "ERROR",
        message: cellCategory ? "Category header row (blank position)" : "Missing name / position value",
      });
      continue;
    }
    if (!resolvedCat) {
      out.push({ rowNumber, category: rawCat, name, code, isActive, location, floor, department, section, action: "ERROR", message: "Unknown or missing category" });
      continue;
    }

    const norm = normalizeMasterName(name);
    const fileKey = `${resolvedCat}:${norm}`;
    if (seenInFile.has(fileKey)) {
      out.push({ rowNumber, category: resolvedCat, name, code, isActive, location, floor, department, section, action: "SKIP", message: "Duplicate row in uploaded file" });
      continue;
    }
    seenInFile.add(fileKey);

    let exists = false;
    if (resolvedCat === "departments") exists = deptSet.has(norm);
    else if (resolvedCat === "sections") exists = secSet.has(norm);
    else if (resolvedCat === "designations") exists = desigSet.has(norm);
    else if (resolvedCat === "locations") exists = locSet.has(norm);
    else {
      const dynCatMap: Record<string, string> = {
        divisions: "division",
        floors: "floor",
        shifts: "shift",
        cost_centers: "cost_center",
        geo_tracking: "geo_tracking",
      };
      const dc = dynCatMap[resolvedCat];
      if (dc) exists = dynSet.has(`${dc}:${norm}`);
    }

    out.push({
      rowNumber,
      category: resolvedCat,
      name,
      code,
      isActive,
      location,
      floor,
      department,
      section,
      action: exists ? "SKIP" : "CREATE",
      message: exists ? "Already exists in database" : "Ready to import",
    });
  }

  return {
    rows: out,
    summary: {
      total: out.length,
      create: out.filter((x) => x.action === "CREATE").length,
      update: out.filter((x) => x.action === "UPDATE").length,
      skip: out.filter((x) => x.action === "SKIP").length,
      error: out.filter((x) => x.action === "ERROR").length,
    },
  };
}

export async function commitOrgMasterImport(
  user: SessionUser,
  fileName: string,
  category: OrgImportCategory,
  previewRows: PreviewRow[],
  ip: string,
) {
  const today = todayIst();
  const ext = (fileName.split(".").pop()?.toLowerCase() ?? "csv").slice(0, 10);
  const importCode = `ORG-${Date.now().toString(36).toUpperCase()}`;

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const errors: Array<{ rowNumber: number; message: string }> = [];

  await withTransaction(async (conn) => {
    for (const row of previewRows) {
      if (row.action === "ERROR") {
        failedCount++;
        errors.push({ rowNumber: row.rowNumber, message: row.message });
        continue;
      }
      if (row.action === "SKIP") {
        skippedCount++;
        continue;
      }

      const activeFlag = row.isActive ? 1 : 0;
      if (row.category === "departments") {
        const [ex] = await query<{ id: number }[]>("SELECT id FROM departments WHERE LOWER(TRIM(name)) = ? LIMIT 1", [normalizeMasterName(row.name)], conn);
        if (ex) {
          skippedCount++;
        } else {
          await execute("INSERT INTO departments (name, isActive) VALUES (?, ?)", [row.name, activeFlag], conn);
          createdCount++;
        }
      } else if (row.category === "sections") {
        const [ex] = await query<{ id: number }[]>("SELECT id FROM employee_sections WHERE LOWER(TRIM(name)) = ? LIMIT 1", [normalizeMasterName(row.name)], conn);
        if (ex) {
          skippedCount++;
        } else {
          let deptId: number | null = null;
          if (row.department) {
            const [d] = await query<{ id: number }[]>("SELECT id FROM departments WHERE LOWER(TRIM(name)) = ? LIMIT 1", [normalizeMasterName(row.department)], conn);
            deptId = d?.id ?? null;
          }
          await execute("INSERT INTO employee_sections (name, departmentId, isActive) VALUES (?, ?, ?)", [row.name, deptId, activeFlag], conn);
          createdCount++;
        }
      } else if (row.category === "designations") {
        const [ex] = await query<{ id: number }[]>("SELECT id FROM designations WHERE LOWER(TRIM(name)) = ? LIMIT 1", [normalizeMasterName(row.name)], conn);
        if (ex) {
          skippedCount++;
        } else {
          await execute("INSERT INTO designations (name, isActive) VALUES (?, ?)", [row.name, activeFlag], conn);
          createdCount++;
        }
      } else if (row.category === "locations") {
        const [ex] = await query<{ id: number }[]>("SELECT id FROM locations WHERE LOWER(TRIM(name)) = ? LIMIT 1", [normalizeMasterName(row.name)], conn);
        if (ex) {
          skippedCount++;
        } else {
          const code = row.code || row.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "LOC";
          await execute("INSERT INTO locations (name, code, isActive) VALUES (?, ?, ?)", [row.name, code, activeFlag], conn);
          createdCount++;
        }
      } else {
        const dynMap: Record<string, { cat: string; prefix: string }> = {
          divisions: { cat: "division", prefix: "DIV" },
          floors: { cat: "floor", prefix: "FLR" },
          shifts: { cat: "shift", prefix: "SHF" },
          cost_centers: { cat: "cost_center", prefix: "CST" },
          geo_tracking: { cat: "geo_tracking", prefix: "GEO" },
        };
        const target = dynMap[row.category];
        if (!target) {
          failedCount++;
          errors.push({ rowNumber: row.rowNumber, message: `Unsupported category: ${row.category}` });
          continue;
        }
        const norm = normalizeMasterName(row.name);
        const [ex] = await query<{ id: number }[]>(
          "SELECT id FROM dynamic_masters WHERE category = ? AND normalizedName = ? AND scopeKey = 'GLOBAL' LIMIT 1",
          [target.cat, norm],
          conn,
        );
        if (ex) {
          skippedCount++;
        } else {
          const res = await execute(
            `INSERT INTO dynamic_masters (category, name, normalizedName, code, scopeKey, isActive, businessDate, dateMode, createdById, updatedById)
             VALUES (?, ?, ?, ?, 'GLOBAL', ?, ?, 'AUTO', ?, ?)`,
            [target.cat, row.name, norm, row.code || null, activeFlag, today, user.id, user.id],
            conn,
          );
          if (!row.code) {
            await execute("UPDATE dynamic_masters SET code = ? WHERE id = ?", [`${target.prefix}-${String(res.insertId).padStart(4, "0")}`, res.insertId], conn);
          }
          createdCount++;
        }
      }
    }

    await execute(
      `INSERT INTO org_master_imports
        (importCode, fileName, fileType, category, status, totalRows, createdCount, updatedCount, skippedCount, failedCount, errorsJson, uploadedById, uploadedByName)
       VALUES (?, ?, ?, ?, 'COMMITTED', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        importCode,
        fileName.slice(0, 255),
        ext,
        category,
        previewRows.length,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount,
        errors.length ? JSON.stringify(errors) : null,
        user.id,
        user.name,
      ],
      conn,
    );
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "ORG_MASTER_IMPORTED",
    entity: "org_master_import",
    details: `${fileName} (${category}) · created: ${createdCount}, skipped: ${skippedCount}, failed: ${failedCount}`,
    ip,
  });

  broadcast("METRICS_UPDATED", { entity: "org_master" });
  return { importCode, total: previewRows.length, createdCount, updatedCount, skippedCount, failedCount, errors };
}

export async function listOrgMasterImports() {
  return query<Record<string, unknown>[]>(
    `SELECT id, importCode, fileName, fileType, category, status, totalRows, createdCount, updatedCount, skippedCount, failedCount, uploadedByName, createdAt
       FROM org_master_imports
      ORDER BY createdAt DESC LIMIT 50`,
  );
}

/** Seeds all 166 Employee Positions master entries directly into MySQL (idempotent). */
export async function importBuiltInEmployeePositions(user: SessionUser, ip: string) {
  const rows: PreviewRow[] = [];
  let rowNumber = 1;
  const pushAll = (category: string, items: readonly string[]) => {
    for (const name of items) {
      rows.push({
        rowNumber: rowNumber++,
        category,
        name,
        code: "",
        isActive: true,
        location: "",
        floor: "",
        department: "",
        section: "",
        action: "CREATE",
        message: "Built-in Employee Positions",
      });
    }
  };
  pushAll("cost_centers", EMPLOYEE_POSITIONS_MASTER.costCenters);
  pushAll("departments", EMPLOYEE_POSITIONS_MASTER.departments);
  pushAll("designations", EMPLOYEE_POSITIONS_MASTER.designations);
  pushAll("divisions", EMPLOYEE_POSITIONS_MASTER.divisions);
  pushAll("floors", EMPLOYEE_POSITIONS_MASTER.floors);
  pushAll("geo_tracking", EMPLOYEE_POSITIONS_MASTER.geoTracking);
  for (const loc of EMPLOYEE_POSITIONS_MASTER.locations) {
    rows.push({
      rowNumber: rowNumber++,
      category: "locations",
      name: loc.name,
      code: loc.code,
      isActive: true,
      location: "",
      floor: "",
      department: "",
      section: "",
      action: "CREATE",
      message: "Built-in Employee Positions",
    });
  }
  pushAll("sections", EMPLOYEE_POSITIONS_MASTER.sections);
  pushAll("shifts", EMPLOYEE_POSITIONS_MASTER.shifts);

  return commitOrgMasterImport(user, "Employee Positions (Built-in Master).xlsx", "all", rows, ip);
}

export function sanitizeCsvCell(val: unknown): string {
  const s = String(val ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function buildOrgMasterTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Master Data Template");
  ws.columns = [
    { header: "Sl No.", key: "sl", width: 10 },
    { header: "Category", key: "category", width: 24 },
    { header: "Employee Position", key: "name", width: 32 },
    { header: "Code", key: "code", width: 14 },
    { header: "Department", key: "department", width: 22 },
    { header: "Location", key: "location", width: 18 },
    { header: "Is Active", key: "isActive", width: 12 },
  ];
  ws.addRow({ sl: 1, category: "Department", name: "1F - SAREES", code: "", department: "", location: "", isActive: "Yes" });
  ws.addRow({ sl: 2, category: "Section", name: "ALLEN SOLLY", code: "", department: "MENS", location: "", isActive: "Yes" });
  ws.addRow({ sl: 3, category: "Designation", name: "Sales Executive", code: "", department: "", location: "", isActive: "Yes" });
  ws.addRow({ sl: 4, category: "Division", name: "Mens", code: "", department: "", location: "", isActive: "Yes" });
  ws.addRow({ sl: 5, category: "Floor", name: "1F", code: "", department: "", location: "", isActive: "Yes" });
  ws.addRow({ sl: 6, category: "Location", name: "Davangere (D3)", code: "DAV", department: "", location: "", isActive: "Yes" });
  ws.addRow({ sl: 7, category: "Shift", name: "MEN1", code: "", department: "", location: "", isActive: "Yes" });
  ws.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function exportOrgMasterWorkbook(): Promise<Buffer> {
  const [depts, secs, desigs, locs, dyn] = await Promise.all([
    query<{ id: number; name: string; isActive: number }[]>("SELECT id, name, isActive FROM departments ORDER BY name"),
    query<{ id: number; name: string; departmentName: string | null; isActive: number }[]>(
      "SELECT s.id, s.name, d.name AS departmentName, s.isActive FROM employee_sections s LEFT JOIN departments d ON d.id = s.departmentId ORDER BY s.name",
    ),
    query<{ id: number; name: string; isActive: number }[]>("SELECT id, name, isActive FROM designations ORDER BY name"),
    query<{ id: number; name: string; code: string; isActive: number }[]>("SELECT id, name, code, isActive FROM locations ORDER BY name"),
    query<{ id: number; category: string; name: string; code: string | null; isActive: number }[]>(
      "SELECT id, category, name, code, isActive FROM dynamic_masters ORDER BY category, name",
    ),
  ]);

  const wb = new ExcelJS.Workbook();
  const addSheet = (title: string, cols: { header: string; key: string; width: number }[], rows: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(title);
    ws.columns = cols;
    ws.getRow(1).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
  };

  addSheet("Departments", [
    { header: "ID", key: "id", width: 10 },
    { header: "Department Name", key: "name", width: 30 },
    { header: "Status", key: "status", width: 12 },
  ], depts.map((d) => ({ id: d.id, name: d.name, status: d.isActive ? "Active" : "Inactive" })));

  addSheet("Sections", [
    { header: "ID", key: "id", width: 10 },
    { header: "Section Name", key: "name", width: 32 },
    { header: "Department", key: "department", width: 24 },
    { header: "Status", key: "status", width: 12 },
  ], secs.map((s) => ({ id: s.id, name: s.name, department: s.departmentName ?? "", status: s.isActive ? "Active" : "Inactive" })));

  addSheet("Designations", [
    { header: "ID", key: "id", width: 10 },
    { header: "Designation", key: "name", width: 32 },
    { header: "Status", key: "status", width: 12 },
  ], desigs.map((d) => ({ id: d.id, name: d.name, status: d.isActive ? "Active" : "Inactive" })));

  addSheet("Locations", [
    { header: "ID", key: "id", width: 10 },
    { header: "Code", key: "code", width: 12 },
    { header: "Location Name", key: "name", width: 28 },
    { header: "Status", key: "status", width: 12 },
  ], locs.map((l) => ({ id: l.id, code: l.code, name: l.name, status: l.isActive ? "Active" : "Inactive" })));

  addSheet("Positions & Attributes", [
    { header: "ID", key: "id", width: 10 },
    { header: "Category", key: "category", width: 18 },
    { header: "Name", key: "name", width: 30 },
    { header: "Code", key: "code", width: 14 },
    { header: "Status", key: "status", width: 12 },
  ], dyn.map((d) => ({ id: d.id, category: d.category, name: d.name, code: d.code ?? "", status: d.isActive ? "Active" : "Inactive" })));

  return Buffer.from(await wb.xlsx.writeBuffer());
}
