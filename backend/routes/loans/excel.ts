import { importCellText, employeeMatches } from "../../lib/loans/import-validation";
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/db';
import { handler,requireApiUser,json,HttpError } from '../../lib/http';
import { employeeWhereFor,assertEmployeeIdInScope } from '../../lib/scope';
import { createWorkbook,xlsxResponse } from '../../lib/exports/xlsx';
import { parseMoney,calendarDate,loanSummary } from '../../lib/loans/accounting';
import { recordRepayment } from '../../lib/loans/service';
const headers=['Loan ID','Employee ID','Employee Name','Mobile Number','Department','Designation','Location','Loan Category','Loan Purpose','Application Date','Approval Date','Disbursement Date','Loan Amount','Interest Rate','Interest Method','Tenure in Months','Monthly Installment','First Repayment Date','Expected Closure Date','Monthly Due Amount','Actual Recovered Amount','Recovery Date','Total Repaid','Outstanding Amount','Pending Installments','Overdue Installments','Loan Status','Approved By','Remarks','Payment Reference'];
const columns=headers.map(header=>({header,key:header,width:24}));
const iso=(date:Date|null)=>date?.toISOString().slice(0,10)??'';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const GET=handler(async req=>{
 const user=await requireApiUser('loans.export');
 if(req.nextUrl.searchParams.get('template')==='1')return xlsxResponse(await createWorkbook([{name:'Monthly Recovery',columns,rows:[]}],{title:'Monthly recovery template — fill Payment Reference for each transaction',company:'BSC Textiles'}),'loan-recovery-template.xlsx');
 const p=req.nextUrl.searchParams;
 const employeeWhere=employeeWhereFor(user);if(p.get('q'))employeeWhere.OR=[{employeeCode:{contains:p.get('q')!}},{fullName:{contains:p.get('q')!}},{mobile:{contains:p.get('q')!}}];
 const where:Prisma.LoanWhereInput={employee:employeeWhere};if(p.get('status'))where.status=p.get('status')!;
 if(p.get('loanId')){const id=Number(p.get('loanId'));if(!Number.isSafeInteger(id)||id<1)throw new HttpError(422,'Invalid loan ID');where.id=id;}
 const loans=await prisma.loan.findMany({where,orderBy:{id:'asc'},include:{employee:{include:{department:true,designation:true,location:true}},installments:{orderBy:{number:'asc'},include:{allocations:{where:{repayment:{reversedAt:null}}}}},repayments:{orderBy:[{paymentDate:'asc'},{id:'asc'}]}}});
 const register=loans.map(l=>{
  const schedule=l.installments.map(i=>({number:i.number,dueDate:iso(i.dueDate),principal:Number(i.principal),interest:Number(i.interest),due:Number(i.principal+i.interest)}));
  const allocations=l.installments.flatMap(i=>i.allocations.map(a=>({installment:i.number,principal:Number(a.principal),interest:Number(a.interest),amount:Number(a.principal+a.interest)})));
  const summary=loanSummary(schedule,allocations,today());
  return {'Loan ID':l.reference,'Employee ID':l.employee.employeeCode,'Employee Name':l.employee.fullName,'Mobile Number':l.employee.mobile,'Department':l.employee.department?.name??'','Designation':l.employee.designation?.name??'','Location':l.employee.location?.name??'','Loan Category':l.category,'Loan Purpose':l.purpose,'Application Date':iso(l.applicationDate),'Approval Date':iso(l.approvedAt),'Disbursement Date':iso(l.disbursementDate),'Loan Amount':Number(l.principal)/100,'Interest Rate':0,'Interest Method':'NONE','Tenure in Months':l.tenure,'Monthly Installment':Number(l.monthlyInstallment)/100,'First Repayment Date':iso(l.firstRepaymentDate),'Expected Closure Date':summary.expectedClosureDate,'Monthly Due Amount':summary.installments.filter(i=>i.dueDate.startsWith(today().slice(0,7))).reduce((n,i)=>n+i.remaining,0)/100,'Total Repaid':summary.totalRepaid/100,'Outstanding Amount':summary.outstanding/100,'Pending Installments':summary.pendingInstallments,'Overdue Installments':summary.overdueInstallments,'Loan Status':l.status,'Approved By':l.approvedById?.toString()??'','Remarks':l.remarks??''};
 });
 const history=loans.flatMap(l=>l.repayments.map(r=>({'Loan ID':l.reference,'Employee ID':l.employee.employeeCode,'Employee Name':l.employee.fullName,'Recovery Date':iso(r.paymentDate),'Amount':Number(r.amount)/100,'Payment Reference':r.reference,'Status':r.reversedAt?'REVERSED':'POSTED','Reversal Reason':r.reversalReason??'','Recorded By':r.createdById,'Recorded At':r.createdAt.toISOString()})));
 return xlsxResponse(await createWorkbook([{name:'Loan Register',columns,rows:register},{name:'Repayment History',columns:['Loan ID','Employee ID','Employee Name','Recovery Date','Amount','Payment Reference','Status','Reversal Reason','Recorded By','Recorded At'].map(header=>({header,key:header,width:24})),rows:history}],{title:'Loan register and immutable repayment history',company:'BSC Textiles'}),'loan-register.xlsx');
});
export const POST=handler(async req=>{
 const user=await requireApiUser('loans.repay');const form=await req.formData();const file=form.get('file');
 if(!(file instanceof File)||file.size===0||file.size>5*1024*1024)throw new HttpError(422,'Select an XLSX workbook up to 5 MB');
 const commit=form.get('commit')==='true';
 const workbook=new ExcelJS.Workbook();try{await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()) as never)}catch{throw new HttpError(422,'Invalid XLSX workbook');}
 const sheet=workbook.getWorksheet('Monthly Recovery')??workbook.getWorksheet('Loan Register')??workbook.worksheets[0];
 if(!sheet||sheet.rowCount>1003)throw new HttpError(422,'Import supports up to 1,000 rows');
 let headerRow=0;for(let row=1;row<=Math.min(5,sheet.rowCount);row++){if(sheet.getRow(row).values&&sheet.getRow(row).getCell(1).text==='Loan ID'){headerRow=row;break}}
 if(!headerRow)throw new HttpError(422,'Use the loan recovery template');
 const keys=new Map<string,number>();sheet.getRow(headerRow).eachCell((cell,index)=>keys.set(cell.text.trim(),index));
 const required=['Loan ID','Employee ID','Employee Name','Mobile Number','Actual Recovered Amount','Recovery Date','Payment Reference'];
 if(required.some(key=>!keys.has(key)))throw new HttpError(422,'Required template columns are missing');
 const results=[];const seen=new Set<string>();const previewTotals=new Map<number,bigint>();
 for(let index=headerRow+1;index<=sheet.rowCount;index++){
  const row=sheet.getRow(index);if(!row.hasValues)continue;
  try{
   const get=(key:string)=>importCellText(row.getCell(keys.get(key)!).value);
   const reference=get('Loan ID'),employeeCode=get('Employee ID'),name=get('Employee Name'),phone=get('Mobile Number'),paymentRef=get('Payment Reference');
   if(!paymentRef||paymentRef.length>100)throw new Error('Payment reference is required and must be at most 100 characters');
   const key=reference+'|'+paymentRef;if(seen.has(key))throw new Error('Duplicate transaction in this workbook');seen.add(key);
   const amount=parseMoney(get('Actual Recovered Amount'));if(amount<=0||amount>100000000000)throw new Error('Invalid recovered amount');
   const date=get('Recovery Date');calendarDate(date);
   const loan=await prisma.loan.findUnique({where:{reference},include:{employee:{select:{id:true,employeeCode:true,fullName:true,mobile:true}}}});
   if(!loan)throw new Error('Loan not found');await assertEmployeeIdInScope(user,loan.employee.id);
   if(!employeeMatches(loan.employee,{employeeCode,name,phone}))throw new Error('Employee ID, name or mobile does not match the loan');
   if(loan.status!=='ACTIVE')throw new Error('Loan is not active');
   if(!loan.disbursementDate||calendarDate(date)<loan.disbursementDate)throw new Error('Recovery precedes disbursement');
   if(await prisma.loanRepayment.findUnique({where:{loanId_reference:{loanId:loan.id,reference:paymentRef}}}))throw new Error('Transaction already exists');
   const paid=await prisma.loanRepayment.aggregate({where:{loanId:loan.id,reversedAt:null},_sum:{amount:true}});
   if(BigInt(amount)>loan.principal-(paid._sum.amount??0n)-(commit?0n:previewTotals.get(loan.id)??0n))throw new Error('Recovery exceeds outstanding balance');
   if(!commit)previewTotals.set(loan.id,(previewTotals.get(loan.id)??0n)+BigInt(amount));
   const payment=commit?await recordRepayment({loanId:loan.id,actorId:user.id,amount,date,reference:paymentRef}):null;
   results.push({row:index,valid:true,saved:commit,employeeCode,loanReference:reference,amount:amount/100,repaymentId:payment?.repaymentId});
  }catch(error){results.push({row:index,valid:false,saved:false,error:error instanceof HttpError?error.message:error instanceof Error&&!('code' in error)?error.message:'Database error; retry using the same payment reference'});}
 }
 return json({mode:commit?'commit':'preview',results});
});
