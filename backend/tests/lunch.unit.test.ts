import { describe, expect, it } from "vitest";
import {
  autoMapHeaders,
  countPlans,
  detectHeaderRow,
  extractRows,
  manualMapping,
  mappingProblems,
  matchLocation,
  namesMatch,
  parsePeriod,
  validateRows,
  type ExistingRecord,
  type ValidationContext,
} from "../lib/lunch/parse";
import { deriveStatus, type LunchSettings } from "../lib/lunch/constants";
import { resolvePreset } from "../lib/lunch/common";
import { assertSpreadsheetFile } from "../lib/lunch/imports";
import { grantsToPermissionKeys, isValidGrant } from "../lib/modules";

const settings: LunchSettings = {
  maxLunchAmount: 100000,
  maxEligibleDays: 31,
  importMaxRows: 5000,
  requireEligibleDays: false,
  requireAmountPaid: false,
  requireLocationMatch: false,
  allowFuturePeriods: false,
  dailyRate: 0,
  customFields: [],
};

const locations = [
  { id: 1, code: "DVG", name: "Davangere" },
  { id: 2, code: "BEL", name: "Belagavi" },
  { id: 3, code: "SHI", name: "Shivamogga" },
];

function ctx(over: Partial<ValidationContext> = {}): ValidationContext {
  return {
    employees: new Map([
      ["BSCDVG0001", { id: 10, employeeCode: "BSC-DVG-0001", fullName: "Ravi Kumar", locationId: 1, statusCode: "ACTIVE", inScope: true }],
      ["BSCBEL0002", { id: 11, employeeCode: "BSC-BEL-0002", fullName: "Asha Patil", locationId: 2, statusCode: "ACTIVE", inScope: true }],
      ["BSCSHI0003", { id: 12, employeeCode: "BSC-SHI-0003", fullName: "Out Of Scope", locationId: 3, statusCode: "ACTIVE", inScope: false }],
    ]),
    locations,
    scopeLocationIds: [],
    settings,
    today: "2026-12-17",
    defaultPeriod: null,
    existing: new Map(),
    ...over,
  };
}

describe("lunch column mapping", () => {
  it("matches common and slightly different header names", () => {
    const headers = ["Sl No", "Emp ID", "Employee Name", "Store / Location", "Month", "Year", "Lunch Amount (Rs)", "No. of Days", "Paid Amount", "Remark", "Department"];
    const { mapping, unmatched, informational } = autoMapHeaders(headers);
    expect(mapping).toMatchObject({ employeeCode: 1, employeeName: 2, location: 3, month: 4, year: 5, lunchAmount: 6, eligibleDays: 7, amountPaid: 8, remarks: 9 });
    expect(unmatched).toEqual([]);
    expect(informational).toEqual(expect.arrayContaining(["Sl No", "Department"]));
  });

  it("prefers the specific field when headers overlap (Amount vs Amount Paid)", () => {
    const { mapping } = autoMapHeaders(["EMPLOYE ID", "AMOUNT", "AMOUNT PAID"]);
    expect(mapping).toEqual({ employeeCode: 0, lunchAmount: 1, amountPaid: 2 });
  });

  it("reports columns it cannot match instead of ignoring them silently", () => {
    const { unmatched } = autoMapHeaders(["Employee ID", "Lunch Amount", "Canteen Token"]);
    expect(unmatched).toEqual(["Canteen Token"]);
  });

  it("finds the header row below a title and applies a manual mapping", () => {
    const rows = [["BSC Textiles lunch sheet"], [], ["Code", "Staff", "Value"], ["BSC-DVG-0001", "Ravi", 1500]];
    expect(detectHeaderRow(rows)).toBeNull();
    const mapping = manualMapping(["Code", "Staff", "Value"], { employeeCode: "Code", employeeName: "Staff", lunchAmount: "Value" });
    expect(mapping).toEqual({ employeeCode: 0, employeeName: 1, lunchAmount: 2 });
    expect(() => manualMapping(["Code"], { employeeCode: "Nope" })).toThrow(/not in the sheet/);
    expect(mappingProblems(mapping, { hasDefaultPeriod: false })).toEqual([expect.stringMatching(/Month/)]);
    expect(mappingProblems(mapping, { hasDefaultPeriod: true })).toEqual([]);
  });

  it("extracts rows with Excel row numbers and counts blank rows between data", () => {
    const sheet = { name: "S", rows: [["Employee ID", "Lunch Amount"], ["A1", 10], [null, null], ["A2", 20], [null, null]] };
    const { rows, emptyRows } = extractRows(sheet, 0, ["Employee ID", "Lunch Amount"], { employeeCode: 0, lunchAmount: 1 });
    expect(rows.map((r) => r.rowNumber)).toEqual([2, 4]);
    expect(rows[1].input).toEqual({ employeeCode: "A2", lunchAmount: "20" });
    expect(emptyRows).toBe(1);
  });
});

