import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { findExactEmployees } from "../../lib/exact-search";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import { createQrToken } from "../../lib/qr";
import { logActivity, writeAudit } from "../../lib/audit";

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("qr.manage");
  const p = req.nextUrl.searchParams;
  const q = p.get("q")?.trim();
  const departmentId = p.get("departmentId");
  const locationId = p.get("locationId");
  const statusCode = p.get("statusCode");

  const where: Record<string, unknown> = { ...employeeWhereFor(user) };
  if (departmentId) where.departmentId = Number(departmentId);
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
    take: 1000,
  });

  if (employees.length === 0) {
    throw new HttpError(404, "No employees found matching the criteria");
  }

  const results = [];
  const errors = [];

  // `where` already applies the caller's scope, so every employee here is in scope.
  // Load all active tokens in one query instead of one query per employee.
  const activeTokens = await db.employeeQrToken.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, isActive: true },
    select: { employeeId: true, token: true },
  });
  const activeByEmployee = new Map(activeTokens.map((t) => [t.employeeId, t]));

  for (const emp of employees) {
    try {
      const existing = activeByEmployee.get(emp.id);
      if (existing) {
        results.push({ employeeId: emp.id, employeeCode: emp.employeeCode, status: "exists", token: existing.token });
        continue;
      }

      const token = await createQrToken(emp.id, user.id);
      await logActivity({ employeeId: emp.id, actorId: user.id, action: "QR_GENERATED_BULK", details: "QR code generated via bulk operation" });
      
      results.push({ employeeId: emp.id, employeeCode: emp.employeeCode, status: "generated", token: token.token });
    } catch (e) {
      errors.push({ employeeId: emp.id, employeeCode: emp.employeeCode, error: e instanceof Error ? e.message : "Unknown error" });
    }
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "QR_BULK_GENERATED",
    entity: "employee",
    details: `Bulk QR generation: ${results.filter(r => r.status === "generated").length} generated, ${results.filter(r => r.status === "exists").length} already existed, ${errors.length} errors`,
    ip: clientIp(req),
  });

  return json({
    total: employees.length,
    generated: results.filter(r => r.status === "generated").length,
    existing: results.filter(r => r.status === "exists").length,
    errors: errors.length,
    results,
    errorDetails: errors.length ? errors : undefined,
  });
});