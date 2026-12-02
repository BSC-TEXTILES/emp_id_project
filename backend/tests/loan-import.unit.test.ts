import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { importCellText, employeeMatches } from '../lib/loans/import-validation';
import {
  addRegisterSheet,
  findRegisterHeader,
  REGISTER_HEADERS,
  resolveDynamicMonthColumns,
  parseRegisterCell,
  tryParseRegisterMonth,
} from '../lib/loans/emi-register';

describe('loan workbook validation', () => {
  it('retains required identifiers and recovery amounts through XLSX round trip', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Monthly Recovery');
    sheet.addRow([
      'Loan ID',
      'Employee ID',
      'Employee Name',
      'Mobile Number',
      'Actual Recovered Amount',
      'Recovery Date',
      'Payment Reference',
    ]);
    sheet.addRow(['LN-test', 'BSC0001', 'Employee Test', '9876543210', 5000, '2026-12-01', 'PAY-001']);
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await workbook.xlsx.writeBuffer());
    expect(importCellText(loaded.worksheets[0].getCell('B2').value)).toBe('BSC0001');
    expect(importCellText(loaded.worksheets[0].getCell('E2').value)).toBe('5000');
  });

  it('rejects formula cells even when they include cached results', () => {
    expect(() => importCellText({ formula: '1+1', result: 2 })).toThrow(/Formula/);
  });

  it('requires all three employee matching fields', () => {
    const saved = { employeeCode: 'BSC0001', fullName: 'Employee Test', mobile: '9876543210' };
    expect(employeeMatches(saved, { employeeCode: 'BSC0001', name: 'Employee Test', phone: '9876543210' })).toBe(true);
    expect(employeeMatches(saved, { employeeCode: 'BSC0002', name: 'Employee Test', phone: '9876543210' })).toBe(false);
    expect(employeeMatches(saved, { employeeCode: 'BSC0001', name: 'Someone Else', phone: '9876543210' })).toBe(false);
    expect(employeeMatches(saved, { employeeCode: 'BSC0001', name: 'Employee Test', phone: '9876543211' })).toBe(false);
  });
});

describe('BSC Textiles loan register parser', () => {
  it('detects MONTHS alias, multi-year FEB..OCT sequence, and rolls over year at JAN', () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow([
      'MONTHS',
      'EMP NO',
      'NAME',
      'LOAN AMT',
      'EMI AMT',
      'FEB',
      'MAR',
      'APRIL',
      'MAY',
      'JUNE',
      'JULY',
      'AUG',
      'SEP',
      'OCT',
      'NOV',
      'DEC',
      'JAN',
      'FEB',
      'MAR',
      'APRIL',
      'MAY',
      'JUNE',
      'JULY',
      'AUG',
      'SEP',
      'OCT',
      'DEDUCTION',
      'BALANCE',
      'REMARKS',
    ]);
    // Section heading row with Date object in col A
    ws.addRow([new Date(2026, 1, 1)]);
    ws.addRow([
      'FEB-2026',
      'BSC0101',
      'Ravi Kumar',
      20000,
      2000,
      2000,
      2000,
      'CLEAR',
      'SHORT PERIOD',
      'NOT CLEAR',
    ]);
    ws.addRow(['TOTAL', '', '', 20000, 2000]);

    const header = findRegisterHeader(ws);
    expect(header).not.toBeNull();
    expect(header!.row).toBe(1);
    expect(header!.cols.get('MONTH')).toBe(1);
    expect(header!.cols.get('EMP NO')).toBe(2);
    expect(header!.cols.get('DEDUCTION')).toBe(27);
    expect(header!.cols.get('BALANCE')).toBe(28);
    expect(header!.cols.get('REMARKS')).toBe(29);

    const monthCols = resolveDynamicMonthColumns(header!.orderedCols, 2026, { firstSectionMonth: '2026-02' });
    expect(monthCols).toHaveLength(21);
    expect(monthCols[0]).toMatchObject({ key: '2026-02', label: 'Feb-26' });
    expect(monthCols[10]).toMatchObject({ key: '2026-12', label: 'Dec-26' });
    expect(monthCols[11]).toMatchObject({ key: '2027-01', label: 'Jan-27' });
    expect(monthCols[20]).toMatchObject({ key: '2027-10', label: 'Oct-27' });

    expect(parseRegisterCell(2000, monthCols[0].key)).toEqual({ amount: 200000 });
    expect(parseRegisterCell('CLEAR', monthCols[2].key)).toEqual({ amount: 0, statusText: 'CLEAR' });
    expect(parseRegisterCell('SHORT PERIOD', monthCols[3].key)).toEqual({ amount: 0, statusText: 'SHORT PERIOD' });
    expect(parseRegisterCell('NOT CLEAR', monthCols[4].key)).toEqual({ amount: 0, statusText: 'NOT CLEAR' });
    expect(parseRegisterCell('-', monthCols[5].key)).toEqual({ amount: 0 });
    expect(parseRegisterCell(null, monthCols[6].key)).toEqual({ amount: 0 });
  });

  it('parses date-based section headings and month strings reliably', () => {
    expect(tryParseRegisterMonth(new Date(Date.UTC(2026, 1, 1)))).toBe('2026-02');
    expect(tryParseRegisterMonth(new Date(2026, 1, 1))).toBe('2026-02');
    expect(tryParseRegisterMonth('FEB-2026')).toBe('2026-02');
    expect(tryParseRegisterMonth('APRIL 2027')).toBe('2027-04');
    expect(tryParseRegisterMonth('TOTAL')).toBeNull();
    expect(tryParseRegisterMonth('WITHOUT EMP')).toBeNull();
  });

  it('builds exact 29-column master Excel sheet with section rows and round-trips cleanly', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = addRegisterSheet(wb, 2026, [
      {
        month: '2026-02',
        empNo: '1404',
        name: 'VIVEK M',
        loanAmt: 16000,
        emiAmt: 2000,
        deductions: [2000, 2000, 2000, 2000, 2000, 2000, 2000, 2000, 'CLEAR', 'CLEAR', 'CLEAR'],
        remarks: 'CLEAR LOAN',
      },
      {
        month: '2026-03',
        empNo: '1142',
        name: 'K NINGAPPA',
        loanAmt: 130000,
        emiAmt: 10000,
        deductions: [null, 10000, 10000, 10000, 10000],
        remarks: 'NOT CLEAR',
      },
    ]);

    expect(ws.columnCount).toBe(29);
    const row1Values = Array.from({ length: 29 }, (_, i) => String(ws.getRow(1).getCell(i + 1).value));
    expect(row1Values).toEqual([...REGISTER_HEADERS]);

    // Round-trip through xlsx buffer
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(await wb.xlsx.writeBuffer());
    const parsedWs = loaded.worksheets[0];
    const hdr = findRegisterHeader(parsedWs);
    expect(hdr).not.toBeNull();
    const cols = resolveDynamicMonthColumns(hdr!.orderedCols, 2026);
    expect(cols).toHaveLength(21);
    expect(cols[0].key).toBe('2026-02');
    expect(cols[20].key).toBe('2027-10');
    // Section rows inserted before Feb-26 (row 2) and Mar-26 (row 4)
    expect(tryParseRegisterMonth(parsedWs.getRow(2).getCell(1).value)).toBe('2026-02');
    expect(String(parsedWs.getRow(3).getCell(2).value)).toBe('1404');
    expect(tryParseRegisterMonth(parsedWs.getRow(4).getCell(1).value)).toBe('2026-03');
    expect(String(parsedWs.getRow(5).getCell(2).value)).toBe('1142');
  });
});
