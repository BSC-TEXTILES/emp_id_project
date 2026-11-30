import { requirePageUser } from "@bsc/backend/lib/auth";
import { PfEsiManager } from "@/components/statutory/pf-esi-manager";

export const dynamic = "force-dynamic";

export default async function PfEsiPage() {
  await requirePageUser("pf_esi.view");

  return (
    <div className="space-y-6">
      <PfEsiManager />
    </div>
  );
}
