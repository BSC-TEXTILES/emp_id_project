/**
 * Deletion management.
 *
 * Every destructive endpoint goes through this module so that the same rules
 * apply everywhere:
 *   - server-side permission check (403 is audited as DENIED),
 *   - per-user rate limit for destructive requests,
 *   - one in-flight deletion per record (duplicate clicks get 409),
 *   - database work inside a single transaction,
 *   - files removed only after the transaction commits, only inside the
 *     storage root, and only when no remaining row still points at them,
 *   - an audit row with role, IP, result and a reference ID.
 *
 * Statutory and financial records (loans, payslips, PF/ESI, lunch amounts) are never
 * destroyed by an employee deletion. An employee who has them can only be
 * anonymised: personal data, photographs, documents, QR codes and registration
 * data are removed, while the payroll/statutory rows and the minimum
 * identification needed for them (employee ID, name, joining date, UAN/ESIC)
 * are retained.
 */
import crypto from "crypto";
import type { NextRequest } from "next/server";
import { db } from "./db";
import { getSessionUser, can, type SessionUser } from "./auth";
import { HttpError, clientIp } from "./http";
import { writeAudit } from "./audit";
import { rateLimit, rateLimitKey } from "./rate-limit";
import { deleteStoredFileStrict } from "./storage";

export const DELETE_RATE_LIMIT = { limit: 20, windowMs: 60_000 };

