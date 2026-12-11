import crypto from "node:crypto";
import { db } from "../db";
import { decryptSecret } from "../crypto";
import { employeeWhereFor } from "../scope";
import { writeAudit } from "../audit";
import { broadcast } from "../realtime";
import type { SessionUser } from "../auth";
import {
  financialYearForMonth,
  normalizeSalaryMonth,
  round2,
  validateSalaryAmounts,
} from "./calculations";

export type ServiceAccountCredentials = {
  client_email: string;
  private_key: string;
  token_uri?: string;
};

/** Extracts the Google Spreadsheet ID from a full URL or raw ID. */
export function parseSpreadsheetId(urlOrId: string): string {
  const trimmed = String(urlOrId ?? "").trim();
  if (!trimmed) throw new Error("Spreadsheet URL or ID is required");
  const match = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(trimmed);
  if (match) return match[1];
  if (/^[a-zA-Z0-9-_]{15,120}$/.test(trimmed)) return trimmed;
  throw new Error("Invalid Google Spreadsheet URL or ID");
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** Obtains a Google OAuth2 access token using a Service Account JSON key (zero external dependencies). */
export async function getGoogleAccessToken(creds: ServiceAccountCredentials): Promise<string> {
  if (!creds.client_email || !creds.private_key) {
    throw new Error("Service account JSON must contain client_email and private_key");
  }
  const now = Math.floor(Date.now() / 1000);
  const allowedTokenUris = new Set([
    "https://oauth2.googleapis.com/token",
    "https://accounts.google.com/o/oauth2/token",
  ]);
  const tokenUri = creds.token_uri?.trim() || "https://oauth2.googleapis.com/token";
  if (!allowedTokenUris.has(tokenUri)) {
    throw new Error("Disallowed Google OAuth2 token_uri");
  }

  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({
      iss: creds.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: tokenUri,
      iat: now,
      exp: now + 3500,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  const signature = base64Url(signer.sign(creds.private_key.replace(/\\n/g, "\n")));
  const jwt = `${signingInput}.${signature}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }).toString(),
  });
  const data = (await res.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "Failed to authenticate with Google OAuth2");
  }
  return data.access_token;
}

export type SheetAuthContext =
  | { mode: "SERVICE_ACCOUNT"; token: string }
  | { mode: "API_KEY"; apiKey: string };

export async function resolveSheetAuth(config: {
  authMode: string;
  encryptedCredentials?: string | null;
  encryptedApiKey?: string | null;
}): Promise<SheetAuthContext> {
  if (config.authMode === "API_KEY") {
    const key = config.encryptedApiKey ? decryptSecret(config.encryptedApiKey) : process.env.GOOGLE_SHEETS_API_KEY;
    if (!key) throw new Error("Google Sheets API Key is not configured");
    return { mode: "API_KEY", apiKey: key };
  }
  const rawCreds = config.encryptedCredentials
    ? decryptSecret(config.encryptedCredentials)
    : process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!rawCreds) {
    throw new Error("Google Service Account JSON credentials are not configured");
  }
  const parsed = JSON.parse(rawCreds) as ServiceAccountCredentials;
  const token = await getGoogleAccessToken(parsed);
  return { mode: "SERVICE_ACCOUNT", token };
}

export async function fetchGoogleSheetValues(
  spreadsheetId: string,
  sheetName: string,
  auth: SheetAuthContext,
): Promise<string[][]> {
  const encodedRange = encodeURIComponent(`${sheetName}!A1:Z5000`);
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodedRange}`;
  const url = auth.mode === "API_KEY" ? `${base}?key=${encodeURIComponent(auth.apiKey)}` : base;
  const headers: Record<string, string> = {};
  if (auth.mode === "SERVICE_ACCOUNT") headers.Authorization = `Bearer ${auth.token}`;

  const res = await fetch(url, { headers, cache: "no-store" });
  const data = (await res.json()) as { values?: string[][]; error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data.error?.message || `Google Sheets API error (${res.status})`);
  }
  return Array.isArray(data.values) ? data.values : [];
}

export async function updateGoogleSheetRow(
  spreadsheetId: string,
  sheetName: string,
  rowNumber: number,
  values: (string | number)[],
  token: string,
): Promise<void> {
  const range = encodeURIComponent(`${sheetName}!A${rowNumber}:M${rowNumber}`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueInputOption=USER_ENTERED`;
  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ values: [values] }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(data.error?.message || `Failed to update Google Sheet row ${rowNumber}`);
  }
}

export async function appendGoogleSheetRows(
  spreadsheetId: string,
  sheetName: string,
  rows: (string | number)[][],
  token: string,
): Promise<void> {
  if (rows.length === 0) return;
  const range = encodeURIComponent(`${sheetName}!A1:M1`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ values: rows }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(data.error?.message || "Failed to append rows to Google Sheet");
  }
}

export const SHEET_CANONICAL_HEADERS = [
  "Employee Number",
  "Employee Name",
  "Month",
  "Financial Year",
  "Basic Pay",
  "Allowances",
  "Gross Salary",
  "Deductions",
  "Net Salary",
  "Payment Status",
  "Payment Date",
  "Documentation Status",
  "Remarks",
] as const;

const HEADER_ALIASES: Record<string, string[]> = {
  employeeCode: ["EMPLOYEE NUMBER", "EMP NO", "EMP ID", "EMPLOYEE ID", "EMP CODE", "EMPLOYEE CODE"],
  employeeName: ["EMPLOYEE NAME", "NAME", "FULL NAME"],
  salaryMonth: ["MONTH", "SALARY MONTH", "PAY MONTH"],
  financialYear: ["FINANCIAL YEAR", "FY"],
  basicPay: ["BASIC PAY", "BASIC", "BASIC SALARY"],
  allowances: ["ALLOWANCES", "TOTAL ALLOWANCES", "ALLOWANCE"],
  grossSalary: ["GROSS SALARY", "GROSS", "TOTAL EARNINGS"],
  deductions: ["DEDUCTIONS", "TOTAL DEDUCTIONS", "DEDUCTION"],
  netSalary: ["NET SALARY", "NET PAY", "NET", "PAYABLE"],
  paymentStatus: ["PAYMENT STATUS", "STATUS", "PAY STATUS"],
  paymentDate: ["PAYMENT DATE", "PAID DATE"],
  documentationStatus: ["DOCUMENTATION STATUS", "DOC STATUS"],
  remarks: ["REMARKS", "NOTES", "COMMENT"],
  lastUpdated: ["LAST UPDATED", "UPDATED AT"],
};

function mapHeaderColumns(headerRow: string[]): Map<string, number> {
  const map = new Map<string, number>();
  headerRow.forEach((raw, idx) => {
    const clean = String(raw ?? "").toUpperCase().replace(/\s+/g, " ").trim();
    if (!clean) return;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (!map.has(field) && aliases.includes(clean)) {
        map.set(field, idx);
      }
    }
  });
  return map;
}

const num = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? round2(v) : 0;
  const cleaned = String(v ?? "").replace(/[₹,\s]/g, "").trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? round2(parsed) : 0;
};

export async function runGoogleSheetSync(input: {
  configId: number;
  direction?: "SHEET_TO_HRMS" | "HRMS_TO_SHEET" | "TWO_WAY";
  triggerType?: "MANUAL" | "SCHEDULED";
  user: SessionUser;
  forceOverwrite?: boolean;
}) {
  const config = await db.salarySheetConfig.findUnique({ where: { id: input.configId } });
  if (!config) throw new Error("Google Sheet configuration not found");

  const direction = input.direction ?? (config.syncDirection as "SHEET_TO_HRMS" | "HRMS_TO_SHEET" | "TWO_WAY") ?? "SHEET_TO_HRMS";
  const log = await db.salarySyncLog.create({
    data: {
      configId: config.id,
      direction,
      triggerType: input.triggerType ?? "MANUAL",
      status: "RUNNING",
      triggeredById: input.user.id,
    },
  });

  const errors: Array<{ row: number; employeeCode?: string; message: string }> = [];
  const conflicts: Array<{ row: number; employeeCode: string; salaryMonth: string; reason: string }> = [];
  const backupSnapshot: Array<Record<string, unknown>> = [];

  let totalRows = 0;
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  try {
    const auth = await resolveSheetAuth(config);
    const values = await fetchGoogleSheetValues(config.spreadsheetId, config.sheetName || "Sheet1", auth);

    const employees = await db.employee.findMany({
      where: employeeWhereFor(input.user),
      select: { id: true, employeeCode: true, fullName: true },
    });
    const empByCode = new Map(employees.map((e) => [e.employeeCode.trim().toUpperCase(), e]));

    if (direction === "SHEET_TO_HRMS" || direction === "TWO_WAY") {
      if (values.length < 2) {
        throw new Error("Google Sheet has no data rows below the header row");
      }
      const colMap = mapHeaderColumns(values[0]);
      if (!colMap.has("employeeCode") || !colMap.has("salaryMonth")) {
        throw new Error("Google Sheet header must contain 'Employee Number' (or 'EMP NO') and 'Month'");
      }

      const seenInSheet = new Set<string>();
      for (let i = 1; i < values.length; i++) {
        const row = values[i];
        const rowNum = i + 1;
        const rawCode = String(row[colMap.get("employeeCode")!] ?? "").trim();
        const rawMonth = String(row[colMap.get("salaryMonth")!] ?? "").trim();
        if (!rawCode && !rawMonth) continue;
        totalRows++;

        const emp = empByCode.get(rawCode.toUpperCase());
        if (!emp) {
          errors.push({ row: rowNum, employeeCode: rawCode, message: `Employee '${rawCode}' not found in your scope` });
          continue;
        }
        const salaryMonth = normalizeSalaryMonth(rawMonth);
        if (!salaryMonth) {
          errors.push({ row: rowNum, employeeCode: rawCode, message: `Invalid salary month '${rawMonth}'` });
          continue;
        }

        const dedupeKey = `${emp.id}:${salaryMonth}`;
        if (seenInSheet.has(dedupeKey)) {
          errors.push({ row: rowNum, employeeCode: rawCode, message: `Duplicate row in sheet for ${salaryMonth}` });
          continue;
        }
        seenInSheet.add(dedupeKey);

        const basicPay = colMap.has("basicPay") ? num(row[colMap.get("basicPay")!]) : 0;
        const allowances = colMap.has("allowances") ? num(row[colMap.get("allowances")!]) : 0;
        const grossSalary = colMap.has("grossSalary")
          ? num(row[colMap.get("grossSalary")!])
          : round2(basicPay + allowances);
        const deductions = colMap.has("deductions") ? num(row[colMap.get("deductions")!]) : 0;
        const rawNet = colMap.has("netSalary") ? num(row[colMap.get("netSalary")!]) : undefined;
        const validation = validateSalaryAmounts({ grossSalary, deductions, netSalary: rawNet });
        if (!validation.valid) {
          errors.push({ row: rowNum, employeeCode: rawCode, message: validation.error || "Invalid salary amounts" });
          continue;
        }

        const fyRaw = colMap.has("financialYear") ? String(row[colMap.get("financialYear")!] ?? "").trim() : "";
        const financialYear = fyRaw || financialYearForMonth(salaryMonth);
        const payStatusRaw = colMap.has("paymentStatus")
          ? String(row[colMap.get("paymentStatus")!] ?? "").trim().toUpperCase()
          : "PENDING";
        const paymentStatus = ["PENDING", "PROCESSED", "PAID"].includes(payStatusRaw) ? payStatusRaw : "PENDING";
        const docStatusRaw = colMap.has("documentationStatus")
          ? String(row[colMap.get("documentationStatus")!] ?? "").trim().toUpperCase()
          : "";
        const documentationStatus =
          docStatusRaw === "COMPLETE" || docStatusRaw === "INCOMPLETE"
            ? docStatusRaw
            : grossSalary > 0
              ? "COMPLETE"
              : "INCOMPLETE";
        const remarks = colMap.has("remarks") ? String(row[colMap.get("remarks")!] ?? "").trim() || null : null;
        const sheetUpdatedRaw = colMap.has("lastUpdated") ? String(row[colMap.get("lastUpdated")!] ?? "").trim() : "";
        const sheetUpdatedAt = sheetUpdatedRaw && !Number.isNaN(Date.parse(sheetUpdatedRaw)) ? new Date(sheetUpdatedRaw) : null;

        const existing = await db.salaryRecord.findUnique({
          where: { employeeId_salaryMonth: { employeeId: emp.id, salaryMonth } },
        });

        if (existing) {
          // Protect newer HRMS records from older sheet snapshots unless forced
          if (
            !input.forceOverwrite &&
            sheetUpdatedAt &&
            existing.hrmsUpdatedAt &&
            sheetUpdatedAt.getTime() < new Date(existing.hrmsUpdatedAt).getTime()
          ) {
            conflicts.push({
              row: rowNum,
              employeeCode: emp.employeeCode,
              salaryMonth,
              reason: "HRMS record is newer than Google Sheet timestamp",
            });
            await db.salaryRecord.update({
              where: { id: existing.id },
              data: { syncStatus: "CONFLICT", sheetRowNumber: rowNum },
            });
            continue;
          }

          const unchanged =
            Number(existing.grossSalary) === grossSalary &&
            Number(existing.deductions) === deductions &&
            existing.paymentStatus === paymentStatus &&
            existing.documentationStatus === documentationStatus;
          if (unchanged) {
            skippedCount++;
            continue;
          }

          backupSnapshot.push({
            id: existing.id,
            employeeCode: existing.employeeCode,
            salaryMonth: existing.salaryMonth,
            grossSalary: Number(existing.grossSalary),
            deductions: Number(existing.deductions),
            netSalary: Number(existing.netSalary),
            paymentStatus: existing.paymentStatus,
            version: existing.version,
          });

          await db.salaryRecord.update({
            where: { id: existing.id },
            data: {
              financialYear,
              basicPay,
              allowances,
              grossSalary,
              deductions,
              netSalary: validation.computedNet,
              paymentStatus,
              documentationStatus,
              remarks,
              syncStatus: "SYNCED",
              syncSource: "GOOGLE_SHEETS",
              sheetRowNumber: rowNum,
              sheetUpdatedAt: sheetUpdatedAt ?? new Date(),
              version: existing.version + 1,
              updatedById: input.user.id,
            },
          });
          updatedCount++;
        } else {
          await db.salaryRecord.create({
            data: {
              employeeId: emp.id,
              employeeCode: emp.employeeCode,
              salaryMonth,
              financialYear,
              basicPay,
              allowances,
              grossSalary,
              deductions,
              netSalary: validation.computedNet,
              paymentStatus,
              documentationStatus,
              remarks,
              syncStatus: "SYNCED",
              syncSource: "GOOGLE_SHEETS",
              sheetRowNumber: rowNum,
              sheetUpdatedAt: sheetUpdatedAt ?? new Date(),
              hrmsUpdatedAt: new Date(),
              version: 1,
              updatedById: input.user.id,
            },
          });
          createdCount++;
        }
      }
    }

    if (direction === "HRMS_TO_SHEET" || direction === "TWO_WAY") {
      if (auth.mode !== "SERVICE_ACCOUNT") {
        throw new Error("Two-way / HRMS-to-Sheet sync requires Service Account authentication");
      }
      const hrmsRecords = await db.salaryRecord.findMany({
        where: { employee: employeeWhereFor(input.user) },
        include: { employee: { select: { employeeCode: true, fullName: true } } },
        orderBy: [{ salaryMonth: "desc" }, { employeeCode: "asc" }],
      });
      const existingSheetKeys = new Map<string, number>();
      if (values.length >= 2) {
        const colMap = mapHeaderColumns(values[0]);
        const cIdx = colMap.get("employeeCode");
        const mIdx = colMap.get("salaryMonth");
        if (cIdx !== undefined && mIdx !== undefined) {
          for (let i = 1; i < values.length; i++) {
            const code = String(values[i][cIdx] ?? "").trim().toUpperCase();
            const m = normalizeSalaryMonth(String(values[i][mIdx] ?? ""));
            if (code && m) existingSheetKeys.set(`${code}:${m}`, i + 1);
          }
        }
      } else {
        await updateGoogleSheetRow(config.spreadsheetId, config.sheetName || "Sheet1", 1, [...SHEET_CANONICAL_HEADERS], auth.token);
      }

      const toAppend: (string | number)[][] = [];
      for (const rec of hrmsRecords) {
        const key = `${rec.employeeCode.toUpperCase()}:${rec.salaryMonth}`;
        const rowValues: (string | number)[] = [
          rec.employeeCode,
          rec.employee?.fullName ?? "",
          rec.salaryMonth,
          rec.financialYear,
          Number(rec.basicPay),
          Number(rec.allowances),
          Number(rec.grossSalary),
          Number(rec.deductions),
          Number(rec.netSalary),
          rec.paymentStatus,
          rec.paymentDate ? new Date(rec.paymentDate).toISOString().slice(0, 10) : "",
          rec.documentationStatus,
          rec.remarks ?? "",
        ];
        const targetRow = existingSheetKeys.get(key) ?? rec.sheetRowNumber;
        if (targetRow && (direction === "HRMS_TO_SHEET" || rec.syncStatus !== "SYNCED")) {
          await updateGoogleSheetRow(config.spreadsheetId, config.sheetName || "Sheet1", targetRow, rowValues, auth.token);
          await db.salaryRecord.update({
            where: { id: rec.id },
            data: { syncStatus: "SYNCED", sheetRowNumber: targetRow, sheetUpdatedAt: new Date() },
          });
          updatedCount++;
        } else if (!targetRow) {
          toAppend.push(rowValues);
        }
      }
      if (toAppend.length > 0) {
        await appendGoogleSheetRows(config.spreadsheetId, config.sheetName || "Sheet1", toAppend, auth.token);
        createdCount += toAppend.length;
      }
    }

    const finalStatus = errors.length === 0 && conflicts.length === 0 ? "SUCCESS" : createdCount + updatedCount > 0 ? "PARTIAL" : "FAILED";
    const summaryMsg = `Created ${createdCount}, updated ${updatedCount}, skipped ${skippedCount}, conflicts ${conflicts.length}, errors ${errors.length}`;

    await db.salarySyncLog.update({
      where: { id: log.id },
      data: {
        status: finalStatus,
        totalRows,
        createdCount,
        updatedCount,
        skippedCount,
        conflictCount: conflicts.length,
        failedCount: errors.length,
        conflictsJson: conflicts,
        errorsJson: errors,
        backupSnapshotJson: backupSnapshot.slice(0, 200),
        completedAt: new Date(),
      },
    });
    await db.salarySheetConfig.update({
      where: { id: config.id },
      data: {
        lastSyncAt: new Date(),
        lastSyncStatus: finalStatus,
        lastSyncMessage: summaryMsg,
      },
    });

    await writeAudit({
      actorId: input.user.id,
      actorName: input.user.name,
      actorRole: input.user.roleCode,
      action: "SALARY_SHEET_SYNC",
      entity: "salary_sheet_config",
      entityId: String(config.id),
      details: `${direction} (${input.triggerType ?? "MANUAL"}): ${summaryMsg}`,
    });
    broadcast("SALARY_DOCS_UPDATED", { configId: config.id });

    return {
      logId: log.id,
      status: finalStatus,
      totalRows,
      createdCount,
      updatedCount,
      skippedCount,
      conflictCount: conflicts.length,
      failedCount: errors.length,
      conflicts,
      errors,
      message: summaryMsg,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Google Sheets sync failed";
    await db.salarySyncLog.update({
      where: { id: log.id },
      data: {
        status: "FAILED",
        failedCount: Math.max(1, errors.length),
        errorsJson: [...errors, { row: 0, message }],
        completedAt: new Date(),
      },
    });
    await db.salarySheetConfig.update({
      where: { id: config.id },
      data: {
        lastSyncAt: new Date(),
        lastSyncStatus: "FAILED",
        lastSyncMessage: message,
      },
    });
    throw err;
  }
}
