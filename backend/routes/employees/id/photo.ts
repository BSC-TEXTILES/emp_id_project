import { NextRequest } from "next/server";
import { prisma } from "../../../lib/db";
import { requireApiUser, handler, json, HttpError, clientIp } from "../../../lib/http";
import { readStoredFile, saveUploadedFile, ALLOWED_IMAGE_TYPES, deleteStoredFile } from "../../../lib/storage";
import { assertEmployeeInScope } from "../../../lib/scope";
import { logActivity, writeAudit } from "../../../lib/audit";

export const GET = handler(async (_req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.view");
  const { id } = await ctx.params;
  const employee = await prisma.employee.findUnique({
    where: { id: Number(id) },
    select: { photoPath: true, locationId: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");
  assertEmployeeInScope(user, employee.locationId);
  if (!employee.photoPath) throw new HttpError(404, "No photograph on file");

  const { buffer } = await readStoredFile(employee.photoPath);
  const ext = employee.photoPath.split(".").pop();
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export const POST = handler(async (req: NextRequest, ctx) => {
  const user = await requireApiUser("employees.edit");
  const { id } = await ctx.params;
  const employeeId = Number(id);
  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");
  assertEmployeeInScope(user, employee.locationId);

  const form = await req.formData();
  const file = form.get("photo");
  if (!(file instanceof File)) throw new HttpError(422, "Select a photograph to upload");

  const stored = await saveUploadedFile(file, { folder: `photos/employees/${employeeId}`, allowed: ALLOWED_IMAGE_TYPES });

  await prisma.$transaction([
    prisma.employee.update({ where: { id: employeeId }, data: { photoPath: stored.relativePath } }),
    prisma.employeePhoto.updateMany({ where: { employeeId, isPrimary: true }, data: { isPrimary: false } }),
    prisma.employeePhoto.create({
      data: {
        employeeId,
        filePath: stored.relativePath,
        mimeType: stored.mimeType,
        size: stored.size,
        isPrimary: true,
        uploadedById: user.id,
      },
    }),
  ]);

  if (employee.photoPath && employee.photoPath !== stored.relativePath) {
    await deleteStoredFile(employee.photoPath).catch(() => undefined);
  }

  await logActivity({ employeeId, actorId: user.id, action: "PHOTO_UPDATED", details: "Employee photograph replaced" });
  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "EMPLOYEE_PHOTO_UPDATED",
    entity: "employee",
    entityId: employeeId,
    ip: clientIp(req),
  });

  return json({ photoPath: stored.relativePath });
});
