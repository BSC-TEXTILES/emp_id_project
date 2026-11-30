import { requirePageUser, can } from "@bsc/backend/lib/auth";
import { prisma } from "@bsc/backend/lib/db";
import { NotificationList } from "@/components/notifications/notification-list";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NotificationSettings } from "@/components/notifications/notification-settings";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const user = await requirePageUser("notifications.view");
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.notification.count({ where: { userId: user.id, isRead: false } }),
  ]);

  const canManageSettings = can(user, "notifications.manage_settings");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Notifications</h1>
        <p className="page-subtitle">Registrations, documents, approvals and record changes that need your attention.</p>
      </div>

      <Tabs defaultValue="list">
        <TabsList className="border-b border-slate-200 bg-slate-50/80 p-1">
          <TabsTrigger value="list">All Notifications</TabsTrigger>
          {canManageSettings && <TabsTrigger value="settings">Notification Settings</TabsTrigger>}
        </TabsList>

        <TabsContent value="list" className="mt-4">
          <NotificationList
            notifications={notifications.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() }))}
            unreadCount={unreadCount}
          />
        </TabsContent>

        {canManageSettings && (
          <TabsContent value="settings" className="mt-4">
            <NotificationSettings />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
