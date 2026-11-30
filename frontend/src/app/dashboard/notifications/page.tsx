import { requirePageUser } from "@bsc/backend/lib/auth";
import { prisma } from "@bsc/backend/lib/db";
import { NotificationList } from "@/components/notifications/notification-list";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const user = await requirePageUser("notifications.view");
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.notification.count({ where: { userId: user.id, isRead: false } }),
  ]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="page-title">Notifications</h1>
        <p className="page-subtitle">Registrations, documents, approvals and record changes that need your attention.</p>
      </div>
      <NotificationList
        notifications={notifications.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() }))}
        unreadCount={unreadCount}
      />
    </div>
  );
}
