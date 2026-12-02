import type { DbTypes } from "../../database/types";
import { z } from "zod";
import { db } from "../../lib/db";
import { can } from "../../lib/auth";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { employeeWhereFor } from "../../lib/scope";
import { loanAnalytics } from "../../lib/loans/analytics";
import { calendarDate } from "../../lib/loans/accounting";

export const GET = handler(async (req) => {
  const user = await requireApiUser();
  const managed = can(user, "loans.view");
  if (!managed && !can(user, "employee.self_service")) {
    throw new HttpError(403, "Loan access is not permitted");
  }

  const p = req.nextUrl.searchParams;
  const employeeWhere = employeeWhereFor(user);

  if (!managed) {
    const account = await db.user.findUnique({
      where: { id: user.id },
      select: { employee: { select: { id: true } } },
    });
    employeeWhere.id = account?.employee?.id ?? -1;
  }

  if (p.get("locationId")) {
    const locationId = z.coerce.number().int().positive().parse(p.get("locationId"));
    if (user.locationScoped && !user.scopeLocationIds.includes(locationId)) {
      throw new HttpError(403, "Location is outside your access");
    }
    employeeWhere.locationId = locationId;
  }

  if (p.get("q")) {
    employeeWhere.OR = [
      { employeeCode: { contains: p.get("q")! } },
      { fullName: { contains: p.get("q")! } },
      { mobile: { contains: p.get("q")! } },
    ];
  }

  const where: DbTypes.LoanWhereInput = { employee: employeeWhere };
  if (p.get("status")) where.status = p.get("status")!;

  if (p.get("from") || p.get("to")) {
    try {
      const from = p.get("from") ? calendarDate(p.get("from")!) : undefined;
      const to = p.get("to") ? calendarDate(p.get("to")!) : undefined;
      if (from && to && from > to) throw Error();
      // A date window covers loans applied or disbursed inside it, so pending
      // applications (which have no disbursement date) are still counted.
      where.OR = [
        { applicationDate: { gte: from, lte: to } },
        { disbursementDate: { gte: from, lte: to } },
      ];
    } catch {
      throw new HttpError(422, "Invalid date range");
    }
  }

  const loans = await db.loan.findMany({
    where,
    include: {
      employee: { select: { id: true, fullName: true, employeeCode: true } },
      installments: {
        include: { allocations: { where: { repayment: { reversedAt: null } } } },
        orderBy: { number: "asc" },
      },
      repayments: { select: { amount: true, paymentDate: true, reference: true, reversedAt: true } },
    },
  });

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  return json(
    loanAnalytics(
      loans.map((l) => ({
        employeeId: l.employeeId,
        employeeName: l.employee.fullName,
        employeeCode: l.employee.employeeCode,
        reference: l.reference,
        principal: Number(l.principal),
        status: l.status,
        disbursementDate: l.disbursementDate?.toISOString().slice(0, 10) ?? null,
        schedule: l.installments.map((i: any) => ({
          number: i.number,
          dueDate: i.dueDate.toISOString().slice(0, 10),
          principal: Number(i.principal),
          interest: Number(i.interest),
          due: Number(i.principal + i.interest),
        })),
        allocations: l.installments.flatMap((i: any) =>
          i.allocations.map((a: any) => ({
            installment: i.number,
            principal: Number(a.principal),
            interest: Number(a.interest),
            amount: Number(a.principal + a.interest),
          })),
        ),
        repayments: l.repayments.map((r: any) => ({
          amount: Number(r.amount),
          date: r.paymentDate.toISOString().slice(0, 10),
          reference: r.reference,
          reversed: !!r.reversedAt,
        })),
      })),
      today,
    ),
  );
});
