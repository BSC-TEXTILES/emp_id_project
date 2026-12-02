import { DbTypes, DbRequestError } from "../../database/types";
import { z } from "zod";
import { db } from "../../lib/db";
import { can } from "../../lib/auth";
import { handler, requireApiUser, HttpError, json } from "../../lib/http";
import { employeeWhereFor, assertEmployeeIdInScope } from "../../lib/scope";
import {
  registerLoan,
  recordRepayment,
  reverseRepayment,
  editLoanApplication,
  editLoanDisbursement,
  updateInstallmentSchedule,
  adjustRepayment,
} from "../../lib/loans/service";
import { calendarDate, parseMoney, loanSummary } from "../../lib/loans/accounting";

const date = z.string().refine(value => { try { calendarDate(value); return true; } catch { return false; } }, "Invalid date");
const amount = z.string().regex(/^\d+(\.\d{1,2})?$/).transform(parseMoney).refine(n => n > 0 && n <= 100000000000, "Amount is outside the supported range");
const interestRate = z.number().min(0).max(100).optional().default(0);
const interestMethod = z.enum(["ZERO_INTEREST", "FLAT", "REDUCING"]).optional().default("ZERO_INTEREST");

const create = z.object({
  action: z.literal("CREATE"),
  employeeId: z.number().int().positive(),
  category: z.string().trim().min(2).max(80),
  purpose: z.string().trim().min(3).max(2000),
  amount,
  tenure: z.number().int().min(1).max(600),
  applicationDate: date,
  firstDate: date,
  monthlyInstallment: amount.optional(),
  interestRate,
  interestMethod,
  guarantorEmployeeId: z.number().int().positive().optional(),
  guarantorName: z.string().trim().max(120).optional(),
  guarantorMobile: z.string().trim().max(20).optional(),
  guarantorRelationship: z.string().trim().max(80).optional(),
  guarantorDepartment: z.string().trim().max(80).optional(),
  guarantorDesignation: z.string().trim().max(80).optional(),
  guarantorLocation: z.string().trim().max(80).optional(),
  guarantorPhotoPath: z.string().optional(),
  guarantorDocuments: z.any().optional(),
  remarks: z.string().max(2000).optional(),
});

const paymentMode = z.enum(["CASH", "BANK_TRANSFER", "SALARY_DEDUCTION", "UPI", "CHEQUE", "OTHER"]).optional();

const recover = z.object({
  action: z.literal("REPAY"),
  loanId: z.number().int().positive(),
  amount,
  date,
  reference: z.string().trim().min(1).max(100),
  remarks: z.string().max(2000).optional(),
  paymentMode,
});

const reversal = z.object({
  action: z.literal("REVERSE"),
  loanId: z.number().int().positive(),
  repaymentId: z.number().int().positive(),
  reason: z.string().trim().min(1).max(2000)
});

const transition = z.object({
  action: z.enum(["APPROVE", "REJECT", "DISBURSE"]),
  loanId: z.number().int().positive(),
  date,
  remarks: z.string().trim().min(1).max(2000)
});

const editApplication = z.object({
  action: z.literal("EDIT_APPLICATION"),
  loanId: z.number().int().positive(),
  category: z.string().trim().min(2).max(80).optional(),
  purpose: z.string().trim().min(3).max(2000).optional(),
  amount: amount.optional(),
  tenure: z.number().int().min(1).max(600).optional(),
  applicationDate: date.optional(),
  firstDate: date.optional(),
  monthlyInstallment: amount.optional(),
  interestRate,
  interestMethod,
  guarantorEmployeeId: z.number().int().positive().optional(),
  guarantorName: z.string().trim().max(120).optional(),
  guarantorMobile: z.string().trim().max(20).optional(),
  guarantorRelationship: z.string().trim().max(80).optional(),
  guarantorDepartment: z.string().trim().max(80).optional(),
  guarantorDesignation: z.string().trim().max(80).optional(),
  guarantorLocation: z.string().trim().max(80).optional(),
  guarantorPhotoPath: z.string().optional(),
  guarantorDocuments: z.any().optional(),
  remarks: z.string().max(2000).optional(),
});

const editDisbursement = z.object({
  action: z.literal("EDIT_DISBURSEMENT"),
  loanId: z.number().int().positive(),
  disbursementDate: date,
  remarks: z.string().max(2000).optional(),
});

