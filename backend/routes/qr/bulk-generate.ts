import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { findExactEmployees } from "../../lib/exact-search";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import { createQrToken } from "../../lib/qr";
import { logActivity, writeAudit } from "../../lib/audit";
import { CURRENT_CARD_DESIGN_VERSION, LEGACY_CARD_DESIGN_VERSION } from "../../lib/id-card/tokens";

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.manage");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const sectionId = p.get("sectionId");
  const locationId = p.get("locationId");
  const statusCode = p.get("statusCode");
  const rotateLegacy = p.get("rotateLegacy") === "1" || p.get("rotateLegacy") === "true";
  const forceRotate = p.get("forceRotate") === "1" || p.get("forceRotate") === "true";

  const where: Record<string, unknown> = { ...employeeWhereFor(user) };
  if (departmentId) where.departmentId = Number(departmentId);
  if (sectionId) where.sectionId = Number(sectionId);
  if (locationId) where.locationId = Number(locationId);
  if (statusCode) where.statusCode = statusCode;
  if (q) {
    const exact = await findExactEmployees(user, q, {
      departmentId: departmentId ? Number(departmentId) : null,
      locationId: locationId ? Number(locationId) : null,
      statusCode: statusCode || null,
    });
    const ids = exact.employees.map((e) => e.id);
    if (ids.length === 0) {
      throw new HttpError(404, exact.message ?? "No Employee Found");
    }
    where.id = { in: ids };
  }

  const employees = await db.employee.findMany({
    where,
    select: { id: true, employeeCode: true, fullName: true, locationId: true },
    take: 5000,
  });

  if (employees.length === 0) {
    throw new HttpError(404, "No employees found matching the criteria");
  }

  const results = [];
  const errors = [];

  // `where` already applies the caller's scope, so every employee here is in scope.
  // Load all active tokens in one query instead of one query per employee.
  const activeTokens = (await db.employeeQrToken.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, isActive: true },
    select: { employeeId: true, token: true, cardDesignVersion: true },
  })) as Array<{ employeeId: number; token: string; cardDesignVersion?: string | null }>;
  const activeByEmployee = new Map(activeTokens.map((t) => [t.employeeId, t]));

  for (const emp of employees) {
    try {
      const existing = activeByEmployee.get(emp.id);
      const isLegacy = existing && (existing.cardDesignVersion ?? LEGACY_CARD_DESIGN_VERSION) !== CURRENT_CARD_DESIGN_VERSION;
      if (existing && !forceRotate && !(rotateLegacy && isLegacy)) {
        results.push({ employeeId: emp.id, employeeCode: emp.employeeCode, status: "exists", token: existing.token });
        continue;
      }

      const token = await createQrToken(emp.id, user.id, db, {
        revokeReason: existing ? "MIGRATED_NEW_ID_CARD" : "REPLACED",
        cardDesignVersion: CURRENT_CARD_DESIGN_VERSION,
      });
      await logActivity({
        employeeId: emp.id,
        actorId: user.id,
        action: existing ? "QR_REPLACED_BULK" : "QR_GENERATED_BULK",
        details: existing ? "Old QR replaced via bulk v2 migration" : "QR code generated via bulk operation",
      });

      results.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        status: existing ? "replaced" : "generated",
        token: token.token,
      });
    } catch (e) {
      errors.push({ employeeId: emp.id, employeeCode: emp.employeeCode, error: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  const generated = results.filter((r) => r.status === "generated").length;
  const replaced = results.filter((r) => r.status === "replaced").length;
  const existingCount = results.filter((r) => r.status === "exists").length;

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "QR_BULK_GENERATED",
    entity: "employee",
    details: `Bulk QR generation: ${generated} generated, ${replaced} replaced, ${existingCount} already current, ${errors.length} errors`,
    ip: clientIp(req),
  });

  return json({
    total: employees.length,
    generated,
    replaced,
    existing: existingCount,
    errors: errors.length,
    results,
    errorDetails: errors.length ? errors : undefined,
  });
});