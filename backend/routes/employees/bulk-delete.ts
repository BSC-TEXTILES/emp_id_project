import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "../../lib/db";
import { handler, json, parseJson, HttpError, clientIp } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { deleteEmployeeCompletely, newReferenceId, requireDeleteUser } from "../../lib/deletion";
import { broadcast } from "../../lib/realtime";

const bulkDeleteSchema = z.object({
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "Select at least one employee to delete")
    .max(200, "Select at most 200 employees at a time"),
  confirmation: z
    .string()
    .trim()
    .refine((v) => v.toUpperCase() === "DELETE", {
      message: 'Type DELETE to confirm bulk employee deletion',
    }),
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireDeleteUser(req, "employees.delete", { entity: "employee", entityId: "bulk" });
  const body = await parseJson(req);
  const { ids } = bulkDeleteSchema.parse(body);
  const uniqueIds = [...new Set(ids)];

  const referenceId = newReferenceId();
  const ip = clientIp(req);

  const deleted: Array<{ id: number; employeeCode: string; referenceId: string }> = [];
  const anonymized: Array<{ id: number; employeeCode: string; referenceId: string }> = [];
  const failed: Array<{ id: number; employeeCode?: string; reason: string }> = [];

  for (const employeeId of uniqueIds) {
    const scoped = await db.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, employeeCode: true, fullName: true, locationId: true },
    });
    if (!scoped) {
      failed.push({ id: employeeId, reason: "Employee not found or already deleted" });
      continue;
    }

    try {
      await assertEmployeeIdInScope(user, scoped.id);
    } catch (error) {
      failed.push({
        id: employeeId,
        employeeCode: scoped.employeeCode,
        reason: error instanceof HttpError ? error.message : "Access denied for this employee",
      });
      continue;
    }

    try {
      const result = await deleteEmployeeCompletely({
        employeeId: scoped.id,
        confirmEmployeeCode: scoped.employeeCode,
        actor: user,
        ip,
      });

      broadcast(result.mode === "DELETED" ? "EMPLOYEE_DELETED" : "EMPLOYEE_UPDATED", {
        id: scoped.id,
        employeeCode: result.employeeCode,
      });

      if (result.mode === "DELETED") {
        deleted.push({ id: scoped.id, employeeCode: result.employeeCode, referenceId: result.referenceId });
      } else {
        anonymized.push({ id: scoped.id, employeeCode: result.employeeCode, referenceId: result.referenceId });
      }
    } catch (error) {
      failed.push({
        id: scoped.id,
        employeeCode: scoped.employeeCode,
        reason: error instanceof HttpError ? error.message : "Deletion failed",
      });
    }
  }

  if (deleted.length > 0 || anonymized.length > 0) {
    broadcast("METRICS_UPDATED", {});
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "EMPLOYEE_BULK_DELETED",
    entity: "employee",
    entityId: "bulk",
    referenceId,
    result: failed.length === 0 ? "SUCCESS" : deleted.length + anonymized.length > 0 ? "PARTIAL" : "FAILED",
    details: `Bulk delete processed ${uniqueIds.length} employee(s): ${deleted.length} deleted, ${anonymized.length} anonymised, ${failed.length} skipped/failed`,
    ip,
  });

  const processed = deleted.length + anonymized.length;
  const parts: string[] = [];
  if (deleted.length) parts.push(`${deleted.length} deleted`);
  if (anonymized.length) parts.push(`${anonymized.length} anonymised (statutory records retained)`);
  if (failed.length) parts.push(`${failed.length} skipped`);

  return json(
    {
      ok: processed > 0,
      referenceId,
      deletedCount: deleted.length,
      anonymizedCount: anonymized.length,
      failedCount: failed.length,
      deleted,
      anonymized,
      failed,
      message: parts.length ? parts.join(", ") : "No employees could be deleted",
    },
    { status: processed > 0 ? 200 : 409 },
  );
});
