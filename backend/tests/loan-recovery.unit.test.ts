import { describe, expect, it } from "vitest";
import {
  allocateRecovery,
  classifyPeriod,
  installmentStates,
  loanPosition,
  rescheduleForEmi,
  type Allocation,
  type Installment,
} from "../lib/loans/recovery/engine";
import { detectHeader, loadWorkbook, parseAmountCell, parseSheet } from "../lib/loans/recovery/spreadsheet";
import { isDateFormatCode, isXlsBuffer, readXls } from "../lib/loans/recovery/xls-reader";

/** Interest-free schedule: `n` installments of `emi` paise due on the 5th from `start` (YYYY-MM). */
function schedule(n: number, emi: number, start = "2026-01", interest = 0): Installment[] {
  const [y, m] = start.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 + i, 5));
    return { number: i + 1, dueDate: d.toISOString().slice(0, 10), principal: emi, interest, due: emi + interest };
  });
}

describe("recovery engine", () => {
  it("allocates a total to the oldest installment first, interest before principal", () => {
    const s = schedule(3, 1000_00, "2026-01", 100_00);
    const a = allocateRecovery(s, [], { total: 1500_00 });
    expect(a).toEqual([
      { installment: 1, principal: 1000_00, interest: 100_00, amount: 1100_00 },
      { installment: 2, principal: 300_00, interest: 100_00, amount: 400_00 },
    ]);
  });

  it("applies explicit principal and interest separately", () => {
    const s = schedule(2, 1000_00, "2026-01", 100_00);
    const a = allocateRecovery(s, [], { principal: 1500_00, interest: 50_00 });
    expect(a.reduce((n, x) => n + x.principal, 0)).toBe(1500_00);
    expect(a.reduce((n, x) => n + x.interest, 0)).toBe(50_00);
  });

  it("never recovers more than is outstanding", () => {
    const s = schedule(2, 1000_00);
    expect(() => allocateRecovery(s, [], { total: 2000_01 })).toThrow(/exceeds/);
    expect(() => allocateRecovery(s, [], { principal: 0, interest: 1 })).toThrow(/Interest/);
    expect(() => allocateRecovery(s, [], { total: 0 })).toThrow(/greater than zero/);
  });

  it("does not deduct the same recovery twice: a second allocation sees the first", () => {
    const s = schedule(2, 1000_00);
    const first = allocateRecovery(s, [], { total: 1000_00 });
    const second = allocateRecovery(s, first, { total: 1000_00 });
    expect(second).toEqual([{ installment: 2, principal: 1000_00, interest: 0, amount: 1000_00 }]);
    expect(() => allocateRecovery(s, [...first, ...second], { total: 1 })).toThrow();
  });

  it("classifies paid, partial, advance, missed and closed months", () => {
    const s = schedule(3, 1000_00);
    const jan = { year: 2026, month: 1 };
    const paid = allocateRecovery(s, [], { total: 1000_00 });
    expect(classifyPeriod(s, [], paid, jan).status).toBe("PAID");

    const part = allocateRecovery(s, [], { total: 400_00 });
    const partial = classifyPeriod(s, [], part, jan);
    expect(partial.status).toBe("PARTIAL");
    expect(partial.shortfall).toBe(600_00);

    const adv = allocateRecovery(s, [], { total: 1500_00 });
    const advance = classifyPeriod(s, [], adv, jan);
    expect(advance.status).toBe("ADVANCE");
    expect(advance.advanceAmount).toBe(500_00);

    expect(classifyPeriod(s, [], [], { year: 2026, month: 2 }).status).toBe("MISSED");
    expect(classifyPeriod(s, [], [], { year: 2025, month: 12 }).status).toBe("NO_DUE");

    const all = allocateRecovery(s, [], { total: 3000_00 });
    expect(classifyPeriod(s, [], all, jan).status).toBe("CLOSED");
  });

  it("carries arrears into the next month", () => {
    const s = schedule(3, 1000_00);
    const jan = allocateRecovery(s, [], { total: 400_00 });
    const feb = allocateRecovery(s, jan, { total: 1000_00 });
    const c = classifyPeriod(s, jan, feb, { year: 2026, month: 2 });
    expect(c.arrearsBefore).toBe(600_00);
    expect(c.dueUpToPeriod).toBe(1600_00);
    expect(c.shortfall).toBe(600_00);
    expect(c.status).toBe("PARTIAL");
  });

  it("computes balance, overdue days and due state", () => {
    const s = schedule(4, 1000_00, "2026-01");
    const paid = allocateRecovery(s, [], { total: 1500_00 });
    const p = loanPosition({ principal: 4000_00, emi: 1000_00, schedule: s, allocations: paid, today: "2026-03-01" });
    // remaining balance = principal + charges - recovered
    expect(p.balance).toBe(2500_00);
    expect(p.principalRecovered).toBe(1500_00);
    expect(p.overdueAmount).toBe(500_00); // rest of February (due 2026-02-05)
    expect(p.overdueDays).toBe(24);
    expect(p.dueState).toBe("OVERDUE");
    expect(p.installmentsPaid).toBe(1);
    expect(p.installmentsPartial).toBe(1);

    const grace = loanPosition({ principal: 4000_00, emi: 1000_00, schedule: s, allocations: paid, today: "2026-02-07", graceDays: 5 });
    expect(grace.overdueAmount).toBe(0);
  });

  it("reports a fully recovered loan as closed", () => {
    const s = schedule(2, 1000_00);
    const all = allocateRecovery(s, [], { total: 2000_00 });
    const p = loanPosition({ principal: 2000_00, emi: 1000_00, schedule: s, allocations: all, today: "2026-01-10" });
    expect(p.balance).toBe(0);
    expect(p.dueState).toBe("CLOSED");
  });

  it("rejects over-allocated history", () => {
    const s = schedule(1, 1000_00);
    const bad: Allocation[] = [{ installment: 1, principal: 1000_01, interest: 0, amount: 1000_01 }];
    expect(() => installmentStates(s, bad, "2026-02-01")).toThrow(/over-allocated/);
  });

  it("reschedules only untouched installments when the EMI changes", () => {
    const s = schedule(6, 1000_00);
    const paid = allocateRecovery(s, [], { total: 1500_00 });
    const { keep, replace } = rescheduleForEmi(s, paid, 2000_00);
    expect(keep.map((i) => i.number)).toEqual([1, 2]);
    const remaining = s.reduce((n, i) => n + i.principal, 0) - keep.reduce((n, i) => n + i.principal, 0);
    expect(replace.reduce((n, i) => n + i.principal, 0)).toBe(remaining);
    expect(replace.every((i) => i.principal <= 2000_00)).toBe(true);
    expect(() => rescheduleForEmi(schedule(2, 1000_00, "2026-01", 10_00), [], 500_00)).toThrow(/interest-free/);
  });
});

