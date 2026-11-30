import { z } from "zod";
import { prisma } from "../../lib/db";
import { can } from "../../lib/auth";
import { handler, requireApiUser, HttpError, json } from "../../lib/http";
import { assertEmployeeIdInScope, employeeWhereFor } from "../../lib/scope";
import { saveUploadedFile, readStoredFile, deleteStoredFile, ALLOWED_DOC_TYPES } from "../../lib/storage";
const positive=z.coerce.number().int().positive();
export const GET=handler(async req=>{
 const user=await requireApiUser();
 const managed=can(user,"loan_documents.view");
 if(!managed&&!can(user,"employee.self_service"))throw new HttpError(403,"Document access is not permitted");
 const where=employeeWhereFor(user);
 if(!managed){const account=await prisma.user.findUnique({where:{id:user.id},select:{employee:{select:{id:true}}}});where.id=account?.employee?.id??-1;}
 const id=req.nextUrl.searchParams.get('id');
 if(id){
  const document=await prisma.loanDocument.findFirst({where:{id:positive.parse(id),deletedAt:null,loan:{employee:where},...(!managed?{status:'APPROVED'}:{})},include:{versions:{orderBy:{version:'desc'}},loan:{select:{id:true}}}});
  if(!document)throw new HttpError(404,'Document not found');
  const versionParam=req.nextUrl.searchParams.get('version');
  if(!managed && versionParam && positive.parse(versionParam)!==document.versions[0]?.version) throw new HttpError(403,'Historical document versions require HR access');
  const version=versionParam?document.versions.find(v=>v.version===positive.parse(versionParam)):document.versions[0];
  if(!version)throw new HttpError(404,'Version not found');
  const {buffer}=await readStoredFile(version.path);
  await prisma.loanAuditEvent.create({data:{loanId:document.loanId,actorId:user.id,action:'DOCUMENT_READ',details:{documentId:document.id,version:version.version}}});
  return new Response(new Uint8Array(buffer),{headers:{'Content-Type':version.mimeType,'Content-Disposition':`${req.nextUrl.searchParams.get('download')==='1'?'attachment':'inline'}; filename="loan-document-${document.id}-v${version.version}"`,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
 }
 const q=req.nextUrl.searchParams.get('q')?.trim();
 const documents=await prisma.loanDocument.findMany({where:{deletedAt:null,loan:{employee:where,...(q?{OR:[{reference:{contains:q}},{employee:{fullName:{contains:q}}},{employee:{employeeCode:{contains:q}}}]}:{})},...(!managed?{status:'APPROVED'}:{})},orderBy:{createdAt:'desc'},take:100,select:{id:true,name:true,category:true,status:true,createdAt:true,loan:{select:{id:true,reference:true,employee:{select:{employeeCode:true,fullName:true}}}},versions:{select:{version:true,size:true,mimeType:true,createdAt:true},orderBy:{version:'desc'}}}});
 return json({documents});
});
export const POST=handler(async req=>{
 const user=await requireApiUser('loan_documents.upload');
 const form=await req.formData();
 const loanId=positive.parse(form.get('loanId'));
 const loan=await prisma.loan.findUnique({where:{id:loanId},select:{employeeId:true}});
 if(!loan)throw new HttpError(404,'Loan not found');
 await assertEmployeeIdInScope(user,loan.employeeId);
 const metadata=z.object({name:z.string().trim().min(1).max(200),category:z.string().trim().min(1).max(80),remarks:z.string().max(2000)}).parse({name:form.get('name'),category:form.get('category'),remarks:form.get('remarks')??''});
 const file=form.get('file');if(!(file instanceof File))throw new HttpError(422,'Select a file');
 const stored=await saveUploadedFile(file,{folder:`loans/${loanId}`,allowed:ALLOWED_DOC_TYPES});
 try {
  const document=await prisma.$transaction(async tx=>{
   const replacement=form.get('documentId');
   let id:number,version=1;
   if(replacement){
    id=positive.parse(replacement);
    await tx.$queryRaw`SELECT id FROM loan_documents WHERE id = ${id} FOR UPDATE`;
    const old=await tx.loanDocument.findFirst({where:{id,loanId,deletedAt:null},include:{versions:{orderBy:{version:'desc'},take:1}}});
    if(!old)throw new HttpError(404,'Document not found');
    version=(old.versions[0]?.version??0)+1;
    await tx.loanDocument.update({where:{id},data:{status:'PENDING',name:metadata.name,category:metadata.category}});
   } else {id=(await tx.loanDocument.create({data:{loanId,name:metadata.name,category:metadata.category}})).id;}
   await tx.loanDocumentVersion.create({data:{documentId:id,version,path:stored.relativePath,mimeType:stored.mimeType,size:stored.size,uploadedById:user.id,remarks:metadata.remarks}});
   await tx.loanAuditEvent.create({data:{loanId,actorId:user.id,action:'DOCUMENT_UPLOADED',details:{documentId:id,version}}});
   return {id,version};
  });
  return json(document,{status:201});
 }catch(error){await deleteStoredFile(stored.relativePath).catch(()=>undefined);throw error;}
});
export const PATCH=handler(async req=>{
 const input=z.object({id:positive,action:z.enum(['APPROVE','REJECT','DELETE']),reason:z.string().trim().min(1).max(2000),expectedVersion:positive}).parse(await req.json());
 const user=await requireApiUser(input.action==='DELETE'?'loan_documents.delete':'loan_documents.approve');
 const document=await prisma.loanDocument.findFirst({where:{id:input.id,deletedAt:null},include:{loan:{select:{employeeId:true}}}});
 if(!document)throw new HttpError(404,'Document not found');
 await assertEmployeeIdInScope(user,document.loan.employeeId);
 await prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM loan_documents WHERE id = ${document.id} FOR UPDATE`;
  const current=await tx.loanDocument.findUniqueOrThrow({where:{id:document.id},include:{versions:{orderBy:{version:'desc'},take:1}}});
  if(current.deletedAt || current.versions[0]?.version!==input.expectedVersion)throw new HttpError(409,'Document changed; refresh before reviewing');
  await tx.loanDocument.update({where:{id:document.id},data:input.action==='DELETE'?{deletedAt:new Date()}:{status:input.action==='APPROVE'?'APPROVED':'REJECTED'}});
  await tx.loanAuditEvent.create({data:{loanId:document.loanId,actorId:user.id,action:`DOCUMENT_${input.action}`,details:{documentId:document.id,version:input.expectedVersion,reason:input.reason}}});
 });
 return json({success:true});
});
