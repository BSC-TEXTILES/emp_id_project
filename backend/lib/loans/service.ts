import { DbTypes } from "../../database/types";
import { db } from "../db";
import { HttpError } from "../http";
import { allocatePayment, calendarDate, loanSummary, principalSchedule } from "./accounting";
import { randomUUID } from "node:crypto";

export async function registerLoan(input: { employeeId: number; actorId: number; category: string; purpose: string; principal: number; tenure: number; firstDate: string; applicationDate: string; monthlyInstallment?: number; remarks?: string }) {
  const schedule = principalSchedule(input.principal, input.tenure, input.firstDate, input.monthlyInstallment);
  return db.$transaction(async tx => {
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
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}
/**
 * Creates a loan that already exists on paper (from the monthly EMI register):
 * registered, approved and disbursed in one step, with a full audit trail.
 */
export async function importDisbursedLoan(input: {
  employeeId: number;
  actorId: number;
  principal: number;
  monthlyInstallment: number;
  tenure: number;
  disbursementDate: string;
  firstDate: string;
  remarks?: string;
}) {
  const schedule = principalSchedule(input.principal, input.tenure, input.firstDate, input.monthlyInstallment);
  const disbursed = calendarDate(input.disbursementDate);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${input.employeeId} FOR UPDATE`;
    const existing = await tx.loan.findFirst({ where: { employeeId: input.employeeId, status: { in: ["PENDING", "APPROVED", "ACTIVE"] } }, select: { reference: true } });
    if (existing) throw new HttpError(409, `Employee already has an open loan (${existing.reference})`);
    const loan = await tx.loan.create({ data: {
      reference: `LN-${randomUUID()}`, employeeId: input.employeeId, category: "PERSONAL", purpose: "Imported from monthly EMI register",
      principal: BigInt(input.principal), status: "ACTIVE", applicationDate: disbursed, disbursementDate: disbursed,
      firstRepaymentDate: calendarDate(input.firstDate), tenure: input.tenure, monthlyInstallment: BigInt(schedule[0].due),
      createdById: input.actorId, approvedById: input.actorId, approvedAt: disbursed, remarks: input.remarks || null,
      installments: { create: schedule.map(row => ({ number: row.number, dueDate: calendarDate(row.dueDate), principal: BigInt(row.principal), interest: BigInt(row.interest) })) },
    } });
    await tx.loanAuditEvent.create({ data: { loanId: loan.id, actorId: input.actorId, action: "IMPORTED", details: { source: "EMI register", principalPaise: input.principal, monthlyInstallmentPaise: input.monthlyInstallment, disbursementDate: input.disbursementDate } } });
    return loan;
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}

export async function recordRepayment(input: { loanId: number; actorId: number; amount: number; date: string; reference: string; remarks?: string }) {
  const paymentDate = calendarDate(input.date);
  if (!input.reference.trim()) throw new HttpError(422, "Payment reference is required");
  return db.$transaction(async tx => {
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
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}

export async function reverseRepayment(input: { loanId: number; repaymentId: number; actorId: number; reason: string }) {
  if (!input.reason.trim()) throw new HttpError(422, "A reversal reason is required");
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const payment = await tx.loanRepayment.findFirst({ where: { id: input.repaymentId, loanId: input.loanId } });
    if (!payment) throw new HttpError(404, "Repayment not found");
    if (payment.reversedAt) throw new HttpError(409, "Repayment was already reversed");
    await tx.loanRepayment.update({ where: { id: payment.id }, data: { reversedAt: new Date(), reversedById: input.actorId, reversalReason: input.reason } });
    await tx.loan.update({ where: { id: input.loanId }, data: { status: "ACTIVE" } });
    await tx.loanAuditEvent.create({ data: { loanId: input.loanId, actorId: input.actorId, action: "REPAYMENT_REVERSED", details: { repaymentId: payment.id, originalAmountPaise: payment.amount.toString(), reason: input.reason } } });
    return { repaymentId: payment.id, reversed: true };
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}

export async function editLoanApplication(input: {
  loanId: number;
  actorId: number;
  category?: string;
  purpose?: string;
  principal?: number;
  tenure?: number;
  firstDate?: string;
  applicationDate?: string;
  monthlyInstallment?: number;
  remarks?: string;
}) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const loan = await tx.loan.findUnique({
      where: { id: input.loanId },
      include: { installments: { orderBy: { number: "asc" } } },
    });
    if (!loan) throw new HttpError(404, "Loan not found");
    if (loan.status !== "PENDING" && loan.status !== "APPROVED") {
      throw new HttpError(409, "Only pending or approved loans can have their core terms edited");
    }

    const newPrincipal = input.principal ?? Number(loan.principal);
    const newTenure = input.tenure ?? loan.tenure;
    const newFirstDate = input.firstDate ?? loan.firstRepaymentDate.toISOString().slice(0, 10);
    const newAppDate = input.applicationDate ? calendarDate(input.applicationDate) : loan.applicationDate;

    if (calendarDate(newFirstDate) < newAppDate) {
      throw new HttpError(422, "First scheduled repayment cannot precede application date");
    }

    const previousTerms = {
      principal: loan.principal.toString(),
      tenure: loan.tenure,
      category: loan.category,
      purpose: loan.purpose,
      firstDate: loan.firstRepaymentDate.toISOString().slice(0, 10),
      remarks: loan.remarks,
    };

    const schedule = principalSchedule(newPrincipal, newTenure, newFirstDate, input.monthlyInstallment);

    // Delete existing installments and replace with updated schedule
    await tx.loanInstallment.deleteMany({ where: { loanId: loan.id } });
    await tx.loanInstallment.createMany({
      data: schedule.map(row => ({
        loanId: loan.id,
        number: row.number,
        dueDate: calendarDate(row.dueDate),
        principal: BigInt(row.principal),
        interest: BigInt(row.interest),
      })),
    });

    const updated = await tx.loan.update({
      where: { id: loan.id },
      data: {
        category: input.category ?? loan.category,
        purpose: input.purpose ?? loan.purpose,
        principal: BigInt(newPrincipal),
        tenure: newTenure,
        applicationDate: newAppDate,
        firstRepaymentDate: calendarDate(newFirstDate),
        monthlyInstallment: BigInt(schedule[0].due),
        remarks: input.remarks !== undefined ? input.remarks : loan.remarks,
      },
    });

    await tx.loanAuditEvent.create({
      data: {
        loanId: loan.id,
        actorId: input.actorId,
        action: "APPLICATION_EDITED",
        details: {
          previousTerms,
          updatedTerms: {
            principal: newPrincipal,
            tenure: newTenure,
            category: input.category ?? loan.category,
            purpose: input.purpose ?? loan.purpose,
            firstDate: newFirstDate,
            remarks: input.remarks,
          },
        },
      },
    });

    return updated;
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}

export async function editLoanDisbursement(input: {
  loanId: number;
  actorId: number;
  disbursementDate: string;
  remarks?: string;
}) {
  const disburseDate = calendarDate(input.disbursementDate);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const loan = await tx.loan.findUnique({ where: { id: input.loanId } });
    if (!loan) throw new HttpError(404, "Loan not found");
    if (loan.status !== "APPROVED" && loan.status !== "ACTIVE") {
      throw new HttpError(409, "Only approved or active loans can have disbursement details edited");
    }
    if (disburseDate < loan.applicationDate) {
      throw new HttpError(422, "Disbursement date cannot precede application date");
    }

    const previousDisbursement = loan.disbursementDate?.toISOString().slice(0, 10);
    const updated = await tx.loan.update({
      where: { id: loan.id },
      data: {
        disbursementDate: disburseDate,
        status: "ACTIVE",
        ...(input.remarks ? { remarks: input.remarks } : {}),
      },
    });

    await tx.loanAuditEvent.create({
      data: {
        loanId: loan.id,
        actorId: input.actorId,
        action: "DISBURSEMENT_EDITED",
        details: {
          previousDisbursement,
          newDisbursement: input.disbursementDate,
          remarks: input.remarks,
        },
      },
    });

    return updated;
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}

export async function updateInstallmentSchedule(input: {
  loanId: number;
  actorId: number;
  installments: Array<{ number: number; dueDate: string }>;
  remarks?: string;
}) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const loan = await tx.loan.findUnique({
      where: { id: input.loanId },
      include: {
        installments: {
          include: { allocations: { where: { repayment: { reversedAt: null } } } },
        },
      },
    });
    if (!loan) throw new HttpError(404, "Loan not found");

    for (const item of input.installments) {
      const inst = loan.installments.find((i: any) => i.number === item.number);
      if (!inst) throw new HttpError(404, `Installment #${item.number} not found`);
      if (inst.allocations.length > 0) {
        throw new HttpError(409, `Installment #${item.number} already has settled payments and cannot be moved`);
      }
      await tx.loanInstallment.update({
        where: { id: inst.id },
        data: { dueDate: calendarDate(item.dueDate) },
      });
    }

    await tx.loanAuditEvent.create({
      data: {
        loanId: loan.id,
        actorId: input.actorId,
        action: "SCHEDULE_EDITED",
        details: {
          updatedCount: input.installments.length,
          installments: input.installments,
          remarks: input.remarks,
        },
      },
    });

    return { updated: true, count: input.installments.length };
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}

export async function adjustRepayment(input: {
  loanId: number;
  repaymentId: number;
  actorId: number;
  newAmount: number;
  newDate: string;
  reason: string;
}) {
  if (!input.reason.trim()) throw new HttpError(422, "An adjustment reason is mandatory for financial corrections");
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const oldPayment = await tx.loanRepayment.findFirst({
      where: { id: input.repaymentId, loanId: input.loanId },
    });
    if (!oldPayment) throw new HttpError(404, "Repayment entry not found");
    if (oldPayment.reversedAt) throw new HttpError(409, "This repayment was already reversed or adjusted");

    // Reverse old repayment
    await tx.loanRepayment.update({
      where: { id: oldPayment.id },
      data: {
        reversedAt: new Date(),
        reversedById: input.actorId,
        reversalReason: `Adjusted via correction: ${input.reason}`,
      },
    });

    // Record corrected repayment
    const adjustedReference = `${oldPayment.reference}-ADJ-${Date.now().toString(36)}`;
    const newPaymentDate = calendarDate(input.newDate);

    const loan = await tx.loan.findUniqueOrThrow({
      where: { id: input.loanId },
      include: {
        installments: {
          orderBy: { number: "asc" },
          include: { allocations: { where: { repayment: { reversedAt: null } } } },
        },
      },
    });

    const schedule = loan.installments.map((row: any) => ({
      number: row.number,
      dueDate: row.dueDate.toISOString().slice(0, 10),
      principal: Number(row.principal),
      interest: Number(row.interest),
      due: Number(row.principal + row.interest),
    }));
    const previous = loan.installments.flatMap((row: any) =>
      row.allocations.map((a: any) => ({
        installment: row.number,
        principal: Number(a.principal),
        interest: Number(a.interest),
        amount: Number(a.principal + a.interest),
      })),
    );

    let allocation;
    try {
      allocation = allocatePayment(schedule, previous, input.newAmount);
    } catch (error) {
      throw new HttpError(422, (error as Error).message);
    }

    const correctedPayment = await tx.loanRepayment.create({
      data: {
        loanId: loan.id,
        amount: BigInt(input.newAmount),
        paymentDate: newPaymentDate,
        reference: adjustedReference,
        remarks: `Correction for ${oldPayment.reference}: ${input.reason}`,
        createdById: input.actorId,
        allocations: {
          create: allocation.map(a => ({
            installmentId: loan.installments.find((row: any) => row.number === a.installment)!.id,
            principal: BigInt(a.principal),
            interest: BigInt(a.interest),
          })),
        },
      },
    });

    const summary = loanSummary(schedule, [...previous, ...allocation], input.newDate);
    await tx.loan.update({
      where: { id: loan.id },
      data: { status: summary.closed ? "CLOSED" : "ACTIVE" },
    });

    await tx.loanAuditEvent.create({
      data: {
        loanId: loan.id,
        actorId: input.actorId,
        action: "REPAYMENT_ADJUSTED",
        details: {
          originalRepaymentId: oldPayment.id,
          correctedRepaymentId: correctedPayment.id,
          originalAmountPaise: oldPayment.amount.toString(),
          newAmountPaise: input.newAmount,
          reason: input.reason,
        },
      },
    });

    return {
      success: true,
      repaymentId: correctedPayment.id,
      ...summary,
    };
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}