export function newReferenceId(): string {
  return `DEL-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * Authenticates and authorises a delete request. Unauthorised attempts are
 * written to the audit log before the 403 is returned.
 */
export async function requireDeleteUser(
  req: NextRequest,
  permission: string,
  target: { entity: string; entityId: string | number },
): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Authentication required");
  if (!can(user, permission)) {
    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: "DELETE_DENIED",
      entity: target.entity,
      entityId: target.entityId,
      details: `Missing permission ${permission}`,
      ip: clientIp(req),
      result: "DENIED",
    });
    throw new HttpError(403, "You do not have permission to delete this record");
  }
  const limited = rateLimit(rateLimitKey("delete", String(user.id)), DELETE_RATE_LIMIT.limit, DELETE_RATE_LIMIT.windowMs);
  if (!limited.ok) {
    throw new HttpError(429, `Too many delete requests. Try again in ${limited.retryAfter} seconds`);
  }
  return user;
}

const inFlight = new Set<string>();

/** Runs fn while holding a per-record lock; a concurrent duplicate request gets 409. */
export async function withDeleteLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (inFlight.has(key)) throw new HttpError(409, "This record is already being deleted");
  inFlight.add(key);
  try {
    return await fn();
  } finally {
    inFlight.delete(key);
  }
}

/** Parses a positive integer route id, rejecting anything else (no injection via ids). */
export function parseId(raw: string | undefined, label = "record"): number {
  const id = Number(raw);
  if (!raw || !/^\d+$/.test(raw) || !Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, `Invalid ${label} id`);
  return id;
}

/** Of the given stored paths, returns those that no database row references any more. */
export async function unreferencedPaths(paths: (string | null | undefined)[]): Promise<string[]> {
  const unique = [...new Set(paths.filter((p): p is string => !!p && p.trim() !== ""))];
  if (!unique.length) return [];
  const [emp, photos, docs, regs, regDocs, apps] = await Promise.all([
    db.employee.findMany({ where: { photoPath: { in: unique } }, select: { photoPath: true } }),
    db.employeePhoto.findMany({ where: { filePath: { in: unique } }, select: { filePath: true } }),
    db.employeeDocument.findMany({ where: { filePath: { in: unique } }, select: { filePath: true } }),
    db.employeeRegistration.findMany({ where: { photoPath: { in: unique } }, select: { photoPath: true } }),
    db.registrationDocument.findMany({ where: { filePath: { in: unique } }, select: { filePath: true } }),
    db.jobApplication.findMany({
      where: { OR: [{ photoPath: { in: unique } }, { resumePath: { in: unique } }] },
      select: { photoPath: true, resumePath: true },
    }),
  ]);
  const used = new Set<string>();
  for (const r of emp) if (r.photoPath) used.add(r.photoPath);
  for (const r of photos) used.add(r.filePath);
  for (const r of docs) used.add(r.filePath);
  for (const r of regs) if (r.photoPath) used.add(r.photoPath);
  for (const r of regDocs) used.add(r.filePath);
  for (const r of apps) {
    if (r.photoPath) used.add(r.photoPath);
    if (r.resumePath) used.add(r.resumePath);
  }
  return unique.filter((p) => !used.has(p));
}

/**
 * Removes files after the database commit. Paths are resolved inside the
 * storage root only (deleteStoredFile rejects traversal). Returns how many
 * could not be removed; file paths are never returned to the client.
 */
export async function removeFiles(paths: string[]): Promise<{ removed: number; failed: number }> {
  let removed = 0;
  let failed = 0;
  for (const p of paths) {
    try {
      await deleteStoredFileStrict(p);
      removed += 1;
    } catch (error) {
      failed += 1;
      console.error("[deletion] file removal failed", error instanceof Error ? error.message : error);
    }
  }
  return { removed, failed };
}

export type RetentionSummary = { loans: number; payslips: number; pf: number; esi: number; lunch?: number };

/** Lunch amount records (including deleted ones kept for history) reference the employee. */
async function lunchRecordCount(employeeId: number): Promise<number> {
  try {
    const rows = await db.$queryRawUnsafe<{ n: number | bigint }[]>("SELECT COUNT(*) AS n FROM lunch_records WHERE employeeId = ?", employeeId);
    return Number(rows[0]?.n ?? 0);
  } catch (error) {
    // Before migration 026 the table does not exist, so there is nothing to retain.
    if ((error as { code?: string }).code === "ER_NO_SUCH_TABLE") return 0;
    throw error;
  }
}

export async function employeeRetention(employeeId: number): Promise<RetentionSummary> {
  const [loans, payslips, pf, esi, lunch] = await Promise.all([
    db.loan.count({ where: { employeeId } }),
    db.payslip.count({ where: { employeeId } }),
    db.employeePfDetail.count({ where: { employeeId } }),
    db.employeeEsiDetail.count({ where: { employeeId } }),
    lunchRecordCount(employeeId),
  ]);
  return { loans, payslips, pf, esi, lunch };
}

export function mustRetain(r: RetentionSummary): boolean {
  return r.loans + r.payslips + r.pf + r.esi + (r.lunch ?? 0) > 0;
}

export type EmployeeDeletionResult = {
  mode: "DELETED" | "ANONYMIZED";
  referenceId: string;
  employeeCode: string;
  filesRemoved: number;
  filesFailed: number;
  retained: RetentionSummary;
};

/** Collects every stored file that belongs to an employee (photos, documents, registration uploads). */
async function employeeFiles(employeeId: number, registrationIds: number[]) {
  const [employee, photos, docs, regs, regDocs, apps] = await Promise.all([
    db.employee.findUnique({ where: { id: employeeId }, select: { photoPath: true } }),
    db.employeePhoto.findMany({ where: { employeeId }, select: { filePath: true } }),
    db.employeeDocument.findMany({ where: { employeeId }, select: { filePath: true } }),
    db.employeeRegistration.findMany({ where: { id: { in: registrationIds } }, select: { photoPath: true } }),
    db.registrationDocument.findMany({ where: { registrationId: { in: registrationIds } }, select: { filePath: true } }),
    db.jobApplication.findMany({ where: { convertedEmployeeId: employeeId }, select: { photoPath: true } }),
  ]);
  return [
    employee?.photoPath,
    ...photos.map((p) => p.filePath),
    ...docs.map((d) => d.filePath),
    ...regs.map((r) => r.photoPath),
    ...regDocs.map((d) => d.filePath),
    ...apps.map((a) => a.photoPath),
  ].filter((p): p is string => !!p);
}

/**
 * Permanently deletes an employee and everything that belongs to them, or
 * anonymises them when statutory/financial records must be retained.
 */
export async function deleteEmployeeCompletely(params: {
  employeeId: number;
  confirmEmployeeCode: string;
  actor: SessionUser;
  ip: string;
}): Promise<EmployeeDeletionResult> {
  const { employeeId, actor, ip } = params;
  const referenceId = newReferenceId();

  return withDeleteLock(`employee:${employeeId}`, async () => {
    const employee = await db.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, employeeCode: true, fullName: true, locationId: true, registrationId: true },
    });
    if (!employee) throw new HttpError(404, "Employee not found or already deleted");

    if (params.confirmEmployeeCode.trim().toUpperCase() !== employee.employeeCode.trim().toUpperCase()) {
      throw new HttpError(422, "The Employee ID you typed does not match. Deletion cancelled.");
    }

    const registrations = await db.employeeRegistration.findMany({
      where: { OR: [{ approvedEmployeeId: employeeId }, ...(employee.registrationId ? [{ id: employee.registrationId }] : [])] },
      select: { id: true },
    });
    const registrationIds = registrations.map((r) => r.id);
    const files = await employeeFiles(employeeId, registrationIds);
    const retained = await employeeRetention(employeeId);
    const anonymize = mustRetain(retained);

    try {
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM employees WHERE id = ${employeeId} FOR UPDATE`;

        // References from other modules are cleared, never cascaded into unrelated records.
        await tx.user.updateMany({ where: { employeeId }, data: { employeeId: null } });
        await tx.jobApplication.updateMany({ where: { convertedEmployeeId: employeeId }, data: { convertedEmployeeId: null } });
        await tx.asset.updateMany({ where: { assignedToId: employeeId }, data: { assignedToId: null } });

        // Registration data (registration documents cascade with it).
        if (registrationIds.length) {
          await tx.employeeRegistration.updateMany({ where: { id: { in: registrationIds } }, data: { approvedEmployeeId: null } });
          if (employee.registrationId) {
            await tx.employee.update({ where: { id: employeeId }, data: { registrationId: null } });
          }
          await tx.employeeRegistration.deleteMany({ where: { id: { in: registrationIds } } });
        }

        if (!anonymize) {
          // Photos, QR tokens, documents (+ verification history), activity, bank,
          // leave, birthday and assignment rows cascade from the employee.
          await tx.employee.delete({ where: { id: employeeId } });
          return;
        }

        // Restricted deletion: personal data goes, statutory/financial rows stay.
        await tx.employeeQrToken.deleteMany({ where: { employeeId } });
        await tx.employeePhoto.deleteMany({ where: { employeeId } });
        await tx.employeeDocument.deleteMany({ where: { employeeId } });
        await tx.employeeBankDetail.deleteMany({ where: { employeeId } });
        await tx.birthdayWish.deleteMany({ where: { employeeId } });
        await tx.birthdayNotification.deleteMany({ where: { employeeId } });
        await tx.employee.update({
          where: { id: employeeId },
          data: {
            statusCode: "INACTIVE",
            fatherName: "-",
            dateOfBirth: null,
            gender: null,
            mobile: "",
            altMobile: null,
            email: null,
            bloodGroup: null,
            maritalStatus: null,
            currentAddress: "",
            permanentAddress: null,
            state: null,
            district: null,
            pincode: null,
            photoPath: null,
            presentHouse: null, presentStreet: null, presentArea: null, presentVillage: null, presentCity: null,
            presentDistrict: null, presentState: null, presentPincode: null, presentCountry: null, presentPlaceId: null,
            permanentHouse: null, permanentStreet: null, permanentArea: null, permanentVillage: null, permanentCity: null,
            permanentDistrict: null, permanentState: null, permanentPincode: null, permanentCountry: null, permanentPlaceId: null,
            highestQualification: null,
            educationDetails: null,
            previousCompany: null,
            previousExperience: null,
            totalExperience: null,
            skills: null,
            certifications: null,
            otherInformation: null,
            emergencyContactName: null,
            emergencyContactPhone: null,
            emergencyContactRelation: null,
            bankName: null,
            accountHolderName: null,
            accountNumberEnc: null,
            ifscCode: null,
            branch: null,
            aadhaarEnc: null,
            panEnc: null,
          },
        });
        await tx.employeeActivityLog.create({
          data: {
            employeeId,
            actorId: actor.id,
            action: "EMPLOYEE_ANONYMIZED",
            details: `Personal data removed (${referenceId}); statutory and financial records retained`,
          },
        });
      });
    } catch (error) {
      await writeAudit({
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.roleCode,
        action: "EMPLOYEE_DELETE_FAILED",
        entity: "employee",
        entityId: employeeId,
        employeeCode: employee.employeeCode,
        referenceId,
        result: "FAILED",
        details: "Database transaction rolled back; no data was changed",
        ip,
      });
      console.error("[deletion] employee transaction failed", referenceId, error);
      throw new HttpError(500, `Deletion failed and was rolled back. Reference ${referenceId}`);
    }

    const { removed, failed } = await removeFiles(await unreferencedPaths(files));

    await writeAudit({
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.roleCode,
      action: anonymize ? "EMPLOYEE_ANONYMIZED" : "EMPLOYEE_DELETED",
      entity: "employee",
      entityId: employeeId,
      employeeCode: employee.employeeCode,
      referenceId,
      result: failed ? "PARTIAL" : "SUCCESS",
      details:
        `${anonymize ? "Anonymised" : "Permanently deleted"} ${employee.employeeCode} (${employee.fullName}); ` +
        `${registrationIds.length} registration(s) deleted; ${removed} file(s) removed` +
        (failed ? `; ${failed} file(s) could not be removed` : "") +
        (anonymize
          ? `; retained loans=${retained.loans}, payslips=${retained.payslips}, pf=${retained.pf}, esi=${retained.esi}, lunch=${retained.lunch ?? 0}`
          : ""),
      ip,
    });

    return {
      mode: anonymize ? "ANONYMIZED" : "DELETED",
      referenceId,
      employeeCode: employee.employeeCode,
      filesRemoved: removed,
      filesFailed: failed,
      retained,
    };
  });
}

