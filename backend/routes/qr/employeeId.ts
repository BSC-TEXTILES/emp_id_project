import { qrVerifyUrl } from "../../lib/qr";
import { canSection, requireSection } from "../../lib/section-guard";
import { assertEmployeeIdInScope } from "../../lib/scope";
import { NextRequest } from "next/server";
import crypto from "node:crypto";
import QRCode from "qrcode";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError, clientIp } from "../../lib/http";
import { writeAudit, logActivity } from "../../lib/audit";

export const GET = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("qr.view");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    include: {
      qrTokens: { where: { isActive: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!employee) throw new HttpError(404, "Employee not found");

  let tokenRecord = employee.qrTokens[0];
  if (!tokenRecord) {
    const token = `QR_${employee.employeeCode}_${crypto.randomBytes(16).toString("hex")}`;
    tokenRecord = await db.employeeQrToken.create({
      data: {
        employeeId,
        token,
        isActive: true,
        createdById: user.id,
      },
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
      permission: "qr.view",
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

  await db.employeeQrToken.updateMany({
    where: { employeeId, isActive: true },
    data: { isActive: false, revokedAt: new Date() },
  });

  const token = `QR_${employee.employeeCode}_${crypto.randomBytes(16).toString("hex")}`;
  const tokenRecord = await db.employeeQrToken.create({
    data: {
      employeeId,
      token,
      isActive: true,
      createdById: user.id,
    },
  });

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
