import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { HttpError } from "../http";
import { allocatePayment, calendarDate, loanSummary, principalSchedule } from "./accounting";
import { randomUUID } from "node:crypto";

export async function registerLoan(input: { employeeId: number; actorId: number; category: string; purpose: string; principal: number; tenure: number; firstDate: string; applicationDate: string; monthlyInstallment?: number; remarks?: string }) {
  const schedule = principalSchedule(input.principal, input.tenure, input.firstDate, input.monthlyInstallment);
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${input.employeeId} FOR UPDATE`;
    const employee = await tx.employee.findUnique({ where: { id: input.employeeId } });
    if (!employee) throw new HttpError(404, "Employee not found");
    const existing = await tx.loan.count({ where: { employeeId: input.employeeId, status: { in: ["PENDING", "APPROVED", "ACTIVE"] } } });
    if (existing) throw new HttpError(409, "This employee already has an open loan. Administrator review is required.");
    return tx.loan.create({ data: {
      reference: `LN-${randomUUID()}`, employeeId: input.employeeId, category: input.category, purpose: input.purpose,
      principal: BigInt(input.principal), applicationDate: calendarDate(input.applicationDate), firstRepaymentDate: calendarDate(input.firstDate), tenure: input.tenure,
      monthlyInstallment: BigInt(schedule[0].due), createdById: input.actorId, remarks: input.remarks,
      installments: { create: schedule.map(row => ({ number: row.number, dueDate: calendarDate(row.dueDate), principal: BigInt(row.principal), interest: BigInt(row.interest) })) },
      events: { create: { actorId: input.actorId, action: "CREATED", details: { principalPaise: input.principal } } },
    } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function recordRepayment(input: { loanId: number; actorId: number; amount: number; date: string; reference: string; remarks?: string }) {
  const paymentDate = calendarDate(input.date);
  if (!input.reference.trim()) throw new HttpError(422, "Payment reference is required");
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const loan = await tx.loan.findUnique({ where: { id: input.loanId }, include: { installments: { orderBy: { number: "asc" }, include: { allocations: { where: { repayment: { reversedAt: null } } } } } } });
    if (!loan) throw new HttpError(404, "Loan not found");
    if (loan.status !== "ACTIVE") throw new HttpError(409, "Only disbursed active loans accept repayments");
    if (!loan.disbursementDate || paymentDate < loan.disbursementDate) throw new HttpError(422, "Recovery date precedes disbursement");
    if (await tx.loanRepayment.findUnique({ where: { loanId_reference: { loanId: input.loanId, reference: input.reference.trim() } } })) throw new HttpError(409, "Payment reference already recorded");
    const schedule = loan.installments.map((row: any) => ({ number: row.number, dueDate: row.dueDate.toISOString().slice(0,10), principal: Number(row.principal), interest: Number(row.interest), due: Number(row.principal + row.interest) }));
    const previous = loan.installments.flatMap((row: any) => row.allocations.map((a: any) => ({ installment: row.number, principal: Number(a.principal), interest: Number(a.interest), amount: Number(a.principal + a.interest) })));
    let allocation;
    try { allocation = allocatePayment(schedule, previous, input.amount); } catch (error) { throw new HttpError(422, (error as Error).message); }
    const payment = await tx.loanRepayment.create({ data: { loanId: loan.id, amount: BigInt(input.amount), paymentDate, reference: input.reference.trim(), remarks: input.remarks, createdById: input.actorId,
      allocations: { create: allocation.map(a => ({ installmentId: loan.installments.find((row: any) => row.number === a.installment)!.id, principal: BigInt(a.principal), interest: BigInt(a.interest) })) },
    } });
    const summary = loanSummary(schedule, [...previous, ...allocation], input.date);
    if (summary.closed) await tx.loan.update({ where: { id: loan.id }, data: { status: "CLOSED" } });
    await tx.loanAuditEvent.create({ data: { loanId: loan.id, actorId: input.actorId, action: "REPAYMENT", details: { repaymentId: payment.id, amountPaise: input.amount, outstandingPaise: summary.outstanding } } });
    return { repaymentId: payment.id, ...summary };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function reverseRepayment(input: { loanId: number; repaymentId: number; actorId: number; reason: string }) {
  if (!input.reason.trim()) throw new HttpError(422, "A reversal reason is required");
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const payment = await tx.loanRepayment.findFirst({ where: { id: input.repaymentId, loanId: input.loanId } });
    if (!payment) throw new HttpError(404, "Repayment not found");
    if (payment.reversedAt) throw new HttpError(409, "Repayment was already reversed");
    await tx.loanRepayment.update({ where: { id: payment.id }, data: { reversedAt: new Date(), reversedById: input.actorId, reversalReason: input.reason } });
    await tx.loan.update({ where: { id: input.loanId }, data: { status: "ACTIVE" } });
    await tx.loanAuditEvent.create({ data: { loanId: input.loanId, actorId: input.actorId, action: "REPAYMENT_REVERSED", details: { repaymentId: payment.id, originalAmountPaise: payment.amount.toString(), reason: input.reason } } });
    return { repaymentId: payment.id, reversed: true };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
