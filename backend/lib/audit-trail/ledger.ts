import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "../db";
import type { MysqlClient } from "../../database/mysql-client";
import { broadcast } from "../realtime";
import { describeEventType, type AuditResult, type LocationCaptureStatus } from "./catalog";
import { getAuditContext, type AuditActor } from "./context";
import { canonicalJson, hashEvent, type HashedFields } from "./hash";

type Executor = Pick<MysqlClient, "$queryRawUnsafe" | "$executeRawUnsafe">;

export type ExportDetails = {
  exportTransactionId: string;
  phase: "INITIATED" | "GENERATED" | "DELIVERED" | "FAILED";
  reportName?: string | null;
  format?: string | null;
  fileName?: string | null;
  fileBytes?: number | null;
  recordCount?: number | null;
  selectedEmployeeIds?: number[] | null;
  filters?: Record<string, unknown> | null;
};

export type ImportDetails = {
  importTransactionId: string;
  importType: string;
  fileName?: string | null;
  totalRows?: number | null;
  successRows?: number | null;
  failedRows?: number | null;
  duplicateRows?: number | null;
  updatedRows?: number | null;
  skippedRows?: number | null;
  errorReport?: unknown;
  status: "STARTED" | "COMPLETED" | "PARTIAL" | "FAILED";
};

export type AuditEventInput = {
  eventType: string;
  description?: string | null;
  result?: AuditResult;
  /** Defaults to the authenticated user of the current request. */
  actor?: AuditActor | null;
  /** Permission the action was authorised by (stored with the actor). */
  permission?: string | null;
  employeeId?: number | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  registrationId?: number | null;
  locationId?: number | null;
  entity?: string | null;
  entityId?: string | number | null;
  previousData?: unknown;
  updatedData?: unknown;
  remarks?: string | null;
  metadata?: Record<string, unknown>;
  /** Same key twice records once (unique index). */
  idempotencyKey?: string | null;
  occurredAt?: Date;
  transactionId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  export?: ExportDetails;
  import?: ImportDetails;
  legacyAuditId?: number | null;
  /** Ties an event to the employee_activity_logs row written for it. */
  activityLogId?: number | null;
};

export type RecordedEvent = { id: number; eventUid: string; transactionId: string; hash: string };

const SECRET_KEY = /pass(word)?|token|secret|otp|cookie|authorization|session|hash|aadhaar|pan(number|enc)?$|account(number|numberenc|numberencrypted)$|_enc$|enc$/i;

/** Removes credentials and masks identity numbers in snapshots before they are stored. */
export function sanitizeSnapshot(value: unknown, depth = 0): unknown {
  if (value == null || depth > 6) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => sanitizeSnapshot(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY.test(key)) {
        out[key] = v == null || v === "" ? v : "***REDACTED***";
      } else {
        out[key] = sanitizeSnapshot(v, depth + 1);
      }
    }
    return out;
  }
  if (typeof value === "string") {
    return value
      .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, (m) => `XXXX-XXXX-${m.slice(-4)}`)
      .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, (m) => `${m.slice(0, 2)}XXXXX${m.slice(-2)}`)
      .slice(0, 4000);
  }
  return value;
}

const cut = (v: string | null | undefined, n: number) => (v == null ? null : String(v).slice(0, n));

