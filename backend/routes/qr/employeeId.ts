import { createQrToken, qrVerifyUrl } from "../../lib/qr";
import { ensureActiveToken } from "../../lib/id-card/tokens";
import { can } from "../../lib/auth";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { NextRequest } from "next/server";
import QRCode from "qrcode";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError, clientIp } from "../../lib/http";
import { writeAudit, logActivity } from "../../lib/audit";

/**
 * Single QR Identity per Employee:
 * - GET returns the employee's existing active QR token (or creates one only if qr.manage).
 * - POST revokes the previous active QR token and issues a replacement token via createQrToken().
 */
export const GET = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("qr.view");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, employeeCode: true },
  });
  if (!employee) throw new HttpError(404, "Employee not found");

  const ensured = await ensureActiveToken(employeeId, user.id, can(user, "qr.manage"));
  if (ensured.created) {
    await writeAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.roleCode,
      action: "QR_GENERATED",
      entity: "employee",
      entityId: employeeId,
      employeeId,
      employeeCode: employee.employeeCode,
      permission: "qr.manage",
      details: `Generated QR token for ${employee.employeeCode}`,
      ip: clientIp(req),
      userAgent: req.headers.get("user-agent"),
    });
    await logActivity({
      employeeId,
      actorId: user.id,
      action: "QR_GENERATED",
      details: `Generated QR token for ${employee.employeeCode}`,
    });
  }

  const tokenRecord = await db.employeeQrToken.findFirst({
    where: { employeeId, isActive: true },
    orderBy: { createdAt: "desc" },
  });
  if (!tokenRecord) throw new HttpError(404, "No active QR token found");

  const verifyUrl = qrVerifyUrl(tokenRecord.token);
  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: 320,
    color: { dark: "#1e293b", light: "#ffffff" },
  });

  return json({
    token: tokenRecord.token,
    qrDataUrl,
    verifyUrl,
    createdAt: tokenRecord.createdAt,
    lastScannedAt: tokenRecord.lastScannedAt,
  });
});

export const POST = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("qr.manage");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const employee = await db.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  const tokenRecord = await createQrToken(employeeId, user.id);
  const verifyUrl = qrVerifyUrl(tokenRecord.token);

  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: 320,
    color: { dark: "#1e293b", light: "#ffffff" },
  });

  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.roleCode,
    action: "QR_GENERATED",
    entity: "employee",
    entityId: employeeId,
    employeeId,
    employeeCode: employee.employeeCode,
    permission: "qr.manage",
    details: `Regenerated QR token for ${employee.employeeCode} (previous active token revoked)`,
    remarks: "QR token regenerated and previous active token revoked",
    ip: clientIp(req),
    userAgent: req.headers.get("user-agent"),
  });
  await logActivity({
    employeeId,
    actorId: user.id,
    action: "QR_REGENERATED",
    details: `Regenerated QR token for ${employee.employeeCode}`,
  });

  return json({
    token: tokenRecord.token,
    qrDataUrl,
    verifyUrl,
    createdAt: tokenRecord.createdAt,
  });
});