describe("lunch value parsing", () => {
  it("parses month formats with and without a year column", () => {
    expect(parsePeriod("Jan", "2026")).toEqual({ year: 2026, month: 1 });
    expect(parsePeriod("september", "26")).toEqual({ year: 2026, month: 9 });
    expect(parsePeriod("3", "2026")).toEqual({ year: 2026, month: 3 });
    expect(parsePeriod("Feb-2026", undefined)).toEqual({ year: 2026, month: 2 });
    expect(parsePeriod("2026-11", undefined)).toEqual({ year: 2026, month: 11 });
    expect(parsePeriod("2026-11-15", undefined)).toEqual({ year: 2026, month: 11 });
    expect(parsePeriod("04/2026", undefined)).toEqual({ year: 2026, month: 4 });
    expect(() => parsePeriod("13", "2026")).toThrow(/between 1 and 12/);
    expect(() => parsePeriod("Jan", undefined)).toThrow(/no year/);
    expect(() => parsePeriod("Market", "2026")).toThrow(/not recognised/);
  });

  it("matches names with initials, order and spacing differences", () => {
    expect(namesMatch("Ravi Kumar", "Ravi Kumar")).toBe(true);
    expect(namesMatch("R Kumar", "Ravi Kumar")).toBe(true);
    expect(namesMatch("kumar ravi", "Ravi Kumar")).toBe(true);
    expect(namesMatch("RaviKumar", "Ravi Kumar")).toBe(true);
    expect(namesMatch("Suresh", "Ravi Kumar")).toBe(false);
  });

  it("matches locations by code or name and flags ambiguity", () => {
    expect(matchLocation("dvg", locations).location?.id).toBe(1);
    expect(matchLocation("BSC Belagavi Store", locations).location?.id).toBe(2);
    expect(matchLocation("Mysuru", locations).location).toBeNull();
  });

  it("derives record status from the amounts", () => {
    expect(deriveStatus(150000, null)).toBe("PENDING");
    expect(deriveStatus(150000, 50000)).toBe("PARTIAL");
    expect(deriveStatus(150000, 150000)).toBe("PAID");
  });

  it("resolves date presets against today", () => {
    expect(resolvePreset("yesterday", null, null, "2026-03-01")).toMatchObject({ from: "2026-02-28", to: "2026-02-28" });
    expect(resolvePreset("last7", null, null, "2026-12-17")).toMatchObject({ from: "2026-12-11", to: "2026-12-17" });
    expect(resolvePreset("previousMonth", null, null, "2026-01-10").period).toEqual({ year: 2025, month: 12 });
  });
});