const updateSchedule = z.object({
  action: z.literal("UPDATE_SCHEDULE"),
  loanId: z.number().int().positive(),
  installments: z.array(z.object({
    number: z.number().int().positive(),
    dueDate: date,
  })).min(1),
  remarks: z.string().max(2000).optional(),
});

const adjustment = z.object({
  action: z.literal("ADJUST_REPAYMENT"),
  loanId: z.number().int().positive(),
  repaymentId: z.number().int().positive(),
  newAmount: amount,
  newDate: date,
  reason: z.string().trim().min(3).max(2000),
});

function serializable(value: unknown) {
  return JSON.parse(JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item));
}

export const GET = handler(async req => {
  const user = await requireApiUser();
  const managed = can(user, "loans.view");
  if (!managed && !can(user, "employee.self_service")) throw new HttpError(403, "Loan access is not permitted");

  const p = req.nextUrl.searchParams;
  const page = Math.max(1, Number(p.get("page")) || 1);
  const q = p.get("q")?.trim();
  const locationId = p.get("locationId");
  const employeeIdParam = p.get("employeeId");

  const employeeWhere: DbTypes.EmployeeWhereInput = employeeWhereFor(user);
  if (!managed) {
    const account = await db.user.findUnique({ where: { id: user.id }, select: { employee: { select: { id: true } } } });
    if (!account?.employee) return json({ loans: [], total: 0, page });
    employeeWhere.id = account.employee.id;
  } else if (employeeIdParam) {
    // Admin/HR can filter by specific employee ID
    const empId = z.coerce.number().int().positive().parse(employeeIdParam);
    // Verify the employee is within scope
    const { assertEmployeeIdInScope } = await import("../../lib/scope");
    await assertEmployeeIdInScope(user, empId);
    employeeWhere.id = empId;
  }

  if (locationId) {
    const locId = Number(locationId);
    if (user.locationScoped && !user.scopeLocationIds.includes(locId)) {
      throw new HttpError(403, "Location is outside your access");
    }
    employeeWhere.locationId = locId;
  }

  if (q) employeeWhere.OR = [{ employeeCode: { contains: q } }, { fullName: { contains: q } }, { mobile: { contains: q } }];

  const where: DbTypes.LoanWhereInput = { employee: employeeWhere };
  if (p.get("status")) where.status = p.get("status")!;
  if (p.get("id")) where.id = z.coerce.number().int().positive().parse(p.get("id"));

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

  const [rows, total] = await Promise.all([
    db.loan.findMany({
      where,
      skip: (page - 1) * 25,
      take: 25,
      orderBy: { createdAt: "desc" },
      include: {
        employee: {
          select: {
            id: true,
            employeeCode: true,
            fullName: true,
            mobile: true,
            photoPath: true,
            location: { select: { name: true } },
            department: { select: { name: true } },
            designation: { select: { name: true } }
          }
        },
        installments: { orderBy: { number: "asc" }, include: { allocations: { where: { repayment: { reversedAt: null } } } } },
        repayments: { orderBy: { paymentDate: "asc" } },
        events: { orderBy: { createdAt: "desc" }, take: 20 },
        documents: {
          where: { deletedAt: null },
          include: {
            versions: { orderBy: { version: "desc" }, take: 1 }
          }
        },
      },
    }),
    db.loan.count({ where }),
  ]);

  const loans = rows.map(loan => {
    const schedule = loan.installments.map((row: any) => ({
      number: row.number,
      dueDate: row.dueDate.toISOString().slice(0, 10),
      principal: Number(row.principal),
      interest: Number(row.interest),
      due: Number(row.principal + row.interest)
    }));
    const allocations = loan.installments.flatMap((row: any) =>
      row.allocations.map((a: any) => ({
        installment: row.number,
        principal: Number(a.principal),
        interest: Number(a.interest),
        amount: Number(a.principal + a.interest)
      }))
    );
    return { ...loan, summary: loanSummary(schedule, allocations, today), documents: loan.documents || [] };
  });

  return json(serializable({ loans, total, page }));
});

