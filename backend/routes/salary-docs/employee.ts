import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, requireApiUser, json, HttpError, clientIp } from "../../lib/http";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { maskAccount, decryptSecret } from "../../lib/crypto";
import { writeAudit } from "../../lib/audit";
import { broadcast } from "../../lib/realtime";
import { calculateSalaryBreakdown, round2 } from "../../lib/salary-docs/calculations";

function canViewEmployeeSalary(user: { roleCode: string; employeeId?: number | null; permissions: string[] }, targetEmpId: number) {
  if (user.roleCode === "SUPER_ADMIN") return true;
  if (user.permissions.includes("salary_docs.view") || user.permissions.includes("employees.view")) return true;
  if (user.permissions.includes("employee.self_service") && user.employeeId === targetEmpId) return true;
  return false;
}

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const employeeId = Number(req.nextUrl.searchParams.get("employeeId"));
  if (!Number.isInteger(employeeId) || employeeId < 1) {
    throw new HttpError(422, "Valid employeeId is required");
  }
  if (!canViewEmployeeSalary(user, employeeId)) throw new HttpError(403, "Forbidden");
  await assertEmployeeIdInScope(user, employeeId);

  const [employee, structures, records, documents, loans] = await Promise.all([
    db.employee.findUnique({
      where: { id: employeeId },
      include: {
        location: true,
        department: true,
        designation: true,
        bankDetail: true,
      },
    }),
    db.employeeSalaryStructure.findMany({
      where: { employeeId },
      orderBy: { effectiveFrom: "desc" },
    }),
    db.salaryRecord.findMany({
      where: { employeeId },
      orderBy: { salaryMonth: "desc" },
    }),
    db.salaryDocument.findMany({
      where: { employeeId },
      orderBy: [{ financialYear: "desc" }, { createdAt: "desc" }],
    }),
    db.loan.findMany({
      where: { employeeId, status: { in: ["ACTIVE", "DISBURSED"] } },
      select: { id: true, reference: true, principal: true, monthlyInstallment: true, status: true },
    }),
  ]);

  if (!employee) throw new HttpError(404, "Employee not found");

  const canViewBank =
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("bank.view") ||
    user.permissions.includes("bank.view_unmasked") ||
    user.permissions.includes("salary_docs.edit");
  const canViewUnmasked =
    user.roleCode === "SUPER_ADMIN" || user.permissions.includes("bank.view_unmasked");

  let bankInfo: Record<string, unknown> | null = null;
  if (canViewBank && (employee.bankDetail || employee.bankName)) {
    const bd = employee.bankDetail;
    let unmasked: string | null = null;
    if (canViewUnmasked && bd?.accountNumberEncrypted) {
      try {
        unmasked = decryptSecret(bd.accountNumberEncrypted);
      } catch {
        unmasked = null;
      }
    }
    bankInfo = {
      bankName: bd?.bankName ?? employee.bankName ?? "",
      accountHolderName: bd?.accountHolderName ?? employee.accountHolderName ?? employee.fullName,
      accountNumberMasked: bd?.accountNumberMasked ?? (employee.accountNumberEnc ? maskAccount("XXXX") : "—"),
      accountNumberUnmasked: unmasked,
      ifscCode: bd?.ifscCode ?? employee.ifscCode ?? "",
      branchName: bd?.branchName ?? employee.branch ?? "",
      verificationStatus: bd?.verificationStatus ?? "PENDING",
    };
  }

  return json({
    profile: {
      id: employee.id,
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      designation: employee.designation?.name ?? "",
      department: employee.department?.name ?? "",
      location: employee.location?.name ?? "",
      locationCode: employee.location?.code ?? "",
      joiningDate: employee.joiningDate ? new Date(employee.joiningDate).toISOString().slice(0, 10) : null,
      mobile: employee.mobile,
      email: employee.email,
      statusCode: employee.statusCode,
      photoPath: employee.photoPath,
    },
    bankDetails: bankInfo,
    currentStructure: structures.find((s) => s.isCurrent) ?? structures[0] ?? null,
    structures,
    records: records.map((r) => ({
      ...r,
      basicPay: Number(r.basicPay),
      allowances: Number(r.allowances),
      grossSalary: Number(r.grossSalary),
      deductions: Number(r.deductions),
      netSalary: Number(r.netSalary),
      paymentDate: r.paymentDate ? new Date(r.paymentDate).toISOString().slice(0, 10) : null,
    })),
    documents,
    activeLoans: loans.map((l) => ({
      id: l.id,
      reference: l.reference,
      principal: Number(l.principal) / 100,
      monthlyInstallment: Number(l.monthlyInstallment) / 100,
      status: l.status,
    })),
  });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const canEdit =
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.create") ||
    user.permissions.includes("salary_docs.edit") ||
    user.permissions.includes("employees.edit");
  if (!canEdit) throw new HttpError(403, "Forbidden");

  const body = (await req.json()) as Record<string, unknown>;
  const employeeId = Number(body.employeeId);
  if (!Number.isInteger(employeeId) || employeeId < 1) throw new HttpError(422, "Valid employeeId is required");
  await assertEmployeeIdInScope(user, employeeId);
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, employeeCode: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");

  const effectiveFromStr = String(body.effectiveFrom ?? "").trim();
  if (!effectiveFromStr || Number.isNaN(Date.parse(effectiveFromStr))) {
    throw new HttpError(422, "Valid effectiveFrom date (YYYY-MM-DD) is required");
  }
  const effectiveFrom = new Date(effectiveFromStr);

  const basicPay = round2(Number(body.basicPay ?? 0));
  const hra = round2(Number(body.hra ?? 0));
  const da = round2(Number(body.da ?? 0));
  const specialAllowance = round2(Number(body.specialAllowance ?? 0));
  const otherAllowances = round2(Number(body.otherAllowances ?? 0));
  const pfDeduction = round2(Number(body.pfDeduction ?? 0));
  const esiDeduction = round2(Number(body.esiDeduction ?? 0));
  const ptDeduction = round2(Number(body.ptDeduction ?? 0));
  const tdsDeduction = round2(Number(body.tdsDeduction ?? 0));
  const loanDeduction = round2(Number(body.loanDeduction ?? 0));
  const otherDeductions = round2(Number(body.otherDeductions ?? 0));

  const calc = calculateSalaryBreakdown({
    basicPay,
    hra,
    da,
    specialAllowance,
    otherAllowances,
    pfDeduction,
    esiDeduction,
    ptDeduction,
    tdsDeduction,
    loanDeduction,
    otherDeductions,
  });

  await db.employeeSalaryStructure.updateMany({
    where: { employeeId, isCurrent: true },
    data: { isCurrent: false },
  });

  const existing = await db.employeeSalaryStructure.findUnique({
    where: { employeeId_effectiveFrom: { employeeId, effectiveFrom } },
  });

  const data = {
    employeeId,
    effectiveFrom,
    basicPay,
    hra,
    da,
    specialAllowance,
    otherAllowances,
    pfDeduction,
    esiDeduction,
    ptDeduction,
    tdsDeduction,
    loanDeduction,
    otherDeductions,
    grossSalary: calc.grossSalary,
    totalDeductions: calc.totalDeductions,
    netSalary: calc.netSalary,
    revisionReason: body.revisionReason ? String(body.revisionReason).trim() : null,
    isCurrent: true,
    createdById: user.id,
  };

  const saved = existing
    ? await db.employeeSalaryStructure.update({ where: { id: existing.id }, data })
    : await db.employeeSalaryStructure.create({ data });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "SALARY_STRUCTURE_SAVED",
    entity: "employee_salary_structure",
    entityId: String(saved.id),
    details: `${employee.employeeCode} effective ${effectiveFromStr}: Gross ₹${calc.grossSalary}, Net ₹${calc.netSalary}`,
    ip: clientIp(req),
  });
  broadcast("SALARY_DOCS_UPDATED", { employeeId });

  return json({ structure: saved }, { status: existing ? 200 : 201 });
});
