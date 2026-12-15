import { requirePageUser } from "@bsc/backend/lib/auth";
import { db } from "@bsc/backend/lib/db";
import { getSettings } from "@bsc/backend/lib/settings";
import { Shell } from "@/components/layout/shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();
  const [unreadCount, settings] = await Promise.all([
    db.notification.count({ where: { userId: user.id, isRead: false } }).catch(() => 0),
    getSettings().catch(() => ({ companyName: "BSC Textiles" })),
  ]);

  return (
    <Shell
      user={{
        name: user.name,
        email: user.email,
        roleName: user.roleName,
        permissions: user.permissions,
      }}
      unreadCount={unreadCount}
      companyName={settings.companyName}
    >
      {children}
    </Shell>
  );
}
