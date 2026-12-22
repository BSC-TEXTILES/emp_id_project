import { db } from "../db";
import { HttpError } from "../http";
import { appUrl, createQrToken } from "../qr";

/**
 * QR access tokens. A token is 24 random bytes (192 bits, base64url), so it
 * cannot be guessed; the QR encodes only the profile URL, never employee data.
 * Reprinting a card reuses the active token, so earlier prints keep working
 * until an administrator revokes or replaces it.
 */

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;
export const CURRENT_CARD_DESIGN_VERSION = "v2-bsc-2026";
export const LEGACY_CARD_DESIGN_VERSION = "v1-legacy";
export const NON_REACTIVATABLE_REVOKE_REASONS = new Set([
  "REPLACED",
  "MIGRATED_NEW_ID_CARD",
  "LEGACY_QR_REPLACED",
]);

export function isWellFormedToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

/** Public digital-profile URL encoded in the QR code. */
export function profileUrl(token: string): string {
  return `${appUrl()}/employee/profile/${token}`;
}

/** Cards must never be printed with a localhost or missing base URL. */
export function assertPrintableBaseUrl(): void {
  const base = appUrl();
  if (process.env.NODE_ENV === "production" && (!process.env.APP_URL || /localhost|127\.0\.0\.1/.test(base))) {
    throw new HttpError(500, "APP_URL is not configured with the public dashboard domain, so QR codes cannot be printed.");
  }
}

export type QrStatus = {
  status: "ACTIVE" | "REVOKED" | "NONE";
  url: string | null;
  cardDesignVersion: string | null;
  createdAt: Date | null;
  lastScannedAt: Date | null;
  scanCount: number;
  revokedAt: Date | null;
  revokeReason: string | null;
  canReactivate: boolean;
};

type TokenRow = {
  id: number;
  token: string;
  isActive: boolean;
  cardDesignVersion?: string | null;
  createdAt: Date;
  lastScannedAt: Date | null;
  scanCount: number;
  revokedAt: Date | null;
  revokeReason?: string | null;
};

export async function getQrStatus(employeeId: number): Promise<QrStatus> {
  const latest = (await db.employeeQrToken.findFirst({
    where: { employeeId },
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }, { id: "desc" }],
  })) as TokenRow | null;
  if (!latest) {
    return {
      status: "NONE",
      url: null,
      cardDesignVersion: null,
      createdAt: null,
      lastScannedAt: null,
      scanCount: 0,
      revokedAt: null,
      revokeReason: null,
      canReactivate: false,
    };
  }
  const canReactivate =
    !latest.isActive &&
    !NON_REACTIVATABLE_REVOKE_REASONS.has(latest.revokeReason ?? "") &&
    latest.cardDesignVersion !== LEGACY_CARD_DESIGN_VERSION;
  return {
    status: latest.isActive ? "ACTIVE" : "REVOKED",
    url: latest.isActive ? profileUrl(latest.token) : null,
    cardDesignVersion: latest.cardDesignVersion ?? CURRENT_CARD_DESIGN_VERSION,
    createdAt: latest.createdAt,
    lastScannedAt: latest.lastScannedAt,
    scanCount: latest.scanCount ?? 0,
    revokedAt: latest.revokedAt,
    revokeReason: latest.revokeReason ?? null,
    canReactivate,
  };
}

/** Returns the active v2 token, upgrading a legacy token or creating a new one when allowed. */
export async function ensureActiveToken(employeeId: number, actorId: number | null, allowCreate: boolean): Promise<{ token: string; created: boolean }> {
  const active = (await db.employeeQrToken.findFirst({ where: { employeeId, isActive: true }, orderBy: { createdAt: "desc" } })) as TokenRow | null;
  if (active && active.cardDesignVersion !== LEGACY_CARD_DESIGN_VERSION) {
    return { token: active.token, created: false };
  }
  if (!allowCreate) {
    throw new HttpError(
      409,
      active
        ? "This employee has a legacy QR code that must be upgraded. An administrator with QR management access must migrate it first."
        : "This employee has no active QR code. An administrator with QR management access must generate one first.",
    );
  }
  const created = await createQrToken(employeeId, actorId, db, {
    revokeReason: active ? "MIGRATED_NEW_ID_CARD" : "REPLACED",
    cardDesignVersion: CURRENT_CARD_DESIGN_VERSION,
  });
  return { token: created.token, created: true };
}

export async function revokeQr(employeeId: number, actorId: number, reason: string | null): Promise<number> {
  const result = await db.employeeQrToken.updateMany({
    where: { employeeId, isActive: true },
    data: { isActive: false, revokedAt: new Date(), revokedById: actorId, revokeReason: (reason ?? "").slice(0, 255) || "Revoked by administrator" },
  });
  return Number((result as { count?: number }).count ?? 0);
}

/** Re-enables the most recently revoked token (printed cards work again). Replaced tokens stay revoked. */
export async function reactivateQr(employeeId: number): Promise<{ token: string }> {
  const active = await db.employeeQrToken.findFirst({ where: { employeeId, isActive: true } });
  if (active) throw new HttpError(409, "This employee already has an active QR code.");
  const latest = (await db.employeeQrToken.findFirst({
    where: { employeeId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  })) as TokenRow | null;
  if (!latest) throw new HttpError(404, "No QR code has been issued for this employee yet. Generate one instead.");
  if (NON_REACTIVATABLE_REVOKE_REASONS.has(latest.revokeReason ?? "") || latest.cardDesignVersion === LEGACY_CARD_DESIGN_VERSION) {
    throw new HttpError(409, "Legacy or replaced QR codes cannot be reactivated. Issue a new QR code instead.");
  }
  await db.employeeQrToken.update({
    where: { id: latest.id },
    data: { isActive: true, revokedAt: null, reactivatedAt: new Date(), revokeReason: null, revokedById: null },
  });
  return { token: latest.token };
}
