import { describe, it, expect } from "vitest";
import {
  calculateSalaryBreakdown,
  financialYearForMonth,
  normalizeSalaryMonth,
  validateSalaryAmounts,
} from "../lib/salary-docs/calculations";
import { parseSpreadsheetId } from "../lib/salary-docs/google-sheets";

describe("Salary Documentation calculations", () => {
  it("computes Indian financial year accurately", () => {
    expect(financialYearForMonth("2026-04")).toBe("2026-27");
    expect(financialYearForMonth("2026-12")).toBe("2026-27");
    expect(financialYearForMonth("2027-03")).toBe("2026-27");
    expect(financialYearForMonth("2026-02")).toBe("2025-26");
  });

  it("normalizes flexible month formats", () => {
    expect(normalizeSalaryMonth("2026-11")).toBe("2026-11");
    expect(normalizeSalaryMonth("Nov-2026")).toBe("2026-11");
    expect(normalizeSalaryMonth("11/2026")).toBe("2026-11");
    expect(normalizeSalaryMonth("invalid")).toBeNull();
  });

  it("calculates gross, total deductions, and net salary from configured values", () => {
    const res = calculateSalaryBreakdown({
      basicPay: 22000,
      hra: 8000,
      da: 2000,
      specialAllowance: 3000,
      pfDeduction: 1800,
      esiDeduction: 250,
      ptDeduction: 200,
      loanDeduction: 2000,
    });
    expect(res.basicPay).toBe(22000);
    expect(res.allowances).toBe(13000);
    expect(res.grossSalary).toBe(35000);
    expect(res.totalDeductions).toBe(4250);
    expect(res.netSalary).toBe(30750);
  });

  it("validates gross - deductions = net salary", () => {
    expect(validateSalaryAmounts({ grossSalary: 35000, deductions: 4250, netSalary: 30750 }).valid).toBe(true);
    const bad = validateSalaryAmounts({ grossSalary: 35000, deductions: 4250, netSalary: 29000 });
    expect(bad.valid).toBe(false);
    expect(bad.error).toMatch(/mismatch/i);
  });

  it("extracts Google Spreadsheet ID from URL or raw ID", () => {
    expect(
      parseSpreadsheetId("https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0"),
    ).toBe("1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms");
    expect(parseSpreadsheetId("1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms")).toBe(
      "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
    );
    expect(() => parseSpreadsheetId("bad")).toThrow(/Invalid Google Spreadsheet/);
  });
});
