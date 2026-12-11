import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "../../lib/db";
import { handler, requireApiUser, json, HttpError, clientIp } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { broadcast } from "../../lib/realtime";
import { tryReadLocal, deleteStoredFile } from "../../lib/storage";
import {
  SUPPORTED_IMAGE_FORMATS,
  processUniversalImage,
  saveUniversalImageFiles,
} from "../../lib/images/universal-image";

interface UniversalImageRow {
  id: number;
  imageCode: string;
  moduleName: string;
  recordId: string;
  versionGroupId: string;
  version: number;
  isCurrent: boolean;
  title: string | null;
  altText: string | null;
  originalFileName: string;
  format: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  fileSize: number;
  isAnimated: boolean;
  originalPath: string;
  thumbnailPath: string | null;
  webpPath: string | null;
  uploadedById: number | null;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function canUploadOrManageImages(
  user: { roleCode: string; permissions: string[]; employeeId: number | null },
  moduleName: string,
  recordId: string,
): boolean {
  if (["SUPER_ADMIN", "HR_ADMIN", "LOCATION_MANAGER"].includes(user.roleCode)) return true;
  if (
    user.permissions.includes("employees.edit") ||
    user.permissions.includes("employees.create") ||
    user.permissions.includes("documents.upload") ||
    user.permissions.includes("salary.manage")
  ) {
    return true;
  }
  if (moduleName === "employees" && user.employeeId && String(user.employeeId) === recordId) {
    return true;
  }
  return false;
}

function canViewImages(
  user: { roleCode: string; permissions: string[]; employeeId: number | null },
  moduleName: string,
  recordId: string,
): boolean {
  if (canUploadOrManageImages(user, moduleName, recordId)) return true;
  if (
    user.permissions.includes("employees.view") ||
    user.permissions.includes("documents.view") ||
    user.permissions.includes("salary.view")
  ) {
    return true;
  }
  return false;
}

function serializeImage(row: UniversalImageRow) {
  const v = row.version;
  const ts = new Date(row.updatedAt).getTime();
  return {
    id: row.id,
    imageCode: row.imageCode,
    moduleName: row.moduleName,
    recordId: row.recordId,
    versionGroupId: row.versionGroupId,
    version: row.version,
    isCurrent: Boolean(row.isCurrent),
    title: row.title,
    altText: row.altText,
    originalFileName: row.originalFileName,
    format: row.format,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    fileSize: row.fileSize,
    isAnimated: Boolean(row.isAnimated),
    uploadedById: row.uploadedById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    originalUrl: `/api/images?id=${row.id}&variant=original&v=${v}&t=${ts}`,
    thumbnailUrl: row.thumbnailPath
      ? `/api/images?id=${row.id}&variant=thumbnail&v=${v}&t=${ts}`
      : `/api/images?id=${row.id}&variant=original&v=${v}&t=${ts}`,
    webpUrl: row.webpPath
      ? `/api/images?id=${row.id}&variant=webp&v=${v}&t=${ts}`
      : `/api/images?id=${row.id}&variant=original&v=${v}&t=${ts}`,
    downloadUrl: `/api/images?id=${row.id}&variant=original&download=1&v=${v}`,
  };
}

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const sp = req.nextUrl.searchParams;
  const idParam = sp.get("id")?.trim();
  const variant = sp.get("variant")?.trim().toLowerCase();
  const download = sp.get("download") === "1";

  // Serve binary image variant
  if (idParam && (variant || download)) {
    const where = /^\d+$/.test(idParam) ? { id: Number(idParam) } : { imageCode: idParam };
    const row = (await db.universalImage.findUnique({ where })) as UniversalImageRow | null;
    if (!row || row.isArchived) {
      throw new HttpError(404, "Image not found");
    }
    if (!canViewImages(user, row.moduleName, row.recordId)) {
      throw new HttpError(403, "Forbidden");
    }
    if (row.moduleName === "employees" && /^\d+$/.test(row.recordId)) {
      await assertEmployeeIdInScope(user, Number(row.recordId));
    }

    let targetPath = row.originalPath;
    let contentType = row.mimeType;

    if (variant === "thumbnail" && row.thumbnailPath) {
      targetPath = row.thumbnailPath;
      contentType = row.thumbnailPath.endsWith(".png") ? "image/png" : "image/webp";
    } else if (variant === "webp" && row.webpPath) {
      targetPath = row.webpPath;
      contentType = "image/webp";
    }

    const buffer = await tryReadLocal(targetPath);
    if (!buffer) {
      throw new HttpError(404, "Image file missing from persistent storage");
    }

    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Length": String(buffer.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": download
        ? "no-store"
        : "private, max-age=3600, stale-while-revalidate=86400",
    };