/** Deletes a registration and its uploads (files still used by an employee are kept). */
export async function deleteRegistration(params: { registrationId: number; actor: SessionUser; ip: string }) {
  const { registrationId, actor, ip } = params;
  const referenceId = newReferenceId();
  return withDeleteLock(`registration:${registrationId}`, async () => {
    const reg = await db.employeeRegistration.findUnique({
      where: { id: registrationId },
      select: {
        id: true,
        fullName: true,
        photoPath: true,
        approvedEmployeeId: true,
        documents: { select: { filePath: true } },
      },
    });
    if (!reg) throw new HttpError(404, "Registration not found or already deleted");
    const files = [reg.photoPath, ...reg.documents.map((d: any) => d.filePath)];

    try {
      await db.$transaction(async (tx) => {
        await tx.employee.updateMany({ where: { registrationId }, data: { registrationId: null } });
        await tx.employeeRegistration.delete({ where: { id: registrationId } });
      });
    } catch (error) {
      await writeAudit({
        actorId: actor.id, actorName: actor.name, actorRole: actor.roleCode,
        action: "REGISTRATION_DELETE_FAILED", entity: "registration", entityId: registrationId,
        referenceId, result: "FAILED", details: "Database transaction rolled back", ip,
      });
      console.error("[deletion] registration transaction failed", referenceId, error);
      throw new HttpError(500, `Deletion failed and was rolled back. Reference ${referenceId}`);
    }

    const { removed, failed } = await removeFiles(await unreferencedPaths(files));
    await writeAudit({
      actorId: actor.id, actorName: actor.name, actorRole: actor.roleCode,
      action: "REGISTRATION_DELETED", entity: "registration", entityId: registrationId,
      referenceId, result: failed ? "PARTIAL" : "SUCCESS",
      details: `Deleted registration #${registrationId} (${reg.fullName})${reg.approvedEmployeeId ? "; the approved employee record was kept" : ""}; ${removed} file(s) removed${failed ? `; ${failed} failed` : ""}`,
      ip,
    });
    return { referenceId };
  });
}
