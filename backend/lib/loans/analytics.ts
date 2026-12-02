import { loanSummary, type Installment, type Allocation } from "./accounting";

export type AnalyticsTransaction = {
  type: "DISBURSEMENT" | "RECOVERY";
  employeeName: string;
  employeeCode: string;
  amount: number;
  date: string;
  reference: string;
};

export type AnalyticsLoan = {
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  reference: string;
  principal: number;
  status: string;
  disbursementDate: string | null;
  schedule: Installment[];
  allocations: Allocation[];
  repayments: { amount: number; date: string; reference: string; reversed: boolean }[];
};

export function loanAnalytics(loans: AnalyticsLoan[], today: string) {
  const currentMonth = today.slice(0, 7);
  const borrowers = new Set<number>();
  const currentBorrowers = new Set<number>();

  const totals = {
    employeesTakenLoan: 0,
    totalLoans: 0,
    pendingLoans: 0,
    approvedLoans: 0,
    rejectedLoans: 0,
    totalDisbursed: 0,
    totalRepaid: 0,
    principalRecovered: 0,
    interestRecovered: 0,
    outstanding: 0,
    monthlyRecovery: 0,
    pendingInstallments: 0,
    overdueInstallments: 0,
    fullyRepaidLoans: 0,
    activeLoans: 0,
    employeesWithLoans: 0,
  };

  const months: Record<
    string,
    {
      month: string;
      disbursed: number;
      recovered: number;
      transactions: AnalyticsTransaction[];
    }
  > = {};

  const statuses: Record<string, number> = {};
  const employees: Record<number, { employeeId: number; name: string; employeeCode: string; outstanding: number }> = {};

  const getMonthRow = (key: string) =>
    months[key] ??
    (months[key] = {
      month: key,
      disbursed: 0,
      recovered: 0,
      transactions: [],
    });

  for (const loan of loans) {
    statuses[loan.status] = (statuses[loan.status] ?? 0) + 1;

    // Disbursed loans
    if (loan.disbursementDate && (loan.status === "ACTIVE" || loan.status === "CLOSED" || loan.status === "REPAID")) {
      borrowers.add(loan.employeeId);
      totals.totalDisbursed += loan.principal;

      const disbMonth = loan.disbursementDate.slice(0, 7);
      const mRow = getMonthRow(disbMonth);
      mRow.disbursed += loan.principal;
      mRow.transactions.push({
        type: "DISBURSEMENT",
        employeeName: loan.employeeName,
        employeeCode: loan.employeeCode,
        amount: loan.principal,
        date: loan.disbursementDate,
        reference: loan.reference,
      });

      const summary = loanSummary(loan.schedule, loan.allocations, today);
      totals.totalRepaid += summary.totalRepaid;
      totals.principalRecovered += loan.allocations.reduce((sum, a) => sum + a.principal, 0);
      totals.interestRecovered += loan.allocations.reduce((sum, a) => sum + a.interest, 0);
      totals.outstanding += summary.outstanding;
      totals.pendingInstallments += summary.pendingInstallments;
      totals.overdueInstallments += summary.overdueInstallments;

      if (summary.closed) {
        totals.fullyRepaidLoans++;
      } else {
        totals.activeLoans++;
        currentBorrowers.add(loan.employeeId);
      }

      const emp =
        employees[loan.employeeId] ??
        (employees[loan.employeeId] = {
          employeeId: loan.employeeId,
          name: loan.employeeName,
          employeeCode: loan.employeeCode,
          outstanding: 0,
        });
      emp.outstanding += summary.outstanding;
    }

    // Repayments
    for (const payment of loan.repayments) {
      if (payment.reversed) continue;
      const payMonth = payment.date.slice(0, 7);
      const mRow = getMonthRow(payMonth);
      mRow.recovered += payment.amount;
      mRow.transactions.push({
        type: "RECOVERY",
        employeeName: loan.employeeName,
        employeeCode: loan.employeeCode,
        amount: payment.amount,
        date: payment.date,
        reference: payment.reference,
      });

      if (payMonth === currentMonth) {
        totals.monthlyRecovery += payment.amount;
      }
    }
  }

  totals.employeesTakenLoan = borrowers.size;
  totals.employeesWithLoans = currentBorrowers.size;
  totals.totalLoans = loans.length;
  totals.pendingLoans = statuses.PENDING ?? 0;
  totals.approvedLoans = statuses.APPROVED ?? 0;
  totals.rejectedLoans = statuses.REJECTED ?? 0;

  // Build sorted last 12 months array
  const sortedMonths = Object.values(months).sort((a, b) => a.month.localeCompare(b.month));

  return {
    totals,
    months: sortedMonths,
    statuses,
    employees: Object.values(employees),
  };
}
