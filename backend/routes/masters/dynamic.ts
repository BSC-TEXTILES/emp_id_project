import { NextRequest } from "next/server";
import { z } from "zod";
import { can } from "../../lib/auth";
import { createDynamicMaster, listDynamicMasters, updateDynamicMaster } from "../../lib/dynamic-masters";
import { clientIp, handler, HttpError, json, parseJson, requireApiUser } from "../../lib/http";

const CREATE_PERMISSIONS = [
  "masters.manage",
  "employees.create",
  "employees.edit",
  "lunch.create",
  "lunch.edit",
  "loans.create",
  "registrations.create",
];

const createSchema = z.object({
  category: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1, "Name is required").max(140),
  code: z.string().trim().max(50).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  locationId: z.coerce.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  dateMode: z.enum(["AUTO", "MANUAL"]).optional(),
});

const updateSchema = z.object({
  id: z.coerce.number().int().positive(),
  name: z.string().trim().min(1).max(140).optional(),
  code: z.string().trim().max(50).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  locationId: z.coerce.number().int().positive().nullable().optional(),
  isActive: z.boolean().optional(),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateMode: z.enum(["AUTO", "MANUAL"]).optional(),
});

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  const sp = req.nextUrl.searchParams;
  const locationIdRaw = sp.get("locationId");
  const locationId = locationIdRaw && Number.isInteger(Number(locationIdRaw)) ? Number(locationIdRaw) : null;
  const items = await listDynamicMasters(user, {
    category: sp.get("category"),
    q: sp.get("q"),
    includeInactive: sp.get("includeInactive") === "1" || sp.get("includeInactive") === "true",
    locationId,
    limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
  });
  return json({ items });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser();
  if (!CREATE_PERMISSIONS.some((p) => can(user, p))) {
    throw new HttpError(403, "You do not have permission to add master data");
  }
  const input = createSchema.parse(await parseJson(req));
  const item = await createDynamicMaster(user, input, clientIp(req));
  return json({ item }, { status: 201 });
});

export const PATCH = handler(async (req: NextRequest) => {
  const user = await requireApiUser("masters.manage");
  const input = updateSchema.parse(await parseJson(req));
  const item = await updateDynamicMaster(user, input, clientIp(req));
  return json({ item });
});
