import { loanSummary, type Installment, type Allocation } from "./accounting";
export type AnalyticsLoan={employeeId:number;employeeName:string;principal:number;status:string;disbursementDate:string|null;schedule:Installment[];allocations:Allocation[];repayments:{amount:number;date:string;reversed:boolean}[]};
export function loanAnalytics(loans:AnalyticsLoan[],today:string){
 const month=today.slice(0,7), borrowers=new Set<number>(),current=new Set<number>();
 const totals={employeesTakenLoan:0,totalDisbursed:0,totalRepaid:0,outstanding:0,monthlyRecovery:0,pendingInstallments:0,overdueInstallments:0,fullyRepaidLoans:0,activeLoans:0,employeesWithLoans:0};
 const months:Record<string,{month:string;disbursed:number;recovered:number}>={};
 const statuses:Record<string,number>={};
 const employees:Record<number,{employeeId:number;name:string;outstanding:number}>={};
 const monthRow=(key:string)=>months[key]??(months[key]={month:key,disbursed:0,recovered:0});
 for(const loan of loans){
  statuses[loan.status]=(statuses[loan.status]??0)+1;
  if(!loan.disbursementDate)continue;
  borrowers.add(loan.employeeId);totals.totalDisbursed+=loan.principal;monthRow(loan.disbursementDate.slice(0,7)).disbursed+=loan.principal;
  const summary=loanSummary(loan.schedule,loan.allocations,today);
  totals.totalRepaid+=summary.totalRepaid;totals.outstanding+=summary.outstanding;totals.pendingInstallments+=summary.pendingInstallments;totals.overdueInstallments+=summary.overdueInstallments;
  if(summary.closed)totals.fullyRepaidLoans++;else{totals.activeLoans++;current.add(loan.employeeId);}
  const employee=employees[loan.employeeId]??(employees[loan.employeeId]={employeeId:loan.employeeId,name:loan.employeeName,outstanding:0});employee.outstanding+=summary.outstanding;
  for(const payment of loan.repayments){if(payment.reversed)continue;monthRow(payment.date.slice(0,7)).recovered+=payment.amount;if(payment.date.startsWith(month))totals.monthlyRecovery+=payment.amount;}
 }
 totals.employeesTakenLoan=borrowers.size;totals.employeesWithLoans=current.size;
 return {totals,months:Object.values(months).sort((a,b)=>a.month.localeCompare(b.month)),statuses,employees:Object.values(employees)};
}
