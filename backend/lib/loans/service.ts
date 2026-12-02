import { DbTypes } from "../../database/types";
import { db } from "../db";
import { HttpError } from "../http";
import { allocatePayment, calendarDate, calculateLoanTotals, interestSchedule, loanSummary, principalSchedule } from "./accounting";
import { randomUUID } from "node:crypto";

export type LoanInput = {
  employeeId: number;
  actorId: number;
  category: string;
  purpose: string;
  principal: number;
  tenure: number;
  firstDate: string;
  applicationDate: string;
  monthlyInstallment?: number;
  remarks?: string;
  interestRate?: number;
  interestMethod?: "ZERO_INTEREST" | "FLAT" | "REDUCING";
  guarantorEmployeeId?: number;
  guarantorName?: string;
  guarantorMobile?: string;
  guarantorRelationship?: string;
  guarantorDepartment?: string;
  guarantorDesignation?: string;
  guarantorLocation?: string;
  guarantorPhotoPath?: string;
  guarantorDocuments?: any;
};

export async function registerLoan(input: LoanInput) {
  const interestRate = input.interestRate ?? 0;
  const interestMethod = input.interestMethod ?? "ZERO_INTEREST";
  const schedule = interestSchedule(input.principal, input.tenure, input.firstDate, interestRate, interestMethod);
  const totals = calculateLoanTotals(input.principal, input.tenure, input.firstDate, interestRate, interestMethod);

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${input.employeeId} FOR UPDATE`;
    const employee = await tx.employee.findUnique({ where: { id: input.employeeId } });
    if (!employee) throw new HttpError(404, "Employee not found");

    // Check for existing open loan based on settings
    const allowMultiple = await getLoanSetting(tx, "allow_multiple_active_loans", "false");
    if (allowMultiple !== "true") {
      const existing = await tx.loan.count({
        where: { employeeId: input.employeeId, status: { in: ["PENDING", "APPROVED", "ACTIVE"] } }
      });
      if (existing) throw new HttpError(409, "This employee already has an open loan. Administrator review is required.");
    }

    // Validate guarantor if provided
    if (input.guarantorEmployeeId) {
      const guarantor = await tx.employee.findUnique({ where: { id: input.guarantorEmployeeId } });
      if (!guarantor) throw new HttpError(404, "Guarantor employee not found");
    }

    return tx.loan.create({
      data: {
        reference: `LN-${randomUUID()}`,
        employeeId: input.employeeId,
        category: input.category,
        purpose: input.purpose,
        principal: BigInt(input.principal),
        applicationDate: calendarDate(input.applicationDate),
        firstRepaymentDate: calendarDate(input.firstDate),
        tenure: input.tenure,
        monthlyInstallment: BigInt(schedule[0].due),
        interestRate: interestRate,
        interestMethod: interestMethod,
        totalInterest: BigInt(totals.totalInterest),
        totalRepayment: BigInt(totals.totalRepayment),
        expectedCompletionDate: totals.expectedCompletionDate,
        createdById: input.actorId,
        remarks: input.remarks,
        guarantorEmployeeId: input.guarantorEmployeeId ?? null,
        guarantorName: input.guarantorName ?? null,
        guarantorMobile: input.guarantorMobile ?? null,
        guarantorRelationship: input.guarantorRelationship ?? null,
        guarantorDepartment: input.guarantorDepartment ?? null,
        guarantorDesignation: input.guarantorDesignation ?? null,
        guarantorLocation: input.guarantorLocation ?? null,
        guarantorPhotoPath: input.guarantorPhotoPath ?? null,
        guarantorDocuments: input.guarantorDocuments ?? null,
        installments: {
          create: schedule.map(row => ({
            number: row.number,
            dueDate: calendarDate(row.dueDate),
            principal: BigInt(row.principal),
            interest: BigInt(row.interest),
          }))
        },
        events: {
          create: {
            actorId: input.actorId,
            action: "CREATED",
            details: {
              principalPaise: input.principal,
              interestRate,
              interestMethod,
              totalInterest: totals.totalInterest,
              totalRepayment: totals.totalRepayment
            }
          }
        }
      },
      include: {
        installments: true,
        events: true
      }
    });
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}

/** Helper to get loan settings from database */
async function getLoanSetting(tx: any, key: string, defaultValue: string): Promise<string> {
  const setting = await tx.loanSetting.findUnique({ where: { key } });
  return setting?.value ?? defaultValue;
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
  interestRate?: number;
  interestMethod?: "ZERO_INTEREST" | "FLAT" | "REDUCING";
}) {
  const interestRate = input.interestRate ?? 0;
  const interestMethod = input.interestMethod ?? "ZERO_INTEREST";
  const schedule = interestSchedule(input.principal, input.tenure, input.firstDate, interestRate, interestMethod);
  const totals = calculateLoanTotals(input.principal, input.tenure, input.firstDate, interestRate, interestMethod);
  const disbursed = calendarDate(input.disbursementDate);

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${input.employeeId} FOR UPDATE`;
    const existing = await tx.loan.findFirst({
      where: { employeeId: input.employeeId, status: { in: ["PENDING", "APPROVED", "ACTIVE"] } },
      select: { reference: true }
    });
    if (existing) throw new HttpError(409, `Employee already has an open loan (${existing.reference})`);

    const loan = await tx.loan.create({
      data: {
        reference: `LN-${randomUUID()}`,
        employeeId: input.employeeId,
        category: "PERSONAL",
        purpose: "Imported from monthly EMI register",
        principal: BigInt(input.principal),
        status: "ACTIVE",
        applicationDate: disbursed,
        disbursementDate: disbursed,
        firstRepaymentDate: calendarDate(input.firstDate),
        tenure: input.tenure,
        monthlyInstallment: BigInt(schedule[0].due),
        interestRate: interestRate,
        interestMethod: interestMethod,
        totalInterest: BigInt(totals.totalInterest),
        totalRepayment: BigInt(totals.totalRepayment),
        expectedCompletionDate: totals.expectedCompletionDate,
        createdById: input.actorId,
        approvedById: input.actorId,
        approvedAt: disbursed,
        remarks: input.remarks || null,
        installments: {
          create: schedule.map(row => ({
            number: row.number,
            dueDate: calendarDate(row.dueDate),
            principal: BigInt(row.principal),
            interest: BigInt(row.interest),
          }))
        },
      }
    });

    await tx.loanAuditEvent.create({
      data: {
        loanId: loan.id,
        actorId: input.actorId,
        action: "IMPORTED",
        details: {
          source: "EMI register",
          principalPaise: input.principal,
          monthlyInstallmentPaise: input.monthlyInstallment,
          disbursementDate: input.disbursementDate,
          interestRate,
          interestMethod
        }
      }
    });

    return loan;
  }, { isolationLevel: DbTypes.TransactionIsolationLevel.Serializable });
}