/** Builds the stored row (without chain hashes). Pure, apart from reading the request context. */
export function buildEventRow(input: AuditEventInput) {
  const ctx = getAuditContext();
  const def = describeEventType(input.eventType);
  const actor = input.actor === undefined ? (ctx?.actor ?? null) : input.actor;
  const occurredAt = input.occurredAt ?? new Date();
  const previousData = input.previousData === undefined ? null : sanitizeSnapshot(input.previousData);
  const updatedData = input.updatedData === undefined ? null : sanitizeSnapshot(input.updatedData);
  return {
    eventUid: crypto.randomUUID(),
    transactionId: cut(input.transactionId ?? ctx?.transactionId ?? `SYS-${Date.now().toString(36).toUpperCase()}`, 40)!,
    idempotencyKey: cut(input.idempotencyKey ?? null, 120),
    occurredAt,
    category: def.category,
    eventType: cut(input.eventType, 80)!,
    description: cut(input.description?.trim() || def.label, 500)!,
    result: input.result ?? "SUCCESS",
    actorUserId: actor?.id ?? null,
    actorName: cut(actor?.name ?? null, 120),
    actorRole: cut(actor?.roleCode ?? null, 60),
    actorPermissions: cut(input.permission ?? null, 255),
    sessionRef: actor?.sessionId
      ? crypto.createHash("sha256").update(String(actor.sessionId)).digest("hex").slice(0, 32)
      : null,
    employeeId: input.employeeId ?? null,
    employeeCode: cut(input.employeeCode ?? null, 40),
    employeeName: cut(input.employeeName ?? null, 160),
    registrationId: input.registrationId ?? null,
    locationId: input.locationId ?? null,
    locationCode: null as string | null,
    entity: cut(input.entity ?? null, 60),
    entityId: input.entityId == null ? null : cut(String(input.entityId), 60),
    ip: cut(input.ip ?? ctx?.ip ?? null, 64),
    userAgent: cut(input.userAgent ?? ctx?.userAgent ?? null, 255),
    deviceType: ctx?.deviceType ?? null,
    browser: ctx?.browser ?? null,
    os: ctx?.os ?? null,
    httpMethod: ctx?.method ?? null,
    requestPath: ctx?.path ?? null,
    locationCaptureStatus: "NOT_REQUESTED" as LocationCaptureStatus,
    previousData,
    updatedData,
    remarks: input.remarks ? String(input.remarks).slice(0, 4000) : null,
    legacyAuditId: input.legacyAuditId ?? null,
    step: def.step ?? null,
    stepStatus: def.stepStatus ?? null,
    stage: def.category,
  };
}

type EventRow = ReturnType<typeof buildEventRow>;

/** Fills employee / registration / location names the caller did not supply. */
async function enrich(row: EventRow, ex: Executor) {
  if (row.registrationId && (!row.employeeName || !row.locationId)) {
    const regs = await ex.$queryRawUnsafe<{ fullName: string; locationId: number | null; approvedEmployeeId: number | null }[]>(
      "SELECT fullName, locationId, approvedEmployeeId FROM employee_registrations WHERE id = ?",
      row.registrationId,
    );
    const reg = regs[0];
    if (reg) {
      row.employeeName ??= cut(reg.fullName, 160);
      row.locationId ??= reg.locationId;
      row.employeeId ??= reg.approvedEmployeeId;
    }
  }
  if (row.employeeId && (!row.employeeCode || !row.employeeName || !row.locationId)) {
    const emps = await ex.$queryRawUnsafe<{ employeeCode: string; fullName: string; locationId: number | null }[]>(
      "SELECT employeeCode, fullName, locationId FROM employees WHERE id = ?",
      row.employeeId,
    );
    const emp = emps[0];
    if (emp) {
      row.employeeCode ??= emp.employeeCode;
      row.employeeName ??= cut(emp.fullName, 160);
      row.locationId ??= emp.locationId;
    }
  }
  if (row.employeeCode && !row.employeeId) {
    const emps = await ex.$queryRawUnsafe<{ id: number; fullName: string; locationId: number | null }[]>(
      "SELECT id, fullName, locationId FROM employees WHERE employeeCode = ?",
      row.employeeCode,
    );
    if (emps[0]) {
      row.employeeId = emps[0].id;
      row.employeeName ??= cut(emps[0].fullName, 160);
      row.locationId ??= emps[0].locationId;
    }
  }
  if (row.locationId) {
    const locs = await ex.$queryRawUnsafe<{ code: string }[]>("SELECT code FROM locations WHERE id = ?", row.locationId);
    row.locationCode = locs[0]?.code ?? null;
  }
  // A consented browser location posted earlier for this transaction.
  if (row.actorUserId) {
    const loc = await ex.$queryRawUnsafe<{ captureStatus: string }[]>(
      "SELECT captureStatus FROM location_activity_logs WHERE transactionId = ? AND userId = ? ORDER BY id DESC LIMIT 1",
      row.transactionId,
      row.actorUserId,
    );
    if (loc[0]) row.locationCaptureStatus = loc[0].captureStatus as LocationCaptureStatus;
  }
}

