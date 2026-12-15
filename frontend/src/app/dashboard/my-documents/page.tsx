import { Suspense } from "react";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { MyDocuments } from "@/components/secure-docs/my-documents";

export const dynamic = "force-dynamic";

/** Documents shared with the signed-in user. Every account has this page; it only ever lists the user's own shares. */
export default async function MyDocumentsPage() {
  await requirePageUser();
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-slate-100" />}>
      <MyDocuments />
    </Suspense>
  );
}
