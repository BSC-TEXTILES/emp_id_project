import { describe,it,expect } from 'vitest';
import {loanAnalytics} from '../lib/loans/analytics';
import {principalSchedule,allocatePayment} from '../lib/loans/accounting';
describe('loan dashboard',()=>{it('excludes undisbursed loans and reversed repayments and deduplicates employees',()=>{
 const schedule=principalSchedule(8000000,8,'2026-12-01');const allocations=allocatePayment(schedule,[],500000);
 const active={employeeId:1,employeeName:'Test',principal:8000000,status:'ACTIVE',disbursementDate:'2026-12-01',schedule,allocations,repayments:[{amount:500000,date:'2026-12-02',reversed:false},{amount:100000,date:'2026-12-02',reversed:true}]};
 const result=loanAnalytics([active,{...active,status:'PENDING',disbursementDate:null,allocations:[],repayments:[]}],'2026-12-03');
 expect(result.totals.totalDisbursed).toBe(8000000);expect(result.totals.outstanding).toBe(7500000);expect(result.totals.monthlyRecovery).toBe(500000);expect(result.totals.employeesTakenLoan).toBe(1);expect(result.totals.overdueInstallments).toBe(1);
});});
