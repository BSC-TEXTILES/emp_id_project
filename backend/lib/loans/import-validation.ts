import type ExcelJS from 'exceljs';
export function importCellText(value:ExcelJS.CellValue):string {
 if(value===null||value===undefined)return '';
 if(value instanceof Date){if(!Number.isFinite(value.getTime()))throw new Error('Invalid date cell');return value.toISOString().slice(0,10);}
 if(typeof value==='string'||typeof value==='number')return String(value).trim();
 throw new Error('Formula, rich-text and linked cells are not accepted in import fields');
}
export function employeeMatches(saved:{employeeCode:string;fullName:string;mobile:string},input:{employeeCode:string;name:string;phone:string}) {
 return saved.employeeCode===input.employeeCode && saved.fullName.normalize('NFC').trim().toLowerCase()===input.name.normalize('NFC').trim().toLowerCase() && saved.mobile.replace(/\D/g,'')===input.phone.replace(/\D/g,'');
}
