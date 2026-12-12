import { ShieldOff } from "lucide-react";
import { requirePageUser } from "@bsc/backend/lib/auth";
import { Card, EmptyState } from "@/components/ui/card";

export const dynamic = "force-dynamic";

/** Landing page for an account that has no section assigned yet (see lib/landing.ts). */
export default async function NoAccessPage() {
  const user = await requirePageUser();
  return (
    <Card>
      <EmptyState
        icon={<ShieldOff className="h-10 w-10" />}
        title="No sections are assigned to your account"
        description={`You are signed in as ${user.name} (${user.roleName}), but this role does not include any section yet. Ask an administrator to assign the sections you need.`}
      />
    </Card>
  );
}