export const POST = handler(async req => {
  const input = z.discriminatedUnion("action", [create, recover, transition, reversal, editApplication, editDisbursement, updateSchedule, adjustment]).parse(await req.json());

  const user = await requireApiUser(
    input.action === "CREATE" ? "loans.create" :
    input.action === "REPAY" ? "loans.repay" :
    input.action === "REVERSE" ? "loans.reverse" :
    input.action === "EDIT_APPLICATION" ? "loans.edit" :
    input.action === "EDIT_DISBURSEMENT" ? "loans.approve" :
    input.action === "UPDATE_SCHEDULE" ? "loans.edit" :
    input.action === "ADJUST_REPAYMENT" ? "loans.reverse" :
    "loans.approve"
  );

  if (input.action === "CREATE") {
    await assertEmployeeIdInScope(user, input.employeeId);
    if (input.firstDate < input.applicationDate) throw new HttpError(422, "First repayment precedes application");

    let result;
    try {
      result = await registerLoan({ ...input, actorId: user.id, principal: input.amount });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof Error && !(error instanceof DbRequestError)) throw new HttpError(422, error.message);
      throw error;
    }
    return json(serializable(result), { status: 201 });
  }

  const loan = await db.loan.findUnique({ where: { id: input.loanId }, select: { employeeId: true } });
  if (!loan) throw new HttpError(404, "Loan not found");
  await assertEmployeeIdInScope(user, loan.employeeId);

  if (input.action === "REPAY") return json(await recordRepayment({ ...input, actorId: user.id }));
  if (input.action === "REVERSE") return json(await reverseRepayment({ ...input, actorId: user.id }));
  if (input.action === "EDIT_APPLICATION") {
    return json(serializable(await editLoanApplication({
      loanId: input.loanId,
      actorId: user.id,
      category: input.category,
      purpose: input.purpose,
      principal: input.amount,
      tenure: input.tenure,
      applicationDate: input.applicationDate,
      firstDate: input.firstDate,
      monthlyInstallment: input.monthlyInstallment,
      interestRate: input.interestRate,
      interestMethod: input.interestMethod,
      guarantorEmployeeId: input.guarantorEmployeeId,
      guarantorName: input.guarantorName,
      guarantorMobile: input.guarantorMobile,
      guarantorRelationship: input.guarantorRelationship,
      guarantorDepartment: input.guarantorDepartment,
      guarantorDesignation: input.guarantorDesignation,
      guarantorLocation: input.guarantorLocation,
      guarantorPhotoPath: input.guarantorPhotoPath,
      guarantorDocuments: input.guarantorDocuments,
      remarks: input.remarks,
    })));
  }
  if (input.action === "EDIT_DISBURSEMENT") {
    return json(serializable(await editLoanDisbursement({
      loanId: input.loanId,
      actorId: user.id,
      disbursementDate: input.disbursementDate,
      remarks: input.remarks,
    })));
  }
  if (input.action === "UPDATE_SCHEDULE") {
    return json(await updateInstallmentSchedule({
      loanId: input.loanId,
      actorId: user.id,
      installments: input.installments,
      remarks: input.remarks,
    }));
  }
  if (input.action === "ADJUST_REPAYMENT") {
    return json(await adjustRepayment({
      loanId: input.loanId,
      repaymentId: input.repaymentId,
      actorId: user.id,
      newAmount: input.newAmount,
      newDate: input.newDate,
      reason: input.reason,
    }));
  }
  if (["APPROVE", "REJECT", "DISBURSE"].includes(input.action)) {
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
      const current = await tx.loan.findUniqueOrThrow({ where: { id: input.loanId } });
      if (input.action === "DISBURSE" ? current.status !== "APPROVED" : current.status !== "PENDING") {
        throw new HttpError(409, "Loan status changed; refresh and try again");
      }
      if (calendarDate(input.date) < current.applicationDate) throw new HttpError(422, "Date precedes application");
      if (input.action === "DISBURSE" && calendarDate(input.date) > current.firstRepaymentDate) {
        throw new HttpError(422, "Disbursement cannot be after the first scheduled repayment");
      }
      const status = input.action === "APPROVE" ? "APPROVED" : input.action === "REJECT" ? "REJECTED" : "ACTIVE";
      const updated = await tx.loan.update({
        where: { id: current.id },
        data: {
          status,
          ...(input.action === "APPROVE" ? { approvedById: user.id, approvedAt: calendarDate(input.date) } : {}),
          ...(input.action === "DISBURSE" ? { disbursementDate: calendarDate(input.date) } : {}),
        }
      });
      await tx.loanAuditEvent.create({
        data: { loanId: current.id, actorId: user.id, action: input.action, details: { date: input.date, remarks: input.remarks, previousStatus: current.status } }
      });
      return updated;
    }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
    return json(serializable(result));
  }
  throw new HttpError(400, "Unknown loan action");
});