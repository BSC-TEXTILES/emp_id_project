import QRCode from "qrcode";
import type { DbTypes } from "../database/types";
import { db } from "./db";
import { randomToken } from "./crypto";
import { HttpError } from "./http";

export function appUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/**
 * URL encoded in every employee QR code: the public digital employee profile.
 * Older cards printed with /employee/verify/<token> are redirected there.
 */
export function qrVerifyUrl(token: string): string {
  return `${appUrl()}/employee/profile/${token}`;
}

export type CreateQrTokenOptions = {
  revokeReason?: string;
  migrationBatchId?: string | null;
  cardDesignVersion?: string;
};

export async function createQrToken(
  employeeId: number,
  createdById: number | null,
  tx: DbTypes.TransactionClient = db,
  options: CreateQrTokenOptions = {},
) {
  const now = new Date();
  const prevActive =
    typeof tx.employeeQrToken?.findMany === "function"
      ? ((await tx.employeeQrToken.findMany({
          where: { employeeId, isActive: true },
          select: { id: true },
        })) as Array<{ id: number }>)
      : [];

  // Replace any active token so only one QR is valid at a time. Replaced
  // and migrated legacy tokens cannot be reactivated (see id-card/tokens.ts).
  await tx.employeeQrToken.updateMany({
    where: { employeeId, isActive: true },
    data: {
      isActive: false,
      revokedAt: now,
      revokeReason: options.revokeReason ?? "REPLACED",
      revokedById: createdById,
    },
  });

  const created = await tx.employeeQrToken.create({
    data: {
      employeeId,
      token: randomToken(24),
      createdById,
      isActive: true,
      cardDesignVersion: options.cardDesignVersion ?? "v2-bsc-2026",
      ...(options.migrationBatchId ? { migrationBatchId: options.migrationBatchId } : {}),
    },
  });

  if (prevActive.length > 0 && created?.id) {
    await tx.employeeQrToken.updateMany({
      where: { id: { in: prevActive.map((t) => t.id) } },
      data: { replacedByTokenId: created.id },
    });
  }

  return created;
}

export async function generateQrPng(text: string, size = 512): Promise<Buffer> {
  const scale = Math.max(4, Math.round(size / 37));
  return QRCode.toBuffer(text, {
    type: "png",
    scale,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#0f172a", light: "#ffffff" },
  });
}

export async function generateQrDataUrl(text: string, size = 320): Promise<string> {
  return QRCode.toDataURL(text, {
    width: size,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#0f172a", light: "#ffffff" },
  });
}

export async function resolveQrToken(token: string) {
  const record = (await db.employeeQrToken.findUnique({
    where: { token },
    include: { employee: true },
  })) as { isActive?: boolean; cardDesignVersion?: string | null; employee?: unknown } | null;
  if (!record || !record.isActive || record.cardDesignVersion === "v1-legacy") {
    throw new HttpError(404, "This QR code is invalid or has been revoked");
  }
  return record;
}
