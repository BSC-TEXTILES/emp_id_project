import { z } from "zod";
import { db } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";
import { can } from "../../lib/auth";

const categorySchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(80),
  nameKn: z.string().max(120).optional(),
  description: z.string().max(255).optional(),
  defaultInterestRate: z.number().min(0).max(100).optional().default(0),
  defaultInterestMethod: z.enum(["ZERO_INTEREST", "FLAT", "REDUCING"]).optional().default("ZERO_INTEREST"),
  maxTenure: z.number().int().min(1).max(600).optional().default(600),
  maxAmount: z.number().int().positive().optional().default(100000000000),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().optional().default(0),
});

export const GET = handler(async req => {
  const user = await requireApiUser("loans.view");
  if (!can(user, "loans.view")) throw new HttpError(403, "Loan access is not permitted");

  const categories = await db.loanCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
  return json(categories);
});

export const POST = handler(async req => {
  const user = await requireApiUser("settings.manage");
  if (!can(user, "settings.manage")) throw new HttpError(403, "Settings management access required");

  const input = categorySchema.parse(await req.json());

  const category = await db.loanCategory.create({ data: input });
  return json(category, { status: 201 });
});

export const PATCH = handler(async req => {
  const user = await requireApiUser("settings.manage");
  if (!can(user, "settings.manage")) throw new HttpError(403, "Settings management access required");

  const input = z.object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1).max(80).optional(),
    nameKn: z.string().max(120).optional(),
    description: z.string().max(255).optional(),
    defaultInterestRate: z.number().min(0).max(100).optional(),
    defaultInterestMethod: z.enum(["ZERO_INTEREST", "FLAT", "REDUCING"]).optional(),
    maxTenure: z.number().int().min(1).max(600).optional(),
    maxAmount: z.number().int().positive().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  }).parse(await req.json());

  const { id, ...data } = input;
  const category = await db.loanCategory.update({ where: { id }, data: { ...data, updatedAt: new Date() } });
  return json(category);
});

export const DELETE = handler(async req => {
  const user = await requireApiUser("settings.manage");
  if (!can(user, "settings.manage")) throw new HttpError(403, "Settings management access required");

  const input = z.object({ id: z.number().int().positive() }).parse(await req.json());

  await db.loanCategory.update({ where: { id: input.id }, data: { isActive: false, updatedAt: new Date() } });
  return json({ success: true });
});