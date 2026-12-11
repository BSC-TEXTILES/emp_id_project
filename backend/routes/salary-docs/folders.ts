import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { db } from "../../lib/db";
import { handler, requireApiUser, json, HttpError, clientIp } from "../../lib/http";
import { employeeWhereFor, assertEmployeeIdInScope } from "../../lib/scope";
import { writeAudit } from "../../lib/audit";
import { broadcast } from "../../lib/realtime";
import { STORAGE_ROOT } from "../../lib/storage";
import { createWorkbook } from "../../lib/exports/xlsx";

function canViewFolders(user: { roleCode: string; permissions: string[] }) {
  return (
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.view") ||
    user.permissions.includes("employees.view") ||
    user.permissions.includes("employee.self_service")
  );
}

function canManageFolders(user: { roleCode: string; permissions: string[] }) {
  return (
    user.roleCode === "SUPER_ADMIN" ||
    user.permissions.includes("salary_docs.create") ||
    user.permissions.includes("salary_docs.edit") ||
    user.permissions.includes("employees.edit")
  );
}

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canViewFolders(user)) throw new HttpError(403, "Forbidden");

  const sp = req.nextUrl.searchParams;
  const parentIdRaw = sp.get("parentId");
  const parentId = parentIdRaw && parentIdRaw !== "root" ? Number(parentIdRaw) : null;
  const includeArchived = sp.get("includeArchived") === "1";
  const q = sp.get("q")?.trim() ?? "";
  const salaryMonth = sp.get("salaryMonth")?.trim() ?? "";
  const financialYear = sp.get("financialYear")?.trim() ?? "";
  const locationCode = sp.get("locationCode")?.trim().toUpperCase() ?? "";
  const employeeCode = sp.get("employeeCode")?.trim() ?? "";

  const empWhere = employeeWhereFor(user);
  const [employees, allFolders, allDocs, pendingRecords] = await Promise.all([
    db.employee.findMany({
      where: empWhere,
      include: { location: { select: { code: true, name: true } } },
      orderBy: { employeeCode: "asc" },
      take: 2000,
    }),
    db.salaryFolder.findMany({
      where: includeArchived ? {} : { isArchived: false },
      orderBy: [{ updatedAt: "desc" }, { name: "asc" }],
    }),
    db.salaryDocument.findMany({
      where: {
        employee: empWhere,
        isCurrent: true,
        ...(includeArchived ? {} : { isArchived: false }),
      },
      include: {
        employee: {
          include: { location: { select: { code: true, name: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 3000,
    }),
    db.salaryRecord.count({
      where: { employee: empWhere, documentationStatus: "INCOMPLETE" },
    }),
  ]);

  const folderById = new Map(allFolders.map((f) => [f.id, f]));
  const breadcrumbs: Array<{ id: number; name: string }> = [];
  let cursor = parentId ? folderById.get(parentId) : undefined;
  const seenTrail = new Set<number>();
  while (cursor && !seenTrail.has(cursor.id)) {
    seenTrail.add(cursor.id);
    breadcrumbs.unshift({ id: cursor.id, name: cursor.name });
    cursor = cursor.parentId ? folderById.get(cursor.parentId) : undefined;
  }

  const docCountByFolder = new Map<number, number>();
  const childCountByFolder = new Map<number, number>();
  for (const d of allDocs) {
    if (d.folderId) docCountByFolder.set(d.folderId, (docCountByFolder.get(d.folderId) ?? 0) + 1);
  }
  for (const f of allFolders) {
    if (f.parentId) childCountByFolder.set(f.parentId, (childCountByFolder.get(f.parentId) ?? 0) + 1);
  }

  const hasFilters = Boolean(q || salaryMonth || financialYear || locationCode || employeeCode);

  const visibleFolders = allFolders
    .filter((f) => {
      if (hasFilters) {
        if (q && !f.name.toLowerCase().includes(q.toLowerCase())) return false;
        if (salaryMonth && f.salaryMonth !== salaryMonth) return false;
        if (financialYear && f.financialYear !== financialYear) return false;
        if (locationCode && f.locationCode?.toUpperCase() !== locationCode) return false;
        return true;
      }
      return (f.parentId ?? null) === parentId;
    })
    .map((f) => ({
      ...f,
      documentCount: docCountByFolder.get(f.id) ?? 0,
      subfolderCount: childCountByFolder.get(f.id) ?? 0,
    }));

  const visibleDocs = allDocs
    .filter((d) => {
      if (!hasFilters && (d.folderId ?? null) !== parentId) return false;
      if (hasFilters && parentId !== null && d.folderId !== parentId) return false;
      if (q) {
        const hay = `${d.title} ${d.fileName} ${d.employee?.employeeCode ?? ""} ${d.employee?.fullName ?? ""}`.toLowerCase();
        if (!hay.includes(q.toLowerCase())) return false;
      }
      if (salaryMonth && d.salaryMonth !== salaryMonth) return false;
      if (financialYear && d.financialYear !== financialYear) return false;
      if (locationCode && d.employee?.location?.code?.toUpperCase() !== locationCode) return false;
      if (employeeCode && !d.employee?.employeeCode?.toLowerCase().includes(employeeCode.toLowerCase())) return false;
      return true;
    })
    .map((d) => ({
      ...d,
      employeeCode: d.employee?.employeeCode ?? "",
      employeeName: d.employee?.fullName ?? "",
      locationCode: d.employee?.location?.code ?? "",
    }));

  const thisMonthPrefix = new Date().toISOString().slice(0, 7);
  const coveredEmpIds = new Set(allDocs.map((d) => d.employeeId));
  const recentCut = Date.now() - 7 * 86_400_000;

  return json({
    dashboard: {
      totalFolders: allFolders.filter((f) => !f.isArchived).length,
      totalDocuments: allDocs.filter((d) => !d.isArchived).length,
      uploadedThisMonth: allDocs.filter((d) => new Date(d.createdAt).toISOString().slice(0, 7) === thisMonthPrefix).length,
      employeesCovered: coveredEmpIds.size,
      missingEmployeeDocs: Math.max(0, employees.length - coveredEmpIds.size),
      recentlyUpdatedFolders: allFolders.filter((f) => !f.isArchived && new Date(f.updatedAt).getTime() >= recentCut).length,
      pendingDocumentation: pendingRecords,
    },
    breadcrumbs,
    folders: visibleFolders,
    allFolders: allFolders.filter((f) => !f.isArchived).map((f) => ({ id: f.id, name: f.name, parentId: f.parentId })),
    documents: visibleDocs,
    employees: employees.map((e) => ({
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      locationCode: e.location?.code ?? "",
      locationName: e.location?.name ?? "",
    })),
  });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canManageFolders(user)) throw new HttpError(403, "Forbidden");

  const ct = req.headers.get("content-type") ?? "";

  // Auto-identify employee numbers from uploaded Excel / filenames
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    const employees = await db.employee.findMany({
      where: employeeWhereFor(user),
      include: { location: { select: { code: true, name: true } } },
    });
    const byCode = new Map(employees.map((e) => [e.employeeCode.trim().toUpperCase(), e]));

    const detections = await Promise.all(
      files.map(async (file) => {
        const candidates = new Set<string>();
        // 1. Scan filename for employee codes (e.g. "BSC1604", "1604", "Employee_1604")
        const tokens = file.name.replace(/\.[^.]+$/, "").split(/[^a-zA-Z0-9-]+/);
        for (const tok of tokens) {
          const upper = tok.trim().toUpperCase();
          if (upper && byCode.has(upper)) candidates.add(upper);
        }
        // 2. If spreadsheet, scan first sheet's EMP NO / Employee Number cells
        if (/\.(xlsx|xls)$/i.test(file.name)) {
          try {
            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(await file.arrayBuffer());
            const ws = wb.worksheets[0];
            if (ws) {
              for (let r = 1; r <= Math.min(50, ws.rowCount); r++) {
                ws.getRow(r).eachCell((cell) => {
                  const val = String(cell.value ?? "").trim().toUpperCase();
                  if (val && byCode.has(val)) candidates.add(val);
                });
              }
            }
          } catch {
            // Non-XLSX or unreadable: rely on filename/manual mapping
          }
        }

        const matched = [...candidates].map((c) => byCode.get(c)!).filter(Boolean);
        if (matched.length === 1) {
          const emp = matched[0];
          return {
            fileName: file.name,
            status: "MATCHED" as const,
            employeeId: emp.id,
            employeeCode: emp.employeeCode,
            employeeName: emp.fullName,
            locationCode: emp.location?.code ?? "",
          };
        }
        if (matched.length > 1) {
          return {
            fileName: file.name,
            status: "AMBIGUOUS" as const,
            candidates: matched.map((m) => ({
              id: m.id,
              employeeCode: m.employeeCode,
              fullName: m.fullName,
              locationCode: m.location?.code ?? "",
            })),
          };
        }
        return { fileName: file.name, status: "UNIDENTIFIED" as const };
      }),
    );

    return json({ detections });
  }

  const body = (await req.json()) as Record<string, unknown>;
  const action = String(body.action ?? "create");

  if (action === "attach_sync_records") {
    const folderId = Number(body.folderId);
    if (!Number.isInteger(folderId) || folderId < 1) throw new HttpError(422, "Valid folderId is required");
    const folder = await db.salaryFolder.findUnique({ where: { id: folderId } });
    if (!folder) throw new HttpError(404, "Folder not found");

    const salaryMonth = String(body.salaryMonth ?? folder.salaryMonth ?? "").trim();
    const financialYear = String(body.financialYear ?? folder.financialYear ?? "").trim();
    const empWhere = employeeWhereFor(user);

    const records = await db.salaryRecord.findMany({
      where: {
        employee: empWhere,
        ...(salaryMonth ? { salaryMonth } : {}),
        ...(financialYear ? { financialYear } : {}),
      },
      include: { employee: { include: { location: { select: { code: true } } } } },
      orderBy: { employeeCode: "asc" },
    });
    if (records.length === 0) {
      throw new HttpError(404, "No synchronized salary records match the selected month / financial year");
    }

    const title = `Synced Salary Summary${salaryMonth ? ` (${salaryMonth})` : financialYear ? ` (FY ${financialYear})` : ""}`;
    const existingDoc = await db.salaryDocument.findFirst({
      where: { folderId, title, isCurrent: true, isArchived: false },
    });
    if (existingDoc) {
      return json({ attached: true, duplicateSkipped: true, document: existingDoc, count: records.length });
    }

    const buffer = await createWorkbook(
      [
        {
          name: "Synced Salary Records",
          columns: [
            { header: "Employee Number", key: "employeeCode", width: 18 },
            { header: "Employee Name", key: "employeeName", width: 24 },
            { header: "Location", key: "location", width: 12 },
            { header: "Month", key: "salaryMonth", width: 12 },
            { header: "Financial Year", key: "financialYear", width: 14 },
            { header: "Gross Salary", key: "grossSalary", width: 15, numFmt: "#,##0.00" },
            { header: "Deductions", key: "deductions", width: 15, numFmt: "#,##0.00" },
            { header: "Net Salary", key: "netSalary", width: 15, numFmt: "#,##0.00" },
            { header: "Payment Status", key: "paymentStatus", width: 15 },
          ],
          rows: records.map((r) => ({
            employeeCode: r.employeeCode,
            employeeName: r.employee?.fullName ?? "",
            location: r.employee?.location?.code ?? "",
            salaryMonth: r.salaryMonth,
            financialYear: r.financialYear,
            grossSalary: Number(r.grossSalary),
            deductions: Number(r.deductions),
            netSalary: Number(r.netSalary),
            paymentStatus: r.paymentStatus,
          })),
        },
      ],
      { title, company: "BSC Textiles" },
    );

    const anchorEmpId = records[0].employeeId;
    const relDir = `salary-docs/${anchorEmpId}`;
    const fileNameSafe = `synced-summary-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.xlsx`;
    const absDir = path.join(STORAGE_ROOT, "salary-docs", String(anchorEmpId));
    await fs.mkdir(absDir, { recursive: true });
    await fs.writeFile(path.join(absDir, fileNameSafe), buffer);

    const doc = await db.salaryDocument.create({
      data: {
        employeeId: anchorEmpId,
        folderId,
        versionGroupId: crypto.randomUUID(),
        version: 1,
        isCurrent: true,
        financialYear: financialYear || records[0].financialYear,
        salaryMonth: salaryMonth || records[0].salaryMonth,
        docType: "SYNCED_STATEMENT",
        title,
        fileName: `${title.replace(/[^a-zA-Z0-9_-]/g, "_")}.xlsx`,
        filePath: `${relDir}/${fileNameSafe}`,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        fileSize: buffer.length,
        uploadedById: user.id,
      },
    });

    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: "SALARY_SYNC_ATTACHED_TO_FOLDER",
      entity: "salary_folder",
      entityId: String(folderId),
      details: `Attached ${records.length} synchronized record(s) to folder '${folder.name}'`,
      ip: clientIp(req),
    });
    broadcast("SALARY_DOCS_UPDATED", { folderId });

    return json({ attached: true, document: doc, count: records.length }, { status: 201 });
  }

  // Create new folder
  const name = String(body.name ?? "").trim().slice(0, 160);
  if (!name) throw new HttpError(422, "Folder name is required");
  const parentId = body.parentId ? Number(body.parentId) : null;
  if (parentId) {
    const parent = await db.salaryFolder.findUnique({ where: { id: parentId } });
    if (!parent) throw new HttpError(404, "Parent folder not found");
  }

  const duplicate = await db.salaryFolder.findFirst({
    where: { parentId, name, isArchived: false },
  });
  if (duplicate) throw new HttpError(409, `A folder named '${name}' already exists here`);

  const employeeId = body.employeeId ? Number(body.employeeId) : null;
  if (employeeId) await assertEmployeeIdInScope(user, employeeId);

  const folder = await db.salaryFolder.create({
    data: {
      name,
      parentId,
      purpose: String(body.purpose ?? "CUSTOM").toUpperCase(),
      salaryMonth: body.salaryMonth ? String(body.salaryMonth).trim() : null,
      financialYear: body.financialYear ? String(body.financialYear).trim() : null,
      locationCode: body.locationCode ? String(body.locationCode).trim().toUpperCase() : null,
      employeeId,
      description: body.description ? String(body.description).trim() : null,
      createdById: user.id,
    },
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "SALARY_FOLDER_CREATED",
    entity: "salary_folder",
    entityId: String(folder.id),
    details: `Created folder '${name}'`,
    ip: clientIp(req),
  });
  broadcast("SALARY_DOCS_UPDATED", { folderId: folder.id });

  return json({ folder }, { status: 201 });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canManageFolders(user)) throw new HttpError(403, "Forbidden");

  const body = (await req.json()) as Record<string, unknown>;
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(422, "Valid folder id is required");

  const existing = await db.salaryFolder.findUnique({ where: { id } });
  if (!existing) throw new HttpError(404, "Folder not found");
  if (existing.employeeId) await assertEmployeeIdInScope(user, existing.employeeId);
  if (user.locationScoped) {
    const allowedLocs = await db.location.findMany({
      where: { id: { in: user.scopeLocationIds } },
      select: { code: true },
    });
    const allowedCodes = new Set(allowedLocs.map((l) => l.code));
    if (!existing.locationCode || !allowedCodes.has(existing.locationCode)) {
      throw new HttpError(403, "Forbidden: folder is outside your location scope");
    }
  }

  const nextParentId = body.parentId !== undefined ? (body.parentId ? Number(body.parentId) : null) : existing.parentId;
  if (nextParentId === id) throw new HttpError(422, "A folder cannot be moved into itself");
  if (nextParentId) {
    // Prevent circular parent chains
    let cur: number | null = nextParentId;
    const seen = new Set<number>();
    while (cur) {
      if (cur === id) throw new HttpError(422, "Cannot move a folder into one of its subfolders");
      if (seen.has(cur)) break;
      seen.add(cur);
      const p: { parentId: number | null } | null = await db.salaryFolder.findUnique({
        where: { id: cur },
        select: { parentId: true },
      });
      cur = p?.parentId ?? null;
    }
  }

  const isArchived = body.isArchived !== undefined ? Boolean(body.isArchived) : existing.isArchived;
  const updated = await db.salaryFolder.update({
    where: { id },
    data: {
      name: body.name ? String(body.name).trim().slice(0, 160) : existing.name,
      parentId: nextParentId,
      purpose: body.purpose ? String(body.purpose).toUpperCase() : existing.purpose,
      salaryMonth: body.salaryMonth !== undefined ? (body.salaryMonth ? String(body.salaryMonth).trim() : null) : existing.salaryMonth,
      financialYear:
        body.financialYear !== undefined ? (body.financialYear ? String(body.financialYear).trim() : null) : existing.financialYear,
      locationCode:
        body.locationCode !== undefined
          ? body.locationCode
            ? String(body.locationCode).trim().toUpperCase()
            : null
          : existing.locationCode,
      description:
        body.description !== undefined ? (body.description ? String(body.description).trim() : null) : existing.description,
      isArchived,
      archivedAt: body.isArchived !== undefined ? (isArchived ? new Date() : null) : existing.archivedAt,
    },
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: body.isArchived !== undefined ? (isArchived ? "SALARY_FOLDER_ARCHIVED" : "SALARY_FOLDER_RESTORED") : "SALARY_FOLDER_UPDATED",
    entity: "salary_folder",
    entityId: String(id),
    details: `Updated folder '${updated.name}'`,
    ip: clientIp(req),
  });
  broadcast("SALARY_DOCS_UPDATED", { folderId: id });

  return json({ folder: updated });
});