describe("spreadsheet parsing", () => {
  it("parses amounts strictly", () => {
    expect(parseAmountCell("1,500.50", "Amount")).toBe(150050);
    expect(parseAmountCell(1500, "Amount")).toBe(150000);
    expect(parseAmountCell("NIL", "Amount")).toBe(0);
    expect(parseAmountCell(null, "Amount")).toBeNull();
    expect(() => parseAmountCell("abc", "Amount")).toThrow();
    expect(() => parseAmountCell(-5, "Amount")).toThrow();
  });

  it("does not treat a bare PRINCIPAL column as principal recovered", () => {
    const header = detectHeader([["EMP ID", "NAME", "PRINCIPAL", "TOTAL RECOVERED"]]);
    expect(header?.mapping.principalRecovered).toBeUndefined();
    expect(header?.mapping.totalRecovered).toBe(3);
  });

  it("validates rows and reports reasons", () => {
    const sheet = {
      name: "Recovery",
      rows: [
        ["EMP ID", "NAME", "PRINCIPAL RECOVERED", "INTEREST RECOVERED", "TOTAL RECOVERED", "RECOVERY DATE"],
        ["BSC-BLG-0001", "A", 900, 100, 1000, new Date(Date.UTC(2026, 9, 31))],
        ["BSC-BLG-0002", "B", 900, 100, 1200, null],
        ["", "C", null, null, 500, null],
        ["BSC-BLG-0003", "D", null, null, "12x", null],
        ["Total", "", null, null, 2700, null],
      ],
    };
    const result = parseSheet(sheet, { year: 2026, month: 10 }, { today: "2026-12-11" });
    expect(result.layout).toBe("MONTHLY_RECOVERY");
    const [ok, mismatch, missingId, badAmount] = result.rows;
    expect(ok.errors).toEqual([]);
    expect(ok.principal).toBe(90000);
    expect(ok.interest).toBe(10000);
    expect(ok.allocation).toBe("EXPLICIT");
    expect(ok.recoveryDate).toBe("2026-10-31");
    expect(mismatch.errors.join(" ")).toMatch(/principal|total/i);
    expect(missingId.errors.join(" ")).toMatch(/Employee ID/i);
    expect(badAmount.errors.length).toBeGreaterThan(0);
    expect(result.rows).toHaveLength(4); // the TOTAL line is not an employee row
  });
});

