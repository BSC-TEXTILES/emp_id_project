import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { PassThrough } from "node:stream";
import { NextRequest } from "next/server";
import { db } from "../../lib/db";
import { handler, requireApiUser, json, HttpError, clientIp } from "../../lib/http";
import { assertEmployeeIdInScope, employeeWhereFor } from "../../lib/scope";
import { tryReadLocal, saveUploadedFile, ALLOWED_DOC_TYPES } from "../../lib/storage";
import { writeAudit } from "../../lib/audit";
import { broadcast } from "../../lib/realtime";
import { financialYearForMonth } from "../../lib/salary-docs/calculations";

function canAccessDoc(user: { roleCode: string; employeeId?: number | null; permissions: string[] }, empId: number) {
  if (user.roleCode === "SUPER_ADMIN") return true;
  if (user.permissions.includes("salary_docs.view") || user.permissions.includes("employees.view")) return true;
  if (user.permissions.includes("employee.self_service") && user.employeeId === empId) return true;
  return false;
}

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const sp = req.nextUrl.searchParams;

  // 1. Version history for a document group
  if (sp.get("history") === "1" && sp.get("versionGroupId")) {
    if (
      user.roleCode !== "SUPER_ADMIN" &&
      !user.permissions.includes("salary_docs.view") &&
      !user.permissions.includes("employees.view")
    ) {
      throw new HttpError(403, "Forbidden");
    }
    const versionGroupId = sp.get("versionGroupId")!;
    const versions = await db.salaryDocument.findMany({
      where: { versionGroupId, employee: employeeWhereFor(user) },
      orderBy: { version: "desc" },
    });
    return json({ versions });
  }

  // 2. Download all documents in a folder as ZIP
  if (sp.get("zip") === "1" && sp.get("folderId")) {
    if (
      user.roleCode !== "SUPER_ADMIN" &&
      !user.permissions.includes("salary_docs.view") &&
      !user.permissions.includes("employees.view")
    ) {
      throw new HttpError(403, "Forbidden");
    }
    const folderId = Number(sp.get("folderId"));
    if (!Number.isInteger(folderId) || folderId < 1) throw new HttpError(422, "Valid folderId is required");
    const folder = await db.salaryFolder.findUnique({ where: { id: folderId } });
    if (!folder) throw new HttpError(404, "Folder not found");

    // Collect folder + nested subfolder IDs
    const allFolders = await db.salaryFolder.findMany({ where: { isArchived: false } });
    const folderMap = new Map(allFolders.map((f) => [f.id, f]));
    const targetIds = new Set<number>([folderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of allFolders) {
        if (f.parentId && targetIds.has(f.parentId) && !targetIds.has(f.id)) {
          targetIds.add(f.id);
          added = true;
        }
      }
    }

    const docs = await db.salaryDocument.findMany({
      where: {
        folderId: { in: [...targetIds] },
        employee: employeeWhereFor(user),
        isCurrent: true,
        isArchived: false,
      },
      include: { employee: { select: { employeeCode: true, fullName: true } } },
    });

    const archiverMod = (await import("archiver")) as unknown as {
      default?: (format: string, options: { zlib: { level: number } }) => any;
    };
    const archiverFn = archiverMod.default ?? (archiverMod as unknown as (format: string, options: { zlib: { level: number } }) => any);
    const archive = archiverFn("zip", { zlib: { level: 9 } });
    const stream = new PassThrough();
    const chunks: Buffer[] = [];
    const zipPromise = new Promise<Buffer>((resolve, reject) => {
      stream.on("data", (c: Buffer) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      stream.on("end", () => resolve(Buffer.concat(chunks)));
      stream.on("error", reject);
      archive.on("error", reject);
    });
    archive.pipe(stream);

    for (const d of docs) {
      const buf = await tryReadLocal(d.filePath);
      if (!buf) continue;
      const subName = d.folderId && d.folderId !== folderId ? `${folderMap.get(d.folderId)?.name ?? "Subfolder"}/` : "";
      const empPrefix = d.employee?.employeeCode ? `${d.employee.employeeCode}_` : "";
      archive.append(buf, { name: `${subName}${empPrefix}${d.fileName}` });
    }
    await archive.finalize();
    const zipBuf = await zipPromise;
    const safeFolder = folder.name.replace(/[^a-zA-Z0-9_-]/g, "_");
    return new Response(new Uint8Array(zipBuf), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${safeFolder}.zip"`,
        "Content-Length": String(zipBuf.length),
        "Cache-Control": "no-store",
      },
    });
  }

  // 3. Single document view / download
  const id = Number(sp.get("id"));
  if (!Number.isInteger(id) || id < 1) throw new HttpError(422, "Valid document id is required");

  const doc = await db.salaryDocument.findUnique({ where: { id } });
  if (!doc) throw new HttpError(404, "Salary document not found");
  if (!canAccessDoc(user, doc.employeeId)) throw new HttpError(403, "Forbidden");
  await assertEmployeeIdInScope(user, doc.employeeId);

  const buf = await tryReadLocal(doc.filePath);
  if (!buf) throw new HttpError(404, "Document file not found on disk");

  const download = sp.get("download") === "1";
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": doc.mimeType || "application/octet-stream",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${encodeURIComponent(doc.fileName)}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; object-src 'self'; style-src 'unsafe-inline'",
      "Cache-Control": "no-store",
    },
  });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const canUpload =
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.upload") ||
    user.permissions.includes("salary_docs.edit") ||
    user.permissions.includes("employees.edit");
  if (!canUpload) throw new HttpError(403, "Forbidden");

  const form = await req.formData();
  const multiFiles = form.getAll("files").filter((f): f is File => f instanceof File);
  const singleFile = form.get("file");
  const files = multiFiles.length > 0 ? multiFiles : singleFile instanceof File ? [singleFile] : [];
  if (files.length === 0) throw new HttpError(422, "At least one file is required");

  const folderId = form.get("folderId") ? Number(form.get("folderId")) : null;
  const replaceDocumentId = form.get("replaceDocumentId") ? Number(form.get("replaceDocumentId")) : null;
  const salaryMonth = String(form.get("salaryMonth") ?? "").trim() || null;
  const financialYear =
    String(form.get("financialYear") ?? "").trim() ||
    (salaryMonth ? financialYearForMonth(salaryMonth) : financialYearForMonth(new Date().toISOString().slice(0, 7)));
  const docType = String(form.get("docType") ?? "SUPPORTING_DOC").toUpperCase();
  const description = String(form.get("description") ?? "").trim() || null;
  const notes = String(form.get("notes") ?? "").trim() || null;
  const salaryRecordId = form.get("salaryRecordId") ? Number(form.get("salaryRecordId")) : null;

  let mappings: Array<{ employeeId?: number; title?: string; docType?: string }> = [];
  const mappingsRaw = form.get("mappings");
  if (typeof mappingsRaw === "string" && mappingsRaw.trim()) {
    try {
      mappings = JSON.parse(mappingsRaw);
    } catch {
      throw new HttpError(422, "Invalid mappings JSON");
    }
  }

  const defaultEmployeeId = form.get("employeeId") ? Number(form.get("employeeId")) : null;
  const createdDocs: unknown[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.size > 15 * 1024 * 1024) throw new HttpError(422, `File '${file.name}' exceeds 15 MB limit`);
    if (file.type && !ALLOWED_DOC_TYPES.includes(file.type)) {
      throw new HttpError(422, `Unsupported file type for '${file.name}': ${file.type}`);
    }

    const mapEntry = mappings[i] ?? {};
    const employeeId = Number(mapEntry.employeeId ?? defaultEmployeeId);
    if (!Number.isInteger(employeeId) || employeeId < 1) {
      throw new HttpError(422, `Employee mapping is required for '${file.name}'`);
    }
    await assertEmployeeIdInScope(user, employeeId);
    const employee = await db.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, employeeCode: true },
    });
    if (!employee) throw new HttpError(404, "Employee not found");

    let versionGroupId = crypto.randomUUID();
    let version = 1;
    let targetFolderId = folderId;

    if (replaceDocumentId && i === 0) {
      const prev = await db.salaryDocument.findUnique({ where: { id: replaceDocumentId } });
      if (!prev) throw new HttpError(404, "Document to replace not found");
      await assertEmployeeIdInScope(user, prev.employeeId);
      versionGroupId = prev.versionGroupId || crypto.randomUUID();
      version = (prev.version ?? 1) + 1;
      targetFolderId = targetFolderId ?? prev.folderId;
      await db.salaryDocument.updateMany({
        where: { OR: [{ id: prev.id }, { versionGroupId }] },
        data: { isCurrent: false },
      });
    }

    const title = String(mapEntry.title ?? form.get("title") ?? file.name).trim().slice(0, 200);
    const entryDocType = String(mapEntry.docType ?? docType).toUpperCase();
    const stored = await saveUploadedFile(file, {
      folder: `salary-docs/${employee.id}`,
      allowed: ALLOWED_DOC_TYPES,
      maxBytes: 15 * 1024 * 1024,
    });
    const relPath = stored.relativePath;

    const doc = await db.salaryDocument.create({
      data: {
        employeeId,
        salaryRecordId: salaryRecordId && Number.isInteger(salaryRecordId) ? salaryRecordId : null,
        folderId: targetFolderId,
        versionGroupId,
        version,
        isCurrent: true,
        isArchived: false,
        financialYear,
        salaryMonth,
        docType: entryDocType,
        title,
        description,
        fileName: file.name.slice(0, 255),
        filePath: relPath,
        mimeType: stored.mimeType,
        fileSize: stored.size,
        notes,
        uploadedById: user.id,
      },
    });
    createdDocs.push(doc);

    if (salaryRecordId && Number.isInteger(salaryRecordId)) {
      await db.salaryRecord
        .update({
          where: { id: salaryRecordId },
          data: { documentationStatus: "COMPLETE", hrmsUpdatedAt: new Date() },
        })
        .catch(() => undefined);
    }

    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: replaceDocumentId ? "SALARY_DOCUMENT_REPLACED" : "SALARY_DOCUMENT_UPLOADED",
      entity: "salary_document",
      entityId: String(doc.id),
      details: `${employee.employeeCode}: ${replaceDocumentId ? `v${version} replaced` : "uploaded"} '${title}'`,
      ip: clientIp(req),
    });
  }

  broadcast("SALARY_DOCS_UPDATED", { folderId });
  return json({ document: createdDocs[0], documents: createdDocs }, { status: 201 });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const canEdit =
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.edit") ||
    user.permissions.includes("employees.edit");
  if (!canEdit) throw new HttpError(403, "Forbidden");

  const body = (await req.json()) as Record<string, unknown>;
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(422, "Valid document id is required");

  const existing = await db.salaryDocument.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Salary document not found");
  await assertEmployeeIdInScope(user, existing.employeeId);

  const nextEmployeeId = body.employeeId ? Number(body.employeeId) : existing.employeeId;
  if (nextEmployeeId !== existing.employeeId) await assertEmployeeIdInScope(user, nextEmployeeId);

  const isArchived = body.isArchived !== undefined ? Boolean(body.isArchived) : existing.isArchived;
  const updated = await db.salaryDocument.update({
    where: { id },
    data: {
      folderId: body.folderId !== undefined ? (body.folderId ? Number(body.folderId) : null) : existing.folderId,
      employeeId: nextEmployeeId,
      title: body.title ? String(body.title).trim().slice(0, 200) : existing.title,
      description:
        body.description !== undefined ? (body.description ? String(body.description).trim() : null) : existing.description,
      salaryMonth: body.salaryMonth !== undefined ? (body.salaryMonth ? String(body.salaryMonth).trim() : null) : existing.salaryMonth,
      financialYear: body.financialYear ? String(body.financialYear).trim() : existing.financialYear,
      isArchived,
      archivedAt: body.isArchived !== undefined ? (isArchived ? new Date() : null) : existing.archivedAt,
    },
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: body.folderId !== undefined ? "SALARY_DOCUMENT_MOVED" : "SALARY_DOCUMENT_UPDATED",
    entity: "salary_document",
    entityId: String(id),
    details: `Updated document '${updated.title}'`,
    ip: clientIp(req),
  });
  broadcast("SALARY_DOCS_UPDATED", { employeeId: updated.employeeId });

  return json({ document: updated });
});

export const DELETE = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const canDelete =
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.edit") ||
    user.permissions.includes("employees.edit");
  if (!canDelete) throw new HttpError(403, "Forbidden");

  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id < 1) throw new HttpError(422, "Valid document id is required");

  const doc = await db.salaryDocument.findUnique({ where: { id } });
  if (!doc) throw new HttpError(404, "Salary document not found");
  await assertEmployeeIdInScope(user, doc.employeeId);

  await db.salaryDocument.delete({ where: { id } });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "SALARY_DOCUMENT_DELETED",
    entity: "salary_document",
    entityId: String(id),
    details: `Deleted salary document '${doc.title}'`,
    ip: clientIp(req),
  });
  broadcast("SALARY_DOCS_UPDATED", { employeeId: doc.employeeId });

  return json({ deleted: true });
});
