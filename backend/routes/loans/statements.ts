import { z } from "zod";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";
import { employeeWhereFor, assertEmployeeIdInScope } from "../../lib/scope";
import { calendarDate, generateFullEMISchedule, type Installment, type Allocation } from "../../lib/loans/accounting";
import type { DbTypes } from "../../database/types";

export const GET = handler(async req => {
  const user = await requireApiUser();
  const managed = can(user, "loans.view");
  if (!managed && !can(user, "employee.self_service")) throw new HttpError(403, "Loan access is not permitted");

  const p = req.nextUrl.searchParams;
  const employeeId = p.get("employeeId");
  const loanId = p.get("loanId");

  if (!employeeId && !loanId) {
    throw new HttpError(422, "Either employeeId or loanId is required");
  }

  const employeeWhere: DbTypes.EmployeeWhereInput = employeeWhereFor(user);
  if (!managed) {
    const account = await db.user.findUnique({ where: { id: user.id }, select: { employee: { select: { id: true } } } });
    if (!account?.employee) throw new HttpError(404, "Employee not found");
    employeeWhere.id = account.employee.id;
  }

  let loanWhere: DbTypes.LoanWhereInput = { employee: employeeWhere };
  if (loanId) loanWhere.id = z.coerce.number().int().positive().parse(loanId);
  if (employeeId) {
    const empId = z.coerce.number().int().positive().parse(employeeId);
    await assertEmployeeIdInScope(user, empId);
    loanWhere.employeeId = empId;
  }

  const loans = await db.loan.findMany({
    where: loanWhere,
    include: {
      employee: {
        include: {
          department: true,
          designation: true,
          section: true,
          location: true,
          subsection: true,
        }
      },
      installments: {
        orderBy: { number: "asc" },
        include: { allocations: { where: { repayment: { reversedAt: null } } } }
      },
      repayments: { orderBy: { paymentDate: "asc" } },
      documents: { where: { deletedAt: null }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } },
      events: { orderBy: { createdAt: "desc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  if (loans.length === 0) throw new HttpError(404, "No loans found");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

  const enrichedLoans = loans.map(loan => {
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
    const summary = {
      installments: schedule.map((item: Installment) => {
        const paid = allocations.filter((a: Allocation) => a.installment === item.number).reduce((n: number, a: Allocation) => n + a.amount, 0);
        const remaining = item.due - paid;
        return {
          ...item,
          paid,
          remaining,
          status: remaining === 0 ? "PAID" : paid > 0 ? "PARTIAL" : "PENDING",
          overdue: remaining > 0 && item.dueDate < today
        };
      }),
      totalRepaid: allocations.reduce((n: number, a: Allocation) => n + a.amount, 0),
      outstanding: schedule.filter((i: Installment) => i.due > 0).reduce((n: number, i: Installment) => {
        const paid = allocations.filter((a: Allocation) => a.installment === i.number).reduce((n: number, a: Allocation) => n + a.amount, 0);
        return n + Math.max(0, i.due - paid);
      }, 0),
      pendingInstallments: schedule.filter((i: Installment) => {
        const paid = allocations.filter((a: Allocation) => a.installment === i.number).reduce((n: number, a: Allocation) => n + a.amount, 0);
        return i.due > paid;
      }).length,
      overdueInstallments: schedule.filter((i: Installment) => {
        const paid = allocations.filter((a: Allocation) => a.installment === i.number).reduce((n: number, a: Allocation) => n + a.amount, 0);
        return i.due > paid && i.dueDate < today;
      }).length,
      nextRepaymentDate: schedule.find((i: Installment) => {
        const paid = allocations.filter((a: Allocation) => a.installment === i.number).reduce((n: number, a: Allocation) => n + a.amount, 0);
        return i.due > paid;
      })?.dueDate ?? null,
      expectedClosureDate: schedule.at(-1)?.dueDate ?? null,
      closed: schedule.every((i: Installment) => {
        const paid = allocations.filter((a: Allocation) => a.installment === i.number).reduce((n: number, a: Allocation) => n + a.amount, 0);
        return i.due <= paid;
      })
    };

    // Generate full EMI schedule with actual payments
    const fullSchedule = loan.installments.map((inst: any) => {
      const paidAllocations = inst.allocations.filter((a: any) => !a.repayment?.reversedAt);
      const paidPrincipal = paidAllocations.reduce((n: number, a: any) => n + Number(a.principal), 0);
      const paidInterest = paidAllocations.reduce((n: number, a: any) => n + Number(a.interest), 0);
      const paidAmount = paidPrincipal + paidInterest;
      const paymentDate = paidAllocations.length > 0
        ? paidAllocations[0].repayment?.paymentDate.toISOString().slice(0, 10)
        : null;
      const paymentRef = paidAllocations.length > 0
        ? paidAllocations[0].repayment?.reference
        : null;
      const status = paidAmount >= Number(inst.principal) + Number(inst.interest) ? "PAID"
        : paidAmount > 0 ? "PARTIAL" : "PENDING";

      return {
        number: inst.number,
        dueDate: inst.dueDate.toISOString().slice(0, 10),
        openingBalance: Number(inst.principal) + Number(inst.interest) - paidAmount + paidAmount, // Will be calculated correctly
        principal: Number(inst.principal),
        interest: Number(inst.interest),
        emiDue: Number(inst.principal) + Number(inst.interest),
        amountPaid: paidAmount,
        paymentDate,
        paymentReference: paymentRef,
        closingBalance: Math.max(0, Number(inst.principal) + Number(inst.interest) - paidAmount),
        status
      };
    });

    // Calculate running balances
    let runningBalance = Number(loan.principal);
    for (const inst of fullSchedule) {
      inst.openingBalance = runningBalance;
      runningBalance = inst.closingBalance;
    }

    return {
      ...loan,
      summary,
      fullSchedule,
      totalInstallments: loan.installments.length,
      paidInstallments: fullSchedule.filter((i: any) => i.status === "PAID").length,
      partialInstallments: fullSchedule.filter((i: any) => i.status === "PARTIAL").length,
      pendingInstallmentsCount: fullSchedule.filter((i: any) => i.status === "PENDING").length,
      overdueAmount: fullSchedule.filter((i: any) => i.status === "PENDING" && i.dueDate < today).reduce((n: number, i: any) => n + i.emiDue, 0),
    };
  });

  return json({ loans: enrichedLoans, employee: loans[0]?.employee });
});