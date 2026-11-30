import { assertEmployeeIdInScope } from "../../lib/scope";
import { NextRequest } from "next/server";
import crypto from "node:crypto";
import QRCode from "qrcode";
import { prisma } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";

export const GET = handler(async (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => {
  const user = await requireApiUser("qr.view");
  const params = await ctx.params;
  const employeeId = Number(params.employeeId);
  await assertEmployeeIdInScope(user, employeeId);

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    include: {
      qrTokens: { where: { isActive: true }, orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!employee) throw new HttpError(404, "Employee not found");

  let tokenRecord = employee.qrTokens[0];
  if (!tokenRecord) {
    const token = `QR_${employee.employeeCode}_${crypto.randomBytes(16).toString("hex")}`;
    tokenRecord = await prisma.employeeQrToken.create({
      data: {
        employeeId,
        token,
        isActive: true,
      },
    });
  }

  const host = req.headers.get("host") || "localhost:3000";
  const protocol = req.headers.get("x-forwarded-proto") || "http";
  const verifyUrl = `${protocol}://${host}/employee/verify/${tokenRecord.token}`;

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

  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) throw new HttpError(404, "Employee not found");

  await prisma.employeeQrToken.updateMany({
    where: { employeeId, isActive: true },
    data: { isActive: false, revokedAt: new Date() },
  });

  const token = `QR_${employee.employeeCode}_${crypto.randomBytes(16).toString("hex")}`;
  const tokenRecord = await prisma.employeeQrToken.create({
    data: {
      employeeId,
      token,
      isActive: true,
      createdById: user.id,
    },
  });

  const host = req.headers.get("host") || "localhost:3000";
  const protocol = req.headers.get("x-forwarded-proto") || "http";
  const verifyUrl = `${protocol}://${host}/employee/verify/${tokenRecord.token}`;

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
  });
});
