import { describe, expect, it } from "vitest";
import { allocatePayment, installmentDate, loanSummary, parseMoney, principalSchedule } from "../lib/loans/accounting";
describe("loan accounting", () => {
  it.each([[80000,8,10000],[50000,10,5000]])("splits %i over %i months", (amount, months, monthly) => {
    const rows = principalSchedule(amount*100, months, "2026-12-01");
    expect(rows.every(r => r.due === monthly*100)).toBe(true);
    expect(rows.reduce((n,r)=>n+r.due,0)).toBe(amount*100);
  });
  it("keeps the exact final remainder for a custom installment", () => {
    const rows=principalSchedule(7500000,7,"2026-12-01",1000000);
    expect(rows.at(-1)?.due).toBe(1500000);
  });
  it("allocates partial and multiple recoveries without changing future dues", () => {
    const rows=principalSchedule(8000000,8,"2026-12-01");
    const first=allocatePayment(rows,[],500000);
    expect(loanSummary(rows,first,"2026-12-02").installments[0].status).toBe("PARTIAL");
    const second=allocatePayment(rows,first,500000);
    const summary=loanSummary(rows,[...first,...second],"2027-01-01");
    expect(summary.outstanding).toBe(7000000);
    expect(summary.overdueInstallments).toBe(0);
    expect(summary.nextRepaymentDate).toBe("2027-01-01");
  });
  it("rejects overpayments and supports early closure",()=>{
    const rows=principalSchedule(10001,3,"2026-12-01");
    expect(()=>allocatePayment(rows,[],10002)).toThrow(/exceeds/);
    expect(loanSummary(rows,allocatePayment(rows,[],10001),"2026-12-01").closed).toBe(true);
  });
  it("clamps month ends without drifting",()=>{
    expect(installmentDate("2028-01-31",1)).toBe("2028-02-29");
    expect(installmentDate("2028-01-31",2)).toBe("2028-03-31");
  });
  it("validates money and dates",()=>{
    expect(parseMoney("123.45")).toBe(12345);
    expect(()=>parseMoney("1.001")).toThrow();
    expect(()=>parseMoney("-1")).toThrow();
    expect(()=>principalSchedule(100,2,"2026-02-30")).toThrow();
  });
});

// Interest calculations conserve principal even when individual installments round.
import { interestSchedule } from "../lib/loans/accounting";
describe("interest schedules",()=>{
  it.each(["FLAT", "REDUCING"] as const)("conserves principal for %s",method=>{
    const rows=interestSchedule(7500000,7,"2026-12-01",1200,method);
    expect(rows.reduce((n,r)=>n+r.principal,0)).toBe(7500000);
    expect(rows.every(r=>Number.isSafeInteger(r.due)&&r.due===r.principal+r.interest)).toBe(true);
    expect(rows.every(r=>r.interest>0)).toBe(true);
  });
  it("does not charge interest on zero-interest loans",()=>{
    expect(interestSchedule(8000000,8,"2026-12-01",0,"REDUCING")).toEqual(principalSchedule(8000000,8,"2026-12-01"));
  });
});
