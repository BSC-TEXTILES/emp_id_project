import { NextRequest } from "next/server";
import { prisma } from "../../lib/db";
import { handler, json, requireApiUser, HttpError } from "../../lib/http";

export const GET = handler(async (req: NextRequest) => {
  await requireApiUser();
  const group = req.nextUrl.searchParams.get("group");
  const where: any = { isActive: true };
  if (group) where.group = group;

  const categories = await prisma.documentCategory.findMany({
    where,
    orderBy: [{ group: "asc" }, { sortOrder: "asc" }],
    include: {
      _count: { select: { documents: true } },
    },
  });

  return json(categories);
});

export const POST = handler(async (req: NextRequest) => {
  await requireApiUser("documents.manage_categories");
  const body = (await req.json()) as any;
  const { group, name, code, description, isMandatory, sortOrder } = body;

  if (!name || !name.trim()) throw new HttpError(400, "Category name is required");

  const existing = await prisma.documentCategory.findUnique({
    where: { name: name.trim() },
  });
  if (existing) throw new HttpError(409, "A category with this name already exists");

  const category = await prisma.documentCategory.create({
    data: {
      group: group || "PERSONAL",
      name: name.trim(),
      code: code ? code.trim() : null,
      description: description ? description.trim() : null,
      isMandatory: !!isMandatory,
      sortOrder: sortOrder ? Number(sortOrder) : 0,
      isActive: true,
    },
  });

  return json(category, { status: 201 });
});
