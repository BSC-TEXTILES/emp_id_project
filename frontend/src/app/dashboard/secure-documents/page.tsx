import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { SecureDocsManager } from "@/components/secure-docs/secure-docs-manager";

export const dynamic = "force-dynamic";

export default async function SecureDocumentsPage() {
  const user = await requirePageUser("secure_docs.view");
  return (
    <SecureDocsManager
      canUpload={can(user, "secure_docs.upload")}
      canShare={can(user, "secure_docs.share")}
      canArchive={can(user, "secure_docs.archive")}
      canManage={can(user, "secure_docs.manage")}
      canDownload={can(user, "secure_docs.download")}
      canPrint={can(user, "secure_docs.print")}
    />
  );
}