describe("lunch row validation", () => {
  const row = (rowNumber: number, input: Record<string, string>) => ({ rowNumber, input });

  it("sorts rows into valid, invalid and duplicate with exact reasons", () => {
    const plans = validateRows(
      [
        row(2, { employeeCode: "BSC-DVG-0001", employeeName: "Ravi Kumar", month: "Nov-2026", lunchAmount: "1,500", eligibleDays: "25", amountPaid: "500" }),
        row(3, { employeeCode: "BSC DVG 0001", month: "Nov-2026", lunchAmount: "1600" }),
        row(4, { employeeCode: "BSC-XXX-9999", month: "Nov-2026", lunchAmount: "100" }),
        row(5, { employeeCode: "BSC-BEL-0002", employeeName: "Someone Else", month: "Nov-2026", lunchAmount: "abc" }),
        row(6, { employeeCode: "BSC-BEL-0002", month: "Nov-2026", lunchAmount: "100", amountPaid: "200", location: "Nowhere" }),
        row(7, { employeeCode: "BSC-SHI-0003", month: "Nov-2026", lunchAmount: "100" }),
        row(8, { employeeCode: "BSC-BEL-0002", month: "Jan-2027", lunchAmount: "100" }),
        row(9, { employeeCode: "BSC-BEL-0002", month: "Feb-2026", lunchAmount: "100", eligibleDays: "30" }),
      ],
      ctx(),
    );
    expect(plans[0]).toMatchObject({ status: "VALID", employeeId: 10, lunchAmount: 150000, amountPaid: 50000, eligibleDays: 25, locationId: 1, recordStatus: "PARTIAL" });
    expect(plans[1]).toMatchObject({ status: "DUPLICATE" });
    expect(plans[1].errors[0]).toMatch(/Duplicate of row 2/);
    expect(plans[2].errors[0]).toMatch(/not found in the employee master/);
    expect(plans[3].status).toBe("INVALID");
    expect(plans[3].errors).toEqual(expect.arrayContaining([expect.stringMatching(/does not match Employee ID/), expect.stringMatching(/not an amount/)]));
    expect(plans[4].errors).toEqual(expect.arrayContaining([expect.stringMatching(/not a valid location/), expect.stringMatching(/cannot be more than the lunch amount/)]));
    expect(plans[5].errors[0]).toMatch(/within your access/);
    expect(plans[6].errors[0]).toMatch(/in the future/);
    expect(plans[7].errors[0]).toMatch(/cannot be more than 28/);
    expect(countPlans(plans)).toMatchObject({ total: 8, valid: 1, invalid: 6, duplicate: 1, newRecords: 1 });
  });

  it("flags rows matching saved records, detects unchanged ones and keeps stored values for blank cells", () => {
    const existing: ExistingRecord = { id: 99, version: 3, locationId: 1, lunchAmount: 150000, eligibleDays: 25, amountPaid: null, remarks: "ok", recordDate: "2026-11-30", status: "PENDING", extraData: null };
    const c = ctx({ existing: new Map([["10:2026-11", existing]]) });
    const [same, changed] = validateRows(
      [
        row(2, { employeeCode: "BSC-DVG-0001", month: "Nov-2026", lunchAmount: "1500" }),
        row(3, { employeeCode: "BSC-DVG-0001", month: "2026-11", lunchAmount: "1800" }),
      ],
      c,
    );
    expect(same).toMatchObject({ status: "EXISTING", existingRecordId: 99, unchanged: true });
    // Same employee+month twice: the second is a duplicate of the first, regardless of the saved record.
    expect(changed.status).toBe("DUPLICATE");
    const [alone] = validateRows([row(3, { employeeCode: "BSC-DVG-0001", month: "2026-11", lunchAmount: "1800" })], c);
    expect(alone).toMatchObject({ status: "EXISTING", unchanged: false });
    expect(countPlans([alone])).toMatchObject({ duplicate: 1, existing: 1, toUpdate: 1 });
  });

  it("uses the chosen month when the sheet has none, and enforces configurable required fields", () => {
    const c = ctx({ defaultPeriod: { year: 2026, month: 10 }, settings: { ...settings, requireEligibleDays: true, customFields: [{ key: "meal_type", label: "Meal Type", type: "text", required: true }] } });
    const [p] = validateRows([row(2, { employeeCode: "BSC-DVG-0001", lunchAmount: "900" })], c);
    expect(p).toMatchObject({ periodYear: 2026, periodMonth: 10, status: "INVALID" });
    expect(p.errors).toEqual(["Eligible days is missing", "Meal Type is missing"]);
  });
});

describe("lunch upload safety and permissions", () => {
  it("rejects wrong extensions, disguised files and active content", () => {
    expect(() => assertSpreadsheetFile("pay.pdf", Buffer.from("%PDF-1.4"))).toThrow(/Only Excel/);
    expect(() => assertSpreadsheetFile("sheet.xlsx", Buffer.from("Employee ID,Amount\n"))).toThrow(/not a valid Excel/);
    expect(() => assertSpreadsheetFile("sheet.csv", Buffer.from("<script>alert(1)</script>"))).toThrow(/security/);
    expect(() => assertSpreadsheetFile("sheet.csv", Buffer.alloc(0))).toThrow(/empty/);
    expect(() => assertSpreadsheetFile("sheet.csv", Buffer.from("Employee ID,Lunch Amount\nA1,100\n"))).not.toThrow();
  });

  it("registers the module with the server permission keys the APIs check", () => {
    expect(isValidGrant("lunch_amount:upload")).toBe(true);
    expect(isValidGrant("lunch_amount:approve")).toBe(false);
    expect(grantsToPermissionKeys(["lunch_amount:view", "lunch_amount:upload", "lunch_amount:manage"]).sort()).toEqual(["lunch.import", "lunch.settings", "lunch.view"]);
  });
});
