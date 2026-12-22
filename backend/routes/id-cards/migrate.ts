import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireSection } from "../../lib/section-guard";
import { clientIp, handler, json, parseJson, requireApiUser } from "../../lib/http";
import { getIdCardMigrationStatus, migrateExistingIdCardsAndQrCodes } from "../../lib/id-card/migration";

const migrateSchema = z.object({
  mode: z.enum(["migrate_legacy_or_missing", "force_rotate_all"]).default("migrate_legacy_or_missing"),
  locationId: z.coerce.number().int().positive().nullable().optional(),
  sectionId: z.coerce.number().int().positive().nullable().optional(),
});

/**
 * GET /api/id-cards/migrate
 *   Returns live migration counts across BEL, DAV, SHI (new v2 vs legacy v1 vs missing QR).
 *
 * POST /api/id-cards/migrate
 *   Executes migration across all existing in-scope employees: revokes old/legacy QR tokens,
 *   issues fresh unified v2 QR tokens, verifies new ID card artwork rendering, and logs audits.
 */
export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("qr.view");
  requireSection(user, "qr");
  const sp = req.nextUrl.searchParams;
  const locationId = Number(sp.get("locationId")) || null;
  const sectionId = Number(sp.get("sectionId")) || null;
  const status = await getIdCardMigrationStatus(user, { locationId, sectionId });
  return json(status);
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("qr.manage");
  requireSection(user, "qr");
  const body = migrateSchema.parse(await parseJson(req).catch(() => ({})));
  const result = await migrateExistingIdCardsAndQrCodes({
    actor: {
      id: user.id,
      name: user.name,
      roleCode: user.roleCode,
      sessionId: user.sessionId,
    },
    scopeUser: user,
    mode: body.mode,
    locationId: body.locationId ?? null,
    sectionId: body.sectionId ?? null,
    ip: clientIp(req),
    trigger: "ADMIN_PANEL_MIGRATION",
  });
  return json(result);
});