export type PaymentMode = "CASH" | "BANK_TRANSFER" | "SALARY_DEDUCTION" | "UPI" | "CHEQUE" | "OTHER";

export async function recordRepayment(input: {
  loanId: number;
  actorId: number;
  amount: number;
  date: string;
  reference: string;
  remarks?: string;
  paymentMode?: PaymentMode;
}) {
  const paymentDate = calendarDate(input.date);
  if (!input.reference.trim()) throw new HttpError(422, "Payment reference is required");

  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const loan = await tx.loan.findUnique({
      where: { id: input.loanId },
      include: {
        installments: {
          orderBy: { number: "asc" },
          include: { allocations: { where: { repayment: { reversedAt: null } } } }
        }
      }
    });

    if (!loan) throw new HttpError(404, "Loan not found");
    if (loan.status !== "ACTIVE") throw new HttpError(409, "Only disbursed active loans accept repayments");
    if (!loan.disbursementDate || paymentDate < loan.disbursementDate) throw new HttpError(422, "Recovery date precedes disbursement");
    if (await tx.loanRepayment.findUnique({ where: { loanId_reference: { loanId: input.loanId, reference: input.reference.trim() } } })) {
      throw new HttpError(409, "Payment reference already recorded");
    }

    const schedule = loan.installments.map((row: any) => ({
      number: row.number,
      dueDate: row.dueDate.toISOString().slice(0, 10),
      principal: Number(row.principal),
      interest: Number(row.interest),
      due: Number(row.principal + row.interest)
    }));

    const previous = loan.installments.flatMap((row: any) =>
      row.allocations.map((a: any) => ({
        installment: row.number,
        principal: Number(a.principal),
        interest: Number(a.interest),
        amount: Number(a.principal + a.interest)
      }))
    );

    let allocation;
    try {
      allocation = allocatePayment(schedule, previous, input.amount);
    } catch (error) {
      throw new HttpError(422, (error as Error).message);
    }

    const payment = await tx.loanRepayment.create({
      data: {
        loanId: loan.id,
        amount: BigInt(input.amount),
        paymentDate,
        reference: input.reference.trim(),
        paymentMode: input.paymentMode ?? null,
        remarks: input.remarks,
        createdById: input.actorId,
        allocations: {
          create: allocation.map(a => ({
            installmentId: loan.installments.find((row: any) => row.number === a.installment)!.id,
            principal: BigInt(a.principal),
            interest: BigInt(a.interest),
          }))
        },
      }
    });

    const summary = loanSummary(schedule, [...previous, ...allocation], input.date);

    // Update loan status and actual completion date if closed
    const updateData: any = {};
    if (summary.closed) {
      updateData.status = "CLOSED";
      updateData.actualCompletionDate = calendarDate(input.date);
    }
    if (Object.keys(updateData).length > 0) {
      await tx.loan.update({ where: { id: loan.id }, data: updateData });
    }

    await tx.loanAuditEvent.create({
      data: {
        loanId: loan.id,
        actorId: input.actorId,
        action: "REPAYMENT",
        details: { repaymentId: payment.id, amountPaise: input.amount, outstandingPaise: summary.outstanding }
      }
    });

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

    await tx.loanRepayment.update({
      where: { id: payment.id },
      data: { reversedAt: new Date(), reversedById: input.actorId, reversalReason: input.reason }
    });

    await tx.loan.update({ where: { id: input.loanId }, data: { status: "ACTIVE", actualCompletionDate: null } });

    await tx.loanAuditEvent.create({
      data: {
        loanId: input.loanId,
        actorId: input.actorId,
        action: "REPAYMENT_REVERSED",
        details: { repaymentId: payment.id, originalAmountPaise: payment.amount.toString(), reason: input.reason }
      }
    });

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
  interestRate?: number;
  interestMethod?: "ZERO_INTEREST" | "FLAT" | "REDUCING";
  guarantorEmployeeId?: number;
  guarantorName?: string;
  guarantorMobile?: string;
  guarantorRelationship?: string;
  guarantorDepartment?: string;
  guarantorDesignation?: string;
  guarantorLocation?: string;
  guarantorPhotoPath?: string;
  guarantorDocuments?: any;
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
    const newInterestRate = input.interestRate ?? Number(loan.interestRate ?? 0);
    const newInterestMethod = input.interestMethod ?? (loan.interestMethod as "ZERO_INTEREST" | "FLAT" | "REDUCING") ?? "ZERO_INTEREST";

    if (calendarDate(newFirstDate) < newAppDate) {
      throw new HttpError(422, "First scheduled repayment cannot precede application date");
    }

    // Validate guarantor if provided
    if (input.guarantorEmployeeId) {
      const guarantor = await tx.employee.findUnique({ where: { id: input.guarantorEmployeeId } });
      if (!guarantor) throw new HttpError(404, "Guarantor employee not found");
    }

    const previousTerms = {
      principal: loan.principal.toString(),
      tenure: loan.tenure,
      category: loan.category,
      purpose: loan.purpose,
      firstDate: loan.firstRepaymentDate.toISOString().slice(0, 10),
      interestRate: loan.interestRate?.toString() ?? "0",
      interestMethod: loan.interestMethod ?? "ZERO_INTEREST",
      guarantorEmployeeId: loan.guarantorEmployeeId,
      guarantorName: loan.guarantorName,
      remarks: loan.remarks,
    };

    const schedule = interestSchedule(newPrincipal, newTenure, newFirstDate, newInterestRate, newInterestMethod);
    const totals = calculateLoanTotals(newPrincipal, newTenure, newFirstDate, newInterestRate, newInterestMethod);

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
        interestRate: newInterestRate,
        interestMethod: newInterestMethod,
        totalInterest: BigInt(totals.totalInterest),
        totalRepayment: BigInt(totals.totalRepayment),
        expectedCompletionDate: totals.expectedCompletionDate,
        guarantorEmployeeId: input.guarantorEmployeeId ?? loan.guarantorEmployeeId,
        guarantorName: input.guarantorName ?? loan.guarantorName,
        guarantorMobile: input.guarantorMobile ?? loan.guarantorMobile,
        guarantorRelationship: input.guarantorRelationship ?? loan.guarantorRelationship,
        guarantorDepartment: input.guarantorDepartment ?? loan.guarantorDepartment,
        guarantorDesignation: input.guarantorDesignation ?? loan.guarantorDesignation,
        guarantorLocation: input.guarantorLocation ?? loan.guarantorLocation,
        guarantorPhotoPath: input.guarantorPhotoPath ?? loan.guarantorPhotoPath,
        guarantorDocuments: input.guarantorDocuments ?? loan.guarantorDocuments,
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
            interestRate: newInterestRate,
            interestMethod: newInterestMethod,
            totalInterest: totals.totalInterest,
            totalRepayment: totals.totalRepayment,
            expectedCompletionDate: totals.expectedCompletionDate,
            guarantorEmployeeId: input.guarantorEmployeeId,
            guarantorName: input.guarantorName,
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
        paymentMode: oldPayment.paymentMode ?? null,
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
      data: { status: summary.closed ? "CLOSED" : "ACTIVE", actualCompletionDate: summary.closed ? calendarDate(input.newDate) : null },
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