    if (download) {
      const safeName = row.originalFileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      headers["Content-Disposition"] = `attachment; filename="${safeName}"`;
    } else {
      headers["Content-Disposition"] = "inline";
    }

    if (contentType === "image/svg+xml") {
      headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    }

    return new NextResponse(new Uint8Array(buffer), { status: 200, headers });
  }

  // List images or version history
  const moduleName = sp.get("moduleName")?.trim() ?? "";
  const recordId = sp.get("recordId")?.trim() ?? "";
  const versionGroupId = sp.get("versionGroupId")?.trim() ?? "";
  const includeHistory = sp.get("history") === "1";

  if (versionGroupId) {
    const versions = (await db.universalImage.findMany({
      where: { versionGroupId, isArchived: false },
      orderBy: { version: "desc" },
    })) as UniversalImageRow[];
    if (versions.length > 0 && !canViewImages(user, versions[0].moduleName, versions[0].recordId)) {
      throw new HttpError(403, "Forbidden");
    }
    return json({ images: versions.map(serializeImage) });
  }

  if (!moduleName || !recordId) {
    if (!["SUPER_ADMIN", "HR_ADMIN"].includes(user.roleCode)) {
      throw new HttpError(400, "moduleName and recordId are required");
    }
  } else if (!canViewImages(user, moduleName, recordId)) {
    throw new HttpError(403, "Forbidden");
  }
  if (moduleName === "employees" && /^\d+$/.test(recordId)) {
    await assertEmployeeIdInScope(user, Number(recordId));
  }

  const where: Record<string, unknown> = { isArchived: false };
  if (moduleName) where.moduleName = moduleName;
  if (recordId) where.recordId = recordId;
  if (!includeHistory) where.isCurrent = true;

  const rows = (await db.universalImage.findMany({
    where,
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  })) as UniversalImageRow[];

  return json({
    images: rows.map(serializeImage),
    supportedFormats: Object.values(SUPPORTED_IMAGE_FORMATS).map((f) => ({
      format: f.format,
      label: f.label,
      category: f.category,
      extensions: f.extensions,
      supportsAnimation: f.supportsAnimation,
    })),
  });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const formData = await req.formData();

  const moduleName = String(formData.get("moduleName") ?? "general").trim();
  const recordId = String(formData.get("recordId") ?? "").trim();
  const title = formData.get("title") ? String(formData.get("title")).trim().slice(0, 255) : null;
  const altText = formData.get("altText") ? String(formData.get("altText")).trim().slice(0, 255) : null;
  const replaceImageIdRaw = formData.get("replaceImageId");
  const replaceImageId = replaceImageIdRaw ? Number(replaceImageIdRaw) : null;

  if (!recordId) {
    throw new HttpError(400, "recordId is required");
  }
  if (!canUploadOrManageImages(user, moduleName, recordId)) {
    throw new HttpError(403, "You do not have permission to upload images here");
  }
  if (moduleName === "employees" && /^\d+$/.test(recordId)) {
    await assertEmployeeIdInScope(user, Number(recordId));
  }

  const fileEntries = formData.getAll("files").concat(formData.getAll("file"));
  const files = fileEntries.filter((entry): entry is File => entry instanceof File && entry.size > 0);
  if (files.length === 0) {
    throw new HttpError(400, "Please select at least one image file to upload");
  }

  let existingGroup: { versionGroupId: string; nextVersion: number } | null = null;
  if (replaceImageId && Number.isInteger(replaceImageId)) {
    const prev = (await db.universalImage.findUnique({
      where: { id: replaceImageId },
    })) as UniversalImageRow | null;
    if (!prev || prev.isArchived) {
      throw new HttpError(404, "Target image to replace was not found");
    }
    const maxRow = (await db.universalImage.findFirst({
      where: { versionGroupId: prev.versionGroupId },
      orderBy: { version: "desc" },
    })) as UniversalImageRow | null;
    existingGroup = {
      versionGroupId: prev.versionGroupId,
      nextVersion: (maxRow?.version ?? prev.version) + 1,
    };
  }

  const createdImages = [];

  for (const file of files) {
    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const processed = await processUniversalImage(rawBuffer, file.name);
    const saved = await saveUniversalImageFiles(processed, moduleName, recordId);

    const versionGroupId = existingGroup?.versionGroupId ?? crypto.randomUUID();
    const version = existingGroup ? existingGroup.nextVersion : 1;

    if (existingGroup) {
      await db.universalImage.updateMany({
        where: { versionGroupId, isCurrent: true },
        data: { isCurrent: false },
      });
    }

    const imageCode = `IMG-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
    const created = (await db.universalImage.create({
      data: {
        imageCode,
        moduleName,
        recordId,
        versionGroupId,
        version,
        isCurrent: true,
        title: title || file.name.replace(/\.[^.]+$/, ""),
        altText: altText || file.name,
        originalFileName: file.name.slice(0, 255),
        format: processed.format,
        mimeType: processed.mimeType,
        width: processed.width,
        height: processed.height,
        fileSize: processed.fileSize,
        isAnimated: processed.isAnimated,
        originalPath: saved.originalPath,
        thumbnailPath: saved.thumbnailPath,
        webpPath: saved.webpPath,
        uploadedById: user.id,
        isArchived: false,
      },
    })) as UniversalImageRow;

    createdImages.push(serializeImage(created));
    // Only the first file replaces the existing version group if multiple files were sent
    existingGroup = null;
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: replaceImageId ? "IMAGE_REPLACED" : "IMAGE_UPLOADED",
    entity: "universal_image",
    entityId: `${moduleName}:${recordId}`,
    details: JSON.stringify({ count: createdImages.length, formats: createdImages.map((i) => i.format) }),
    ip: clientIp(req),
  });

  broadcast("images:updated", { moduleName, recordId });

  return json({ images: createdImages }, { status: 201 });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const body = (await req.json().catch(() => ({}))) as {
    id?: number;
    title?: string;
    altText?: string;
    restoreVersionId?: number;
  };

  const targetId = body.restoreVersionId ?? body.id;
  if (!targetId || !Number.isInteger(targetId)) {
    throw new HttpError(400, "Valid image id is required");
  }

  const row = (await db.universalImage.findUnique({ where: { id: targetId } })) as UniversalImageRow | null;
  if (!row || row.isArchived) {
    throw new HttpError(404, "Image not found");
  }
  if (!canUploadOrManageImages(user, row.moduleName, row.recordId)) {
    throw new HttpError(403, "Forbidden");
  }
  if (row.moduleName === "employees" && /^\d+$/.test(row.recordId)) {
    await assertEmployeeIdInScope(user, Number(row.recordId));
  }

  if (body.restoreVersionId) {
    await db.universalImage.updateMany({
      where: { versionGroupId: row.versionGroupId, isCurrent: true },
      data: { isCurrent: false },
    });
    const restored = (await db.universalImage.update({
      where: { id: row.id },
      data: { isCurrent: true },
    })) as UniversalImageRow;
    broadcast("images:updated", { moduleName: row.moduleName, recordId: row.recordId });
    return json({ image: serializeImage(restored) });
  }

  const updated = (await db.universalImage.update({
    where: { id: row.id },
    data: {
      ...(body.title !== undefined ? { title: body.title.trim().slice(0, 255) || null } : {}),
      ...(body.altText !== undefined ? { altText: body.altText.trim().slice(0, 255) || null } : {}),
    },
  })) as UniversalImageRow;

  broadcast("images:updated", { moduleName: row.moduleName, recordId: row.recordId });
  return json({ image: serializeImage(updated) });
});

export const DELETE = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const id = Number(req.nextUrl.searchParams.get("id"));
  const hard = req.nextUrl.searchParams.get("hard") === "1";

  if (!id || !Number.isInteger(id)) {
    throw new HttpError(400, "Valid image id is required");
  }

  const row = (await db.universalImage.findUnique({ where: { id } })) as UniversalImageRow | null;
  if (!row) {
    throw new HttpError(404, "Image not found");
  }
  if (!canUploadOrManageImages(user, row.moduleName, row.recordId)) {
    throw new HttpError(403, "Forbidden");
  }
  if (row.moduleName === "employees" && /^\d+$/.test(row.recordId)) {
    await assertEmployeeIdInScope(user, Number(row.recordId));
  }

  if (hard && ["SUPER_ADMIN", "HR_ADMIN"].includes(user.roleCode)) {
    const groupRows = (await db.universalImage.findMany({
      where: { versionGroupId: row.versionGroupId },
    })) as UniversalImageRow[];
    for (const g of groupRows) {
      await deleteStoredFile(g.originalPath);
      if (g.thumbnailPath) await deleteStoredFile(g.thumbnailPath);
      if (g.webpPath) await deleteStoredFile(g.webpPath);
    }
    await db.universalImage.deleteMany({ where: { versionGroupId: row.versionGroupId } });
  } else {
    await db.universalImage.updateMany({
      where: { versionGroupId: row.versionGroupId },
      data: { isArchived: true, isCurrent: false },
    });
  }

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "IMAGE_DELETED",
    entity: "universal_image",
    entityId: `${row.moduleName}:${row.recordId}`,
    details: JSON.stringify({ imageCode: row.imageCode, hard }),
    ip: clientIp(req),
  });

  broadcast("images:updated", { moduleName: row.moduleName, recordId: row.recordId });
  return json({ ok: true });
});
