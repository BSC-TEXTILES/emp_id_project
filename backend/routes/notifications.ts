import { NextRequest } from "next/server";
import { prisma } from "../lib/db";
import { requireApiUser, handler, json, parseJson } from "../lib/http";

export const GET = handler(async (req: NextRequest) => {
  const user = await requireApiUser("notifications.view");
  const unreadOnly = req.nextUrl.searchParams.get("unread") === "1";
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: user.id, ...(unreadOnly ? { isRead: false } : {}) },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.notification.count({ where: { userId: user.id, isRead: false } }),
  ]);
  return json({ notifications, unreadCount });
});

export const POST = handler(async (req: NextRequest) => {
  const user = await requireApiUser("notifications.view");
  const body = await parseJson(req);
  if (body.all === true) {
    await prisma.notification.updateMany({ where: { userId: user.id, isRead: false }, data: { isRead: true } });
  } else if (Array.isArray(body.ids)) {
    const ids = body.ids.map(Number).filter(Number.isFinite);
    await prisma.notification.updateMany({ where: { userId: user.id, id: { in: ids } }, data: { isRead: true } });
  }
  return json({ ok: true });
});
