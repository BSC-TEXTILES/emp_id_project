import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  REGISTER_HEADERS,
  addRegisterSheet,
  cycleMonths,
  cycleStartYear,
  findRegisterHeader,
  parseRegisterAmount,
  parseRegisterMonth,
  parseRegisterSheetName,
  registerSheetName,
  tenureFor,
} from "../lib/loans/emi-register";

describe("EMI register cycle", () => {
  it("runs February to October of the following year (21 months)", () => {
    const months = cycleMonths(2025);
    expect(months).toHaveLength(21);
    expect(months[0].key).toBe("2025-02");
    expect(months[8].key).toBe("2025-10");
    expect(months[10].key).toBe("2025-12");
    expect(months[11].key).toBe("2026-01");
    expect(months[12].key).toBe("2026-02");
    expect(months[20].key).toBe("2026-10");
  });

  it("finds the cycle for a month", () => {
    expect(cycleStartYear(2026, 1)).toBe(2025);
    expect(cycleStartYear(2026, 2)).toBe(2026);
    expect(cycleStartYear(2026, 11)).toBe(2026);
  });

  it("round-trips the sheet name", () => {
    expect(registerSheetName(2025)).toBe("EMI Feb-25 to Oct-26");
    expect(parseRegisterSheetName("EMI Feb-25 to Oct-26")).toBe(2025);
    expect(parseRegisterSheetName("EMI Nov-25 to Oct-26")).toBe(2025); // legacy name
    expect(parseRegisterSheetName("NOV 2025 - OCT 2026")).toBe(2025);
    expect(parseRegisterSheetName("Sheet1")).toBeNull();
  });
});

describe("EMI register cells", () => {
  it("parses MONTH in common formats", () => {
    expect(parseRegisterMonth(new Date(Date.UTC(2026, 1, 1)))).toBe("2026-02");
    expect(parseRegisterMonth("Feb-26")).toBe("2026-02");
    expect(parseRegisterMonth("February 2026")).toBe("2026-02");
    expect(parseRegisterMonth("2026-02")).toBe("2026-02");
    expect(parseRegisterMonth("02/2026")).toBe("2026-02");
    expect(parseRegisterMonth("15-02-2026")).toBe("2026-02");
    expect(parseRegisterMonth(46054)).toBe("2026-02"); // Excel serial for 2026-02-01
    expect(() => parseRegisterMonth("")).toThrow(/required/);
    expect(() => parseRegisterMonth("someday")).toThrow(/not recognised/);
  });

  it("parses amounts to paise", () => {
    expect(parseRegisterAmount(5000, "EMI")).toBe(500000);
    expect(parseRegisterAmount("₹ 1,25,000.50", "LOAN")).toBe(12500050);
    expect(parseRegisterAmount(null, "NOV")).toBe(0);
    expect(parseRegisterAmount("-", "NOV")).toBe(0);
    expect(parseRegisterAmount({ formula: "1000*2", result: 2000 } as ExcelJS.CellValue, "NOV")).toBe(200000);
    expect(() => parseRegisterAmount("abc", "NOV")).toThrow(/not an amount/);
  });

  it("derives tenure from LOAN AMT and EMI AMT", () => {
    expect(tenureFor(5000000, 500000)).toBe(10);
    expect(tenureFor(5000000, 300000)).toBe(17);
    expect(() => tenureFor(100, 200)).toThrow(/cannot be more/);
  });
});

describe("EMI register sheet", () => {
  it("writes the BSC layout and reads it back", async () => {
    const wb = new ExcelJS.Workbook();
    addRegisterSheet(
      wb,
      2025,
      [
        {
          month: "2026-02",
          empNo: "BSC0001",
          name: "Test Employee",
          loanAmt: 50000,
          emiAmt: 5000,
          // index 12 = FEB-26, 13 = MAR-26
          deductions: Array.from({ length: 21 }, (_, i) => (i === 12 || i === 13 ? 5000 : null)),
          priorRecovered: 0,
          remarks: "ok",
        },
      ],
      3,
    );
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await wb.xlsx.writeBuffer());
    const sheet = loaded.worksheets[0];
    expect(sheet.name).toBe("EMI Feb-25 to Oct-26");
    const header = findRegisterHeader(sheet)!;
    expect(header.row).toBe(1);
    expect(header.cols.get("MONTH")).toBe(1);
    expect(header.cols.get("EMP NO")).toBe(2);
    expect(header.cols.get("DEDUCTION")).toBe(REGISTER_HEADERS.indexOf("DEDUCTION") + 1);
    expect(header.cols.get("BALANCE")).toBe(REGISTER_HEADERS.indexOf("BALANCE") + 1);
    expect(header.cols.get("REMARKS")).toBe(REGISTER_HEADERS.length);
    // Row 2 is the FEB-26 month section header, row 3 the employee row.
    expect(parseRegisterMonth(sheet.getCell("A2").value)).toBe("2026-02");
    expect(sheet.getCell("B3").value).toBe("BSC0001");
    expect(sheet.getCell("R3").value).toBe(5000); // FEB-26
    expect(sheet.getCell("S3").value).toBe(5000); // MAR-26
    const deduction = sheet.getCell("AA3").value as ExcelJS.CellFormulaValue;
    expect(deduction.formula).toBe("SUM(F3:Z3)");
    expect(deduction.result).toBe(10000);
    // Balance is DEDUCTION - LOAN AMT: outstanding amounts are negative (shown in red).
    expect((sheet.getCell("AB3").value as ExcelJS.CellFormulaValue).result).toBe(-40000);
  });
});