// ---------------------------------------------------------------------------
// A minimal, spec-conformant BIFF8 workbook inside a CFB container
// ---------------------------------------------------------------------------

function rec(type: number, data: Buffer): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt16LE(type, 0);
  head.writeUInt16LE(data.length, 2);
  return Buffer.concat([head, data]);
}

function u16(...values: number[]) {
  const b = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => b.writeUInt16LE(v, i * 2));
  return b;
}

function u32(v: number) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0, 0);
  return b;
}

function f64(v: number) {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(v, 0);
  return b;
}

const bof = (dt: number) => rec(0x0809, Buffer.concat([u16(0x0600, dt, 0x0dbb, 0x07cc), u32(0), u32(0x0206)]));
const eof = () => rec(0x000a, Buffer.alloc(0));
const xf = (ifmt: number) => rec(0x00e0, Buffer.concat([u16(0, ifmt), Buffer.alloc(16)]));
const compressed = (s: string) => Buffer.concat([u16(s.length), Buffer.from([0]), Buffer.from(s, "latin1")]);

function buildXls(): Buffer {
  const strings = ["EMP ID", "NAME", "TOTAL RECOVERED", "RECOVERY DATE", "INTEREST RECOVERED", "BSC-BLG-0001", "Ravi Kumar"];
  // SST: the last string is split across a CONTINUE record (which restarts with a flags byte).
  const head = Buffer.concat([u32(strings.length + 1), u32(strings.length), ...strings.slice(0, -1).map(compressed)]);
  const last = strings.at(-1)!;
  const sstFirst = Buffer.concat([head, u16(last.length), Buffer.from([0]), Buffer.from(last.slice(0, 4), "latin1")]);
  const sstCont = Buffer.concat([Buffer.from([0]), Buffer.from(last.slice(4), "latin1")]);

  const xfs = [...Array.from({ length: 16 }, () => xf(0)), xf(14), xf(164)];
  const format = rec(0x041e, Buffer.concat([u16(164), compressed("dd/mm/yyyy")]));
  const sheetName = "Recovery";
  const boundsheet = (offset: number) => rec(0x0085, Buffer.concat([u32(offset), Buffer.from([0, 0, sheetName.length, 0]), Buffer.from(sheetName, "latin1")]));

  const serial = (y: number, m: number, d: number) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000;
  const labelsst = (row: number, col: number, i: number) => rec(0x00fd, Buffer.concat([u16(row, col, 15), u32(i)]));
  const sheet = Buffer.concat([
    bof(0x0010),
    labelsst(0, 0, 0),
    labelsst(0, 1, 1),
    labelsst(0, 2, 2),
    labelsst(0, 3, 3),
    labelsst(0, 4, 4),
    labelsst(1, 0, 5),
    labelsst(1, 1, 6),
    rec(0x027e, Buffer.concat([u16(1, 2, 15), u32((1500 << 2) | 0x02)])), // RK integer 1500
    rec(0x0203, Buffer.concat([u16(1, 3, 16), f64(serial(2026, 10, 31))])), // NUMBER, built-in date format
    // FORMULA with a cached numeric result of 12.5 in column 4
    rec(0x0006, Buffer.concat([u16(1, 4, 15), f64(12.5), u16(0), u32(0), u16(0)])),
    // Row 2: MULRK across two columns; the second uses the custom dd/mm/yyyy format
    labelsst(2, 0, 5),
    rec(0x00bd, Buffer.concat([u16(2, 2), u16(15), u32((750 << 2) | 0x02), u16(17), u32((serial(2026, 11, 30) << 2) | 0x02), u16(3)])),
    eof(),
  ]);

  const globalsWithout = (offset: number) =>
    Buffer.concat([bof(0x0005), rec(0x0022, u16(0)), format, ...xfs, boundsheet(offset), rec(0x00fc, sstFirst), rec(0x003c, sstCont), eof()]);
  const globalsLength = globalsWithout(0).length;
  let stream = Buffer.concat([globalsWithout(globalsLength), sheet]);
  if (stream.length < 4096) stream = Buffer.concat([stream, Buffer.alloc(4096 - stream.length)]);

  // Compound file: header, FAT (sector 0), directory (sector 1), Workbook stream (sectors 2..)
  const SECTOR = 512;
  const streamSectors = Math.ceil(stream.length / SECTOR);
  const header = Buffer.alloc(SECTOR);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header, 0);
  header.writeUInt16LE(0x3e, 0x18);
  header.writeUInt16LE(3, 0x1a);
  header.writeUInt16LE(0xfffe, 0x1c);
  header.writeUInt16LE(9, 0x1e);
  header.writeUInt16LE(6, 0x20);
  header.writeUInt32LE(1, 0x2c);
  header.writeUInt32LE(1, 0x30);
  header.writeUInt32LE(4096, 0x38);
  header.writeUInt32LE(0xfffffffe, 0x3c);
  header.writeUInt32LE(0, 0x40);
  header.writeUInt32LE(0xfffffffe, 0x44);
  header.writeUInt32LE(0, 0x48);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(i === 0 ? 0 : 0xffffffff, 0x4c + i * 4);

  const fat = Buffer.alloc(SECTOR, 0xff);
  fat.writeUInt32LE(0xfffffffd, 0);
  fat.writeUInt32LE(0xfffffffe, 4);
  for (let i = 0; i < streamSectors; i++) fat.writeUInt32LE(i === streamSectors - 1 ? 0xfffffffe : 3 + i, (2 + i) * 4);

  const dir = Buffer.alloc(SECTOR);
  const entry = (index: number, name: string, type: number, start: number, size: number) => {
    const off = index * 128;
    dir.write(name, off, "utf16le");
    dir.writeUInt16LE((name.length + 1) * 2, off + 64);
    dir[off + 66] = type;
    dir.writeUInt32LE(0xffffffff, off + 68);
    dir.writeUInt32LE(0xffffffff, off + 72);
    dir.writeUInt32LE(type === 5 ? 1 : 0xffffffff, off + 76);
    dir.writeUInt32LE(start, off + 116);
    dir.writeUInt32LE(size, off + 120);
  };
  entry(0, "Root Entry", 5, 0xfffffffe, 0);
  entry(1, "Workbook", 2, 2, stream.length);

  const body = Buffer.alloc(streamSectors * SECTOR);
  stream.copy(body);
  return Buffer.concat([header, fat, dir, body]);
}