function hashedFields(row: EventRow): HashedFields {
  return {
    eventUid: row.eventUid,
    transactionId: row.transactionId,
    occurredAt: row.occurredAt,
    category: row.category,
    eventType: row.eventType,
    description: row.description,
    result: row.result,
    actorUserId: row.actorUserId,
    actorName: row.actorName,
    actorRole: row.actorRole,
    employeeId: row.employeeId,
    employeeCode: row.employeeCode,
    registrationId: row.registrationId,
    locationId: row.locationId,
    entity: row.entity,
    entityId: row.entityId,
    ip: row.ip,
    previousData: row.previousData,
    updatedData: row.updatedData,
    remarks: row.remarks,
  };
}

async function insertRow(row: EventRow, input: AuditEventInput, ex: Executor): Promise<RecordedEvent> {
  await enrich(row, ex);

  // Serialise chain writers on the single head row.
  const heads = await ex.$queryRawUnsafe<{ lastHash: string }[]>(
    "SELECT lastHash FROM audit_chain_state WHERE id = 1 FOR UPDATE",
  );
  let prevHash = heads[0]?.lastHash;
  if (!prevHash) {
    await ex.$executeRawUnsafe(
      "INSERT IGNORE INTO audit_chain_state (id, lastEventId, lastHash) VALUES (1, 0, ?)",
      "0".repeat(64),
    );
    const again = await ex.$queryRawUnsafe<{ lastHash: string }[]>("SELECT lastHash FROM audit_chain_state WHERE id = 1 FOR UPDATE");
    prevHash = again[0].lastHash;
  }
  const hash = hashEvent(prevHash, hashedFields(row));

  await ex.$executeRawUnsafe(
    `INSERT INTO audit_transaction_logs
      (eventUid, transactionId, idempotencyKey, occurredAt, timezone, category, eventType, description, result,
       actorUserId, actorName, actorRole, actorPermissions, sessionRef, employeeId, employeeCode, employeeName,
       registrationId, locationId, locationCode, entity, entityId, ip, userAgent, deviceType, browser, os,
       httpMethod, requestPath, locationCaptureStatus, previousData, updatedData, remarks, prevHash, hash, legacyAuditId)
     VALUES (?, ?, ?, ?, 'UTC', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.eventUid,
    row.transactionId,
    row.idempotencyKey,
    row.occurredAt,
    row.category,
    row.eventType,
    row.description,
    row.result,
    row.actorUserId,
    row.actorName,
    row.actorRole,
    row.actorPermissions,
    row.sessionRef,
    row.employeeId,
    row.employeeCode,
    row.employeeName,
    row.registrationId,
    row.locationId,
    row.locationCode,
    row.entity,
    row.entityId,
    row.ip,
    row.userAgent,
    row.deviceType,
    row.browser,
    row.os,
    row.httpMethod,
    row.requestPath,
    row.locationCaptureStatus,
    row.previousData == null ? null : canonicalJson(row.previousData),
    row.updatedData == null ? null : canonicalJson(row.updatedData),
    row.remarks,
    prevHash,
    hash,
    row.legacyAuditId,
  );
  const idRows = await ex.$queryRawUnsafe<{ id: number }[]>("SELECT id FROM audit_transaction_logs WHERE eventUid = ?", row.eventUid);
  const id = Number(idRows[0].id);
  await ex.$executeRawUnsafe(
    "UPDATE audit_chain_state SET lastEventId = ?, lastHash = ?, updatedAt = CURRENT_TIMESTAMP(3) WHERE id = 1",
    id,
    hash,
  );

  if (input.metadata) {
    for (const [key, value] of Object.entries(sanitizeSnapshot(input.metadata) as Record<string, unknown>)) {
      if (value === undefined) continue;
      await ex.$executeRawUnsafe(
        "INSERT INTO audit_event_metadata (eventId, metaKey, metaValue) VALUES (?, ?, ?)",
        id,
        key.slice(0, 80),
        typeof value === "string" ? value.slice(0, 8000) : canonicalJson(value).slice(0, 8000),
      );
    }
  }

  if (row.step && (row.employeeId || row.registrationId)) {
    await ex.$executeRawUnsafe(
      "INSERT INTO employee_lifecycle_events (eventId, employeeId, registrationId, stage, step, stepStatus, occurredAt) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id,
      row.employeeId,
      row.registrationId,
      row.stage,
      row.step,
      row.stepStatus,
      row.occurredAt,
    );
  }

  if (input.export) {
    const e = input.export;
    await ex.$executeRawUnsafe(
      `INSERT INTO export_activity_logs (eventId, exportTransactionId, phase, reportName, exportFormat, fileName, fileBytes,
        recordCount, selectedEmployeeIds, filters, occurredAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      e.exportTransactionId.slice(0, 40),
      e.phase,
      cut(e.reportName ?? null, 80),
      cut(e.format ?? null, 20),
      cut(e.fileName ?? null, 255),
      e.fileBytes ?? null,
      e.recordCount ?? null,
      e.selectedEmployeeIds?.length ? e.selectedEmployeeIds.slice(0, 2000).join(",") : null,
      e.filters ? canonicalJson(sanitizeSnapshot(e.filters)) : null,
      row.occurredAt,
    );
  }

  if (input.import) {
    const i = input.import;
    await ex.$executeRawUnsafe(
      `INSERT INTO import_activity_logs (eventId, importTransactionId, importType, fileName, totalRows, successRows, failedRows,
        duplicateRows, updatedRows, skippedRows, errorReport, importStatus, occurredAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      i.importTransactionId.slice(0, 40),
      i.importType.slice(0, 60),
      cut(i.fileName ?? null, 255),
      i.totalRows ?? null,
      i.successRows ?? null,
      i.failedRows ?? null,
      i.duplicateRows ?? null,
      i.updatedRows ?? null,
      i.skippedRows ?? null,
      i.errorReport == null ? null : canonicalJson(sanitizeSnapshot(i.errorReport)).slice(0, 60000),
      i.status,
      row.occurredAt,
    );
  }

  // Link the consented location to the business event it was captured for
  // (the LOCATION_* consent event itself does not claim it).
  if (row.actorUserId && row.locationCaptureStatus !== "NOT_REQUESTED" && row.category !== "LOCATION") {
    await ex.$executeRawUnsafe(
      "UPDATE location_activity_logs SET eventId = ? WHERE transactionId = ? AND userId = ? AND eventId IS NULL",
      id,
      row.transactionId,
      row.actorUserId,
    );
  }

  if (input.activityLogId) {
    await ex.$executeRawUnsafe("UPDATE employee_activity_logs SET auditEventId = ? WHERE id = ?", id, input.activityLogId);
  }

  if (row.category === "REGISTRATION" && (row.registrationId || row.employeeId)) {
    await ex.$executeRawUnsafe(
      `INSERT IGNORE INTO employee_registration_history
        (eventId, registrationId, employeeId, eventType, statusCode, locationId, locationCode, actorUserId, actorName, remarks, occurredAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      row.registrationId,
      row.employeeId,
      row.eventType,
      row.stepStatus ?? row.result,
      row.locationId,
      row.locationCode,
      row.actorUserId,
      row.actorName,
      row.remarks,
      row.occurredAt,
    );
  }

  if ((row.category === "HR_VERIFICATION" || row.category === "MANAGEMENT_APPROVAL") && (row.registrationId || row.employeeId)) {
    const tier = row.category === "MANAGEMENT_APPROVAL" ? "MANAGEMENT" : "HR";
    await ex.$executeRawUnsafe(
      `INSERT IGNORE INTO employee_approval_history
        (eventId, registrationId, employeeId, approvalTier, eventType, decision, actorUserId, actorName, actorRole, remarks, occurredAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      row.registrationId,
      row.employeeId,
      tier,
      row.eventType,
      row.stepStatus ?? row.result,
      row.actorUserId,
      row.actorName,
      row.actorRole,
      row.remarks,
      row.occurredAt,
    );
  }

  if ((row.category === "ID_CARD" || row.step === "ID_CARD_ISSUED" || row.step === "COMPLETED") && row.employeeId) {
    await ex.$executeRawUnsafe(
      `INSERT IGNORE INTO employee_idcard_history
        (eventId, employeeId, employeeCode, eventType, cardStatus, actorUserId, actorName, remarks, occurredAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      row.employeeId,
      row.employeeCode,
      row.eventType,
      row.stepStatus ?? row.result,
      row.actorUserId,
      row.actorName,
      row.remarks,
      row.occurredAt,
    );
  }

  if (row.actorUserId != null) {
    await ex.$executeRawUnsafe(
      `INSERT IGNORE INTO user_activity_logs
        (eventId, userId, username, userRole, category, eventType, description, result, ip, locationCode, transactionId, occurredAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      row.actorUserId,
      row.actorName,
      row.actorRole,
      row.category,
      row.eventType,
      row.description,
      row.result,
      row.ip,
      row.locationCode,
      row.transactionId,
      row.occurredAt,
    );
  }

  return { id, eventUid: row.eventUid, transactionId: row.transactionId, hash };
}

function announce(row: EventRow, event: RecordedEvent, delayMs = 0) {
  const send = () =>
    broadcast(
      "AUDIT_EVENT",
      {
        id: event.id,
        eventType: row.eventType,
        category: row.category,
        result: row.result,
        employeeId: row.employeeId,
        registrationId: row.registrationId,
        locationId: row.locationId,
        step: row.step,
      },
      row.locationId,
      { permission: ["audit_trail.view", "lifecycle.view"] },
    );
  if (delayMs > 0) setTimeout(send, delayMs).unref?.();
  else send();
}

/**
 * Appends an event to the audit ledger.
 *
 * - With `tx`, the event is written inside the caller's transaction: if it cannot
 *   be stored, the operation rolls back with it (fails safely).
 * - With `critical: true`, a write failure is thrown to the caller.
 * - Otherwise a failed write is spooled to disk and retried later, so the record
 *   is not lost; the function then returns null.
 */
export async function recordAuditEvent(
  input: AuditEventInput,
  opts: { tx?: Executor; critical?: boolean } = {},
): Promise<RecordedEvent | null> {
  const row = buildEventRow(input);
  if (opts.tx) {
    const event = await insertRow(row, input, opts.tx);
    // Announce after the surrounding transaction has had time to commit.
    announce(row, event, 400);
    return event;
  }
  try {
    const event = await db.$transaction((tx) => insertRow(row, input, tx));
    announce(row, event);
    void flushSpool();
    return event;
  } catch (error) {
    if ((error as { code?: string }).code === "ER_DUP_ENTRY" && row.idempotencyKey) return null;
    if (opts.critical) throw error;
    console.error("[audit-trail] write failed; spooling event for retry", (error as Error).message);
    spoolEvent(row, input);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Durable retry spool                                                  */
/* ------------------------------------------------------------------ */

let flushing: Promise<void> | null = null;

/** Resolved lazily: storage.ts imports http.ts, which must not load during ledger import (cycle). */
async function spoolPaths() {
  const { STORAGE_ROOT } = await import("../storage");
  const dir = path.join(STORAGE_ROOT, "audit-spool");
  return { dir, file: path.join(dir, "pending.jsonl") };
}

function spoolEvent(row: EventRow, input: AuditEventInput) {
  void spoolPaths()
    .then(({ dir, file }) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(file, JSON.stringify({ row, input }) + "\n", { encoding: "utf8", mode: 0o600 });
    })
    .catch((error) => {
      // Last resort: the console log is the only remaining record.
      console.error("[audit-trail] CRITICAL: could not spool audit event", JSON.stringify(row), error);
    });
}

export async function pendingSpoolCount(): Promise<number> {
  try {
    const { file } = await spoolPaths();
    return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).length;
  } catch {
    return 0;
  }
}

/** Replays spooled events (oldest first). Each keeps its original eventUid, so a replay never duplicates. */
export function flushSpool(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    const { dir: SPOOL_DIR, file: SPOOL_FILE } = await spoolPaths();
    if (!fs.existsSync(SPOOL_FILE)) return;
    const processing = `${SPOOL_FILE}.${process.pid}.${Date.now()}`;
    try {
      fs.renameSync(SPOOL_FILE, processing);
    } catch {
      return;
    }
    const lines = fs.readFileSync(processing, "utf8").split("\n").filter(Boolean);
    const failed: string[] = [];
    for (const line of lines) {
      try {
        const { row, input } = JSON.parse(line) as { row: EventRow; input: AuditEventInput };
        row.occurredAt = new Date(row.occurredAt);
        await db.$transaction((tx) => insertRow(row, input, tx));
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === "ER_DUP_ENTRY") continue; // already stored
        failed.push(line);
      }
    }
    if (failed.length) {
      fs.mkdirSync(SPOOL_DIR, { recursive: true });
      fs.appendFileSync(SPOOL_FILE, failed.join("\n") + "\n", "utf8");
    }
    fs.rmSync(processing, { force: true });
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}
