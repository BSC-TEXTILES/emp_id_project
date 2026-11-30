import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../lib/db";
import { can } from "../../lib/auth";
import { handler, requireApiUser, HttpError, json } from "../../lib/http";
import { employeeWhereFor, assertEmployeeIdInScope } from "../../lib/scope";
import { registerLoan, recordRepayment, reverseRepayment } from "../../lib/loans/service";
import { calendarDate, loanSummary, parseMoney } from "../../lib/loans/accounting";

const date = z.string().refine(value => { try { calendarDate(value); return true; } catch { return false; } }, "Invalid date");
const amount = z.string().regex(/^\d+(\.\d{1,2})?$/).transform(parseMoney).refine(n => n > 0 && n <= 100000000000, "Amount is outside the supported range");
const create = z.object({ action: z.literal("CREATE"), employeeId: z.number().int().positive(), category: z.enum(["PERSONAL","EMERGENCY","MEDICAL","SALARY_ADVANCE","FESTIVAL_ADVANCE","OTHER"]), purpose: z.string().trim().min(3).max(2000), amount, tenure: z.number().int().min(1).max(600), applicationDate: date, firstDate: date, monthlyInstallment: amount.optional(), remarks: z.string().max(2000).optional() });
const recover = z.object({ action: z.literal("REPAY"), loanId: z.number().int().positive(), amount, date, reference: z.string().trim().min(1).max(100), remarks: z.string().max(2000).optional() });
const reversal = z.object({ action: z.literal("REVERSE"), loanId: z.number().int().positive(), repaymentId: z.number().int().positive(), reason: z.string().trim().min(1).max(2000) });
const transition = z.object({ action: z.enum(["APPROVE","REJECT","DISBURSE"]), loanId: z.number().int().positive(), date, remarks: z.string().trim().min(1).max(2000) });
function serializable(value: unknown) { return JSON.parse(JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item)); }
export const GET = handler(async req => {
  const user = await requireApiUser();
  const managed = can(user, "loans.view");
  if (!managed && !can(user,"employee.self_service")) throw new HttpError(403,"Loan access is not permitted");
  const p=req.nextUrl.searchParams;
  const page=Math.max(1,Number(p.get("page"))||1);
  const q=p.get("q")?.trim();
  const employeeWhere: Prisma.EmployeeWhereInput = employeeWhereFor(user);
  if (!managed) {
    const account=await prisma.user.findUnique({where:{id:user.id},select:{employee:{select:{id:true}}}});
    if (!account?.employee) return json({loans:[],total:0,page});
    employeeWhere.id=account.employee.id;
  }
  if(q) employeeWhere.OR=[{employeeCode:{contains:q}},{fullName:{contains:q}},{mobile:{contains:q}}];
  const where: Prisma.LoanWhereInput={employee:employeeWhere};
  if(p.get("status")) where.status=p.get("status")!;
  if(p.get("id")) where.id=z.coerce.number().int().positive().parse(p.get("id"));
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const [rows,total]=await Promise.all([prisma.loan.findMany({where,skip:(page-1)*25,take:25,orderBy:{createdAt:"desc"},include:{employee:{select:{id:true,employeeCode:true,fullName:true,mobile:true,photoPath:true,location:{select:{name:true}},department:{select:{name:true}},designation:{select:{name:true}}}},installments:{orderBy:{number:"asc"},include:{allocations:{where:{repayment:{reversedAt:null}}}}},repayments:{orderBy:{paymentDate:"asc"}}}}),prisma.loan.count({where})]);
  const loans=rows.map(loan=>{
    const schedule=loan.installments.map(row=>({number:row.number,dueDate:row.dueDate.toISOString().slice(0,10),principal:Number(row.principal),interest:Number(row.interest),due:Number(row.principal+row.interest)}));
    const allocations=loan.installments.flatMap(row=>row.allocations.map(a=>({installment:row.number,principal:Number(a.principal),interest:Number(a.interest),amount:Number(a.principal+a.interest)})));
    return {...loan,summary:loanSummary(schedule,allocations,today)};
  });
  return json(serializable({loans,total,page}));
});
export const POST = handler(async req => {
  const input=z.discriminatedUnion("action",[create,recover,transition,reversal]).parse(await req.json());
  const user=await requireApiUser(input.action==="CREATE"?"loans.create":input.action==="REPAY"?"loans.repay":input.action==="REVERSE"?"loans.reverse":"loans.approve");
  if(input.action==="CREATE") {
    await assertEmployeeIdInScope(user,input.employeeId);
    if(input.firstDate<input.applicationDate) throw new HttpError(422,"First repayment precedes application");
    let result;
    try { result=await registerLoan({...input,actorId:user.id,principal:input.amount}); } catch(error) { if(error instanceof HttpError) throw error; if(error instanceof Error && !(error instanceof Prisma.PrismaClientKnownRequestError)) throw new HttpError(422,error.message); throw error; }
    return json(serializable(result),{status:201});
  }
  const loan=await prisma.loan.findUnique({where:{id:input.loanId},select:{employeeId:true}});
  if(!loan) throw new HttpError(404,"Loan not found");
  await assertEmployeeIdInScope(user,loan.employeeId);
  if(input.action==="REPAY") return json(await recordRepayment({...input,actorId:user.id}));
  if(input.action==="REVERSE") return json(await reverseRepayment({...input,actorId:user.id}));
  const result=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM loans WHERE id = ${input.loanId} FOR UPDATE`;
    const current=await tx.loan.findUniqueOrThrow({where:{id:input.loanId}});
    if(input.action==="DISBURSE" ? current.status!=="APPROVED" : current.status!=="PENDING") throw new HttpError(409,"Loan status changed; refresh and try again");
    if(calendarDate(input.date)<current.applicationDate) throw new HttpError(422,"Date precedes application");
    if(input.action==="DISBURSE" && calendarDate(input.date)>current.firstRepaymentDate) throw new HttpError(422,"Disbursement cannot be after the first scheduled repayment");
    const status=input.action==="APPROVE"?"APPROVED":input.action==="REJECT"?"REJECTED":"ACTIVE";
    const updated=await tx.loan.update({where:{id:current.id},data:{status,...(input.action==="APPROVE"?{approvedById:user.id,approvedAt:calendarDate(input.date)}:{}),...(input.action==="DISBURSE"?{disbursementDate:calendarDate(input.date)}:{})}});
    await tx.loanAuditEvent.create({data:{loanId:current.id,actorId:user.id,action:input.action,details:{date:input.date,remarks:input.remarks,previousStatus:current.status}}});
    return updated;
  },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  return json(serializable(result));
});