export const DELETE = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!canManageFolders(user)) throw new HttpError(403, "Forbidden");

  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id < 1) throw new HttpError(422, "Valid folder id is required");

  const folder = await db.salaryFolder.findUnique({ where: { id } });
  if (!folder) throw new HttpError(404, "Folder not found");
  if (folder.employeeId) await assertEmployeeIdInScope(user, folder.employeeId);
  if (user.locationScoped) {
    const allowedLocs = await db.location.findMany({
      where: { id: { in: user.scopeLocationIds } },
      select: { code: true },
    });
    const allowedCodes = new Set(allowedLocs.map((l) => l.code));
    if (!folder.locationCode || !allowedCodes.has(folder.locationCode)) {
      throw new HttpError(403, "Forbidden: folder is outside your location scope");
    }
  }

  const [childCount, docCount] = await Promise.all([
    db.salaryFolder.count({ where: { parentId: id, isArchived: false } }),
    db.salaryDocument.count({ where: { folderId: id, isCurrent: true, isArchived: false } }),
  ]);
  if (childCount > 0 || docCount > 0) {
    throw new HttpError(409, "Folder is not empty. Move, archive, or remove its subfolders and documents first.");
  }

  await db.salaryFolder.delete({ where: { id } });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "SALARY_FOLDER_DELETED",
    entity: "salary_folder",
    entityId: String(id),
    details: `Deleted folder '${folder.name}'`,
    ip: clientIp(req),
  });
  broadcast("SALARY_DOCS_UPDATED", { folderId: id });

  return json({ deleted: true });
});
