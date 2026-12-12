import { NextRequest } from "next/server";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";
import { query } from "../../lib/db";

type Row = {
  kind: "EMPLOYEE" | "REGISTRATION";
  id: number;
  code: string;
  fullName: string;
  locationCode: string | null;
  status: string;
  updatedAt: Date;
  lastStep: string | null;
  lastStepStatus: string | null;
  lastStepAt: Date | null;
  completed: number;
};

/**
 * GET /api/audit/subjects?q=&locationId=&page=
 * Employees and in-progress registrations with their latest lifecycle step,
 * for the Employee Lifecycle Tracking list. Scoped like the employee directory.
 */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!can(user, "lifecycle.view") && !can(user, "audit_trail.view")) {
    throw new HttpError(403, "You do not have permission to view lifecycle tracking");
  }
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 80);
  const locationId = Number(sp.get("locationId")) || null;
  const stage = sp.get("stage") ?? "";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const pageSize = 25;

  const empWhere: string[] = ["1=1"];
  const empParams: unknown[] = [];
  const regWhere: string[] = ["r.statusCode <> 'APPROVED'"];
  const regParams: unknown[] = [];
  const admin = user.roleCode === "SUPER_ADMIN";
  if (!admin && user.scopeLocationIds.length) {
    const m = user.scopeLocationIds.map(() => "?").join(",");
    empWhere.push(`e.locationId IN (${m})`);
    empParams.push(...user.scopeLocationIds);
    regWhere.push(`r.locationId IN (${m})`);
    regParams.push(...user.scopeLocationIds);
  }
  if (!admin && user.dataScope === "DEPARTMENTS") {
    const ids = user.scopeDepartmentIds.length ? user.scopeDepartmentIds : [-1];
    const m = ids.map(() => "?").join(",");
    empWhere.push(`e.departmentId IN (${m})`);
    empParams.push(...ids);
    regWhere.push(`r.departmentId IN (${m})`);
    regParams.push(...ids);
  }
  if (!admin && user.dataScope === "SELECTED") {
    const ids = user.scopeEmployeeIds.length ? user.scopeEmployeeIds : [-1];
    empWhere.push(`e.id IN (${ids.map(() => "?").join(",")})`);
    empParams.push(...ids);
    regWhere.push("1=0");
  }
  if (!admin && user.dataScope === "OWN") {
    empWhere.push("e.id = ?");
    empParams.push(user.employeeId ?? -1);
    regWhere.push("1=0");
  }
  if (locationId) {
    empWhere.push("e.locationId = ?");
    empParams.push(locationId);
    regWhere.push("r.locationId = ?");
    regParams.push(locationId);
  }
  if (q) {
    const v = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    empWhere.push("(e.employeeCode LIKE ? OR e.fullName LIKE ?)");
    empParams.push(v, v);
    regWhere.push("(r.referenceNo LIKE ? OR r.fullName LIKE ?)");
    regParams.push(v, v);
  }

  const sql = `
    SELECT * FROM (
      SELECT 'EMPLOYEE' AS kind, e.id, e.employeeCode AS code, e.fullName, l.code AS locationCode, e.statusCode AS status,
             e.updatedAt,
             le.step AS lastStep, le.stepStatus AS lastStepStatus, le.occurredAt AS lastStepAt,
             -- Same rule as the workflow diagram: card issued, or an approved employee with a QR code.
             (EXISTS (SELECT 1 FROM employee_lifecycle_events c WHERE c.employeeId = e.id AND c.step = 'ID_CARD_ISSUED' AND c.stepStatus = 'DONE')
               OR EXISTS (SELECT 1 FROM employee_qr_tokens t WHERE t.employeeId = e.id)) AS completed
        FROM employees e
        LEFT JOIN locations l ON l.id = e.locationId
        LEFT JOIN employee_lifecycle_events le ON le.id = (
          SELECT MAX(x.id) FROM employee_lifecycle_events x WHERE x.employeeId = e.id
        )
       WHERE ${empWhere.join(" AND ")}
      UNION ALL
      SELECT 'REGISTRATION' AS kind, r.id, r.referenceNo AS code, r.fullName, l.code AS locationCode, r.statusCode AS status,
             r.updatedAt,
             le.step AS lastStep, le.stepStatus AS lastStepStatus, le.occurredAt AS lastStepAt,
             0 AS completed
        FROM employee_registrations r
        LEFT JOIN locations l ON l.id = r.locationId
        LEFT JOIN employee_lifecycle_events le ON le.id = (
          SELECT MAX(x.id) FROM employee_lifecycle_events x WHERE x.registrationId = r.id
        )
       WHERE ${regWhere.join(" AND ")}
    ) s
    ${stage === "COMPLETED" ? "WHERE s.completed = 1" : stage === "IN_PROGRESS" ? "WHERE s.completed = 0" : stage ? "WHERE s.lastStep = ?" : ""}
    ORDER BY COALESCE(s.lastStepAt, s.updatedAt) DESC, s.id DESC
    LIMIT ? OFFSET ?`;
  const stepFilter = stage && stage !== "COMPLETED" && stage !== "IN_PROGRESS";
  const params = [...empParams, ...regParams, ...(stepFilter ? [stage] : [])];
  const rows = await query<Row[]>(sql, [...params, pageSize + 1, (page - 1) * pageSize]);
  return json({
    rows: rows.slice(0, pageSize).map((r) => ({
      ...r,
      completed: Boolean(Number(r.completed)),
      updatedAt: new Date(r.updatedAt).toISOString(),
      lastStepAt: r.lastStepAt ? new Date(r.lastStepAt).toISOString() : null,
    })),
    page,
    hasMore: rows.length > pageSize,
  });
});
