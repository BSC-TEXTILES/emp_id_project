import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, requireApiUser, json, HttpError, clientIp } from "../../lib/http";
import { employeeWhereFor, assertEmployeeIdInScope } from "../../lib/scope";
import { writeAudit } from "../../lib/audit";
import { broadcast } from "../../lib/realtime";
import {
  calculateSalaryBreakdown,
  financialYearForMonth,
  normalizeSalaryMonth,
  round2,
} from "../../lib/salary-docs/calculations";

function canViewSalaryDocs(user: { roleCode: string; permissions: string[] }) {
  return (
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.view") ||
    user.permissions.includes("employees.view") ||
    user.permissions.includes("employee.self_service")
  );
}

function canEditSalaryDocs(user: { roleCode: string; permissions: string[] }) {
  return (
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.create") ||
    user.permissions.includes("salary_docs.edit") ||
    user.permissions.includes("employees.edit")
  );
}

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canViewSalaryDocs(user)) throw new HttpError(403, "Forbidden");

  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim() ?? "";
  const locationId = sp.get("locationId") ? Number(sp.get("locationId")) : null;
  const monthFilter = sp.get("month")?.trim() ?? "";
  const fyFilter = sp.get("financialYear")?.trim() ?? "";
  const docStatusFilter = sp.get("docStatus")?.trim().toUpperCase() ?? "";
  const payStatusFilter = sp.get("paymentStatus")?.trim().toUpperCase() ?? "";

  const empWhere = employeeWhereFor(user);
  if (locationId && Number.isInteger(locationId)) empWhere.locationId = locationId;
  if (q) {
    empWhere.OR = [
      { employeeCode: { contains: q } },
      { fullName: { contains: q } },
      { mobile: { contains: q } },
    ];
  }

  const [employees, locations, records, docs, configs] = await Promise.all([
    db.employee.findMany({
      where: empWhere,
      include: {
        location: { select: { id: true, code: true, name: true } },
        department: { select: { id: true, name: true } },
        designation: { select: { id: true, name: true } },
      },
      orderBy: { employeeCode: "asc" },
      take: 2000,
    }),
    db.location.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
    db.salaryRecord.findMany({
      where: {
        employee: empWhere,
        ...(monthFilter ? { salaryMonth: monthFilter } : {}),
        ...(fyFilter ? { financialYear: fyFilter } : {}),
        ...(docStatusFilter && docStatusFilter !== "ALL" ? { documentationStatus: docStatusFilter } : {}),
        ...(payStatusFilter && payStatusFilter !== "ALL" ? { paymentStatus: payStatusFilter } : {}),
      },
      include: {
        employee: {
          include: {
            location: { select: { id: true, code: true, name: true } },
            department: { select: { id: true, name: true } },
            designation: { select: { id: true, name: true } },
          },
        },
        documents: { select: { id: true } },
      },
      orderBy: [{ salaryMonth: "desc" }, { employeeCode: "asc" }],
      take: 3000,
    }),
    db.salaryDocument.findMany({
      where: { employee: empWhere },
      select: { id: true, employeeId: true, financialYear: true },
    }),
    db.salarySheetConfig.findMany({
      where: { isActive: true },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
  ]);

  const docCountByEmp = new Map<number, number>();
  for (const d of docs) {
    docCountByEmp.set(d.employeeId, (docCountByEmp.get(d.employeeId) ?? 0) + 1);
  }

  const recordEmpIds = new Set(records.map((r) => r.employeeId));
  const completeEmpIds = new Set(
    records.filter((r) => r.documentationStatus === "COMPLETE").map((r) => r.employeeId),
  );

  const summary = {
    totalEmployees: employees.length,
    completeDocumentation: completeEmpIds.size,
    incompleteDocumentation: Math.max(0, employees.length - completeEmpIds.size),
    pendingSalaryRecords: records.filter((r) => r.paymentStatus === "PENDING").length,
    syncedRecords: records.filter((r) => r.syncStatus === "SYNCED").length,
    failedSyncRecords: records.filter((r) => r.syncStatus === "FAILED" || r.syncStatus === "CONFLICT").length,
    employeesWithoutRecords: employees.filter((e) => !recordEmpIds.has(e.id)).length,
  };

  return json({
    summary,
    locations: locations.map((l) => ({ id: l.id, code: l.code, name: l.name })),
    employees: employees.map((e) => ({
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      location: e.location?.name ?? "",
      locationCode: e.location?.code ?? "",
      department: e.department?.name ?? "",
      designation: e.designation?.name ?? "",
      statusCode: e.statusCode,
      documentCount: docCountByEmp.get(e.id) ?? 0,
    })),
    records: records.map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      employeeCode: r.employeeCode,
      employeeName: r.employee?.fullName ?? "",
      location: r.employee?.location?.name ?? "",
      locationCode: r.employee?.location?.code ?? "",
      designation: r.employee?.designation?.name ?? "",
      department: r.employee?.department?.name ?? "",
      salaryMonth: r.salaryMonth,
      financialYear: r.financialYear,
      basicPay: Number(r.basicPay),
      allowances: Number(r.allowances),
      grossSalary: Number(r.grossSalary),
      deductions: Number(r.deductions),
      netSalary: Number(r.netSalary),
      paymentStatus: r.paymentStatus,
      paymentDate: r.paymentDate ? new Date(r.paymentDate).toISOString().slice(0, 10) : null,
      paymentReference: r.paymentReference,
      documentationStatus: r.documentationStatus,
      syncStatus: r.syncStatus,
      syncSource: r.syncSource,
      documentCount: r.documents?.length ?? docCountByEmp.get(r.employeeId) ?? 0,
      remarks: r.remarks,
      updatedAt: r.updatedAt,
    })),
    lastSync: configs[0]
      ? {
          id: configs[0].id,
          name: configs[0].name,
          lastSyncAt: configs[0].lastSyncAt,
          lastSyncStatus: configs[0].lastSyncStatus,
          lastSyncMessage: configs[0].lastSyncMessage,
        }
      : null,
  });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canEditSalaryDocs(user)) throw new HttpError(403, "Forbidden");

  const body = (await req.json()) as Record<string, unknown>;
  const employeeId = Number(body.employeeId);
  if (!Number.isInteger(employeeId) || employeeId < 1) throw new HttpError(422, "Valid employeeId is required");

  await assertEmployeeIdInScope(user, employeeId);
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, employeeCode: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  const salaryMonth = normalizeSalaryMonth(String(body.salaryMonth ?? ""));
  if (!salaryMonth) throw new HttpError(422, "Valid salaryMonth (YYYY-MM) is required");

  const financialYear = String(body.financialYear ?? "").trim() || financialYearForMonth(salaryMonth);
  const basicPay = round2(Number(body.basicPay ?? 0));
  const allowances = round2(Number(body.allowances ?? 0));
  const deductions = round2(Number(body.deductions ?? 0));
  const calc = calculateSalaryBreakdown({
    basicPay,
    otherAllowances: allowances,
    otherDeductions: deductions,
  });

  const paymentStatusRaw = String(body.paymentStatus ?? "PENDING").toUpperCase();
  const paymentStatus = ["PENDING", "PROCESSED", "PAID"].includes(paymentStatusRaw) ? paymentStatusRaw : "PENDING";
  const docStatusRaw = String(body.documentationStatus ?? "").toUpperCase();
  const documentationStatus =
    docStatusRaw === "COMPLETE" || docStatusRaw === "INCOMPLETE"
      ? docStatusRaw
      : calc.grossSalary > 0
        ? "COMPLETE"
        : "INCOMPLETE";

  const existing = await db.salaryRecord.findUnique({
    where: { employeeId_salaryMonth: { employeeId, salaryMonth } },
  });

  const payload = {
    employeeId,
    employeeCode: employee.employeeCode,
    salaryMonth,
    financialYear,
    basicPay: calc.basicPay,
    allowances: calc.allowances,
    grossSalary: calc.grossSalary,
    deductions: calc.totalDeductions,
    netSalary: calc.netSalary,
    paymentStatus,
    paymentDate: body.paymentDate ? new Date(String(body.paymentDate)) : null,
    paymentReference: body.paymentReference ? String(body.paymentReference).trim() : null,
    documentationStatus,
    syncStatus: "PENDING",
    syncSource: "HRMS",
    hrmsUpdatedAt: new Date(),
    remarks: body.remarks ? String(body.remarks).trim() : null,
    updatedById: user.id,
  };

  const saved = existing
    ? await db.salaryRecord.update({
        where: { id: existing.id },
        data: { ...payload, version: existing.version + 1 },
      })
    : await db.salaryRecord.create({
        data: { ...payload, version: 1 },
      });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: existing ? "SALARY_RECORD_UPDATED" : "SALARY_RECORD_CREATED",
    entity: "salary_record",
    entityId: String(saved.id),
    details: `${employee.employeeCode} (${salaryMonth}): Gross ₹${calc.grossSalary}, Net ₹${calc.netSalary}`,
    ip: clientIp(req),
  });
  broadcast("SALARY_DOCS_UPDATED", { employeeId, salaryMonth });

  return json({ record: saved }, { status: existing ? 200 : 201 });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canEditSalaryDocs(user)) throw new HttpError(403, "Forbidden");

  const body = (await req.json()) as Record<string, unknown>;
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(422, "Valid record id is required");

  const existing = await db.salaryRecord.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Salary record not found");
  await assertEmployeeIdInScope(user, existing.employeeId);

  const basicPay = body.basicPay !== undefined ? round2(Number(body.basicPay)) : Number(existing.basicPay);
  const allowances = body.allowances !== undefined ? round2(Number(body.allowances)) : Number(existing.allowances);
  const deductions = body.deductions !== undefined ? round2(Number(body.deductions)) : Number(existing.deductions);
  const grossSalary = round2(basicPay + allowances);
  const netSalary = round2(grossSalary - deductions);

  const paymentStatusRaw = body.paymentStatus ? String(body.paymentStatus).toUpperCase() : existing.paymentStatus;
  const paymentStatus = ["PENDING", "PROCESSED", "PAID"].includes(paymentStatusRaw) ? paymentStatusRaw : existing.paymentStatus;
  const documentationStatus = body.documentationStatus
    ? String(body.documentationStatus).toUpperCase()
    : existing.documentationStatus;

  const updated = await db.salaryRecord.update({
    where: { id },
    data: {
      basicPay,
      allowances,
      grossSalary,
      deductions,
      netSalary,
      paymentStatus,
      paymentDate: body.paymentDate !== undefined ? (body.paymentDate ? new Date(String(body.paymentDate)) : null) : existing.paymentDate,
      paymentReference:
        body.paymentReference !== undefined
          ? body.paymentReference
            ? String(body.paymentReference).trim()
            : null
          : existing.paymentReference,
      documentationStatus,
      remarks: body.remarks !== undefined ? (body.remarks ? String(body.remarks).trim() : null) : existing.remarks,
      syncStatus: "PENDING",
      hrmsUpdatedAt: new Date(),
      version: existing.version + 1,
      updatedById: user.id,
    },
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "SALARY_RECORD_UPDATED",
    entity: "salary_record",
    entityId: String(id),
    details: `${existing.employeeCode} (${existing.salaryMonth}): ${paymentStatus}, ${documentationStatus}, Net ₹${netSalary}`,
    ip: clientIp(req),
  });
  broadcast("SALARY_DOCS_UPDATED", { employeeId: existing.employeeId, salaryMonth: existing.salaryMonth });

  return json({ record: updated });
});
