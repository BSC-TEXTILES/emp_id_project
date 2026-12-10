import type { DbTypes } from "@bsc/backend/database/types";
import { sectionAccess } from "@bsc/backend/lib/sections";
import { redirect } from "next/navigation";
import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { employeeWhereFor } from "@bsc/backend/lib/scope";
import { DocumentBrowser } from "@/components/documents/document-browser";

export const dynamic = "force-dynamic";

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePageUser("documents.view");
  if (!sectionAccess(user).view.has("documents")) redirect("/dashboard?denied=1");
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const q = get("q");
  const status = get("status");
  const categoryId = get("categoryId");
  const page = Math.max(1, Number(get("page") || 1));
  const pageSize = 25;

  const where: DbTypes.EmployeeDocumentWhereInput = {
    isCurrent: true,
    employee: { is: employeeWhereFor(user) },
  };
  if (status) where.verificationStatus = status as "PENDING" | "VERIFIED" | "REJECTED";
  if (categoryId) where.categoryId = Number(categoryId);
  if (q) {
    where.OR = [
      { title: { contains: q } },
      { employee: { is: { OR: [{ fullName: { contains: q } }, { employeeCode: { contains: q } }] } } },
    ];
  }

  const [rows, total, categories] = await Promise.all([
    db.employeeDocument.findMany({
      where,
      orderBy: { uploadedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        employee: { select: { id: true, employeeCode: true, fullName: true } },
        category: { select: { name: true } },
        uploadedBy: { select: { name: true } },
      },
    }),
    db.employeeDocument.count({ where }),
    db.documentCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div>
      <div className="mb-5">
        <h1 className="page-title">Digital Employee Documents</h1>
        <p className="page-subtitle">
          Every document is linked to an employee, versioned and verified. Preview and download require HR
          authentication.
        </p>
      </div>
      <DocumentBrowser
        rows={rows.map((r) => ({
          ...r,
          uploadedAt: r.uploadedAt instanceof Date ? r.uploadedAt.toISOString() : String(r.uploadedAt ?? ""),
        }))}
        categories={categories}
        filters={{ q, status, categoryId }}
        total={total}
        page={page}
        pageSize={pageSize}
        canVerify={can(user, "documents.verify")}
      />
    </div>
  );
}
