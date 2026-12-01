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
  it("runs November to October", () => {
    const months = cycleMonths(2025);
    expect(months.map((m) => m.label)).toEqual(["NOV", "DEC", "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT"]);
    expect(months[0].key).toBe("2025-11");
    expect(months[1].key).toBe("2025-12");
    expect(months[3].key).toBe("2026-02");
    expect(months[11].key).toBe("2026-10");
  });

  it("finds the cycle for a month", () => {
    expect(cycleStartYear(2026, 2)).toBe(2025);
    expect(cycleStartYear(2026, 10)).toBe(2025);
    expect(cycleStartYear(2026, 11)).toBe(2026);
  });

  it("round-trips the sheet name", () => {
    expect(registerSheetName(2025)).toBe("EMI Nov-25 to Oct-26");
    expect(parseRegisterSheetName("EMI Nov-25 to Oct-26")).toBe(2025);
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
          deductions: [null, null, null, null, 5000, 5000, null, null, null, null, null, null],
          priorRecovered: 0,
          remarks: "ok",
        },
      ],
      3,
    );
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await wb.xlsx.writeBuffer());
    const sheet = loaded.worksheets[0];
    expect(sheet.name).toBe("EMI Nov-25 to Oct-26");
    const header = findRegisterHeader(sheet)!;
    expect(header.row).toBe(1);
    expect([...header.cols.keys()]).toEqual([...REGISTER_HEADERS]);
    expect(parseRegisterMonth(sheet.getCell("A2").value)).toBe("2026-02");
    expect(sheet.getCell("J2").value).toBe(5000); // MAR
    expect((sheet.getCell("R2").value as ExcelJS.CellFormulaValue).formula).toBe("SUM(F2:Q2)");
    expect((sheet.getCell("S2").value as ExcelJS.CellFormulaValue).result).toBe(40000);
    expect(sheet.rowCount).toBe(5); // header + 1 data + 3 blank rows
  });
});
