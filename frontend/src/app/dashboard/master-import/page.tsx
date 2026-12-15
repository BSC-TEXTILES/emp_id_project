import { can, requirePageUser } from "@bsc/backend/lib/auth";
import { MasterImportCenter } from "@/components/master-import/master-import-center";

export const dynamic = "force-dynamic";

export default async function MasterImportPage() {
  const user = await requirePageUser("master_import.view");
  return (
    <MasterImportCenter
      canUpload={can(user, "master_import.upload")}
      canCommit={can(user, "master_import.commit")}
      canRollback={can(user, "master_import.rollback")}
    />
  );
}
