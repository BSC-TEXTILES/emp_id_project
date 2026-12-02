import { z } from "zod";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { calendarDate, parseMoney } from "../../lib/loans/accounting";
import { recordRepayment } from "../../lib/loans/service";
const row = z.object({ loanId:z.number().int().positive(), amount:z.string().regex(/^\d+(\.\d{1,2})?$/), date:z.string(), reference:z.string().trim().min(1).max(100), remarks:z.string().max(2000).optional(), paymentMode:z.enum(['CASH','BANK_TRANSFER','SALARY_DEDUCTION','UPI','CHEQUE','OTHER']).optional() });
export const POST=handler(async req=>{
 const user=await requireApiUser('loans.repay');
 const input=z.object({rows:z.array(z.unknown()).min(1).max(100)}).parse(await req.json());
 const results=[];
 for(let index=0;index<input.rows.length;index++){
  try{
   const data=row.parse(input.rows[index]);calendarDate(data.date);
   const amount=parseMoney(data.amount);if(amount<=0||amount>100000000000)throw new HttpError(422,'Invalid recovery amount');
   const loan=await db.loan.findUnique({where:{id:data.loanId},select:{employeeId:true}});
   if(!loan)throw new HttpError(404,'Loan not found');
   await assertEmployeeIdInScope(user,loan.employeeId);
   const saved=await recordRepayment({...data,amount,actorId:user.id});
   results.push({row:index+1,success:true,repaymentId:saved.repaymentId});
  }catch(error){
   const message=error instanceof HttpError?error.message:error instanceof z.ZodError?'Invalid row fields':error instanceof Error&&/date|paise|decimal/.test(error.message)?error.message:'Could not save this row. Retry with the same payment reference.';
   results.push({row:index+1,success:false,error:message});
  }
 }
 return json({results,successful:results.filter(r=>r.success).length,failed:results.filter(r=>!r.success).length});
});
