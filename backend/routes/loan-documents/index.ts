import { z } from "zod";
import { prisma } from "../../lib/db";
import { can } from "../../lib/auth";
import { handler, requireApiUser, HttpError, json } from "../../lib/http";
import { assertEmployeeIdInScope, employeeWhereFor } from "../../lib/scope";
import { saveUploadedFile, readStoredFile, deleteStoredFile, ALLOWED_DOC_TYPES } from "../../lib/storage";
import { createWorkbook, xlsxResponse, loadEmployeePhotos } from "../../lib/exports/xlsx";
import { composeAddress, readAddress } from "../../lib/address";
const positive=z.coerce.number().int().positive();
const NOT_AVAILABLE = "Not Available";
export const GET=handler(async req=>{
 const user=await requireApiUser();
 const managed=can(user,"loan_documents.view");
 if(!managed&&!can(user,"employee.self_service"))throw new HttpError(403,"Document access is not permitted");
 const where=employeeWhereFor(user);
 if(!managed){const account=await prisma.user.findUnique({where:{id:user.id},select:{employee:{select:{id:true}}}});where.id=account?.employee?.id??-1;}

 if (req.nextUrl.searchParams.get('format') === 'xlsx') {
  if (!managed) throw new HttpError(403, 'Exporting the loan document register requires loan document access');
  const q = req.nextUrl.searchParams.get('q')?.trim();
  const exportArchived = req.nextUrl.searchParams.get('archived') === '1';
  const documents = await prisma.loanDocument.findMany({
    where: {
      ...(exportArchived ? { deletedAt: { not: null } } : { deletedAt: null }),
      loan: { employee: where, ...(q ? { OR: [{ reference: { contains: q } }, { employee: { fullName: { contains: q } } }, { employee: { employeeCode: { contains: q } } }] } : {}) },
    },
    orderBy: { createdAt: 'desc' },
    take: 10000,
    include: {
      loan: { include: { employee: { include: { location: true } } } },
      versions: { orderBy: { version: 'desc' }, take: 1 },
    },
  });

  const photos = await loadEmployeePhotos([...new Set(documents.map(d => d.loan.employeeId))]);
  const photoData = new Map<number, Uint8Array>();
  const rows = documents.map((doc, idx) => {
    const employee = doc.loan.employee;
    const photo = photos.get(employee.id);
    if (photo) photoData.set(idx + 1, photo);
    const address = composeAddress(readAddress(employee as unknown as Record<string, unknown>, 'present'))
      || composeAddress(readAddress(employee as unknown as Record<string, unknown>, 'permanent'))
      || employee.currentAddress?.trim()
      || NOT_AVAILABLE;
    const version = doc.versions[0];
    return {
      photo: '',
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      mobile: employee.mobile || NOT_AVAILABLE,
      fullAddress: address,
      location: employee.location?.name || NOT_AVAILABLE,
      loanReference: doc.loan.reference,
      documentName: doc.name,
      category: doc.category,
      status: doc.deletedAt ? 'ARCHIVED' : doc.status,
      versionNumber: version?.version ?? 1,
      fileType: version?.mimeType ?? NOT_AVAILABLE,
      sizeKb: version ? Math.round(version.size / 1024) : 0,
      uploadedOn: version ? version.createdAt.toISOString().slice(0, 10) : NOT_AVAILABLE,
    };
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return xlsxResponse(
    await createWorkbook(
      [
        {
          name: 'Loan Documents',
          columns: [
            { header: 'Employee Photo', key: 'photo', width: 14 },
            { header: 'Employee ID', key: 'employeeCode', width: 18 },
            { header: 'Employee Name', key: 'fullName', width: 24 },
            { header: 'Mobile Number', key: 'mobile', width: 16, numFmt: '@' },
            { header: 'Complete Address', key: 'fullAddress', width: 42 },
            { header: 'Branch / Location', key: 'location', width: 20 },
            { header: 'Loan Reference', key: 'loanReference', width: 22 },
            { header: 'Document Title', key: 'documentName', width: 30 },
            { header: 'Category', key: 'category', width: 18 },
            { header: 'Status', key: 'status', width: 14 },
            { header: 'Version', key: 'versionNumber', width: 10 },
            { header: 'File Type', key: 'fileType', width: 20 },
            { header: 'File Size (KB)', key: 'sizeKb', width: 14 },
            { header: 'Uploaded On', key: 'uploadedOn', width: 16, numFmt: '@' },
          ],
          rows,
          photoColumnKey: 'photo',
          photoData,
          rowHeight: 62,
          freezeCols: 3,
        },
      ],
      { title: 'BSC Textiles — Loan Documents Register', company: 'BSC Textiles' },
    ),
    `BSC-Loan-Documents-${stamp}.xlsx`,
  );
 }

 const id=req.nextUrl.searchParams.get('id');
 const showArchived = req.nextUrl.searchParams.get('archived') === '1' && managed;
 if(id){
  const historyRequested = req.nextUrl.searchParams.get('history') === '1';
  const document=await prisma.loanDocument.findFirst({
    where:{id:positive.parse(id),...(showArchived?{}:{deletedAt:null}),loan:{employee:where},...(!managed?{status:'APPROVED'}:{})},
    include:{
      versions:{orderBy:{version:'desc'}},
      loan:{select:{id:true,reference:true,employeeId:true,employee:{select:{employeeCode:true,fullName:true}}}},
    },
  });
  if(!document)throw new HttpError(404,'Document not found');

  if(historyRequested) {
    const uploaderIds = [...new Set(document.versions.map((v: any) => v.uploadedById))];
    const uploaders = await prisma.user.findMany({ where: { id: { in: uploaderIds } }, select: { id: true, name: true, role: { select: { code: true } } } });
    const uploaderMap = new Map(uploaders.map(u => [u.id, { name: u.name, roleCode: u.role?.code ?? "USER" }]));
    const versionHistory = document.versions.map((v: any) => ({
      version: v.version,
      size: v.size,
      mimeType: v.mimeType,
      createdAt: v.createdAt,
      remarks: v.remarks,
      uploadedBy: uploaderMap.get(v.uploadedById) ?? { id: v.uploadedById, name: "System", roleCode: "USER" },
    }));
    return json({ document: { id: document.id, name: document.name, category: document.category, status: document.status, deletedAt: document.deletedAt, loan: document.loan, versions: versionHistory } });
  }

  const versionParam=req.nextUrl.searchParams.get('version');
  if(!managed && versionParam && positive.parse(versionParam)!==document.versions[0]?.version) throw new HttpError(403,'Historical document versions require HR access');
  const version=versionParam?document.versions.find((v: any)=>v.version===positive.parse(versionParam)):document.versions[0];
  if(!version)throw new HttpError(404,'Version not found');
  const {buffer}=await readStoredFile(version.path);
  const isDownload = req.nextUrl.searchParams.get('download')==='1';
  await prisma.loanAuditEvent.create({data:{loanId:document.loanId,actorId:user.id,action:isDownload?'DOCUMENT_DOWNLOADED':'DOCUMENT_READ',details:{documentId:document.id,version:version.version}}});
  return new Response(new Uint8Array(buffer),{headers:{'Content-Type':version.mimeType,'Content-Disposition':`${isDownload?'attachment':'inline'}; filename="loan-document-${document.id}-v${version.version}"`,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
 }
 const q=req.nextUrl.searchParams.get('q')?.trim();
 const documents=await prisma.loanDocument.findMany({
   where:{
     ...(showArchived?{deletedAt:{not:null}}:{deletedAt:null}),
     loan:{employee:where,...(q?{OR:[{reference:{contains:q}},{employee:{fullName:{contains:q}}},{employee:{employeeCode:{contains:q}}}]}:{})},
     ...(!managed?{status:'APPROVED'}:{})
   },
   orderBy:{createdAt:'desc'},
   take:100,
   select:{id:true,name:true,category:true,status:true,createdAt:true,deletedAt:true,loan:{select:{id:true,reference:true,employee:{select:{employeeCode:true,fullName:true}}}},versions:{select:{version:true,size:true,mimeType:true,createdAt:true},orderBy:{version:'desc'}}}
 });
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
 const input=z.object({
   id:positive,
   action:z.enum(['APPROVE','REJECT','DELETE','ARCHIVE','RESTORE','EDIT_METADATA']),
   reason:z.string().trim().max(2000).optional(),
   expectedVersion:positive.optional(),
   name:z.string().trim().min(1).max(200).optional(),
   category:z.string().trim().min(1).max(80).optional(),
   remarks:z.string().max(2000).optional(),
 }).parse(await req.json());
 const user=await requireApiUser(
   input.action==='DELETE' || input.action==='ARCHIVE' || input.action==='RESTORE' ? 'loan_documents.delete' :
   input.action==='EDIT_METADATA' ? 'loan_documents.upload' :
   'loan_documents.approve'
 );
 const document=await prisma.loanDocument.findFirst({where:{id:input.id},include:{loan:{select:{employeeId:true}}}});
 if(!document)throw new HttpError(404,'Document not found');
 await assertEmployeeIdInScope(user,document.loan.employeeId);
 await prisma.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM loan_documents WHERE id = ${document.id} FOR UPDATE`;
  const current=await tx.loanDocument.findUniqueOrThrow({where:{id:document.id},include:{versions:{orderBy:{version:'desc'},take:1}}});
  if(input.expectedVersion && current.versions[0]?.version!==input.expectedVersion) {
    throw new HttpError(409,'Document changed by another user; refresh before reviewing');
  }

  if (input.action === 'EDIT_METADATA') {
    await tx.loanDocument.update({
      where: { id: document.id },
      data: {
        ...(input.name ? { name: input.name } : {}),
        ...(input.category ? { category: input.category } : {}),
      },
    });
    await tx.loanAuditEvent.create({
      data: {
        loanId: document.loanId,
        actorId: user.id,
        action: 'DOCUMENT_METADATA_EDITED',
        details: { documentId: document.id, name: input.name, category: input.category, remarks: input.remarks },
      },
    });
    return;
  }

  if (input.action === 'RESTORE') {
    await tx.loanDocument.update({ where: { id: document.id }, data: { deletedAt: null } });
    await tx.loanAuditEvent.create({
      data: { loanId: document.loanId, actorId: user.id, action: 'DOCUMENT_RESTORED', details: { documentId: document.id, reason: input.reason } },
    });
    return;
  }

  const isDelete = input.action === 'DELETE' || input.action === 'ARCHIVE';
  await tx.loanDocument.update({
    where: { id: document.id },
    data: isDelete ? { deletedAt: new Date() } : { status: input.action === 'APPROVE' ? 'APPROVED' : 'REJECTED' },
  });
  await tx.loanAuditEvent.create({
    data: {
      loanId: document.loanId,
      actorId: user.id,
      action: isDelete ? 'DOCUMENT_ARCHIVED' : `DOCUMENT_${input.action}`,
      details: { documentId: document.id, version: input.expectedVersion ?? current.versions[0]?.version, reason: input.reason },
    },
  });
 });
 return json({success:true});
});