describe(".xls (BIFF8) reader", () => {
  const file = buildXls();

  it("recognises the compound file signature", () => {
    expect(isXlsBuffer(file)).toBe(true);
    expect(isXlsBuffer(Buffer.from("PK\u0003\u0004 not xls"))).toBe(false);
  });

  it("reads shared strings (with CONTINUE), RK, NUMBER, FORMULA and MULRK cells and dates", () => {
    const [sheet] = readXls(file);
    expect(sheet.name).toBe("Recovery");
    expect(sheet.rows[0]).toEqual(["EMP ID", "NAME", "TOTAL RECOVERED", "RECOVERY DATE", "INTEREST RECOVERED"]);
    expect(sheet.rows[1][0]).toBe("BSC-BLG-0001");
    expect(sheet.rows[1][1]).toBe("Ravi Kumar");
    expect(sheet.rows[1][2]).toBe(1500);
    expect((sheet.rows[1][3] as Date).toISOString().slice(0, 10)).toBe("2026-10-31");
    expect(sheet.rows[1][4]).toBe(12.5);
    expect(sheet.rows[2][2]).toBe(750);
    expect((sheet.rows[2][3] as Date).toISOString().slice(0, 10)).toBe("2026-11-30");
  });

  it("feeds the import parser through loadWorkbook", async () => {
    const workbook = await loadWorkbook(file, "october.xls");
    expect(workbook.format).toBe("XLS");
    const result = parseSheet(workbook.sheets[0], { year: 2026, month: 10 }, { today: "2026-12-11" });
    expect(result.rows[0].employeeCode).toBe("BSC-BLG-0001");
    expect(result.rows[0].total).toBe(150000);
    // Only an interest column next to the total: principal is the difference.
    expect(result.rows[0].interest).toBe(1250);
    expect(result.rows[0].principal).toBe(148750);
    expect(result.rows[0].errors).toEqual([]);
  });

  it("rejects files that are not BIFF8", () => {
    expect(() => readXls(Buffer.alloc(600))).toThrow();
  });

  it("detects date number formats", () => {
    expect(isDateFormatCode("dd/mm/yyyy")).toBe(true);
    expect(isDateFormatCode("mmm-yy")).toBe(true);
    expect(isDateFormatCode("#,##0.00")).toBe(false);
    expect(isDateFormatCode("[h]:mm:ss")).toBe(false);
  });
});
