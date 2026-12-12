import { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "../../lib/db";
import { requireApiUser, handler, json, parseJson, clientIp, HttpError } from "../../lib/http";
import { writeAudit } from "../../lib/audit";
import { mapUrlForStore, sanitizeMapUrl, fullStoreAddress, type StoreRecord } from "../../lib/id-card/stores";

/**
 * GET   /api/settings/stores  — store address, PIN, phone and map settings per location.
 * PATCH /api/settings/stores  { id, address, pincode, phone, mapUrl, latitude, longitude }
 * Location name and code stay in Administration → Locations.
 */

const STORE_SELECT = { id: true, code: true, name: true, address: true, pincode: true, phone: true, email: true, mapUrl: true, latitude: true, longitude: true, isActive: true };

const optionalNumber = (min: number, max: number, label: string) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? null : Number(v)),
    z.number({ message: `${label} must be a number` }).min(min, `${label} must be between ${min} and ${max}`).max(max, `${label} must be between ${min} and ${max}`).nullable(),
  );

const schema = z
  .object({
    id: z.coerce.number().int().positive(),
    address: z.string().trim().max(255),
    pincode: z.string().trim().regex(/^(\d{6})?$/, "PIN code must be 6 digits"),
    phone: z.string().trim().max(20).regex(/^[0-9+()\-\s]*$/, "Use digits, spaces, + - ( ) only"),
    mapUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => v === "" || sanitizeMapUrl(v) !== "", "Use an https link from Google Maps, Apple Maps, OpenStreetMap or Bing Maps"),
    latitude: optionalNumber(-90, 90, "Latitude"),
    longitude: optionalNumber(-180, 180, "Longitude"),
  })
  .refine((v) => (v.latitude === null) === (v.longitude === null), { message: "Enter both latitude and longitude, or neither", path: ["longitude"] });

function withPreview(row: StoreRecord & { isActive: boolean }) {
  return { ...row, fullAddress: fullStoreAddress(row), directionsUrl: mapUrlForStore(row) };
}

export const GET = handler(async () => {
  await requireApiUser("masters.manage");
  const rows = (await db.location.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: STORE_SELECT })) as Array<StoreRecord & { isActive: boolean }>;
  return json({ stores: rows.map(withPreview) });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser("masters.manage");
  const data = schema.parse(await parseJson(req));
  const existing = (await db.location.findUnique({ where: { id: data.id }, select: STORE_SELECT })) as (StoreRecord & { isActive: boolean }) | null;
  if (!existing) throw new HttpError(404, "Store not found");

  const update = {
    address: data.address || null,
    pincode: data.pincode || null,
    phone: data.phone || null,
    mapUrl: data.mapUrl ? sanitizeMapUrl(data.mapUrl) : null,
    latitude: data.latitude,
    longitude: data.longitude,
  };
  await db.location.update({ where: { id: data.id }, data: update });

  const changed = (Object.keys(update) as Array<keyof typeof update>).filter((k) => String(existing[k] ?? "") !== String(update[k] ?? ""));
  await writeAudit({
    actorId: user.id,
    actorName: user.name,
    action: "STORE_SETTINGS_UPDATED",
    entity: "locations",
    entityId: data.id,
    details: `${existing.name} (${existing.code}): ${changed.length ? changed.join(", ") : "no changes"}`,
    permission: "masters.manage",
    ip: clientIp(req),
  });

  const row = (await db.location.findUnique({ where: { id: data.id }, select: STORE_SELECT })) as StoreRecord & { isActive: boolean };
  return json({ store: withPreview(row) });
});
