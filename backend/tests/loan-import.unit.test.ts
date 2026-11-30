import {describe,it,expect} from 'vitest';
import ExcelJS from 'exceljs';
import {importCellText,employeeMatches} from '../lib/loans/import-validation';
describe('loan workbook validation',()=>{
 it('retains required identifiers and recovery amounts through XLSX round trip',async()=>{
  const workbook=new ExcelJS.Workbook();const sheet=workbook.addWorksheet('Monthly Recovery');sheet.addRow(['Loan ID','Employee ID','Employee Name','Mobile Number','Actual Recovered Amount','Recovery Date','Payment Reference']);sheet.addRow(['LN-test','BSC0001','Employee Test','9876543210',5000,'2026-12-01','PAY-001']);const loaded=new ExcelJS.Workbook();await loaded.xlsx.load(await workbook.xlsx.writeBuffer());expect(importCellText(loaded.worksheets[0].getCell('B2').value)).toBe('BSC0001');expect(importCellText(loaded.worksheets[0].getCell('E2').value)).toBe('5000');
 });
 it('rejects formula cells even when they include cached results',()=>{expect(()=>importCellText({formula:'1+1',result:2})).toThrow(/Formula/);});
 it('requires all three employee matching fields',()=>{const saved={employeeCode:'BSC0001',fullName:'Employee Test',mobile:'9876543210'};expect(employeeMatches(saved,{employeeCode:'BSC0001',name:'Employee Test',phone:'9876543210'})).toBe(true);expect(employeeMatches(saved,{employeeCode:'BSC0002',name:'Employee Test',phone:'9876543210'})).toBe(false);expect(employeeMatches(saved,{employeeCode:'BSC0001',name:'Someone Else',phone:'9876543210'})).toBe(false);expect(employeeMatches(saved,{employeeCode:'BSC0001',name:'Employee Test',phone:'9876543211'})).toBe(false);});
});
